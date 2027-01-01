import os

import pytest

from app.config import settings

os.environ["LLM_PROVIDER"] = "fake"
os.environ["AI_INTERNAL_TOKEN"] = "test-token-for-pytest-only-0000000000"
settings.llm_provider = "fake"
settings.ai_internal_token = "test-token-for-pytest-only-0000000000"

@pytest.fixture(autouse=True, scope="session")
def force_fake_provider():
    settings.llm_provider = "fake"
    settings.ai_internal_token = "test-token-for-pytest-only-0000000000"


@pytest.fixture(autouse=True)
def isolate_usage_db(tmp_path, monkeypatch):
    from app.services.cost_tracker import reset_tracker_cache_for_tests

    monkeypatch.setattr(settings, "usage_db_path", str(tmp_path / "usage.db"))
    reset_tracker_cache_for_tests()
    yield
    reset_tracker_cache_for_tests()
