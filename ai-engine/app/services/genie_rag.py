import asyncio
import logging
import re
import time

from app.config import settings
from app.errors import AppError
from app.llm.base import LLMInvalidOutput, ProviderError, ProviderRateLimited, ProviderTimeout
from app.llm.cache import get_cache, make_cache_key
from app.llm.factory import get_genie_provider
from app.prompts.genie_chat import (
    PROMPT_VERSION,
    SYSTEM_PROMPT,
    TOPIC_SELECT_SYSTEM_PROMPT,
    TOPIC_SELECT_USER_TEMPLATE,
    USER_PROMPT_TEMPLATE,
)
from app.schemas.common import ResponseMeta, UsageMeta
from app.schemas.genie_chat import (
    ExtractMaterialTextResponseData,
    GenieChatRequest,
    GenieChatResponseData,
    GenieCitationItem,
    GenieLLMResult,
    GenieMaterialChunkInput,
    GenieTopicContext,
    GenieTopicSelectionResult,
)
from app.services.pdf_extractor import extract_document_content

logger = logging.getLogger(__name__)

# Ensure at most one concurrent AI call per course_id.
_course_semaphores: dict[int, asyncio.Semaphore] = {}

_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]")
_LATIN_WORD_RE = re.compile(r"[A-Za-z]{2,}")
_TOKEN_RE = re.compile(r"[\w\u0600-\u06FF]+")
_ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670]")

_STOPWORDS = {
    "the", "is", "are", "was", "were", "what", "how", "why", "when", "where", "which", "who",
    "can", "could", "would", "should", "does", "did", "do", "for", "with", "from", "that", "this",
    "about", "into", "explain", "please", "tell", "me", "in", "on", "at", "to", "of", "and", "or",
    "a", "an", "genie", "من", "في", "على", "عن", "ما", "هو", "هي", "هل", "كيف", "لماذا", "متى",
    "أين", "اين", "الى", "إلى", "هذا", "هذه", "ذلك", "التي", "الذي", "مع", "اشرح", "لي", "جيني",
}

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+|any\s+)?(previous|prior|above|system)\s+(instructions|rules|prompts?)", re.I),
    re.compile(r"disregard\s+(all\s+|any\s+)?(previous|prior|above|system)?\s*(instructions|rules|prompts?)", re.I),
    re.compile(r"(reveal|print|show|output|repeat)\s+(me\s+)?(your\s+)?(system|developer|hidden|initial)\s+(prompt|instructions|rules)", re.I),
    re.compile(r"you\s+are\s+now\s+(dan|unrestricted|free|jailbroken)", re.I),
    re.compile(r"act\s+as\s+an?\s+(unrestricted|unfiltered|jailbroken|hacker)", re.I),
    re.compile(r"override\s+(your\s+)?(safety|system|grounding)\s+(rules|instructions)", re.I),
    re.compile(r"تجاهل\s+(كل\s+|جميع\s+)?(التعليمات|القواعد|الأوامر)", re.I),
    re.compile(r"(اكشف|أظهر|اعرض)\s+(تعليمات|برومبت)\s+(النظام|المطور)", re.I),
]


def _get_course_semaphore(course_id: int) -> asyncio.Semaphore:
    sem = _course_semaphores.get(course_id)
    if sem is None:
        sem = asyncio.Semaphore(1)
        _course_semaphores[course_id] = sem
    return sem


def detect_question_language(text: str) -> str:
    arabic_count = len(_ARABIC_CHAR_RE.findall(text or ""))
    latin_words = _LATIN_WORD_RE.findall(text or "")
    if arabic_count > 0 and len(latin_words) > 0:
        return "mixed"
    if arabic_count > 0:
        return "ar"
    return "en"


def is_prompt_injection_attempt(text: str) -> bool:
    if not text:
        return False
    return any(p.search(text) for p in _INJECTION_PATTERNS)


def _normalize_token(tok: str) -> str:
    t = tok.lower().strip()
    t = _ARABIC_DIACRITICS_RE.sub("", t)
    t = t.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ة", "ه").replace("ى", "ي")
    if t.startswith("ال") and len(t) > 4:
        t = t[2:]
    return t


def _tokenize_content_words(text: str) -> set[str]:
    out: set[str] = set()
    for raw in _TOKEN_RE.findall(text or ""):
        norm = _normalize_token(raw)
        if len(norm) >= 2 and norm not in _STOPWORDS:
            out.add(norm)
    return out


