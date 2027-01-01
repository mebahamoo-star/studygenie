from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.config import settings
from app.errors import AppError
from app.schemas.study_kit import GenerateStudyKitRequest, TopicInput
from app.services.study_kit_generator import generate_study_kit
from app.services.syllabus_parser import parse_syllabus


def _make_topics(count: int) -> list[TopicInput]:
    return [
        TopicInput(
            ref=f"t{i}",
            chapter_title=f"Topic {i}",
            key_points=["Point A"],
            content_excerpt=f"Content for topic {i}",
        )
        for i in range(1, count + 1)
    ]


@pytest.mark.asyncio
async def test_study_kit_topic_cap_at_limit_passes_and_over_fails_with_zero_llm_calls(monkeypatch):
    monkeypatch.setattr(settings, "claude_max_topics_per_kit", 15)

    # At limit (15) passes with FakeProvider
    req_ok = GenerateStudyKitRequest(
        course_name="Algorithms",
        language="en",
        topics=_make_topics(15),
        flashcards_per_topic=1,
        questions_per_topic=1,
    )
    res = await generate_study_kit(req_ok, seed=42)
    assert len(res.topics) == 15

    # One over limit (16) fails with 422 TOO_MANY_TOPICS and makes ZERO LLM calls
    mock_generate = AsyncMock()
    monkeypatch.setattr(
        "app.services.study_kit_generator.get_provider",
        lambda: SimpleNamespace(generate_json=mock_generate),
    )
    req_over = GenerateStudyKitRequest(
        course_name="Algorithms",
        language="en",
        topics=_make_topics(16),
        flashcards_per_topic=1,
        questions_per_topic=1,
    )
    with pytest.raises(AppError) as exc:
        await generate_study_kit(req_over, seed=42)
    assert exc.value.status_code == 422
    assert exc.value.error_code == "TOO_MANY_TOPICS"
    assert "15" in exc.value.message
    assert mock_generate.call_count == 0


@pytest.mark.asyncio
async def test_parse_syllabus_chunk_cap_at_limit_passes_and_over_fails_with_zero_llm_calls(monkeypatch):
    monkeypatch.setattr(settings, "claude_max_chunks_per_upload", 10)

    # At limit (10 chunks) passes
    monkeypatch.setattr(
        "app.services.syllabus_parser.split_text_by_chapter",
        lambda _text, _max_chunk: [f"Chapter {i}" for i in range(1, 11)],
    )
    res = await parse_syllabus(
        file_bytes=b"dummy",
        course_name="Physics",
        language_hint="en",
        extracted_text="Chapter text",
        pages=10,
        extraction_method="text",
    )
    assert res.course_title is not None

    # One over limit (11 chunks) fails with 422 TOO_MANY_CHUNKS and makes ZERO LLM calls
    mock_generate = AsyncMock()
    AnthropicMock = type("AnthropicProvider", (), {"generate_json": mock_generate, "generate_json_from_pdf": mock_generate})
    monkeypatch.setattr(
        "app.services.syllabus_parser.get_provider",
        lambda: AnthropicMock(),
    )
    monkeypatch.setattr(
        "app.services.syllabus_parser.split_text_by_chapter",
        lambda _text, _max_chunk: [f"Chapter {i}" for i in range(1, 12)],
    )
    with pytest.raises(AppError) as exc:
        await parse_syllabus(
            file_bytes=b"dummy",
            course_name="Physics",
            language_hint="en",
            extracted_text="Chapter text",
            pages=11,
            extraction_method="text",
        )
    assert exc.value.status_code == 422
    assert exc.value.error_code == "TOO_MANY_CHUNKS"
    assert "10" in exc.value.message
    assert mock_generate.call_count == 0


