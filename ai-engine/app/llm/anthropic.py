import asyncio
import base64
import json
import logging
import random
import re
from typing import Any

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncAnthropic,
    AuthenticationError,
    RateLimitError,
)
from pydantic import BaseModel, ValidationError

from app.config import settings
from app.errors import AppError
from app.llm.base import (
    LLMInvalidOutput,
    Provider,
    ProviderAuthError,
    ProviderBadResponse,
    ProviderNotConfigured,
    ProviderRateLimited,
    ProviderTimeout,
)
from app.services.cost_tracker import (
    current_usage_context,
    finalize_reservation,
    mark_reservation_timed_out,
    release_reservation,
    reserve_budget,
)

logger = logging.getLogger(__name__)

_semaphore = asyncio.Semaphore(settings.llm_max_concurrency)


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, flags=re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return text


def _extract_text_blocks(content: Any) -> str:
    """Extract text strictly from content blocks of type 'text' (never assume content[0])."""
    parts: list[str] = []
    for block in content or []:
        block_type = block.get("type") if isinstance(block, dict) else getattr(block, "type", None)
        if block_type == "text":
            txt = block.get("text", "") if isinstance(block, dict) else getattr(block, "text", "")
            if txt:
                parts.append(str(txt))
    return "\n".join(parts).strip()


def _extract_usage(usage_obj: Any) -> dict[str, int]:
    if usage_obj is None:
        return {"prompt_tokens": 0, "output_tokens": 0, "cache_creation_tokens": 0, "cache_read_tokens": 0}
    if isinstance(usage_obj, dict):
        return {
            "prompt_tokens": int(usage_obj.get("input_tokens", 0) or 0),
            "output_tokens": int(usage_obj.get("output_tokens", 0) or 0),
            "cache_creation_tokens": int(usage_obj.get("cache_creation_input_tokens", 0) or 0),
            "cache_read_tokens": int(usage_obj.get("cache_read_input_tokens", 0) or 0),
        }
    return {
        "prompt_tokens": int(getattr(usage_obj, "input_tokens", 0) or 0),
        "output_tokens": int(getattr(usage_obj, "output_tokens", 0) or 0),
        "cache_creation_tokens": int(getattr(usage_obj, "cache_creation_input_tokens", 0) or 0),
        "cache_read_tokens": int(getattr(usage_obj, "cache_read_input_tokens", 0) or 0),
    }


