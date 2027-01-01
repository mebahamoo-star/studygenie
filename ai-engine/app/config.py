from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "dev"
    enable_docs: bool = True
    ai_internal_token: str

    llm_provider: str = "anthropic"
    gemini_api_key: str | None = None
    anthropic_api_key: str | None = None

    claude_model_fast: str = "claude-haiku-5-5"
    claude_model_smart: str = "claude-sonnet-5-6"
    claude_model_ocr: str | None = None
    claude_effort_smart: str | None = "low"
    claude_max_topics_per_chapter: int = 40
    claude_max_keypoints: int = 5
    claude_max_topics_per_kit: int = 15
    claude_max_chunks_per_upload: int = 10

    llm_model_parse: str = "gemini-3.5-flash-lite"
    llm_model_study_kit: str = "gemini-3.5-flash-lite"
    llm_model_cheat_sheet: str = "claude-haiku-5-5"

    genie_llm_provider: str | None = None
    llm_model_genie_gemini: str = "gemini-3.5-flash-lite"
    llm_model_genie_anthropic: str = "claude-haiku-5-5"
    llm_temperature_genie: float = 0.15
    llm_max_output_tokens_genie: int = 700
    genie_context_token_budget: int = 6000
    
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
    max_pptx_slides: int = 150
    max_pptx_uncompressed_mb: int = 200
    max_pptx_zip_entries: int = 2000
    max_pptx_compression_ratio: int = 100
    pptx_ocr_image_slides: bool = False
    pptx_min_slide_chars: int = 30
    gotenberg_url: str = "http://gotenberg:3000"
    gotenberg_timeout_seconds: int = 50
    max_input_chars: int = 120000
    min_text_chars_for_text_mode: int = 200
    ocr_min_page_chars: int = 30
    ocr_render_dpi: int = 150
    ocr_jpeg_quality: int = 75
    ocr_batch_size: int = 3
    chunk_target_chars: int = 1800
    chunk_overlap_chars: int = 180

    # Cost tracking & spending limits
    usage_db_path: str = "data/usage.db"
    budget_timezone: str = "Asia/Amman"
    max_cost_per_course_usd: float = 0.50
    daily_budget_usd: float = 2.0
    monthly_budget_usd: float = 15.0
    max_ocr_pages: int = 150
    max_uploads_per_user_per_day: int = 3

    # Verified Anthropic pricing (USD per 1M tokens)
    claude_haiku_55_input_per_mtok: float = 0.10
    claude_haiku_55_output_per_mtok: float = 0.50
    claude_haiku_55_cache_write_per_mtok: float = 0.125
    claude_haiku_55_cache_read_per_mtok: float = 0.01
    claude_haiku_55_long_prompt_threshold: int = 100000
    claude_haiku_55_long_input_per_mtok: float = 0.50
    claude_haiku_55_long_output_per_mtok: float = 2.50
    claude_haiku_55_long_cache_write_per_mtok: float = 0.625
    claude_haiku_55_long_cache_read_per_mtok: float = 0.05

    claude_sonnet_56_input_per_mtok: float = 2.00
    claude_sonnet_56_output_per_mtok: float = 10.00
    claude_sonnet_56_cache_write_per_mtok: float = 2.50
    claude_sonnet_56_cache_read_per_mtok: float = 0.10

    model_pricing_json: str | None = None

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
