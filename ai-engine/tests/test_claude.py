import os
import tempfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

from anthropic import APIStatusError, APITimeoutError, AuthenticationError, RateLimitError
import fitz
import httpx
import pytest
from pydantic import BaseModel

from app.config import settings
from app.errors import AppError
from app.llm.anthropic import AnthropicProvider
from app.llm.base import LLMInvalidOutput, ProviderAuthError, ProviderRateLimited, ProviderTimeout
from app.llm.factory import get_model_for_task, get_ocr_provider, get_provider
from app.llm.gemini import GeminiProvider
from app.schemas.cheat_sheet import CheatSheetTopicInput, GenerateCheatSheetsRequest
from app.services.cheat_sheet_generator import generate_cheat_sheets
from app.services.pdf_extractor import extract_document_from_path_async


class SampleSchema(BaseModel):
    title: str
    count: int


def _fake_message(blocks, *, stop_reason="end_turn", input_tokens=20, output_tokens=15):
    return SimpleNamespace(
        content=blocks,
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens),
    )


def test_claude_routing_and_gemini_switch(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "claude_model_fast", "claude-haiku-5-5")
    monkeypatch.setattr(settings, "claude_model_smart", "claude-sonnet-5-6")
    monkeypatch.setattr(settings, "claude_model_ocr", None)

    assert isinstance(get_provider(), AnthropicProvider)
    assert get_model_for_task("parse") == "claude-sonnet-5-6"
    assert get_model_for_task("study_kit") == "claude-haiku-5-5"
    assert get_model_for_task("cheat_sheet") == "claude-haiku-5-5"
    assert get_model_for_task("ocr") == "claude-haiku-5-5"

    ocr_prov, ocr_model = get_ocr_provider()
    assert isinstance(ocr_prov, AnthropicProvider)
    assert ocr_model == "claude-haiku-5-5"

    # Switching back to Gemini via env requires no code changes
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "gem-test")
    assert isinstance(get_provider(), GeminiProvider)


