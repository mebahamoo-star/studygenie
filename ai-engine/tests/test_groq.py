import asyncio
import json
import logging

import httpx
import pytest
import respx
from pydantic import BaseModel

from app.config import settings
from app.errors import AppError
from app.llm.anthropic import AnthropicProvider
from app.llm.base import LLMInvalidOutput, ProviderNotConfigured, ProviderRateLimited
from app.llm.cache import get_cache
from app.llm.factory import get_cheat_sheet_provider, get_model_for_task, get_provider
from app.llm.gemini import GeminiProvider
from app.llm.groq import GroqProvider
from app.schemas.cheat_sheet import CheatSheetTopicInput, GenerateCheatSheetsRequest
from app.services.cheat_sheet_generator import generate_cheat_sheets
from app.services.syllabus_parser import parse_syllabus, split_text_by_chapter


class DummySchema(BaseModel):
    value: str


@pytest.fixture(autouse=True)
def _clear_cache_and_restore():
    get_cache().clear()
    yield
    get_cache().clear()


def test_provider_selection_and_task_routing(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    monkeypatch.setattr(settings, "groq_model_light", "llama-3.1-8b-instant")
    monkeypatch.setattr(settings, "groq_model_generation", "llama-3.3-70b-versatile")
    monkeypatch.setattr(settings, "groq_model_parse", None)
    monkeypatch.setattr(settings, "groq_model_study_kit", None)
    monkeypatch.setattr(settings, "groq_model_cheat_sheet", None)

    assert isinstance(get_provider(), GroqProvider)
    assert get_model_for_task("parse") == "llama-3.1-8b-instant"
    assert get_model_for_task("light") == "llama-3.1-8b-instant"
    assert get_model_for_task("study_kit") == "llama-3.3-70b-versatile"
    assert get_model_for_task("cheat_sheet") == "llama-3.3-70b-versatile"

    cs_provider, cs_model = get_cheat_sheet_provider()
    assert isinstance(cs_provider, GroqProvider)
    assert cs_model == "llama-3.3-70b-versatile"

    # Switching back to Gemini or Anthropic requires only env config
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "gem_test")
    assert isinstance(get_provider(), GeminiProvider)

    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "ant_test")
    assert isinstance(get_provider(), AnthropicProvider)


def test_groq_missing_key(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", None)
    with pytest.raises(ProviderNotConfigured, match="GROQ_API_KEY is not set."):
        get_provider()


@pytest.mark.asyncio
async def test_groq_json_retry_once_on_invalid_json(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    monkeypatch.setattr(settings, "groq_base_url", "https://api.groq.com/openai/v1")
    provider = GroqProvider()

    with respx.mock(assert_all_called=True) as router:
        route = router.post("https://api.groq.com/openai/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(
                    200,
                    json={
                        "choices": [{"message": {"content": "{not valid json"}}],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    },
                ),
                httpx.Response(
                    200,
                    json={
                        "choices": [{"message": {"content": '{"value": "fixed"}'}}],
                        "usage": {"prompt_tokens": 12, "completion_tokens": 6},
                    },
                ),
            ]
        )
        res, usage, model = await provider.generate_json(
            system="sys",
            user="usr",
            model="llama-3.3-70b-versatile",
            temperature=0.2,
            max_output_tokens=200,
            schema=DummySchema,
        )
        assert route.call_count == 2
        sent_payload = json.loads(route.calls[0].request.content)
        assert sent_payload["response_format"] == {"type": "json_object"}
        assert res.value == "fixed"
        assert model == "llama-3.3-70b-versatile"
        assert usage == {"prompt_tokens": 22, "output_tokens": 11}


@pytest.mark.asyncio
async def test_groq_json_stops_after_one_retry(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    provider = GroqProvider()

    with respx.mock(assert_all_called=True) as router:
        route = router.post("https://api.groq.com/openai/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": '{"wrong": 1}'}}],
                    "usage": {"prompt_tokens": 5, "completion_tokens": 3},
                },
            )
        )
        with pytest.raises(LLMInvalidOutput):
            await provider.generate_json(
                system="sys",
                user="usr",
                model="llama-3.3-70b-versatile",
                temperature=0.2,
                max_output_tokens=200,
                schema=DummySchema,
            )
        assert route.call_count == 2


@pytest.mark.asyncio
async def test_groq_429_503_backoff_max_3_attempts_no_model_fallback(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    sleeps: list[float] = []

    async def fake_sleep(delay: float):
        sleeps.append(delay)

    monkeypatch.setattr("app.llm.groq.asyncio.sleep", fake_sleep)
    provider = GroqProvider()

    with respx.mock(assert_all_called=True) as router:
        route = router.post("https://api.groq.com/openai/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(429, headers={"Retry-After": "2"}),
                httpx.Response(503),
                httpx.Response(429, headers={"Retry-After": "1"}),
            ]
        )
        with pytest.raises(ProviderRateLimited):
            await provider.generate_json(
                system="sys",
                user="usr",
                model="llama-3.3-70b-versatile",
                temperature=0.2,
                max_output_tokens=200,
                schema=DummySchema,
            )
        assert route.call_count == 3
        assert len(sleeps) == 2
        assert sleeps[0] >= 2.0
        # Verify no fallback to another model occurred on the same key
        for call in route.calls:
            assert json.loads(call.request.content)["model"] == "llama-3.3-70b-versatile"


