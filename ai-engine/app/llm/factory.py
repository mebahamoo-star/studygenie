from app.config import settings
from app.llm.base import Provider


def get_provider() -> Provider:
    provider_name = settings.llm_provider.lower().strip()
    if provider_name in ("anthropic", "claude"):
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider()
    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider()
    if provider_name == "gemini":
        from app.llm.gemini import GeminiProvider

        return GeminiProvider()

    from app.llm.fake import FakeProvider

    return FakeProvider()


def get_model_for_task(task: str, provider_name: str | None = None) -> str:
    """Resolve the configured model for a given task ('parse', 'study_kit', 'cheat_sheet', 'ocr', 'light')."""
    active = (provider_name or settings.llm_provider).lower().strip()
    if active in ("anthropic", "claude"):
        if task in ("parse", "plan", "smart"):
            return settings.claude_model_smart
        if task == "ocr":
            return settings.claude_model_ocr or settings.claude_model_fast
        return settings.claude_model_fast

    if active == "groq":
        if task in ("parse", "light"):
            return settings.groq_model_parse or settings.groq_model_light
        if task == "study_kit":
            return settings.groq_model_study_kit or settings.groq_model_generation
        if task == "cheat_sheet":
            return settings.groq_model_cheat_sheet or settings.groq_model_generation
        return settings.groq_model_generation

    if task == "parse":
        return settings.llm_model_parse
    if task == "study_kit":
        return settings.llm_model_study_kit
    if task == "cheat_sheet":
        return settings.llm_model_cheat_sheet
    return settings.llm_model_study_kit


def get_cheat_sheet_provider() -> tuple[Provider, str]:
    """Select cheat-sheet provider respecting LLM_PROVIDER (Anthropic/Groq/Fake/Gemini)."""
    provider_name = settings.llm_provider.lower().strip()
    if provider_name == "fake":
        from app.llm.fake import FakeProvider

        return FakeProvider(), settings.claude_model_fast

    if provider_name in ("anthropic", "claude"):
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.claude_model_fast

    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider(), get_model_for_task("cheat_sheet", "groq")

    if provider_name == "gemini" and settings.gemini_api_key:
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(), settings.llm_model_study_kit

    if settings.anthropic_api_key:
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.claude_model_fast

    from app.llm.fake import FakeProvider

    return FakeProvider(), settings.claude_model_fast


def get_genie_provider() -> tuple[Provider, str]:
    """Select fast/light provider & model for @Genie per-course chat (no same-key fallback on quota errors)."""
    provider_name = (settings.genie_llm_provider or settings.llm_provider).lower().strip()
    if provider_name in ("anthropic", "claude"):
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(allow_model_fallback=False), settings.claude_model_fast
    if provider_name == "groq":
        from app.llm.groq import GroqProvider

        return GroqProvider(), settings.llm_model_genie_groq or settings.groq_model_light
    if provider_name == "gemini":
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(allow_model_fallback=False), settings.llm_model_genie_gemini

    from app.llm.fake import FakeProvider

    return FakeProvider(), "fake-genie-light"


def get_ocr_provider() -> tuple[Provider, str] | None:
    """Select the configured vision-capable provider for scanned PDF page OCR."""
    provider_name = settings.llm_provider.lower().strip()
    if provider_name == "fake":
        return None
    if provider_name in ("anthropic", "claude"):
        if not settings.anthropic_api_key:
            return None
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.claude_model_ocr or settings.claude_model_fast
    if provider_name == "gemini":
        if not settings.gemini_api_key:
            return None
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(), settings.llm_model_parse

    # If using a text-only primary provider (e.g., groq), prefer Anthropic OCR then Gemini OCR if configured.
    if settings.anthropic_api_key:
        from app.llm.anthropic import AnthropicProvider

        return AnthropicProvider(), settings.claude_model_ocr or settings.claude_model_fast
    if settings.gemini_api_key:
        from app.llm.gemini import GeminiProvider

        return GeminiProvider(), settings.llm_model_parse
    return None
