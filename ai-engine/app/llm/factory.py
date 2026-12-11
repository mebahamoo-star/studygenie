from app.config import settings
from app.llm.base import Provider


def get_provider() -> Provider:
    if settings.llm_provider.lower() == "gemini":
        from app.llm.gemini import GeminiProvider
        return GeminiProvider()
    else:
        from app.llm.fake import FakeProvider
        return FakeProvider()


def get_cheat_sheet_provider() -> tuple[Provider, str]:
    """Use Haiku by default for cheat sheets, with Gemini/Fake fallback when Anthropic is unconfigured."""
    if settings.llm_provider.lower() == "fake":
        from app.llm.fake import FakeProvider
        return FakeProvider(), settings.llm_model_cheat_sheet

    if settings.anthropic_api_key:
        from app.llm.anthropic import AnthropicProvider
        return AnthropicProvider(), settings.llm_model_cheat_sheet

    if settings.llm_provider.lower() == "gemini" and settings.gemini_api_key:
        from app.llm.gemini import GeminiProvider
        return GeminiProvider(), settings.llm_model_study_kit

    from app.llm.fake import FakeProvider
    return FakeProvider(), settings.llm_model_cheat_sheet
