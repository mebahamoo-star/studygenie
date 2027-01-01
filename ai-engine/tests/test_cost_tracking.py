import asyncio
import os
import tempfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

from anthropic import APITimeoutError
import fitz
import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.config import settings
from app.errors import AppError
from app.llm.anthropic import AnthropicProvider
from app.llm.base import ProviderTimeout
from app.main import app
from app.services.cost_tracker import (
    calculate_cost_usd,
    check_and_record_user_upload,
    estimate_and_check_pdf_preflight,
    finalize_reservation,
    get_cached_ocr_pages,
    get_cached_parsed_file,
    get_usage_report,
    reserve_budget,
    reset_tracker_cache_for_tests,
    save_cached_ocr_page,
    save_cached_parsed_file,
    usage_context,
)
from app.services.pdf_extractor import extract_document_from_path_async


class DummyOut(BaseModel):
    ok: bool


@pytest.fixture(autouse=True)
def _isolated_usage_db(tmp_path, monkeypatch):
    db_file = str(tmp_path / "usage_test.db")
    monkeypatch.setattr(settings, "usage_db_path", db_file)
    monkeypatch.setattr(settings, "budget_timezone", "Asia/Amman")
    monkeypatch.setattr(settings, "max_cost_per_course_usd", 0.50)
    monkeypatch.setattr(settings, "daily_budget_usd", 2.0)
    monkeypatch.setattr(settings, "monthly_budget_usd", 15.0)
    monkeypatch.setattr(settings, "max_ocr_pages", 150)
    monkeypatch.setattr(settings, "max_uploads_per_user_per_day", 3)
    reset_tracker_cache_for_tests()
    yield
    reset_tracker_cache_for_tests()


def test_pricing_tiers_cache_tokens_and_unpriced_model_blocked():
    # Haiku 5.5 <= 100K prompt tokens: $0.10 in, $0.50 out, $0.125 cache write, $0.01 cache read
    c_short = calculate_cost_usd(
        "claude-haiku-5-5",
        input_tokens=50_000,
        output_tokens=10_000,
        cache_creation_tokens=20_000,
        cache_read_tokens=10_000,
    )
    expected_short = (50_000 * 0.10 + 10_000 * 0.50 + 20_000 * 0.125 + 10_000 * 0.01) / 1_000_000.0
    assert c_short == pytest.approx(expected_short, rel=1e-6)

    # Haiku 5.5 > 100K prompt tokens: $0.50 in, $2.50 out
    c_long = calculate_cost_usd("claude-haiku-5-5", input_tokens=120_000, output_tokens=10_000)
    expected_long = (120_000 * 0.50 + 10_000 * 2.50) / 1_000_000.0
    assert c_long == pytest.approx(expected_long, rel=1e-6)

    # Sonnet 5.6: $2.00 in, $10.00 out, $2.50 write, $0.10 read
    c_sonnet = calculate_cost_usd(
        "claude-sonnet-5-6",
        input_tokens=10_000,
        output_tokens=2_000,
        cache_creation_tokens=4_000,
        cache_read_tokens=10_000,
    )
    expected_sonnet = (10_000 * 2.00 + 2_000 * 10.00 + 4_000 * 2.50 + 10_000 * 0.10) / 1_000_000.0
    assert c_sonnet == pytest.approx(expected_sonnet, rel=1e-6)

    # Unpriced model is blocked
    with pytest.raises(AppError) as exc:
        calculate_cost_usd("unconfigured-model-xyz", input_tokens=100, output_tokens=100)
    assert exc.value.error_code == "MODEL_NOT_PRICED"


@pytest.mark.asyncio
async def test_atomic_reservation_parallel_calls_and_timeout_keeps_reserved(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "daily_budget_usd", 0.05)  # Fits 1 Sonnet worst-case (~$0.04) but NOT 2 parallel
    monkeypatch.setattr(settings, "llm_max_retries", 0)

    provider = AnthropicProvider()
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")

    async def slow_timeout(**kwargs):
        await asyncio.sleep(0.02)
        raise APITimeoutError(request=req)

    provider.client.messages.create = AsyncMock(side_effect=slow_timeout)

    with usage_context(feature="study_kit", course_id=10, user_id=7):
        r1, r2 = await asyncio.gather(
            provider.generate_json("sys", "usr", "claude-sonnet-5-6", 0.1, 4000, DummyOut),
            provider.generate_json("sys", "usr", "claude-sonnet-5-6", 0.1, 4000, DummyOut),
            return_exceptions=True,
        )

    errors = [r for r in (r1, r2) if isinstance(r, Exception)]
    assert any(isinstance(e, ProviderTimeout) for e in errors)
    assert any(isinstance(e, AppError) and e.error_code == "DAILY_BUDGET_EXCEEDED" for e in errors)

    # Persistence across simulated restart: timed-out reservation kept its worst-case cost
    reset_tracker_cache_for_tests()
    report = get_usage_report()
    assert report["budgets"]["daily_spent_usd"] > 0.03
    assert report["by_course"][0]["course_id"] == 10
    assert report["by_feature"][0]["feature"] == "study_kit"


