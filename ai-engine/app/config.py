from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "dev"
    enable_docs: bool = True
    ai_internal_token: str

    llm_provider: str = "anthropic"
    gemini_api_key: str | None = None
    anthropic_api_key: str | None = None
    groq_api_key: str | None = None
    groq_base_url: str = "https://api.groq.com/openai/v1"

    claude_model_fast: str = "claude-haiku-5-5"
    claude_model_smart: str = "claude-sonnet-5-6"
    claude_model_ocr: str | None = None

    llm_model_parse: str = "gemini-3.5-flash-lite"
    llm_model_study_kit: str = "gemini-3.5-flash-lite"
    llm_model_cheat_sheet: str = "claude-haiku-5-5"

    genie_llm_provider: str | None = None
    llm_model_genie_gemini: str = "gemini-3.5-flash-lite"
    llm_model_genie_anthropic: str = "claude-haiku-5-5"
    llm_model_genie_groq: str | None = None
    llm_temperature_genie: float = 0.15
    llm_max_output_tokens_genie: int = 700
    genie_context_token_budget: int = 6000

    groq_model: str = "openai/gpt-oss-120b"
    groq_model_light: str = "openai/gpt-oss-20b"
    groq_model_generation: str = "openai/gpt-oss-120b"
    groq_model_parse: str | None = None
    groq_model_study_kit: str | None = None
    groq_model_cheat_sheet: str | None = None
    groq_max_chars_per_chunk: int = 18000
    
    llm_thinking_budget: int | None = None
    
    llm_temperature_parse: float = 0.1
    llm_temperature_study_kit: float = 0.4
    llm_temperature_cheat_sheet: float = 0.2
    
    llm_max_output_tokens_parse: int = 16000
    llm_max_output_tokens_study_kit: int = 6000
    llm_max_output_tokens_cheat_sheet: int = 4096
    
    llm_timeout_seconds: int = 120
    llm_max_retries: int = 2
    llm_max_concurrency: int = 2
    
    max_pdf_mb: int = 80
    max_pdf_pages: int = 200
    max_input_chars: int = 120000
    min_text_chars_for_text_mode: int = 200
    ocr_min_page_chars: int = 30
    ocr_render_dpi: int = 150
    ocr_jpeg_quality: int = 75
    ocr_batch_size: int = 3
    chunk_target_chars: int = 1800
    chunk_overlap_chars: int = 180

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
