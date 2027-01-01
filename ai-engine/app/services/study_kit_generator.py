import asyncio
import logging
import random
import re
import time

from app.config import settings
from app.errors import AppError
from app.llm.base import ProviderRateLimited, ProviderTimeout
from app.llm.cache import get_cache, make_cache_key
from app.llm.factory import get_model_for_task, get_provider
from app.prompts.study_kit import PROMPT_VERSION, SYSTEM_PROMPT, USER_PROMPT_TEMPLATE
from app.services.cost_tracker import LIMIT_ERROR_CODES, ensure_usage_feature, usage_context

logger = logging.getLogger(__name__)
from app.schemas.common import ResponseMeta, UsageMeta
from app.schemas.study_kit import (
    FailedTopic,
    Flashcard,
    GenerateStudyKitRequest,
    QuizQuestion,
    StudyKitResponseData,
    StudyKitResult,
    TopicInput,
    TopicKit,
)


def _validate_and_normalize_kit(topic: TopicInput, result: StudyKitResult, rand: random.Random, max_flashcards: int = 10, max_quiz: int = 5, quiz_type: str = "MIXED") -> TopicKit:
    valid_flashcards = []
    seen_fronts = set()
    for fc in result.flashcards:
        front = fc.front.strip()
        back = fc.back.strip()
        if not front or not back:
            continue
        if len(front) > 600 or len(back) > 2000:
            continue
        if front.lower() in seen_fronts:
            continue
        seen_fronts.add(front.lower())
        valid_flashcards.append(Flashcard(front=front, back=back))

    valid_quiz = []
    seen_questions = set()
    for q in result.quiz:
        q_text = q.question.strip()
        if not q_text or q_text.lower() in seen_questions:
            continue
            
        q_type = (q.type or "MCQ").strip().upper()
        if q_type in ("MCQ", "MULTIPLE_CHOICE"):
            if not (2 <= len(q.options) <= 5):
                continue
            opts = [o.strip() for o in q.options if o.strip()]
            if len(set(opts)) != len(opts) or len(opts) != len(q.options):
                continue
            if not (0 <= q.correct_option_index < len(opts)):
                continue
            correct_opt = opts[q.correct_option_index]
            rand.shuffle(opts)
            new_correct_idx = opts.index(correct_opt)
            valid_quiz.append(QuizQuestion(
                type="MCQ",
                question=q_text,
                options=opts,
                correct_option_index=new_correct_idx,
                correct_answer_text=correct_opt,
                explanation=q.explanation
            ))
        elif q_type in ("TRUE_FALSE", "TF", "BOOL", "BOOLEAN"):
            opts = ["True", "False"]
            correct_idx = q.correct_option_index
            ans_text = (q.correct_answer_text or "").strip().lower()
            if ans_text in ("true", "t", "1", "صحيح", "نعم", "صح"):
                correct_idx = 0
            elif ans_text in ("false", "f", "0", "خطأ", "خطا", "لا"):
                correct_idx = 1
            elif correct_idx not in (0, 1):
                correct_idx = 0
            valid_quiz.append(QuizQuestion(
                type="TRUE_FALSE",
                question=q_text,
                options=opts,
                correct_option_index=correct_idx,
                correct_answer_text=opts[correct_idx],
                explanation=q.explanation
            ))
        elif q_type in ("SHORT_ANSWER", "SHORT", "SA", "TEXT"):
            ans_text = (q.correct_answer_text or (q.options[0] if q.options else "")).strip()
            if not ans_text:
                continue
            valid_quiz.append(QuizQuestion(
                type="SHORT_ANSWER",
                question=q_text,
                options=[ans_text],
                correct_option_index=0,
                correct_answer_text=ans_text,
                explanation=q.explanation
            ))
        else:
            continue
            
        if len(q.explanation) > 1200:
            continue
            
        seen_questions.add(q_text.lower())

    req_quiz_type = (quiz_type or "MIXED").strip().upper()
    if req_quiz_type in ("MCQ", "TRUE_FALSE", "SHORT_ANSWER"):
        valid_quiz = [q for q in valid_quiz if q.type == req_quiz_type]

    if max_flashcards > 0:
        valid_flashcards = valid_flashcards[:max_flashcards]
    if max_quiz > 0:
        valid_quiz = valid_quiz[:max_quiz]

    if not valid_flashcards and not valid_quiz:
        raise ValueError("No valid items found after normalization")
        
    raw_title = (getattr(result, "quiz_title", None) or "").strip()
    quiz_title = " ".join(raw_title.split()[:6]).rstrip(".,;:!?") if raw_title else None

    return TopicKit(ref=topic.ref, quiz_title=quiz_title, flashcards=valid_flashcards, quiz=valid_quiz)


