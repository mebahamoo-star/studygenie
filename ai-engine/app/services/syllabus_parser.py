import hashlib
import logging
import re
import time

from app.config import settings
from app.errors import AppError
from app.llm.base import LLMInvalidOutput, ProviderBadResponse, ProviderError, ProviderRateLimited, ProviderTimeout
from app.llm.cache import get_cache, make_cache_key
from app.llm.factory import get_model_for_task, get_provider
from app.prompts.parse import (
    COURSE_ANALYSIS_SCHEMA,
    PROMPT_VERSION,
    SYSTEM_INSTRUCTION,
    USER_PROMPT_TEMPLATE,
)
from app.services.cost_tracker import get_cached_parsed_file, save_cached_parsed_file
from app.schemas.common import ResponseMeta, UsageMeta
from app.schemas.parse import (
    CourseAnalysisResult,
    DocumentChunk,
    FlashcardItem,
    KeyTermItem,
    ParseResponseData,
    QuickCheckQuestion,
    TopicCategory,
    TopicItem,
)

logger = logging.getLogger(__name__)

_CHAPTER_HEADING_RE = re.compile(
    r"(?im)^(?=(?:chapter|unit|module|section|lecture|week|part)\s+\d+\b|---\s*slide\s+\d+|(?:الفصل|الوحدة|المحاضرة)\s+\S+)"
)