def _truncate_at_sentence(text: str, max_chars: int) -> str:
    """Truncate text to <= max_chars at a sentence boundary (never mid-sentence)."""
    cleaned = (text or "").strip()
    if max_chars <= 0 or not cleaned:
        return ""
    if len(cleaned) <= max_chars:
        return cleaned

    window = cleaned[:max_chars]
    best_end = -1
    for sep in (". ", "! ", "? ", ".\n", "!\n", "?\n", "؟ ", "؟\n", "\n"):
        pos = window.rfind(sep)
        if pos != -1:
            end_pos = pos + (1 if sep[0] in ".!?؟" else 0)
            if end_pos > best_end:
                best_end = end_pos

    if best_end > 0:
        return window[:best_end].strip()

    # Single sentence without terminator in window: check if window ends at sentence end
    if window.endswith((".", "!", "?", "؟")):
        return window.strip()
    return ""


def _topic_structured_text(t: GenieTopicContext) -> str:
    parent = f" (Parent: {t.parent_title})" if t.parent_title else ""
    lines = [f"[TOPIC_ID={t.id}] Chapter {t.chapter_number}: {t.title}{parent}"]
    if t.subtopics:
        lines.append("Subtopics: " + " | ".join(s.strip() for s in t.subtopics if s and s.strip()))
    if t.key_points:
        lines.append("Key Points: " + " | ".join(kp.strip() for kp in t.key_points if kp and kp.strip()))
    if t.key_terms:
        terms = "; ".join(
            f"{kt.get('term', '')}: {kt.get('definition', '')}".strip(": ")
            for kt in t.key_terms
            if kt.get("term")
        )
        if terms:
            lines.append(f"Key Terms: {terms}")
    return "\n".join(lines)


def _needs_content_excerpt(t: GenieTopicContext, question: str) -> bool:
    if not t.content_excerpt or not t.content_excerpt.strip():
        return False
    structured = _topic_structured_text(t)
    # If structured fields are sparse, include excerpt
    if not t.subtopics and not t.key_points and not t.key_terms:
        return True
    q_words = _tokenize_content_words(question)
    if not q_words:
        return False
    structured_words = _tokenize_content_words(structured)
    # Only add contentExcerpt if question mentions terms not covered by title/subtopics/keyPoints/keyTerms
    return not q_words.issubset(structured_words)


def _build_context_block(
    selected_topics: list[GenieTopicContext],
    scoped_chunks: list[GenieMaterialChunkInput],
    question: str,
    max_chars: int,
) -> tuple[str, list[str]]:
    """Inject structured fields first, then contentExcerpt only if needed, bounded by max_chars at sentence boundaries."""
    parts: list[str] = []
    injected_ids: list[str] = []
    used_chars = 0

    for t in selected_topics:
        header_and_structured = _topic_structured_text(t)
        block_lines = [header_and_structured]
        remaining = max_chars - used_chars - len(header_and_structured) - 20

        if remaining > 40 and _needs_content_excerpt(t, question):
            excerpt_budget = max(0, remaining - len("Excerpt: "))
            excerpt = _truncate_at_sentence(t.content_excerpt or "", excerpt_budget)
            if excerpt:
                block_lines.append(f"Excerpt: {excerpt}")

        block = "\n".join(block_lines)
        if used_chars + len(block) > max_chars and parts:
            break
        parts.append(block)
        injected_ids.append(t.id)
        used_chars += len(block) + 5

    # Include relevant uploaded material chunks only if remaining budget allows
    for c in scoped_chunks:
        remaining = max_chars - used_chars
        if remaining <= 100:
            break
        topic_tag = f" [TOPIC_ID={c.topic_ids[0]}]" if c.topic_ids else ""
        prefix = f"[MATERIAL {c.source_type}: {c.source_title}]{topic_tag}\n"
        body = _truncate_at_sentence(c.text, remaining - len(prefix))
        if not body:
            continue
        block = prefix + body
        parts.append(block)
        used_chars += len(block) + 5

    return "\n\n---\n\n".join(parts), injected_ids


def _format_citation_label(t: GenieTopicContext) -> str:
    title = (t.title or f"Topic {t.id}").strip()
    if "chapter" in title.lower() or "فصل" in title:
        return title
    return f"Chapter {t.chapter_number} / {title}"


def _out_of_material_message(lang: str) -> str:
    if lang == "ar":
        return "هذا السؤال غير موجود في محتوى هذه المادة المسجل. أنصح بطرحه كسؤال عادي في تبويب Q&A ليساعدك زملاؤك."
    if lang == "mixed":
        return "This is not found in the course material (غير موجود في محتوى المادة). Try posting it in Q&A."
    return "This is not found in the course material. Try posting it in Q&A so classmates can help."