_ARABIC_WORD_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+")
_LATIN_WORD_RE = re.compile(r"[A-Za-z]+")


def detect_topic_language(topic: TopicInput) -> str:
    """Detect the dominant language ('ar' or 'en') from the chapter's actual content,
    ignoring chapter_title and course_name.
    """
    content = (topic.source_excerpt or "").strip()
    if not content and topic.subtopics:
        content = " ".join(s.strip() for s in topic.subtopics if s and s.strip())

    if not content:
        return "en"

    arabic_words = len(_ARABIC_WORD_RE.findall(content))
    latin_words = len(_LATIN_WORD_RE.findall(content))

    if arabic_words > 0 and arabic_words >= latin_words:
        return "ar"
    return "en"


async def _generate_topic_kit(req: GenerateStudyKitRequest, topic: TopicInput, rand: random.Random) -> tuple[TopicKit, FailedTopic, dict[str, int], str]:
    provider = get_provider()
    provider_name = provider.__class__.__name__
    target_model = get_model_for_task("study_kit")

    cache = get_cache()
    cache_key = make_cache_key(
        "study_kit",
        provider_name,
        target_model,
        {
            "course_name": req.course_name,
            "chapter_title": topic.chapter_title,
            "subtopics": topic.subtopics,
            "source_excerpt": topic.source_excerpt or "",
            "flashcards_per_topic": req.flashcards_per_topic,
            "questions_per_topic": req.questions_per_topic,
            "quiz_type": getattr(req, "quiz_type", "MIXED") or "MIXED",
            "difficulty": getattr(req, "difficulty", "MEDIUM") or "MEDIUM",
        },
    )
    if provider_name != "FakeProvider":
        cached = cache.get(cache_key)
        if isinstance(cached, TopicKit):
            return cached.model_copy(update={"ref": topic.ref}, deep=True), None, {"prompt_tokens": 0, "output_tokens": 0}, target_model
    
    quiz_type = getattr(req, "quiz_type", "MIXED") or "MIXED"
    difficulty = (getattr(req, "difficulty", "MEDIUM") or "MEDIUM").strip().upper()
    if difficulty not in {"EASY", "MEDIUM", "HARD"}:
        difficulty = "MEDIUM"
    feedback_parts = []
    if getattr(topic, "is_heavily_tested", False):
        feedback_parts.append("HEAVILY TESTED on past exams (prioritize high-yield exam problem types, formulas, and mechanics)")
    if getattr(topic, "is_hard", False):
        feedback_parts.append("RATED HARD by students (provide extra clear explanations breaking down complex mechanisms)")
    if getattr(req, "course_difficulty", None):
        feedback_parts.append(f"Course Difficulty: {req.course_difficulty}")
    feedback_context = "; ".join(feedback_parts) if feedback_parts else "Standard syllabus distribution"

    detected_lang = detect_topic_language(topic)
    user_prompt = USER_PROMPT_TEMPLATE.format(
        course_name=req.course_name,
        chapter_title=topic.chapter_title,
        detected_language=detected_lang,
        subtopics=", ".join(topic.subtopics) if topic.subtopics else "None",
        source_excerpt=topic.source_excerpt or "None",
        flashcards_per_topic=req.flashcards_per_topic,
        questions_per_topic=req.questions_per_topic,
        quiz_type=quiz_type,
        difficulty=difficulty,
        feedback_context=feedback_context,
    )

    try:
        with ensure_usage_feature("study_kit"):
            parsed_result, usage, model = await provider.generate_json(
                system=SYSTEM_PROMPT,
                user=user_prompt,
                model=target_model,
                temperature=settings.llm_temperature_study_kit,
                max_output_tokens=settings.llm_max_output_tokens_study_kit,
                max_output_tokens_cap=settings.llm_max_output_tokens_study_kit,
                schema=StudyKitResult
            )
        
        topic_kit = _validate_and_normalize_kit(topic, parsed_result, rand, max_flashcards=req.flashcards_per_topic, max_quiz=req.questions_per_topic, quiz_type=quiz_type)
        if provider_name != "FakeProvider":
            cache.set(cache_key, topic_kit)
        return topic_kit, None, usage, model
    except AppError as e:
        if e.error_code in LIMIT_ERROR_CODES:
            raise
        logger.error("job=study_kit topic=%s provider=%s error=%s", topic.ref, provider_name, e)
        return None, FailedTopic(ref=topic.ref, error_code=e.error_code), {"prompt_tokens": 0, "output_tokens": 0}, target_model
    except Exception as e:
        logger.error("job=study_kit topic=%s provider=%s error=%s", topic.ref, provider_name, e)
        is_busy = isinstance(e, (ProviderRateLimited, ProviderTimeout)) or "503" in str(e)
        err_code = "SERVICE_BUSY" if is_busy else getattr(e, "error_code", "TOPIC_GENERATION_FAILED")
        return None, FailedTopic(ref=topic.ref, error_code=err_code), {"prompt_tokens": 0, "output_tokens": 0}, target_model

