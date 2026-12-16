from app.config import settings
from app.llm.base import Provider


def get_provider() -> Provider:
    provider_name = settings.llm_provider.lower().strip()
    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider()
    if provider_name == "gemini":
        from app.llm.gemini import GeminiProvider

        return GeminiProvider()
    if provider_name == "anthropic":
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider()

    from app.llm.fake import FakeProvider

    return FakeProvider()


def get_model_for_task(task: str, provider_name: str | None = None) -> str:
    """Resolve the configured model for a given task ('parse', 'study_kit', 'cheat_sheet', 'light')."""
    active = (provider_name or settings.llm_provider).lower().strip()
    if active == "groq":
        if task in ("parse", "light"):
            return settings.groq_model_parse or settings.groq_model or settings.groq_model_light
        if task == "study_kit":
            return settings.groq_model_study_kit or settings.groq_model or settings.groq_model_generation
        if task == "cheat_sheet":
            return settings.groq_model_cheat_sheet or settings.groq_model or settings.groq_model_generation
        return settings.groq_model or settings.groq_model_generation

    if active == "anthropic":
        return settings.llm_model_cheat_sheet

    if task == "parse":
        return settings.llm_model_parse
    if task == "study_kit":
        return settings.llm_model_study_kit
    if task == "cheat_sheet":
        return settings.llm_model_cheat_sheet
    return settings.llm_model_study_kit


def get_cheat_sheet_provider() -> tuple[Provider, str]:
    """Select cheat-sheet provider respecting LLM_PROVIDER (Groq/Fake/Gemini) while defaulting to Haiku when configured."""
    provider_name = settings.llm_provider.lower().strip()
    if provider_name == "fake":
        from app.llm.fake import FakeProvider

        return FakeProvider(), settings.llm_model_cheat_sheet

    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider(), get_model_for_task("cheat_sheet", "groq")

    if settings.anthropic_api_key and provider_name != "gemini":
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.llm_model_cheat_sheet

    if provider_name == "gemini" and settings.gemini_api_key:
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(), settings.llm_model_study_kit

    if settings.anthropic_api_key:
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.llm_model_cheat_sheet

    from app.llm.fake import FakeProvider

    return FakeProvider(), settings.llm_model_cheat_sheet


def get_genie_provider() -> tuple[Provider, str]:
    """Select light provider & model for @Genie per-course chat (no same-key fallback on quota errors)."""
    provider_name = (settings.genie_llm_provider or settings.llm_provider).lower().strip()
    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider(), settings.llm_model_genie_groq or settings.groq_model or settings.groq_model_light
    if provider_name in ("anthropic", "claude"):
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(allow_model_fallback=False), settings.llm_model_genie_anthropic
    if provider_name == "gemini":
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(allow_model_fallback=False), settings.llm_model_genie_gemini

    from app.llm.fake import FakeProvider

    return FakeProvider(), "fake-genie-light"
