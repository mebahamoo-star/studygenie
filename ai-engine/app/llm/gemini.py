import asyncio
import base64
import json
import logging
import random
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

semaphore = asyncio.Semaphore(settings.llm_max_concurrency)

class GeminiProvider(Provider):
    def __init__(self, allow_model_fallback: bool = True):
        self.api_key = settings.gemini_api_key
        if not self.api_key:
            raise ProviderNotConfigured("GEMINI_API_KEY is not set.")
        self.base_url = "https://generativelanguage.googleapis.com/v1beta/models"
        self.allow_model_fallback = allow_model_fallback
        self._cooldown_until: dict[str, float] = {}

    async def _make_request_with_retries(self, model: str, payload: dict) -> httpx.Response:
        url = f"{self.base_url}/{model}:generateContent"
        headers = {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json"
        }

        max_attempts = 3 if not self.allow_model_fallback else (settings.llm_max_retries + 1)
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            for attempt in range(max_attempts):
                response: httpx.Response | None = None
                try:
                    async with semaphore:
                        response = await client.post(url, headers=headers, json=payload)

                    if response.status_code == 200:
                        return response
                    elif response.status_code in (401, 403):
                        raise ProviderAuthError("Authentication failed with Gemini.")
                    elif response.status_code == 429:
                        if attempt >= max_attempts - 1:
                            raise ProviderRateLimited("Rate limited by Gemini.")
                    elif response.status_code == 503:
                        if attempt >= max_attempts - 1:
                            raise ProviderBadResponse("Model temporarily unavailable (503 high demand)")
                    elif response.status_code >= 500:
                        raise ProviderBadResponse(f"Gemini server error {response.status_code}")
                    elif response.status_code == 400:
                        return response
                    else:
                        return response

                except (httpx.TimeoutException, httpx.NetworkError) as e:
                    if attempt >= max_attempts - 1:
                        raise ProviderTimeout(f"Network error or timeout: {e!s}")

                retry_after = min(15.0, (1.0 * (2 ** attempt)) + random.uniform(0.1, 0.5))
                if response is not None and response.headers.get("Retry-After"):
                    try:
                        retry_after = min(15.0, max(retry_after, float(response.headers.get("Retry-After"))))
                    except ValueError:
                        pass

                await asyncio.sleep(retry_after)

        raise ProviderTimeout("Max retries exceeded")

    def _build_payload(self, system: str, contents: list, temperature: float, max_tokens: int, response_schema: dict | None = None) -> dict:
        config = {
            "responseMimeType": "application/json",
            "temperature": temperature,
            "maxOutputTokens": max_tokens
        }
        if response_schema:
            config["responseSchema"] = response_schema
        if settings.llm_thinking_budget is not None:
            config["thinkingConfig"] = {"thinkingBudget": settings.llm_thinking_budget}

        return {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": contents,
            "generationConfig": config
        }

    def _parse_response(self, response: httpx.Response) -> tuple[Any, dict[str, int]]:
        if response.status_code != 200:
            raise ProviderBadResponse(f"Gemini error {response.status_code}: {response.text}")
            
        data = response.json()
        candidates = data.get("candidates", [])
        if not candidates:
            raise ProviderBadResponse("No candidates returned.")
            
        candidate = candidates[0]
        finish_reason = candidate.get("finishReason")
        if finish_reason and finish_reason not in ("STOP", "MAX_TOKENS"):
            raise ProviderBadResponse(f"Bad finish reason: {finish_reason}")
            
        content_parts = candidate.get("content", {}).get("parts", [])
        if not content_parts:
            raise ProviderBadResponse("No content parts returned.")
            
        text = content_parts[0].get("text", "")
        
        try:
            parsed_json = json.loads(text)
        except json.JSONDecodeError:
            raise ProviderBadResponse("Invalid JSON returned by provider")

        usage_meta = data.get("usageMetadata", {})
        usage = {
            "prompt_tokens": usage_meta.get("promptTokenCount", 0),
            "output_tokens": usage_meta.get("candidatesTokenCount", 0)
        }
        
        return parsed_json, usage

    async def _execute_with_repair(self, payload: dict, model: str, schema: type[BaseModel]) -> tuple[BaseModel, dict[str, int], str]:
        candidates = [model]
        if self.allow_model_fallback:
            for fallback in (
                "gemini-flash-lite-latest",
                "gemini-3.5-flash",
                "gemini-3.1-flash-lite",
                "gemini-3-flash-preview",
                "gemini-3.5-flash-lite",
            ):
                if fallback not in candidates:
                    candidates.append(fallback)

        now = time.monotonic()
        active_candidates = [m for m in candidates if self._cooldown_until.get(m, 0.0) <= now]
        if not active_candidates:
            active_candidates = candidates

        last_exc = None
        for current_model in active_candidates:
            try:
                response = await self._make_request_with_retries(current_model, payload)
                parsed_json, usage = self._parse_response(response)
                
                try:
                    validated = schema.model_validate(parsed_json)
                    return validated, usage, current_model
                except ValidationError as e:
                    # Repair attempt
                    error_summary = str(e)
                    repair_contents = list(payload["contents"])
                    repair_contents.append({
                        "role": "model",
                        "parts": [{"text": json.dumps(parsed_json)}]
                    })
                    repair_contents.append({
                        "role": "user",
                        "parts": [{"text": f"Your previous output failed validation: {error_summary}. Fix it and return valid JSON."}]
                    })
                    
                    repair_payload = dict(payload)
                    repair_payload["contents"] = repair_contents
                    
                    repair_response = await self._make_request_with_retries(current_model, repair_payload)
                    repair_json, repair_usage = self._parse_response(repair_response)
                    
                    # Combine usage
                    usage["prompt_tokens"] += repair_usage["prompt_tokens"]
                    usage["output_tokens"] += repair_usage["output_tokens"]
                    
                    try:
                        validated_repaired = schema.model_validate(repair_json)
                        return validated_repaired, usage, current_model
                    except ValidationError as final_e:
                        raise LLMInvalidOutput(f"Failed after repair: {final_e!s}")
            except (ProviderTimeout, ProviderBadResponse, ProviderRateLimited) as ex:
                if "503" in str(ex):
                    self._cooldown_until[current_model] = time.monotonic() + 30.0
                elif isinstance(ex, ProviderRateLimited):
                    self._cooldown_until[current_model] = time.monotonic() + 15.0
                logger.warning("Primary model %s failed (%s). Attempting fallback if available...", current_model, ex)
                last_exc = ex
                continue

        if last_exc:
            raise last_exc
        raise ProviderTimeout("All model candidates failed")

    async def generate_json(self, system: str, user: str, model: str, temperature: float, max_output_tokens: int, schema: type[BaseModel], response_schema: dict | None = None, max_output_tokens_cap: int | None = None) -> tuple[BaseModel, dict[str, int], str]:
        contents = [{"role": "user", "parts": [{"text": user}]}]
        payload = self._build_payload(system, contents, temperature, max_output_tokens, response_schema=response_schema)
        return await self._execute_with_repair(payload, model, schema)

    async def generate_json_from_pdf(self, system: str, user: str, pdf_bytes: bytes, model: str, temperature: float, max_output_tokens: int, schema: type[BaseModel], response_schema: dict | None = None, max_output_tokens_cap: int | None = None) -> tuple[BaseModel, dict[str, int], str]:
        pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")
        contents = [{
            "role": "user", 
            "parts": [
                {"inlineData": {"mimeType": "application/pdf", "data": pdf_b64}},
                {"text": user}
            ]
        }]
        payload = self._build_payload(system, contents, temperature, max_output_tokens, response_schema=response_schema)
        return await self._execute_with_repair(payload, model, schema)

    async def ocr_image_bytes(
        self,
        image_bytes: bytes,
        mime_type: str = "image/jpeg",
        model: str | None = None,
        prompt: str | None = None,
        page_number: int | None = None,
    ) -> tuple[str, dict[str, int], str]:
        """Transcribe a single compressed page image with Gemini Vision OCR and retry/backoff."""
        target_model = model or settings.llm_model_parse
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
        payload = {
            "systemInstruction": {"parts": [{"text": ocr_system}]},
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"inlineData": {"mimeType": mime_type, "data": img_b64}},
                        {"text": ocr_prompt},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.0,
                "maxOutputTokens": 4096,
            },
        }
        if settings.llm_thinking_budget is not None:
            payload["generationConfig"]["thinkingConfig"] = {"thinkingBudget": settings.llm_thinking_budget}

        response = await self._make_request_with_retries(target_model, payload)
        if response.status_code != 200:
            raise ProviderBadResponse(f"Gemini OCR error {response.status_code}: {response.text}")

        data = response.json()
        candidates = data.get("candidates", [])
        if not candidates:
            return "", {"prompt_tokens": 0, "output_tokens": 0}, target_model
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
        usage_meta = data.get("usageMetadata", {}) or {}
        usage = {
            "prompt_tokens": int(usage_meta.get("promptTokenCount", 0) or 0),
            "output_tokens": int(usage_meta.get("candidatesTokenCount", 0) or 0),
        }
        return text, usage, target_model