async def generate_study_kit(req: GenerateStudyKitRequest, seed: int = None) -> StudyKitResponseData:
    if len(req.topics) > settings.claude_max_topics_per_kit:
        raise AppError(
            status_code=422,
            error_code="TOO_MANY_TOPICS",
            message=(
                f"Too many topics selected ({len(req.topics)}). "
                f"Maximum allowed per study kit request is {settings.claude_max_topics_per_kit}."
            ),
        )
    start_t = time.time()
    
    rand = random.Random(seed if seed is not None else time.time())
    
    tasks = [
        _generate_topic_kit(req, topic, random.Random(rand.random()))
        for topic in req.topics
    ]
    
    results = await asyncio.gather(*tasks)
    
    topics = []
    failed_topics = []
    total_usage = {"prompt_tokens": 0, "output_tokens": 0}
    last_model = get_model_for_task("study_kit")
    
    remaining_quiz_budget = min(30, req.total_questions or 30)
    for t_kit, f_kit, usage, model in results:
        total_usage["prompt_tokens"] += usage["prompt_tokens"]
        total_usage["output_tokens"] += usage["output_tokens"]
        last_model = model
        
        if t_kit:
            if len(t_kit.quiz) > remaining_quiz_budget:
                t_kit = t_kit.model_copy(update={"quiz": t_kit.quiz[:remaining_quiz_budget]})
            remaining_quiz_budget = max(0, remaining_quiz_budget - len(t_kit.quiz))
            topics.append(t_kit)
        if f_kit:
            failed_topics.append(f_kit)
            
    if not topics:
        if any(f.error_code == "SERVICE_BUSY" for f in failed_topics):
            raise AppError(status_code=503, error_code="SERVICE_BUSY", message="Service busy, try again")
        raise AppError(status_code=502, error_code="ALL_TOPICS_FAILED", message="Failed to generate any valid study items")

    duration_ms = int((time.time() - start_t) * 1000)
    
    meta = ResponseMeta(
        model=last_model,
        prompt_version=PROMPT_VERSION,
        usage=UsageMeta(**total_usage),
        duration_ms=duration_ms,
        request_id=""
    )
    
    quiz_title = next((t.quiz_title for t in topics if getattr(t, "quiz_title", None)), None)

    return StudyKitResponseData(topics=topics, failed_topics=failed_topics, meta=meta, quiz_title=quiz_title)