def split_text_by_chapter(text: str, max_chars: int) -> list[str]:
    """Split large document text at chapter/section boundaries so each chunk fits token limits."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if max_chars <= 0 or len(cleaned) <= max_chars:
        return [cleaned]

    sections = [s.strip() for s in _CHAPTER_HEADING_RE.split(cleaned) if s and s.strip()]
    if len(sections) <= 1:
        sections = [p.strip() for p in cleaned.split("\n\n") if p.strip()]

    chunks: list[str] = []
    current = ""
    for section in sections:
        if len(section) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            # Split oversized single chapter on paragraph/hard boundaries
            for start in range(0, len(section), max_chars):
                piece = section[start : start + max_chars].strip()
                if piece:
                    chunks.append(piece)
            continue

        candidate = f"{current}\n\n{section}" if current else section
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = section

    if current:
        chunks.append(current)
    return chunks or [cleaned[:max_chars]]


def _is_busy_error(exc: Exception) -> bool:
    return isinstance(exc, (ProviderRateLimited, ProviderTimeout)) or "503" in str(exc)


async def parse_syllabus(
    file_bytes: bytes,
    course_name: str | None,
    language_hint: str,
    extracted_text: str,
    pages: int,
    extraction_method: str,
    filename: str = "",
    input_sha256: str | None = None,
    chunks: list | None = None,
    ocr_pages: int = 0,
    extraction_warnings: list[str] | None = None,
) -> ParseResponseData:
    provider = get_provider()
    provider_name = provider.__class__.__name__
    target_model = get_model_for_task("parse")
    warnings: list[str] = list(extraction_warnings or [])
    resolved_sha256 = input_sha256 or hashlib.sha256(file_bytes or extracted_text.encode("utf-8")).hexdigest()

    cache = get_cache()
    cache_key = make_cache_key(
        "parse_syllabus",
        provider_name,
        target_model,
        {
            "sha256": resolved_sha256,
            "extracted_text": extracted_text[:4000],
            "course_name": course_name or "",
            "language_hint": language_hint,
        },
    )
    if provider_name != "FakeProvider":
        persisted = get_cached_parsed_file(resolved_sha256, target_model, PROMPT_VERSION)
        if persisted is not None:
            return ParseResponseData.model_validate(persisted)
        cached = cache.get(cache_key)
        if isinstance(cached, ParseResponseData):
            return cached.model_copy(deep=True)

    is_pdf = extraction_method in ("pdf", "pdf_ocr", "pdf_hybrid_ocr", "pdf_vision") or (
        bool(file_bytes) and file_bytes.startswith(b"%PDF-")
    )
    has_extracted_text = bool((extracted_text or "").strip())
    # Always prefer extracted text/OCR chunks over sending raw large PDFs inline to Gemini.
    use_text_chunks = has_extracted_text or not is_pdf or not file_bytes

    start_t = time.time()

    try:
        if not use_text_chunks:
            # Fallback only when caller passed raw PDF bytes directly with no extracted text
            user_prompt = (
                "Deeply and thoroughly analyze this course material / lecture slides PDF. "
                "Extract EVERY distinct topic and section covered throughout the entire document into its own topic entry "
                "(do NOT consolidate everything into only 1 or 2 high-level topics; extract all individual sections, protocols, configuration steps, and core concepts with rich subtopics and detailed summaries). "
                "Generate EXACTLY 10 high-yield study flashcards according to the required schema (strict limit: exactly 10 flashcards in total)."
            )
            if filename:
                user_prompt += f" Document filename is '{filename}'."
            if course_name:
                user_prompt += f" Course name is {course_name}."

            parsed_result, usage, model = await provider.generate_json_from_pdf(
                system=SYSTEM_INSTRUCTION,
                user=user_prompt,
                pdf_bytes=file_bytes,
                model=target_model,
                temperature=settings.llm_temperature_parse,
                max_output_tokens=settings.llm_max_output_tokens_parse,
                max_output_tokens_cap=settings.llm_max_output_tokens_parse,
                schema=CourseAnalysisResult,
                response_schema=COURSE_ANALYSIS_SCHEMA,
            )
        else:
            source_text = extracted_text
            if is_pdf and not source_text.strip():
                raise AppError(
                    status_code=422,
                    error_code="PDF_NO_TEXT",
                    message="Could not extract readable text from PDF (pages may be blank or OCR is not configured).",
                )

            max_chunk = settings.max_input_chars
            doc_chunks = split_text_by_chapter(source_text, max_chunk)
            if len(doc_chunks) > settings.claude_max_chunks_per_upload:
                raise AppError(
                    status_code=422,
                    error_code="TOO_MANY_CHUNKS",
                    message=(
                        f"This document is too large ({len(doc_chunks)} chapter chunks). "
                        f"Maximum allowed per upload is {settings.claude_max_chunks_per_upload}."
                    ),
                )
            if provider_name == "AnthropicProvider":
                from app.services.cost_tracker import (
                    calculate_cost_usd,
                    current_usage_context,
                    expected_parse_output_tokens,
                    get_remaining_budgets,
                )

                _ctx_feat, ctx_course, _ctx_user = current_usage_context()
                est_total_cost = 0.0
                est_source = "observed_0.98_course_ref"
                for c in doc_chunks:
                    est_in = max(100, len(c) // 4) + 500
                    est_out, est_source = expected_parse_output_tokens(est_in)
                    est_total_cost += calculate_cost_usd(
                        target_model,
                        input_tokens=est_in,
                        output_tokens=est_out,
                    )

                remaining_daily, remaining_course = get_remaining_budgets(ctx_course)
                if est_total_cost > remaining_daily:
                    over_by = est_total_cost - remaining_daily
                    raise AppError(
                        status_code=429,
                        error_code="DAILY_BUDGET_EXCEEDED",
                        message=(
                            f"Estimated upload cost (${est_total_cost:.2f}) exceeds remaining daily budget "
                            f"(${remaining_daily:.2f}) by ${over_by:.2f} (estimate source: {est_source})."
                        ),
                    )
                if est_total_cost > remaining_course:
                    over_by = est_total_cost - remaining_course
                    raise AppError(
                        status_code=429,
                        error_code="COURSE_BUDGET_EXCEEDED",
                        message=(
                            f"Estimated upload cost (${est_total_cost:.2f}) exceeds remaining course budget "
                            f"(${remaining_course:.2f}) by ${over_by:.2f} (estimate source: {est_source})."
                        ),
                    )
            if len(doc_chunks) > 1:
                warnings.append(f"Document split into {len(doc_chunks)} chapter chunks to respect token limits.")

            combined_topics: list = []
            combined_flashcards: list = []
            usage = {"prompt_tokens": 0, "output_tokens": 0}
            model = target_model
            first_course_title = None
            first_course_type = None

            for idx, chunk_text in enumerate(doc_chunks, start=1):
                user_prompt = USER_PROMPT_TEMPLATE.format(document_text=chunk_text)
                user_prompt += (
                    f"\nConstraints: return at most {settings.claude_max_topics_per_chapter} topics "
                    f"and at most {settings.claude_max_keypoints} concise keyPoints per topic."
                )
                if len(doc_chunks) > 1:
                    user_prompt += f"\nHint: Chapter chunk {idx} of {len(doc_chunks)}."
                if filename:
                    user_prompt += f"\nHint: Document filename is '{filename}'."
                if course_name:
                    user_prompt += f"\nHint: Course name is {course_name}."
                if language_hint and language_hint != "auto":
                    user_prompt += f"\nHint: Expected language is {language_hint}."

                from app.services.cost_tracker import ensure_usage_feature

                with ensure_usage_feature("parse"):
                    chunk_res, chunk_usage, model = await provider.generate_json(
                        system=SYSTEM_INSTRUCTION,
                        user=user_prompt,
                        model=target_model,
                        temperature=settings.llm_temperature_parse,
                        max_output_tokens=settings.llm_max_output_tokens_parse,
                        max_output_tokens_cap=settings.llm_max_output_tokens_parse,
                        schema=CourseAnalysisResult,
                        response_schema=COURSE_ANALYSIS_SCHEMA,
                    )
                usage["prompt_tokens"] += chunk_usage.get("prompt_tokens", 0)
                usage["output_tokens"] += chunk_usage.get("output_tokens", 0)
                combined_topics.extend(getattr(chunk_res, "topics", []) or [])
                combined_flashcards.extend(getattr(chunk_res, "flashcards", []) or [])
                if first_course_title is None:
                    first_course_title = getattr(chunk_res, "courseTitle", None) or getattr(chunk_res, "course_title", None)
                if first_course_type is None:
                    first_course_type = getattr(chunk_res, "suggestedCourseType", None) or getattr(chunk_res, "suggested_course_type", None)

            parsed_result = CourseAnalysisResult(
                courseTitle=first_course_title or course_name or "Course",
                suggestedCourseType=first_course_type or "THEORY",
                topics=combined_topics,
                flashcards=combined_flashcards[:10],
            )
    except AppError:
        raise
    except (ProviderError, LLMInvalidOutput) as exc:
        logger.error("job=parse_syllabus file=%s provider=%s error=%s", filename or "unknown", provider_name, exc)
        if _is_busy_error(exc):
            raise AppError(
                status_code=503,
                error_code="SERVICE_BUSY",
                message="Service busy, try again",
            ) from exc
        raise AppError(
            status_code=502,
            error_code="PARSE_FAILED",
            message=f"Failed to parse syllabus: {exc!s}",
        ) from exc

    duration_ms = int((time.time() - start_t) * 1000)

    # Normalization of Topics
    COMPLEXITY_NORMAL_MINUTES = {"light": 5, "medium": 10, "heavy": 15}
    seen_titles = set()
    normalized_topics: list[TopicItem] = []

    # Handle CourseAnalysisResult topics
    raw_topics = getattr(parsed_result, "topics", [])
    for t in raw_topics:
        category_title = ""
        subtopics_objs = []
        raw_key_points = []
        raw_key_terms = []
        raw_quick_check = None
        raw_complexity = "medium"
        raw_is_core = True

        if isinstance(t, TopicCategory):
            category_title = t.categoryTitle.strip()
            subtopics_objs = t.subtopics
            raw_key_points = t.keyPoints or []
            raw_key_terms = t.keyTerms or []
            raw_quick_check = t.quickCheckQuestion
            raw_complexity = (t.complexity or "medium").lower().strip()
            raw_is_core = bool(t.isCore)
        elif isinstance(t, dict):
            category_title = str(t.get("categoryTitle") or t.get("chapter_title") or t.get("title") or "").strip()
            subtopics_objs = t.get("subtopics") or []
            raw_key_points = t.get("keyPoints") or t.get("key_points") or []
            raw_key_terms = t.get("keyTerms") or t.get("key_terms") or []
            raw_quick_check = t.get("quickCheckQuestion") or t.get("quick_check_question")
            raw_complexity = str(t.get("complexity") or "medium").lower().strip()
            raw_is_core = bool(t.get("isCore", t.get("is_core", True)))
        elif hasattr(t, "chapter_title"):
            category_title = getattr(t, "chapter_title", "").strip()
            subtopics_objs = getattr(t, "subtopics", [])
            raw_key_points = getattr(t, "key_points", []) or []
            raw_key_terms = getattr(t, "key_terms", []) or []
            raw_quick_check = getattr(t, "quick_check_question", None)
            raw_complexity = str(getattr(t, "complexity", "medium") or "medium").lower().strip()
            raw_is_core = bool(getattr(t, "is_core", True))

        if not category_title:
            continue

        category_title = category_title[:255]
        norm_key = category_title.lower()
        if norm_key in seen_titles:
            continue
        seen_titles.add(norm_key)

        if raw_complexity not in COMPLEXITY_NORMAL_MINUTES:
            raw_complexity = "medium"

        # Normalize key points
        max_kp = max(1, settings.claude_max_keypoints)
        key_points: list[str] = []
        for kp in raw_key_points:
            kp_str = str(kp).strip()
            if kp_str:
                key_points.append(kp_str[:300])
        key_points = key_points[:max_kp]

        # Normalize key terms
        key_terms: list[KeyTermItem] = []
        for kt in raw_key_terms:
            if isinstance(kt, KeyTermItem):
                if kt.term.strip():
                    key_terms.append(KeyTermItem(term=kt.term.strip()[:120], definition=kt.definition.strip()[:300]))
            elif isinstance(kt, dict):
                term_s = str(kt.get("term") or "").strip()
                def_s = str(kt.get("definition") or "").strip()
                if term_s:
                    key_terms.append(KeyTermItem(term=term_s[:120], definition=def_s[:300]))
        key_terms = key_terms[:8]

        # Normalize quick check question
        quick_check: QuickCheckQuestion | None = None
        if isinstance(raw_quick_check, QuickCheckQuestion):
            if raw_quick_check.question.strip():
                quick_check = raw_quick_check
        elif isinstance(raw_quick_check, dict) and str(raw_quick_check.get("question") or "").strip():
            opts = [str(o).strip() for o in (raw_quick_check.get("options") or []) if str(o).strip()][:4]
            idx = int(raw_quick_check.get("correctOptionIndex", raw_quick_check.get("correct_option_index", 0)) or 0)
            if opts:
                idx = max(0, min(len(opts) - 1, idx))
            quick_check = QuickCheckQuestion(
                question=str(raw_quick_check.get("question")).strip(),
                options=opts,
                correctOptionIndex=idx,
                explanation=str(raw_quick_check.get("explanation") or "").strip(),
            )

        sub_titles = []
        sub_summaries = []
        sub_objects = []
        for s in subtopics_objs:
            if isinstance(s, dict):
                st_title = str(s.get("title") or "").strip()[:200]
                st_summary = str(s.get("summary") or "").strip()[:1000]
            elif hasattr(s, "title"):
                st_title = str(getattr(s, "title", "")).strip()[:200]
                st_summary = str(getattr(s, "summary", "")).strip()[:1000]
            else:
                st_title = str(s).strip()[:200]
                st_summary = ""

            if st_title:
                sub_titles.append(st_title)
                if st_summary:
                    sub_summaries.append(f"{st_title}: {st_summary}")
                    sub_objects.append({"title": st_title, "summary": st_summary})
                else:
                    sub_summaries.append(st_title)
                    sub_objects.append({"title": st_title, "summary": ""})

        # Populate fallback key points from subtopics if AI returned subtopics only
        if not key_points and sub_titles:
            key_points = [s for s in sub_summaries[:max_kp]]

        sub_titles = sub_titles[:15]
        sub_objects = sub_objects[:15]

        excerpt_parts = []
        if key_points:
            excerpt_parts.append("\n".join(f"• {kp}" for kp in key_points))
        if key_terms:
            excerpt_parts.append("\n".join(f"{kt.term}: {kt.definition}" for kt in key_terms))
        if not excerpt_parts and sub_summaries:
            excerpt_parts.append("\n\n".join(sub_summaries))
        content_excerpt = "\n\n".join(excerpt_parts)[:15000]

        given_imp = 3
        if isinstance(t, dict):
            given_imp = int(t.get("importance") or 3)
        else:
            given_imp = int(getattr(t, "importance", 3) or 3)

        final_importance = max(1, min(5, given_imp))
        # Deterministic time assignment in code: Normal = 5 / 10 / 15 min
        assigned_minutes = COMPLEXITY_NORMAL_MINUTES[raw_complexity]
        computed_hours = round(assigned_minutes / 60.0, 2)

        normalized_topics.append(
            TopicItem(
                order_index=len(normalized_topics) + 1,
                chapter_title=category_title,
                category_title=category_title,
                complexity=raw_complexity,
                is_core=raw_is_core,
                estimated_hours=computed_hours,
                importance=final_importance,
                subtopics=sub_objects if sub_objects else sub_titles,
                key_points=key_points,
                key_terms=key_terms,
                quick_check_question=quick_check,
                content_excerpt=content_excerpt,
            )
        )

    normalized_topics = normalized_topics[: max(1, settings.claude_max_topics_per_chapter)]

    if not normalized_topics:
        raise AppError(status_code=422, error_code="NO_TOPICS_FOUND", message="No valid topics found in syllabus or lecture materials")

    total_hours = 0.0
    for idx, t in enumerate(normalized_topics):
        t.order_index = idx + 1
        total_hours += t.estimated_hours

    # Normalization of Flashcards
    raw_flashcards = getattr(parsed_result, "flashcards", [])
    normalized_flashcards: list[FlashcardItem] = []
    for fc in raw_flashcards:
        if isinstance(fc, FlashcardItem):
            q = fc.question.strip()
            a = fc.answer.strip()
            tag = fc.topicTag.strip()
        elif isinstance(fc, dict):
            q = str(fc.get("question") or fc.get("front") or "").strip()
            a = str(fc.get("answer") or fc.get("back") or "").strip()
            tag = str(fc.get("topicTag") or fc.get("tag") or "").strip()
        else:
            q = str(getattr(fc, "question", "")).strip()
            a = str(getattr(fc, "answer", "")).strip()
            tag = str(getattr(fc, "topicTag", "")).strip()

        if q and a:
            normalized_flashcards.append(FlashcardItem(question=q, answer=a, topicTag=tag or (normalized_topics[0].chapter_title if normalized_topics else "General")))

    # STRICT ENFORCEMENT: Enforce the strict 10 flashcard limit
    normalized_flashcards = normalized_flashcards[:10]

    course_title = getattr(parsed_result, "courseTitle", None) or getattr(parsed_result, "course_title", None) or course_name or "Course"
    suggested_course_type = (
        getattr(parsed_result, "suggestedCourseType", None)
        or getattr(parsed_result, "suggested_course_type", None)
        or "THEORY"
    )

    meta = ResponseMeta(
        model=model,
        prompt_version=PROMPT_VERSION,
        usage=UsageMeta(prompt_tokens=usage.get("prompt_tokens", 0), output_tokens=usage.get("output_tokens", 0)),
        duration_ms=duration_ms,
        request_id=""
    )

    serialized_chunks = [
        DocumentChunk(chunk_index=c.chunk_index, page_number=c.page_number, text=c.text)
        for c in (chunks or [])
    ]

    response = ParseResponseData(
        course_title=course_title,
        courseTitle=course_title,
        suggested_course_type=suggested_course_type,
        suggestedCourseType=suggested_course_type,
        language="en",
        topics=normalized_topics,
        flashcards=normalized_flashcards,
        chunks=serialized_chunks,
        total_estimated_hours=total_hours,
        warnings=warnings,
        extraction_method=extraction_method,
        pages=pages,
        ocr_pages=ocr_pages,
        chars_extracted=len(extracted_text),
        input_sha256=resolved_sha256,
        meta=meta
    )
    if provider_name != "FakeProvider":
        cache.set(cache_key, response)
        save_cached_parsed_file(resolved_sha256, model, PROMPT_VERSION, response.model_dump(mode="json"))
    return response
