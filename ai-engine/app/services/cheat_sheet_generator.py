import logging
import time

from app.config import settings
from app.errors import AppError
from app.llm.base import LLMInvalidOutput, ProviderError, ProviderRateLimited, ProviderTimeout
from app.llm.cache import get_cache, make_cache_key
from app.llm.factory import get_cheat_sheet_provider
from app.prompts.cheat_sheet import PROMPT_VERSION, SYSTEM_PROMPT, USER_PROMPT_TEMPLATE
from app.schemas.cheat_sheet import (
    CheatSheetLLMResult,
    CheatSheetResponseData,
    CheatSheetRow,
    CheatSheetTable,
    GenerateCheatSheetsRequest,
    default_cheat_sheet_types,
)
from app.schemas.common import ResponseMeta, UsageMeta

logger = logging.getLogger(__name__)


def _build_topics_block(req: GenerateCheatSheetsRequest) -> str:
    parts: list[str] = []
    for t in req.topics:
        lines = [f"[ID={t.id}] Topic Title: {t.title}"]
        if t.content_excerpt:
            lines.append(f"Stored Excerpt: {t.content_excerpt}")
        if t.key_points:
            lines.append("Key Points: " + " | ".join(t.key_points))
        if t.key_terms:
            terms_str = "; ".join(
                f"{kt.get('term', '')}: {kt.get('definition', '')}".strip(": ")
                for kt in t.key_terms
                if kt.get("term")
            )
            if terms_str:
                lines.append(f"Key Terms: {terms_str}")
        parts.append("\n".join(lines))
    return "\n\n---\n\n".join(parts)


def _ground_tables_to_topics(
    tables: list[CheatSheetTable],
    req: GenerateCheatSheetsRequest,
) -> list[CheatSheetTable]:
    valid_ids = {t.id for t in req.topics}
    fallback_id = req.topics[0].id
    title_pairs = [(t.title.lower(), t.id) for t in req.topics if t.title]

    grounded: list[CheatSheetTable] = []
    for table in tables:
        new_rows: list[CheatSheetRow] = []
        used_ids: list[str] = []
        for row in table.rows:
            sid = row.source_topic_id
            if sid not in valid_ids:
                joined_cells = " ".join(row.cells).lower()
                matched = next((tid for ttitle, tid in title_pairs if ttitle in joined_cells), None)
                sid = matched or (table.source_topic_ids[0] if table.source_topic_ids and table.source_topic_ids[0] in valid_ids else fallback_id)
            if sid not in used_ids:
                used_ids.append(sid)
            new_rows.append(CheatSheetRow(cells=row.cells, source_topic_id=sid))
        if not used_ids:
            used_ids = [fallback_id]
        grounded.append(
            CheatSheetTable(
                type=table.type,
                title=table.title,
                columns=table.columns,
                rows=new_rows,
                source_topic_ids=used_ids,
            )
        )
    return grounded


async def generate_cheat_sheets(req: GenerateCheatSheetsRequest) -> CheatSheetResponseData:
    start_t = time.time()
    requested_types = req.table_types or default_cheat_sheet_types(req.course_type)
    topics_block = _build_topics_block(req)

    user_prompt = USER_PROMPT_TEMPLATE.format(
        course_name=req.course_name,
        course_type=req.course_type,
        chapter_title=req.chapter_title,
        language=req.language or "auto",
        requested_types=", ".join(requested_types),
        topics_block=topics_block,
    )

    provider, model_name = get_cheat_sheet_provider()
    provider_name = provider.__class__.__name__
    cache = get_cache()
    cache_key = make_cache_key(
        "cheat_sheets",
        provider_name,
        model_name,
        {
            "course_name": req.course_name,
            "course_type": req.course_type,
            "chapter_title": req.chapter_title,
            "language": req.language or "auto",
            "requested_types": requested_types,
            "topics_block": topics_block,
        },
    )
    if provider_name != "FakeProvider":
        cached = cache.get(cache_key)
        if isinstance(cached, CheatSheetResponseData):
            return cached.model_copy(deep=True)

    try:
        from app.services.cost_tracker import ensure_usage_feature

        with ensure_usage_feature("cheat_sheet"):
            parsed_result, usage, actual_model = await provider.generate_json(
                system=SYSTEM_PROMPT,
                user=user_prompt,
                model=model_name,
                temperature=settings.llm_temperature_cheat_sheet,
                max_output_tokens=settings.llm_max_output_tokens_cheat_sheet,
                max_output_tokens_cap=settings.llm_max_output_tokens_cheat_sheet,
                schema=CheatSheetLLMResult,
            )
    except AppError:
        raise
    except (ProviderError, LLMInvalidOutput) as primary_err:
        explicit_anthropic = settings.llm_provider.lower().strip() in ("anthropic", "claude")
        if (
            not explicit_anthropic
            and settings.anthropic_api_key
            and settings.gemini_api_key
            and provider_name == "AnthropicProvider"
        ):
            logger.warning("Anthropic Haiku failed (%s); falling back to Gemini.", primary_err)
            from app.llm.gemini import GeminiProvider

            gem = GeminiProvider()
            parsed_result, usage, actual_model = await gem.generate_json(
                system=SYSTEM_PROMPT,
                user=user_prompt,
                model=settings.llm_model_study_kit,
                temperature=settings.llm_temperature_cheat_sheet,
                max_output_tokens=settings.llm_max_output_tokens_cheat_sheet,
                schema=CheatSheetLLMResult,
            )
        else:
            logger.error("job=cheat_sheet chapter=%s provider=%s error=%s", req.chapter_title, provider_name, primary_err)
            if isinstance(primary_err, (ProviderRateLimited, ProviderTimeout)) or "503" in str(primary_err):
                raise AppError(
                    status_code=503,
                    error_code="SERVICE_BUSY",
                    message="Service busy, try again",
                ) from primary_err
            raise AppError(
                status_code=502,
                error_code="CHEAT_SHEET_GENERATION_FAILED",
                message=f"Failed to generate cheat sheets: {primary_err!s}",
            ) from primary_err

    grounded_tables = _ground_tables_to_topics(parsed_result.tables, req)
    duration_ms = int((time.time() - start_t) * 1000)

    meta = ResponseMeta(
        model=actual_model,
        prompt_version=PROMPT_VERSION,
        usage=UsageMeta(**usage),
        duration_ms=duration_ms,
        request_id="",
    )
    response = CheatSheetResponseData(tables=grounded_tables, meta=meta)
    if provider_name != "FakeProvider":
        cache.set(cache_key, response)
    return response