@pytest.mark.asyncio
async def test_parse_syllabus_preflight_expected_cost_limits(monkeypatch):
    from app.schemas.parse import CourseAnalysisResult
    from app.services.cost_tracker import finalize_reservation, reserve_budget, usage_context

    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "claude_model_smart", "claude-sonnet-5-6")
    monkeypatch.setattr(settings, "claude_max_chunks_per_upload", 10)
    monkeypatch.setattr(settings, "max_cost_per_course_usd", 0.50)
    monkeypatch.setattr(settings, "daily_budget_usd", 2.0)

    mock_generate = AsyncMock(
        return_value=(
            CourseAnalysisResult(
                courseTitle="Small Course",
                suggestedCourseType="THEORY",
                topics=[{"categoryTitle": "Intro", "subtopics": [{"title": "Basics", "summary": "S1"}], "complexity": "light"}],
                flashcards=[],
            ),
            {"prompt_tokens": 500, "output_tokens": 300},
            "claude-sonnet-5-6",
        )
    )
    AnthropicMock = type("AnthropicProvider", (), {"generate_json": mock_generate, "generate_json_from_pdf": mock_generate})
    monkeypatch.setattr("app.services.syllabus_parser.get_provider", lambda: AnthropicMock())
    monkeypatch.setattr("app.services.syllabus_parser.get_model_for_task", lambda _task: "claude-sonnet-5-6")
    monkeypatch.setattr("app.services.syllabus_parser.get_cached_parsed_file", lambda *_args, **_kwargs: None)

    # 1. Small upload passes both limits
    monkeypatch.setattr(
        "app.services.syllabus_parser.split_text_by_chapter",
        lambda _text, _max_chunk: ["Small chapter " * 100],
    )
    res = await parse_syllabus(
        file_bytes=b"dummy",
        course_name="Small",
        language_hint="en",
        extracted_text="chapter text",
        pages=2,
        extraction_method="text",
    )
    assert res.course_title == "Small Course"
    assert mock_generate.call_count == 1

    # 2. Upload over course limit ($0.50) but under daily budget ($2.00) -> COURSE_BUDGET_EXCEEDED
    mock_generate.reset_mock()
    monkeypatch.setattr(
        "app.services.syllabus_parser.split_text_by_chapter",
        lambda _text, _max_chunk: ["x" * 120000 for _ in range(3)],  # ~$0.66 > $0.50, < $2.00
    )
    with usage_context(feature="parse", course_id=55, user_id=7):
        with pytest.raises(AppError) as exc_course:
            await parse_syllabus(
                file_bytes=b"dummy",
                course_name="Medium Book",
                language_hint="en",
                extracted_text="chapter text",
                pages=50,
                extraction_method="text",
            )
    assert exc_course.value.status_code == 429
    assert exc_course.value.error_code == "COURSE_BUDGET_EXCEEDED"
    assert "course budget" in exc_course.value.message.lower()
    assert "by $" in exc_course.value.message
    assert mock_generate.call_count == 0

    # 3. Upload over remaining daily budget -> DAILY_BUDGET_EXCEEDED
    mock_generate.reset_mock()
    # Spend $1.90 today on another course so only $0.10 remains daily
    with usage_context(feature="parse", course_id=99, user_id=7):
        rid = reserve_budget(model="claude-sonnet-5-6", est_input_tokens=1000, max_output_tokens=1000)
        finalize_reservation(rid, model="claude-sonnet-5-6", input_tokens=50000, output_tokens=180000)  # $1.90

    monkeypatch.setattr(
        "app.services.syllabus_parser.split_text_by_chapter",
        lambda _text, _max_chunk: ["x" * 120000],  # ~$0.22 > remaining daily $0.10
    )
    with usage_context(feature="parse", course_id=56, user_id=7):
        with pytest.raises(AppError) as exc_daily:
            await parse_syllabus(
                file_bytes=b"dummy",
                course_name="One Chunk",
                language_hint="en",
                extracted_text="chapter text",
                pages=15,
                extraction_method="text",
            )
    assert exc_daily.value.status_code == 429
    assert exc_daily.value.error_code == "DAILY_BUDGET_EXCEEDED"
    assert "daily budget" in exc_daily.value.message.lower()
    assert "by $" in exc_daily.value.message
    assert mock_generate.call_count == 0
