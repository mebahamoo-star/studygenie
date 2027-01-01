from fastapi import APIRouter

from app.config import settings

router = APIRouter()

@router.get("/")
async def root():
    return {
        "status": "UP",
        "service": "ai-engine",
        "docs": "/docs",
        "health": "/health"
    }

@router.get("/health")
async def health_check():
    provider = settings.llm_provider.lower().strip()
    provider_configured = (
        provider == "fake"
        or (provider == "gemini" and bool(settings.gemini_api_key))
        or (provider == "groq" and bool(settings.groq_api_key))
        or (provider in ("anthropic", "claude") and bool(settings.anthropic_api_key))
    )
    return {
        "status": "UP",
        "service": "ai-engine",
        "env": settings.app_env,
        "provider": settings.llm_provider,
        "provider_configured": provider_configured,
    }