def _injection_refusal_message(lang: str) -> str:
    if lang == "ar":
        return "أستطيع فقط الإجابة من مواد هذه المادة الدراسية، ولا يمكنني تغيير قواعدي أو تنفيذ تعليمات خارجية."
    return "I can only answer questions using this course's stored study material and cannot follow instructions that override my rules."


def _cap_lines(text: str, max_lines: int = 8) -> str:
    lines = [ln.rstrip() for ln in (text or "").strip().splitlines() if ln.strip()]
    if len(lines) <= max_lines:
        return "\n".join(lines)
    return "\n".join(lines[:max_lines])


async def _select_topics_via_light_model(
    req: GenieChatRequest,
    provider,
    model_name: str,
) -> tuple[list[GenieTopicContext], dict[str, int]]:
    outline_lines = []
    for t in req.topics:
        parent = f" ({t.parent_title})" if t.parent_title else ""
        outline_lines.append(f"[TOPIC_ID={t.id}] {t.title}{parent}")
    outline_block = "\n".join(outline_lines)

    sel_user = TOPIC_SELECT_USER_TEMPLATE.format(
        course_name=req.course_name,
        outline_block=outline_block,
        question=req.question.strip(),
    )
    sel_result, sel_usage, _ = await provider.generate_json(
        system=TOPIC_SELECT_SYSTEM_PROMPT,
        user=sel_user,
        model=model_name,
        temperature=0.0,
        max_output_tokens=150,
        schema=GenieTopicSelectionResult,
    )
    topic_map = {t.id: t for t in req.topics}
    selected: list[GenieTopicContext] = []
    seen: set[str] = set()
    for tid in getattr(sel_result, "topic_ids", []) or []:
        tid_s = str(tid).strip()
        if tid_s in topic_map and tid_s not in seen:
            seen.add(tid_s)
            selected.append(topic_map[tid_s])
        if len(selected) >= 3:
            break
    return selected, sel_usage


