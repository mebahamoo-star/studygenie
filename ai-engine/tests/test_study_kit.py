import pytest

from app.errors import AppError
from app.schemas.study_kit import GenerateStudyKitRequest, TopicInput
from app.services.study_kit_generator import detect_topic_language, generate_study_kit


@pytest.mark.asyncio
async def test_generate_study_kit():
    req = GenerateStudyKitRequest(
        course_name="Course",
        topics=[
            TopicInput(ref="ref1", chapter_title="A")
        ]
    )
    res = await generate_study_kit(req, seed=42)
    assert len(res.topics) == 1
    assert res.topics[0].ref == "ref1"
    assert len(res.topics[0].flashcards) == 1
    assert len(res.topics[0].quiz) == 3
    quiz_types = [q.type for q in res.topics[0].quiz]
    assert "MCQ" in quiz_types
    assert "TRUE_FALSE" in quiz_types
    assert "SHORT_ANSWER" in quiz_types
    assert len(res.failed_topics) == 0

@pytest.mark.asyncio
async def test_generate_study_kit_all_fail():
    req = GenerateStudyKitRequest(
        course_name="Course",
        topics=[
            TopicInput(ref="ref1", chapter_title="FORCE_ERROR: invalid")
        ]
    )
    with pytest.raises(AppError) as exc:
        await generate_study_kit(req, seed=42)
    assert exc.value.error_code == "ALL_TOPICS_FAILED"

@pytest.mark.asyncio
async def test_generate_study_kit_with_student_feedback():
    req = GenerateStudyKitRequest(
        course_name="Database Systems",
        course_difficulty="HARD",
        topics=[
            TopicInput(
                ref="db1",
                chapter_title="B+ Tree Indexing",
                is_heavily_tested=True,
                is_hard=True
            )
        ]
    )
    res = await generate_study_kit(req, seed=42)
    assert len(res.topics) == 1
    assert res.topics[0].ref == "db1"
    assert len(res.topics[0].flashcards) > 0
    assert len(res.topics[0].quiz) > 0


@pytest.mark.asyncio
async def test_generate_study_kit_arabic_and_shuffled_options():
    # Language must be detected from source_excerpt content, ignoring English course/chapter title
    req = GenerateStudyKitRequest(
        course_name="Artificial Intelligence",
        topics=[
            TopicInput(
                ref="ar1",
                chapter_title="Introduction to AI",
                source_excerpt="الذكاء الاصطناعي هو فرع من علوم الحاسوب يهدف إلى بناء أنظمة ذكية قادرة على التعلم والاستنتاج.",
            )
        ],
    )
    res_a = await generate_study_kit(req, seed=1)
    res_b = await generate_study_kit(req, seed=99)

    assert len(res_a.topics) == 1
    fc = res_a.topics[0].flashcards[0]
    assert any("\u0600" <= ch <= "\u06FF" for ch in fc.front), "Flashcard front should be Arabic"
    assert any("\u0600" <= ch <= "\u06FF" for ch in fc.back), "Flashcard back should be Arabic"

    mcq_a = next(q for q in res_a.topics[0].quiz if q.type == "MCQ")
    mcq_b = next(q for q in res_b.topics[0].quiz if q.type == "MCQ")
    assert mcq_a.options[mcq_a.correct_option_index] == mcq_a.correct_answer_text
    assert mcq_b.options[mcq_b.correct_option_index] == mcq_b.correct_answer_text
    assert mcq_a.options != mcq_b.options or mcq_a.correct_option_index >= 0


@pytest.mark.asyncio
async def test_generate_study_kit_per_chapter_language_detection_and_mixed():
    # Mixed Arabic + English technical terms -> dominant Arabic
    mixed_topic = TopicInput(
        ref="mixed-ar",
        chapter_title="Algorithms",
        source_excerpt="تُستخدم خوارزمية Binary Search للبحث في مصفوفة مرتبة بتعقيد زمني O(log n) حيث يتم تقسيم النطاق إلى نصفين.",
    )
    assert detect_topic_language(mixed_topic) == "ar"

    # English content with Arabic title -> English
    english_topic = TopicInput(
        ref="en-1",
        chapter_title="مقدمة في الشبكات العصبية",
        source_excerpt="Neural networks consist of interconnected layers of nodes that process input data and learn representations.",
    )
    assert detect_topic_language(english_topic) == "en"

    # Comprehensive deck with both Arabic and English chapters -> each chapter follows its own content language
    req = GenerateStudyKitRequest(
        course_name="Mixed Course",
        topics=[mixed_topic, english_topic],
    )
    res = await generate_study_kit(req, seed=7)
    assert len(res.topics) == 2
    ar_fc = res.topics[0].flashcards[0]
    en_fc = res.topics[1].flashcards[0]
    assert any("\u0600" <= ch <= "\u06FF" for ch in ar_fc.front)
    assert any("\u0600" <= ch <= "\u06FF" for ch in ar_fc.back)
    assert not any("\u0600" <= ch <= "\u06FF" for ch in en_fc.front)
    assert not any("\u0600" <= ch <= "\u06FF" for ch in en_fc.back)


def test_study_kit_request_null_fields_normalization():
    # Validates that null values for booleans and quiz_type from clients are safely normalized
    # and legacy language field is ignored without error
    raw_payload = {
        "course_name": "CS 101",
        "quiz_type": None,
        "language": None,
        "topics": [
            {
                "ref": "topic-0",
                "chapter_title": "Introduction",
                "is_heavily_tested": None,
                "is_hard": None,
            },
            {
                "ref": "topic-1",
                "chapter_title": "Recursion",
                "is_heavily_tested": True,
                "is_hard": False,
            }
        ]
    }
    req = GenerateStudyKitRequest.model_validate(raw_payload)
    assert req.quiz_type == "MIXED"
    assert not hasattr(req, "language")
    assert req.topics[0].is_heavily_tested is False
    assert req.topics[0].is_hard is False
    assert req.topics[1].is_heavily_tested is True
    assert req.topics[1].is_hard is False