def _estimate_input_tokens(kwargs: dict[str, Any]) -> int:
    total_chars = len(str(kwargs.get("system") or ""))
    has_media = False
    for msg in kwargs.get("messages") or []:
        content = msg.get("content") if isinstance(msg, dict) else ""
        if isinstance(content, str):
            total_chars += len(content)
        elif isinstance(content, list):
            for block in content:
                if isinstance(block, dict):
                    btype = block.get("type")
                    if btype == "text":
                        total_chars += len(str(block.get("text") or ""))
                    elif btype in ("image", "document"):
                        has_media = True
    est = max(100, total_chars // 4)
    if has_media:
        est += 1600
    return est


class AnthropicProvider(Provider):
    """Official Anthropic Python SDK provider supporting text JSON, inline PDFs, and image OCR."""

    def __init__(self, api_key: str | None = None, allow_model_fallback: bool = True):
        self.api_key = api_key or settings.anthropic_api_key
        if not self.api_key:
            raise ProviderNotConfigured("ANTHROPIC_API_KEY is not set.")
        self.allow_model_fallback = allow_model_fallback
        self.client = AsyncAnthropic(
            api_key=self.api_key,
            timeout=settings.llm_timeout_seconds,
            max_retries=0,
        )

    def _compute_retry_delay(self, attempt: int, exc: Exception) -> float:
        delay = min(20.0, (1.5 * (2**attempt)) + random.uniform(0.1, 0.5))
        resp = getattr(exc, "response", None)
        headers = getattr(resp, "headers", None)
        if headers and headers.get("Retry-After"):
            try:
                delay = min(30.0, max(delay, float(headers["Retry-After"])))
            except ValueError:
                pass
        return delay

    async def _create_message_with_retries(self, **kwargs: Any) -> Any:
        max_attempts = min(3, max(1, settings.llm_max_retries + 1))
        model_name = str(kwargs.get("model") or "")
        max_output_tokens = int(kwargs.get("max_tokens") or 1024)
        est_input_tokens = _estimate_input_tokens(kwargs)

        for attempt in range(max_attempts):
            reservation_id = reserve_budget(
                model=model_name,
                est_input_tokens=est_input_tokens,
                max_output_tokens=max_output_tokens,
            )
            try:
                async with _semaphore:
                    response = await self.client.messages.create(**kwargs)
                usage = _extract_usage(getattr(response, "usage", None))
                finalize_reservation(
                    reservation_id,
                    model=model_name,
                    input_tokens=usage["prompt_tokens"],
                    output_tokens=usage["output_tokens"],
                    cache_creation_tokens=usage.get("cache_creation_tokens", 0),
                    cache_read_tokens=usage.get("cache_read_tokens", 0),
                )
                return response
            except AppError:
                release_reservation(reservation_id)
                raise
            except AuthenticationError as exc:
                release_reservation(reservation_id)
                raise ProviderAuthError("Authentication failed with Anthropic.") from exc
            except RateLimitError as exc:
                release_reservation(reservation_id)
                if attempt >= max_attempts - 1:
                    raise ProviderRateLimited("Rate limited by Anthropic (429).") from exc
                await asyncio.sleep(self._compute_retry_delay(attempt, exc))
            except APITimeoutError as exc:
                # Keep reserved worst-case cost when a call times out and usage is unknown
                mark_reservation_timed_out(reservation_id)
                if attempt >= max_attempts - 1:
                    raise ProviderTimeout(f"Network error or timeout with Anthropic: {exc!s}") from exc
                await asyncio.sleep(self._compute_retry_delay(attempt, exc))
            except APIConnectionError as exc:
                # Keep reserved worst-case cost because the request may have reached Anthropic
                mark_reservation_timed_out(reservation_id)
                raise ProviderTimeout(f"Network error with Anthropic: {exc!s}") from exc
            except APIStatusError as exc:
                status = getattr(exc, "status_code", 500)
                if status in (401, 403):
                    release_reservation(reservation_id)
                    raise ProviderAuthError("Authentication failed with Anthropic.") from exc
                if status == 429:
                    release_reservation(reservation_id)
                    if attempt >= max_attempts - 1:
                        raise ProviderRateLimited("Rate limited by Anthropic (429).") from exc
                    await asyncio.sleep(self._compute_retry_delay(attempt, exc))
                elif status in (500, 502, 503, 529):
                    mark_reservation_timed_out(reservation_id)
                    if attempt >= max_attempts - 1:
                        raise ProviderBadResponse(f"Anthropic service temporarily unavailable ({status}).") from exc
                    await asyncio.sleep(self._compute_retry_delay(attempt, exc))
                else:
                    release_reservation(reservation_id)
                    raise ProviderBadResponse(f"Anthropic API error ({status}): {exc!s}") from exc

        raise ProviderTimeout("Anthropic max retries exceeded")

    def _parse_json_message(self, message: Any) -> tuple[Any, dict[str, int], str]:
        stop_reason = getattr(message, "stop_reason", None)
        if stop_reason == "max_tokens":
            raise LLMInvalidOutput(
                "Claude output was truncated because stop_reason=max_tokens; increase max_tokens or split input."
            )

        raw_text = _extract_text_blocks(getattr(message, "content", []))
        if not raw_text:
            raise ProviderBadResponse("No text content blocks returned by Anthropic.")

        usage = _extract_usage(getattr(message, "usage", None))
        cleaned = _strip_json_fences(raw_text)
        try:
            parsed_json = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            raise LLMInvalidOutput(f"Invalid JSON returned by Anthropic: {exc!s}") from exc

        return parsed_json, usage, raw_text

    async def _run_structured_messages(
        self,
        *,
        system: str,
        initial_messages: list[dict[str, Any]],
        model: str,
        temperature: float,
        max_output_tokens: int,
        schema: type[BaseModel],
        max_output_tokens_cap: int | None = None,
    ) -> tuple[BaseModel, dict[str, int], str]:
        total_usage = {"prompt_tokens": 0, "output_tokens": 0}
        messages = list(initial_messages)
        last_raw = ""
        last_err = ""

        effort = (settings.claude_effort_smart or "").strip().lower()
        use_output_config = (
            effort in ("low", "medium", "high", "xhigh", "max")
            and "sonnet" in model.lower()
        )

        for json_attempt in range(2):
            if json_attempt == 1:
                messages = list(initial_messages)
                if last_raw:
                    messages.append({"role": "assistant", "content": last_raw})
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"Your previous JSON output failed validation ({last_err}). "
                            "Fix it and return valid JSON only matching the required schema."
                        ),
                    }
                )

            create_kwargs: dict[str, Any] = {
                "model": model,
                "system": system,
                "max_tokens": max_output_tokens,
                "messages": messages,
            }
            if use_output_config:
                create_kwargs["output_config"] = {"effort": effort}

            response = await self._create_message_with_retries(**create_kwargs)

            stop_reason = getattr(response, "stop_reason", None)
            usage = _extract_usage(getattr(response, "usage", None))
            ctx_feature, ctx_course, _ctx_user = current_usage_context()
            if ctx_feature == "genie":
                logger.info(
                    "genie_output course_id=%s stop_reason=%s output_tokens=%d",
                    ctx_course,
                    stop_reason,
                    usage["output_tokens"],
                )
            if stop_reason == "max_tokens":
                total_usage["prompt_tokens"] += usage["prompt_tokens"]
                total_usage["output_tokens"] += usage["output_tokens"]
                logger.warning(
                    "Claude output truncated (stop_reason=max_tokens) feature=%s model=%s output_tokens=%d",
                    ctx_feature,
                    model,
                    usage["output_tokens"],
                )
                raise AppError(
                    status_code=422,
                    error_code="OUTPUT_TRUNCATED",
                    message="The chapter is too large and the output was truncated. Please split it into smaller parts and try again.",
                )

            try:
                parsed_json, usage, raw_text = self._parse_json_message(response)
            except LLMInvalidOutput as exc:
                usage = _extract_usage(getattr(response, "usage", None))
                total_usage["prompt_tokens"] += usage["prompt_tokens"]
                total_usage["output_tokens"] += usage["output_tokens"]
                last_raw = _extract_text_blocks(getattr(response, "content", []))
                last_err = str(exc)
                if json_attempt == 0:
                    continue
                raise

            total_usage["prompt_tokens"] += usage["prompt_tokens"]
            total_usage["output_tokens"] += usage["output_tokens"]
            last_raw = raw_text

            try:
                validated = schema.model_validate(parsed_json)
                return validated, total_usage, model
            except ValidationError as exc:
                last_err = str(exc)
                if json_attempt == 0:
                    continue
                raise LLMInvalidOutput(f"Schema validation failed after repair: {exc!s}") from exc

        raise LLMInvalidOutput("Failed to obtain valid JSON from Anthropic")

    async def generate_json(
        self,
        system: str,
        user: str,
        model: str,
        temperature: float,
        max_output_tokens: int,
        schema: type[BaseModel],
        response_schema: dict | None = None,
        max_output_tokens_cap: int | None = None,
    ) -> tuple[BaseModel, dict[str, int], str]:
        return await self._run_structured_messages(
            system=system,
            initial_messages=[{"role": "user", "content": user}],
            model=model,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            schema=schema,
            max_output_tokens_cap=max_output_tokens_cap,
        )

    async def generate_json_from_pdf(
        self,
        system: str,
        user: str,
        pdf_bytes: bytes,
        model: str,
        temperature: float,
        max_output_tokens: int,
        schema: type[BaseModel],
        response_schema: dict | None = None,
        max_output_tokens_cap: int | None = None,
    ) -> tuple[BaseModel, dict[str, int], str]:
        pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")
        messages = [
            {
                "role": "user",
                "content": [
                    {
                        "type": "document",
                        "source": {
                            "type": "base64",
                            "media_type": "application/pdf",
                            "data": pdf_b64,
                        },
                    },
                    {"type": "text", "text": user},
                ],
            }
        ]
        return await self._run_structured_messages(
            system=system,
            initial_messages=messages,
            model=model,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            schema=schema,
            max_output_tokens_cap=max_output_tokens_cap,
        )

    async def ocr_image_bytes(
        self,
        image_bytes: bytes,
        mime_type: str = "image/jpeg",
        model: str | None = None,
        prompt: str | None = None,
        page_number: int | None = None,
    ) -> tuple[str, dict[str, int], str]:
        """Transcribe a single compressed page image using Claude Vision (defaults to CLAUDE_MODEL_FAST)."""
        target_model = model or settings.claude_model_ocr or settings.claude_model_fast
        ocr_system = (
            "You are a strict OCR transcription engine. Transcribe ALL visible text from the page image "
            "accurately and verbatim. Preserve Arabic and English exactly as written, including headings, "
            "bullet points, tables (as plain aligned rows or markdown), and mathematical formulas (in LaTeX "
            "when clear). Do NOT summarize, translate, comment, or invent missing text. "
            "If the page is completely blank, return an empty string."
        )
        page_hint = f" (Page {page_number})" if page_number is not None else ""
        ocr_prompt = prompt or f"Transcribe all visible text, tables, headings, and formulas on this scanned page{page_hint}."
        img_b64 = base64.b64encode(image_bytes).decode("utf-8")

        response = await self._create_message_with_retries(
            model=target_model,
            system=ocr_system,
            max_tokens=4096,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": mime_type,
                                "data": img_b64,
                            },
                        },
                        {"type": "text", "text": ocr_prompt},
                    ],
                }
            ],
        )

        if getattr(response, "stop_reason", None) == "max_tokens":
            logger.warning("Claude OCR output truncated (stop_reason=max_tokens) on page %s", page_number)

        text = _extract_text_blocks(getattr(response, "content", []))
        usage = _extract_usage(getattr(response, "usage", None))
        return text, usage, target_model
