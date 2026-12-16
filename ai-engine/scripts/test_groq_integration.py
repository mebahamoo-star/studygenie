"""Simple integration test for the Groq API backend client.

Run from the ai-engine directory:
    .\\.venv\\Scripts\\python.exe scripts\\test_groq_integration.py
"""

import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.llm.base import ProviderAuthError, ProviderRateLimited, ProviderTimeout
from app.llm.groq import GroqProvider


async def main() -> None:
    print(f"Base URL: {settings.groq_base_url}")
    print(f"Configured GROQ_MODEL: {settings.groq_model}")

    # 1. Live test: fetch /models and verify configured model exists
    provider = GroqProvider()
    models = await provider.list_models()
    model_ids = [m["id"] for m in models if "id" in m]
    print(f"Fetched {len(model_ids)} models from /models.")
    assert settings.groq_model in model_ids, (
        f"Configured GROQ_MODEL={settings.groq_model!r} not found in /models: {model_ids}"
    )

    # 2. Live test: send a chat completion using GROQ_MODEL
    reply, usage, used_model = await provider.chat_completion(
        messages=[
            {"role": "system", "content": "Reply concisely in one short sentence."},
            {"role": "user", "content": "Say hello and confirm the Groq connection works."},
        ],
        max_tokens=512,
    )
    print(f"Model used: {used_model}")
    print(f"Reply: {reply}")
    print(f"Token usage: {usage}")

    # 3. Error handling check: 401 Invalid API key
    bad_key_provider = GroqProvider(api_key="gsk_invalid_test_key")
    try:
        await bad_key_provider.list_models()
        raise AssertionError("Expected ProviderAuthError for invalid API key")
    except ProviderAuthError as exc:
        print(f"401 handling OK: {exc}")

    # 4. Error handling check: 429 Rate limit (mocked response)
    rate_limit_resp = httpx.Response(
        status_code=429,
        request=httpx.Request("GET", f"{settings.groq_base_url}/models"),
    )
    with (
        patch("httpx.AsyncClient.request", new=AsyncMock(return_value=rate_limit_resp)),
        patch("app.llm.groq.asyncio.sleep", new=AsyncMock()),
    ):
        try:
            await provider.list_models()
            raise AssertionError("Expected ProviderRateLimited for 429")
        except ProviderRateLimited as exc:
            print(f"429 handling OK: {exc}")

    # 5. Error handling check: Connection failure
    unreachable_provider = GroqProvider(base_url="http://127.0.0.1:59999/openai/v1")
    with patch("app.llm.groq.asyncio.sleep", new=AsyncMock()):
        try:
            await unreachable_provider.list_models()
            raise AssertionError("Expected ProviderTimeout for connection failure")
        except ProviderTimeout as exc:
            print(f"Connection failure handling OK: {exc}")

    print("\nALL GROQ INTEGRATION CHECKS PASSED.")


if __name__ == "__main__":
    asyncio.run(main())