@pytest.mark.asyncio
async def test_groq_concurrency_limited_to_one(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    provider = GroqProvider()

    active = 0
    max_active = 0

    async def handler(request: httpx.Request) -> httpx.Response:
        nonlocal active, max_active
        active += 1
        max_active = max(max_active, active)
        await asyncio.sleep(0.03)
        active -= 1
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"value": "ok"}'}}],
                "usage": {"prompt_tokens": 5, "completion_tokens": 2},
            },
        )

    with respx.mock(assert_all_called=True) as router:
        router.post("https://api.groq.com/openai/v1/chat/completions").mock(side_effect=handler)
        await asyncio.gather(
            provider.generate_json("sys", "u1", "llama-3.1-8b-instant", 0.1, 100, DummySchema),
            provider.generate_json("sys", "u2", "llama-3.1-8b-instant", 0.1, 100, DummySchema),
            provider.generate_json("sys", "u3", "llama-3.1-8b-instant", 0.1, 100, DummySchema),
        )
        assert max_active == 1


def test_split_text_by_chapter_respects_boundaries_and_limit():
    doc = (
        "Chapter 1: Kinematics\n" + ("Velocity and acceleration. " * 25) + "\n\n"
        "Chapter 2: Dynamics\n" + ("Force and Newton laws. " * 25) + "\n\n"
        "Chapter 3: Thermodynamics\n" + ("Entropy and heat transfer. " * 25)
    )
    chunks = split_text_by_chapter(doc, max_chars=900)
    assert len(chunks) >= 2
    assert all(len(c) <= 900 for c in chunks)
    assert "Chapter 1: Kinematics" in chunks[0]


@pytest.mark.asyncio
async def test_parse_syllabus_groq_splits_chapters_and_caches(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    monkeypatch.setattr(settings, "groq_max_chars_per_chunk", 300)

    long_pdf_text = (
        "Chapter 1: Intro\n" + ("Basic concepts and definitions. " * 8) + "\n\n"
        "Chapter 2: Advanced\n" + ("Complex systems and proofs. " * 8)
    )

    chunk_payload_1 = {
        "courseTitle": "CS101",
        "suggestedCourseType": "THEORY",
        "topics": [{"categoryTitle": "Intro", "subtopics": [{"title": "Basics", "summary": "S1"}], "complexity": "light"}],
        "flashcards": [{"question": "Q1", "answer": "A1", "topicTag": "Intro"}],
    }
    chunk_payload_2 = {
        "courseTitle": "CS101",
        "suggestedCourseType": "THEORY",
        "topics": [{"categoryTitle": "Advanced", "subtopics": [{"title": "Proofs", "summary": "S2"}], "complexity": "medium"}],
        "flashcards": [{"question": "Q2", "answer": "A2", "topicTag": "Advanced"}],
    }

    with respx.mock(assert_all_called=True) as router:
        route = router.post("https://api.groq.com/openai/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(chunk_payload_1)}}], "usage": {"prompt_tokens": 10, "completion_tokens": 10}}),
                httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(chunk_payload_2)}}], "usage": {"prompt_tokens": 10, "completion_tokens": 10}}),
            ]
        )
        res1 = await parse_syllabus(
            file_bytes=b"%PDF-1.4 dummy",
            course_name="CS101",
            language_hint="en",
            extracted_text=long_pdf_text,
            pages=10,
            extraction_method="pdf",
            filename="notes.pdf",
        )
        assert route.call_count == 2
        assert len(res1.topics) == 2
        assert any("chapter chunks" in w for w in res1.warnings)
        # Second call with identical content hits content-hash cache (0 additional HTTP calls)
        res2 = await parse_syllabus(
            file_bytes=b"%PDF-1.4 dummy",
            course_name="CS101",
            language_hint="en",
            extracted_text=long_pdf_text,
            pages=10,
            extraction_method="pdf",
            filename="notes.pdf",
        )
        assert route.call_count == 2
        assert len(res2.topics) == 2


@pytest.mark.asyncio
async def test_failed_job_logs_one_line_and_returns_service_busy(monkeypatch, caplog):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")

    async def fast_sleep(_delay: float):
        return None

    monkeypatch.setattr("app.llm.groq.asyncio.sleep", fast_sleep)

    req = GenerateCheatSheetsRequest(
        course_name="Physics 101",
        course_type="PROBLEM_SOLVING",
        chapter_title="Chapter 1",
        table_types=["FORMULAS"],
        topics=[CheatSheetTopicInput(id="1", title="Force", content_excerpt="F = ma")],
    )

    with caplog.at_level(logging.ERROR):
        with respx.mock(assert_all_called=True) as router:
            router.post("https://api.groq.com/openai/v1/chat/completions").mock(
                return_value=httpx.Response(429)
            )
            with pytest.raises(AppError) as exc_info:
                await generate_cheat_sheets(req)

    assert exc_info.value.status_code == 503
    assert exc_info.value.error_code == "SERVICE_BUSY"
    assert exc_info.value.message == "Service busy, try again"
    error_records = [r for r in caplog.records if r.levelno >= logging.ERROR and "job=cheat_sheet" in r.message]
    assert len(error_records) == 1
    assert "\n" not in error_records[0].message