def test_course_daily_monthly_and_upload_limits(monkeypatch):
    monkeypatch.setattr(settings, "max_cost_per_course_usd", 0.02)
    res_id = reserve_budget(
        feature="cheat_sheet",
        model="claude-sonnet-5-6",
        est_input_tokens=1000,
        max_output_tokens=1000,
        course_id=99,
        user_id=5,
    )
    finalize_reservation(res_id, model="claude-sonnet-5-6", input_tokens=1000, output_tokens=1500)
    # 1000*2 + 1500*10 = $0.017 spent on course 99; another $0.01 worst-case exceeds $0.02
    with pytest.raises(AppError) as exc:
        reserve_budget(
            feature="cheat_sheet",
            model="claude-sonnet-5-6",
            est_input_tokens=1000,
            max_output_tokens=1000,
            course_id=99,
            user_id=5,
        )
    assert exc.value.error_code == "COURSE_BUDGET_EXCEEDED"

    # Daily upload limit (3/day)
    for i in range(3):
        check_and_record_user_upload(user_id=5, file_sha256=f"hash-{i}")
    with pytest.raises(AppError) as up_exc:
        check_and_record_user_upload(user_id=5, file_sha256="hash-3")
    assert up_exc.value.error_code == "DAILY_UPLOAD_LIMIT_EXCEEDED"


def test_pdf_preflight_rejects_excess_ocr_pages_and_budget(monkeypatch):
    monkeypatch.setattr(settings, "max_ocr_pages", 5)
    with pytest.raises(AppError) as exc:
        estimate_and_check_pdf_preflight(
            scanned_pages=6,
            text_chars=0,
            parse_model="claude-sonnet-5-6",
            ocr_model="claude-haiku-5-5",
            course_id=1,
        )
    assert exc.value.error_code == "OCR_PAGE_LIMIT_EXCEEDED"

    monkeypatch.setattr(settings, "max_ocr_pages", 150)
    monkeypatch.setattr(settings, "max_cost_per_course_usd", 0.01)
    with pytest.raises(AppError) as cost_exc:
        estimate_and_check_pdf_preflight(
            scanned_pages=20,
            text_chars=0,
            parse_model="claude-sonnet-5-6",
            ocr_model="claude-haiku-5-5",
            course_id=1,
        )
    assert cost_exc.value.error_code == "COURSE_BUDGET_EXCEEDED"


@pytest.mark.asyncio
async def test_ocr_page_cache_resumes_stopped_job_without_repaying(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "ocr_batch_size", 1)

    provider = AnthropicProvider()
    calls = 0

    async def fake_create(**kwargs):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise AppError(429, "DAILY_BUDGET_EXCEEDED", "Budget reached mid-job")
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=f"OCR text for call {calls}")],
            usage=SimpleNamespace(input_tokens=100, output_tokens=50, cache_creation_input_tokens=0, cache_read_input_tokens=0),
        )

    provider.client.messages.create = AsyncMock(side_effect=fake_create)
    monkeypatch.setattr("app.llm.factory.get_ocr_provider", lambda: (provider, "claude-haiku-5-5"))

    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    fd, temp_path = tempfile.mkstemp(prefix="sg_resume_", suffix=".pdf")
    os.close(fd)
    try:
        doc.save(temp_path)
        doc.close()

        # First run stops mid-job on page 2
        with pytest.raises(AppError) as exc:
            await extract_document_from_path_async(
                temp_path,
                filename="scan.pdf",
                enable_ocr=True,
                file_sha256="sha-resume-test",
                course_id=12,
            )
        assert exc.value.error_code == "DAILY_BUDGET_EXCEEDED"
        assert get_cached_ocr_pages("sha-resume-test", "claude-haiku-5-5", "ocr-v1") == {1: "OCR text for call 1"}

        # Second run resumes: page 1 comes from cache, only page 2 calls the API!
        calls_before_resume = calls
        provider.client.messages.create = AsyncMock(
            return_value=SimpleNamespace(
                stop_reason="end_turn",
                content=[SimpleNamespace(type="text", text="OCR text for page 2")],
                usage=SimpleNamespace(input_tokens=100, output_tokens=50, cache_creation_input_tokens=0, cache_read_input_tokens=0),
            )
        )
        extracted = await extract_document_from_path_async(
            temp_path,
            filename="scan.pdf",
            enable_ocr=True,
            file_sha256="sha-resume-test",
            course_id=12,
        )
        assert calls_before_resume == 2
        assert provider.client.messages.create.call_count == 1
        assert extracted.ocr_pages == 2
        assert "OCR text for call 1" in extracted.text
        assert "OCR text for page 2" in extracted.text
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


def test_parsed_file_cache_keyed_by_hash_model_prompt_and_usage_report(monkeypatch):
    monkeypatch.setattr(settings, "ai_internal_token", "test_internal_token_123456")
    save_cached_parsed_file("abc123", "claude-sonnet-5-6", "parse-v3", {"course_title": "Math", "topics": []})
    assert get_cached_parsed_file("abc123", "claude-sonnet-5-6", "parse-v3") is not None
    assert get_cached_parsed_file("abc123", "claude-haiku-5-5", "parse-v3") is None
    assert get_cached_parsed_file("abc123", "claude-sonnet-5-6", "parse-v4") is None

    r1 = reserve_budget(feature="parse_syllabus", model="claude-sonnet-5-6", est_input_tokens=1000, max_output_tokens=1000, course_id=42, user_id=9)
    finalize_reservation(r1, model="claude-sonnet-5-6", input_tokens=1000, output_tokens=500)

    client = TestClient(app)
    resp = client.get("/v1/usage-report", headers={"X-Internal-Token": settings.ai_internal_token})
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["timezone"] == "Asia/Amman"
    assert len(data["by_course"]) == 1
    assert data["by_course"][0]["course_id"] == 42
    assert data["by_feature"][0]["feature"] == "parse_syllabus"
    assert len(data["by_day"]) == 1