@pytest.mark.asyncio
async def test_claude_reads_text_blocks_not_content_zero(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    provider = AnthropicProvider()
    provider.client.messages.create = AsyncMock(
        return_value=_fake_message(
            [
                SimpleNamespace(type="thinking", thinking="internal reasoning"),
                SimpleNamespace(type="text", text='{"title": "Linear Algebra", "count": 4}'),
            ]
        )
    )

    res, usage, model = await provider.generate_json(
        system="sys",
        user="usr",
        model="claude-sonnet-5-6",
        temperature=0.1,
        max_output_tokens=16000,
        schema=SampleSchema,
    )
    assert res.title == "Linear Algebra"
    assert res.count == 4
    assert usage == {"prompt_tokens": 20, "output_tokens": 15}
    assert model == "claude-sonnet-5-6"


@pytest.mark.asyncio
async def test_claude_detects_stop_reason_max_tokens_truncation(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    provider = AnthropicProvider()
    provider.client.messages.create = AsyncMock(
        return_value=_fake_message(
            [SimpleNamespace(type="text", text='{"title": "Truncated')],
            stop_reason="max_tokens",
        )
    )

    with pytest.raises(LLMInvalidOutput, match="stop_reason=max_tokens"):
        await provider.generate_json(
            system="sys",
            user="usr",
            model="claude-sonnet-5-6",
            temperature=0.1,
            max_output_tokens=16000,
            schema=SampleSchema,
        )


@pytest.mark.asyncio
async def test_claude_inline_pdf_document_block_and_schema_repair(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    provider = AnthropicProvider()
    create_mock = AsyncMock(
        side_effect=[
            _fake_message([SimpleNamespace(type="text", text='{"title": "Missing count"}')]),
            _fake_message([SimpleNamespace(type="text", text='{"title": "Fixed", "count": 2}')]),
        ]
    )
    provider.client.messages.create = create_mock

    res, usage, _ = await provider.generate_json_from_pdf(
        system="sys",
        user="parse syllabus",
        pdf_bytes=b"%PDF-1.4 sample",
        model="claude-sonnet-5-6",
        temperature=0.1,
        max_output_tokens=16000,
        schema=SampleSchema,
    )
    assert res.title == "Fixed"
    assert res.count == 2
    assert create_mock.call_count == 2
    first_content = create_mock.call_args_list[0].kwargs["messages"][0]["content"]
    assert first_content[0]["type"] == "document"
    assert first_content[0]["source"]["media_type"] == "application/pdf"
    assert usage == {"prompt_tokens": 40, "output_tokens": 30}


@pytest.mark.asyncio
async def test_claude_ocr_image_bytes_uses_fast_model_and_configured_provider(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "claude_model_fast", "claude-haiku-5-5")
    monkeypatch.setattr(settings, "claude_model_ocr", None)

    provider = AnthropicProvider()
    ocr_mock = AsyncMock(
        return_value=_fake_message(
            [SimpleNamespace(type="text", text="المصفوفات و Linear Transformations")]
        )
    )
    provider.client.messages.create = ocr_mock

    doc = fitz.open()
    doc.new_page()  # scanned/empty page -> triggers OCR via get_ocr_provider() -> AnthropicProvider
    fd, temp_path = tempfile.mkstemp(prefix="sg_claude_ocr_", suffix=".pdf")
    os.close(fd)
    try:
        doc.save(temp_path)
        doc.close()

        monkeypatch.setattr("app.llm.factory.get_ocr_provider", lambda: (provider, settings.claude_model_fast))
        extracted = await extract_document_from_path_async(temp_path, filename="arabic_scan.pdf", enable_ocr=True)
        assert extracted.ocr_pages == 1
        assert "المصفوفات" in extracted.text
        assert "Linear Transformations" in extracted.text
        assert ocr_mock.call_args.kwargs["model"] == "claude-haiku-5-5"
        msg_blocks = ocr_mock.call_args.kwargs["messages"][0]["content"]
        assert msg_blocks[0]["type"] == "image"
        assert msg_blocks[0]["source"]["media_type"] == "image/jpeg"
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


@pytest.mark.asyncio
async def test_claude_retries_rate_limits_and_timeouts_and_does_not_fallback_to_gemini(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test")
    monkeypatch.setattr(settings, "gemini_api_key", "gem-test")
    monkeypatch.setattr(settings, "llm_max_retries", 2)

    async def fast_sleep(_delay: float):
        return None

    monkeypatch.setattr("app.llm.anthropic.asyncio.sleep", fast_sleep)

    provider = AnthropicProvider()
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    resp_429 = httpx.Response(429, request=req, headers={"Retry-After": "1"})
    resp_503 = httpx.Response(503, request=req)

    # RateLimitError retries 3 times then raises ProviderRateLimited
    provider.client.messages.create = AsyncMock(
        side_effect=[
            RateLimitError("rate limit", response=resp_429, body=None),
            APIStatusError("overloaded", response=resp_503, body=None),
            RateLimitError("rate limit", response=resp_429, body=None),
        ]
    )
    with pytest.raises(ProviderRateLimited):
        await provider.generate_json("sys", "usr", "claude-haiku-5-5", 0.1, 1000, SampleSchema)
    assert provider.client.messages.create.call_count == 3

    # APITimeoutError retries and raises ProviderTimeout
    provider.client.messages.create = AsyncMock(side_effect=APITimeoutError(request=req))
    with pytest.raises(ProviderTimeout):
        await provider.generate_json("sys", "usr", "claude-haiku-5-5", 0.1, 1000, SampleSchema)
    assert provider.client.messages.create.call_count == 3

    # Auth error raises immediately without retry
    resp_401 = httpx.Response(401, request=req)
    provider.client.messages.create = AsyncMock(
        side_effect=AuthenticationError("bad key", response=resp_401, body=None)
    )
    with pytest.raises(ProviderAuthError):
        await provider.generate_json("sys", "usr", "claude-haiku-5-5", 0.1, 1000, SampleSchema)
    assert provider.client.messages.create.call_count == 1

    # With llm_provider=anthropic, cheat_sheet_generator must NOT silently fall back to Gemini
    monkeypatch.setattr(
        "app.services.cheat_sheet_generator.get_cheat_sheet_provider",
        lambda: (provider, settings.claude_model_fast),
    )
    provider.client.messages.create = AsyncMock(
        side_effect=RateLimitError("rate limit", response=resp_429, body=None)
    )
    cs_req = GenerateCheatSheetsRequest(
        course_name="Math",
        course_type="PROBLEM_SOLVING",
        chapter_title="Ch 1",
        table_types=["FORMULAS"],
        topics=[CheatSheetTopicInput(id="1", title="Matrices")],
    )
    with pytest.raises(AppError) as exc:
        await generate_cheat_sheets(cs_req)
    assert exc.value.status_code == 503
    assert exc.value.error_code == "SERVICE_BUSY"
