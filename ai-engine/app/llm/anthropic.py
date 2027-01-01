import asyncio
import json
import logging
import random
import re
import time
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from app.config import settings
from app.llm.base import (
    LLMInvalidOutput,
    Provider,
    ProviderAuthError,
    ProviderBadResponse,
    ProviderNotConfigured,
    ProviderRateLimited,
    ProviderTimeout,
)

logger = logging.getLogger(__name__)

_semaphore = asyncio.Semaphore(settings.llm_max_concurrency)


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, flags=re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return text


class AnthropicProvider(Provider):
    """Anthropic Claude Messages API provider defaulting to Haiku with 429/503/529 backoff."""

    def __init__(self, api_key: str | None = None, allow_model_fallback: bool = True):
        self.api_key = api_key or settings.anthropic_api_key
        if not self.api_key:
            raise ProviderNotConfigured("ANTHROPIC_API_KEY is not set.")
        self.messages_url = "https://api.anthropic.com/v1/messages"
        self.allow_model_fallback = allow_model_fallback
        self._cooldown_until: dict[str, float] = {}

    async def _make_request_with_retries(self, model: str, payload: dict[str, Any]) -> httpx.Response:
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
        max_attempts = 3 if not self.allow_model_fallback else max(3, settings.llm_max_retries + 1)

        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            for attempt in range(max_attempts):
                response: httpx.Response | None = None
                try:
                    async with _semaphore:
                        response = await client.post(self.messages_url, headers=headers, json=payload)

                    if response.status_code == 200:
                        return response
                    if response.status_code in (401, 403):
                        raise ProviderAuthError("Authentication failed with Anthropic.")
                    if response.status_code == 429:
                        if attempt >= max_attempts - 1:
                            raise ProviderRateLimited("Rate limited by Anthropic (429).")
                    elif response.status_code in (503, 529):
                        if attempt >= max_attempts - 1:
                            raise ProviderBadResponse(
                                f"Anthropic model temporarily unavailable ({response.status_code})"
                            )
                    elif response.status_code >= 500:
                        raise ProviderBadResponse(f"Anthropic server error {response.status_code}")
                    else:
                        return response
                except (httpx.TimeoutException, httpx.NetworkError) as e:
                    if attempt >= max_attempts - 1:
                        raise ProviderTimeout(f"Network error or timeout with Anthropic: {e!s}")

                retry_after = min(15.0, (1.0 * (2**attempt)) + random.uniform(0.1, 0.5))
                if response is not None and response.headers.get("Retry-After"):
                    try:
                        retry_after = min(15.0, max(retry_after, float(response.headers["Retry-After"])))
                    except ValueError:
                        pass

                await asyncio.sleep(retry_after)

        raise ProviderTimeout("Anthropic max retries exceeded")

    def _parse_response(self, response: httpx.Response) -> tuple[Any, dict[str, int]]:
        if response.status_code != 200:
            raise ProviderBadResponse(f"Anthropic error {response.status_code}: {response.text}")

        data = response.json()
        blocks = data.get("content", [])
        text_parts = [b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"]
        raw_text = "\n".join(text_parts).strip()
        if not raw_text:
            raise ProviderBadResponse("No text content returned by Anthropic.")

        cleaned = _strip_json_fences(raw_text)
        try:
            parsed_json = json.loads(cleaned)
        except json.JSONDecodeError as e:
            raise ProviderBadResponse(f"Invalid JSON returned by Anthropic: {e!s}")

        usage_meta = data.get("usage", {}) or {}
        usage = {
            "prompt_tokens": int(usage_meta.get("input_tokens", 0) or 0),
            "output_tokens": int(usage_meta.get("output_tokens", 0) or 0),
        }
        return parsed_json, usage

    async def generate_json(
        self,
        system: str,
        user: str,
        model: str,
        temperature: float,
        max_output_tokens: int,
        schema: type[BaseModel],
        response_schema: dict | None = None,
    ) -> tuple[BaseModel, dict[str, int], str]:
        candidates: list[str] = [model] if model else []
        if self.allow_model_fallback:
            for c in ("claude-haiku-4-5-20251001", "claude-3-5-haiku-latest"):
                if c and c not in candidates:
                    candidates.append(c)

        now = time.monotonic()
        active_candidates = [m for m in candidates if self._cooldown_until.get(m, 0.0) <= now]
        if not active_candidates:
            active_candidates = candidates

        last_exc: Exception | None = None
        for current_model in active_candidates:
            payload = {
                "model": current_model,
                "system": system,
                "max_tokens": max_output_tokens,
                "temperature": temperature,
                "messages": [{"role": "user", "content": user}],
            }
            try:
                response = await self._make_request_with_retries(current_model, payload)
                parsed_json, usage = self._parse_response(response)
                try:
                    validated = schema.model_validate(parsed_json)
                    return validated, usage, current_model
                except ValidationError as e:
                    repair_payload = {
                        "model": current_model,
                        "system": system,
                        "max_tokens": max_output_tokens,
                        "temperature": temperature,
                        "messages": [
                            {"role": "user", "content": user},
                            {"role": "assistant", "content": json.dumps(parsed_json, ensure_ascii=False)},
                            {
                                "role": "user",
                                "content": f"Your previous JSON failed validation: {e!s}. Fix it and return valid JSON only.",
                            },
                        ],
                    }
                    repair_response = await self._make_request_with_retries(current_model, repair_payload)
                    repair_json, repair_usage = self._parse_response(repair_response)
                    usage["prompt_tokens"] += repair_usage["prompt_tokens"]
                    usage["output_tokens"] += repair_usage["output_tokens"]
                    try:
                        validated_repaired = schema.model_validate(repair_json)
                        return validated_repaired, usage, current_model
                    except ValidationError as final_e:
                        raise LLMInvalidOutput(f"Failed after repair: {final_e!s}")
            except ProviderRateLimited as ex:
                self._cooldown_until[current_model] = time.monotonic() + 15.0
                logger.warning("Anthropic model %s rate limited (%s). Trying fallback...", current_model, ex)
                last_exc = ex
            except (ProviderTimeout, ProviderBadResponse) as ex:
                if "503" in str(ex) or "529" in str(ex):
                    self._cooldown_until[current_model] = time.monotonic() + 30.0
                logger.warning("Anthropic model %s failed (%s). Trying fallback...", current_model, ex)
                last_exc = ex

        if last_exc:
            raise last_exc
        raise ProviderTimeout("All Anthropic Haiku candidates failed")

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
    ) -> tuple[BaseModel, dict[str, int], str]:
        raise ProviderBadResponse("PDF input not supported on Anthropic cheat-sheet provider")