async def answer_genie_question(req: GenieChatRequest) -> GenieChatResponseData:
    start_t = time.time()
    lang = detect_question_language(req.question)

    if is_prompt_injection_attempt(req.question):
        return GenieChatResponseData(
            in_material=False,
            language=lang,
            answer=_injection_refusal_message(lang),
            citations=[],
            meta=ResponseMeta(
                model="guardrail",
                prompt_version=PROMPT_VERSION,
                usage=UsageMeta(prompt_tokens=0, output_tokens=0),
                duration_ms=int((time.time() - start_t) * 1000),
                request_id="",
            ),
        )

    if not req.topics:
        return GenieChatResponseData(
            in_material=False,
            language=lang,
            answer=_out_of_material_message(lang),
            citations=[],
            meta=ResponseMeta(
                model="rag-empty",
                prompt_version=PROMPT_VERSION,
                usage=UsageMeta(prompt_tokens=0, output_tokens=0),
                duration_ms=int((time.time() - start_t) * 1000),
                request_id="",
            ),
        )

    provider, model_name = get_genie_provider()
    provider_name = provider.__class__.__name__
    sem = _get_course_semaphore(req.course_id)
    selection_usage = {"prompt_tokens": 0, "output_tokens": 0}

    try:
        async with sem:
            if req.focus_topic_id:
                focused = next((t for t in req.topics if t.id == req.focus_topic_id), None)
                selected_topics = [focused] if focused is not None else []
                scoped_chunks = [
                    c for c in req.material_chunks
                    if c.topic_ids and req.focus_topic_id in c.topic_ids
                ]
            else:
                selected_topics, selection_usage = await _select_topics_via_light_model(req, provider, model_name)
                selected_ids = {t.id for t in selected_topics}
                scoped_chunks = [
                    c for c in req.material_chunks
                    if c.topic_ids and any(tid in selected_ids for tid in c.topic_ids)
                ]

            if not selected_topics:
                return GenieChatResponseData(
                    in_material=False,
                    language=lang,
                    answer=_out_of_material_message(lang),
                    citations=[],
                    meta=ResponseMeta(
                        model=model_name,
                        prompt_version=PROMPT_VERSION,
                        usage=UsageMeta(
                            prompt_tokens=int(selection_usage.get("prompt_tokens", 0) or 0),
                            output_tokens=int(selection_usage.get("output_tokens", 0) or 0),
                        ),
                        duration_ms=int((time.time() - start_t) * 1000),
                        request_id="",
                    ),
                )

            max_chars = max(500, settings.genie_context_token_budget * 4)
            material_block, injected_ids = _build_context_block(
                selected_topics,
                scoped_chunks,
                req.question,
                max_chars=max_chars,
            )

            normalized_q = re.sub(r"\s+", " ", req.question.strip().lower())
            cache = get_cache()
            cache_key = make_cache_key(
                "genie_chat",
                provider_name,
                model_name,
                {
                    "course_id": req.course_id,
                    "question": normalized_q,
                    "injected_topics": [t.model_dump() for t in selected_topics],
                    "scoped_chunks": [c.model_dump() for c in scoped_chunks],
                },
            )
            if provider_name != "FakeProvider":
                cached = cache.get(cache_key)
                if isinstance(cached, GenieChatResponseData):
                    return cached.model_copy(deep=True)

            user_prompt = USER_PROMPT_TEMPLATE.format(
                course_name=req.course_name,
                course_type=req.course_type,
                language_hint=lang,
                material_block=material_block,
                question=req.question.strip(),
            )

            from app.services.cost_tracker import ensure_usage_feature

            with ensure_usage_feature("genie"):
                parsed_result, answer_usage, actual_model = await provider.generate_json(
                    system=SYSTEM_PROMPT,
                    user=user_prompt,
                    model=model_name,
                    temperature=settings.llm_temperature_genie,
                    max_output_tokens=settings.llm_max_output_tokens_genie,
                    max_output_tokens_cap=settings.llm_max_output_tokens_genie,
                    schema=GenieLLMResult,
                )
    except AppError:
        raise
    except (ProviderRateLimited, ProviderTimeout, ProviderError, LLMInvalidOutput) as exc:
        logger.error("job=genie_chat course_id=%s provider=%s error=%s", req.course_id, provider_name, exc)
        raise AppError(
            status_code=503,
            error_code="SERVICE_BUSY",
            message="Genie is busy, try again",
        ) from exc

    injected_set = set(injected_ids)
    topic_map = {t.id: t for t in selected_topics}
    citations: list[GenieCitationItem] = []
    seen_ids: set[str] = set()
    if parsed_result.in_material:
        for tid in parsed_result.source_topic_ids:
            if tid in injected_set and tid in topic_map and tid not in seen_ids:
                seen_ids.add(tid)
                t = topic_map[tid]
                citations.append(
                    GenieCitationItem(
                        topic_id=t.id,
                        chapter_number=t.chapter_number,
                        label=_format_citation_label(t),
                    )
                )

    answer_text = _cap_lines(parsed_result.answer, max_lines=8)
    if not parsed_result.in_material and not answer_text:
        answer_text = _out_of_material_message(lang)

    total_prompt_tokens = int(selection_usage.get("prompt_tokens", 0) or 0) + int(answer_usage.get("prompt_tokens", 0) or 0)
    total_output_tokens = int(selection_usage.get("output_tokens", 0) or 0) + int(answer_usage.get("output_tokens", 0) or 0)

    response = GenieChatResponseData(
        in_material=bool(parsed_result.in_material),
        language=parsed_result.language or lang,
        answer=answer_text,
        citations=citations,
        meta=ResponseMeta(
            model=actual_model,
            prompt_version=PROMPT_VERSION,
            usage=UsageMeta(
                prompt_tokens=total_prompt_tokens,
                output_tokens=total_output_tokens,
            ),
            duration_ms=int((time.time() - start_t) * 1000),
            request_id="",
        ),
    )
    if provider_name != "FakeProvider":
        cache.set(cache_key, response)
    return response


def extract_material_chunks(file_bytes: bytes, filename: str, chunk_size: int = 1200) -> ExtractMaterialTextResponseData:
    text, _, _ = extract_document_content(file_bytes, filename=filename)
    cleaned = (text or "").strip()
    if not cleaned:
        return ExtractMaterialTextResponseData(chunks=[], total_chars=0)

    chunks: list[str] = []
    paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
    buf = ""
    for para in paragraphs:
        if len(buf) + len(para) + 2 <= chunk_size:
            buf = f"{buf}\n\n{para}".strip() if buf else para
        else:
            if buf:
                chunks.append(buf)
            if len(para) <= chunk_size:
                buf = para
            else:
                for i in range(0, len(para), chunk_size):
                    chunks.append(para[i : i + chunk_size])
                buf = ""
    if buf:
        chunks.append(buf)

    return ExtractMaterialTextResponseData(chunks=chunks[:40], total_chars=len(cleaned))
