import asyncio
import json
import logging
import random
import re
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
from app.services.pdf_extractor import extract_document_content

logger = logging.getLogger(__name__)

# Limit Groq concurrency to 1 request at a time to respect tight RPM/TPM limits.
_groq_semaphore = asyncio.Semaphore(1)


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, flags=re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return text


def _ensure_json_mention(system: str, user: str) -> str:
    """Groq's response_format=json_object requires the word 'JSON' in the prompt."""
    if "json" in system.lower() or "json" in user.lower():
        return system
    return f"{system}\nReturn valid JSON only."


class GroqProvider(Provider):
    """OpenAI-compatible Groq provider with concurrency=1, 429/503 backoff+jitter, and no model fallback on quota errors."""

    MAX_ATTEMPTS = 3

    def __init__(self, api_key: str | None = None, base_url: str | None = None):
        self.api_key = api_key or settings.groq_api_key
        if not self.api_key:
            raise ProviderNotConfigured("GROQ_API_KEY is not set.")
        self.base_url = (base_url or settings.groq_base_url).rstrip("/")

    def _compute_backoff(self, attempt: int, response: httpx.Response | None) -> float:
        base_delay = 1.0 * (2**attempt)
        jitter = random.uniform(0.1, 0.6)
        delay = base_delay + jitter
        if response is not None:
            retry_after = response.headers.get("Retry-After")
            if retry_after:
                try:
                    delay = max(delay, float(retry_after) + random.uniform(0.05, 0.3))
                except ValueError:
                    pass
        return min(30.0, delay)

    async def _request_with_retries(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
    ) -> httpx.Response:
        url = f"{self.base_url}{path}"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            for attempt in range(self.MAX_ATTEMPTS):
                response: httpx.Response | None = None
                try:
                    async with _groq_semaphore:
                        response = await client.request(method, url, headers=headers, json=payload)

                    if response.status_code == 200:
                        return response
                    if response.status_code in (401, 403):
                        raise ProviderAuthError("Authentication failed with Groq (401): invalid or unauthorized GROQ_API_KEY.")
                    if response.status_code == 429:
                        if attempt >= self.MAX_ATTEMPTS - 1:
                            raise ProviderRateLimited("Rate limited by Groq (429).")
                    elif response.status_code == 503:
                        if attempt >= self.MAX_ATTEMPTS - 1:
                            raise ProviderBadResponse("Groq service temporarily unavailable (503).")
                    elif response.status_code >= 500:
                        raise ProviderBadResponse(f"Groq server error {response.status_code}")
                    else:
                        raise ProviderBadResponse(f"Groq error {response.status_code}: {response.text}")
                except (httpx.TimeoutException, httpx.NetworkError) as exc:
                    if attempt >= self.MAX_ATTEMPTS - 1:
                        raise ProviderTimeout(f"Connection failure or timeout with Groq: {exc!s}") from exc

                delay = self._compute_backoff(attempt, response)
                await asyncio.sleep(delay)

        raise ProviderTimeout("Groq max attempts exceeded")

    async def _make_request_with_retries(self, payload: dict[str, Any]) -> httpx.Response:
        return await self._request_with_retries("POST", "/chat/completions", payload=payload)

    async def list_models(self) -> list[dict[str, Any]]:
        """Fetch available models from Groq's OpenAI-compatible /models endpoint."""
        response = await self._request_with_retries("GET", "/models")
        data = response.json()
        return data.get("data", [])

    async def chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 512,
    ) -> tuple[str, dict[str, int], str]:
        """Run a plain text chat completion against Groq using GROQ_MODEL by default."""
        chosen_model = model or settings.groq_model
        payload: dict[str, Any] = {
            "model": chosen_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        response = await self._make_request_with_retries(payload)
        data = response.json()
        choices = data.get("choices", [])
        if not choices:
            raise ProviderBadResponse("No choices returned by Groq.")
        content = (choices[0].get("message", {}).get("content") or "").strip()
        if not content:
            raise ProviderBadResponse("Empty content returned by Groq.")
        usage_meta = data.get("usage", {}) or {}
        usage = {
            "prompt_tokens": int(usage_meta.get("prompt_tokens", 0) or 0),
            "output_tokens": int(usage_meta.get("completion_tokens", 0) or 0),
        }
        return content, usage, chosen_model

    def _parse_response(self, response: httpx.Response) -> tuple[Any, dict[str, int], str]:
        data = response.json()
        choices = data.get("choices", [])
        if not choices:
            raise ProviderBadResponse("No choices returned by Groq.")

        raw_text = (choices[0].get("message", {}).get("content") or "").strip()
        if not raw_text:
            raise ProviderBadResponse("Empty content returned by Groq.")

        usage_meta = data.get("usage", {}) or {}
        usage = {
            "prompt_tokens": int(usage_meta.get("prompt_tokens", 0) or 0),
            "output_tokens": int(usage_meta.get("completion_tokens", 0) or 0),
        }

        cleaned = _strip_json_fences(raw_text)
        try:
            parsed_json = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            raise LLMInvalidOutput(f"Invalid JSON returned by Groq: {exc!s}") from exc

        return parsed_json, usage, raw_text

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
        safe_system = _ensure_json_mention(system, user)
        messages: list[dict[str, str]] = [
            {"role": "system", "content": safe_system},
            {"role": "user", "content": user},
        ]
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_output_tokens,
            "response_format": {"type": "json_object"},
        }

        total_usage = {"prompt_tokens": 0, "output_tokens": 0}
        last_raw = ""
        last_error = ""

        # Up to 2 JSON/schema attempts: initial attempt + 1 repair retry on invalid JSON or schema error.
        for json_attempt in range(2):
            if json_attempt == 1:
                repair_messages = list(messages)
                if last_raw:
                    repair_messages.append({"role": "assistant", "content": last_raw})
                repair_messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"Your previous output was invalid JSON or failed schema validation ({last_error}). "
                            "Fix it and return valid JSON only."
                        ),
                    }
                )
                payload = {**payload, "messages": repair_messages}

            response = await self._make_request_with_retries(payload)
            try:
                parsed_json, usage, raw_text = self._parse_response(response)
            except LLMInvalidOutput as exc:
                # Account for usage even when JSON decoding failed
                raw_data = response.json()
                usage_meta = raw_data.get("usage", {}) or {}
                total_usage["prompt_tokens"] += int(usage_meta.get("prompt_tokens", 0) or 0)
                total_usage["output_tokens"] += int(usage_meta.get("completion_tokens", 0) or 0)
                choices = raw_data.get("choices", [])
                last_raw = (choices[0].get("message", {}).get("content") or "") if choices else ""
                last_error = str(exc)
                if json_attempt == 0:
                    continue
                raise LLMInvalidOutput(f"Invalid JSON after retry: {exc!s}") from exc

            total_usage["prompt_tokens"] += usage["prompt_tokens"]
            total_usage["output_tokens"] += usage["output_tokens"]
            last_raw = raw_text

            try:
                validated = schema.model_validate(parsed_json)
                return validated, total_usage, model
            except ValidationError as exc:
                last_error = str(exc)
                if json_attempt == 0:
                    continue
                raise LLMInvalidOutput(f"Schema validation failed after retry: {exc!s}") from exc

        raise LLMInvalidOutput("Failed to obtain valid JSON from Groq")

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
        extracted_text, _, _ = extract_document_content(pdf_bytes, filename="document.pdf")
        if not extracted_text.strip():
            raise ProviderBadResponse("PDF contains no extractable text for Groq text completion.")
        combined_user = f"{user}\n\nDocument text:\n{extracted_text[:settings.groq_max_chars_per_chunk]}"
        return await self.generate_json(
            system=system,
            user=combined_user,
            model=model,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            schema=schema,
            response_schema=response_schema,
        )
