from fastapi import APIRouter, Depends

from app.config import settings
from app.errors import make_envelope
from app.security import verify_internal_token
from app.services.cost_tracker import get_usage_report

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
        or (provider in ("anthropic", "claude") and bool(settings.anthropic_api_key))
    )
    return {
        "status": "UP",
        "service": "ai-engine",
        "env": settings.app_env,
        "provider": settings.llm_provider,
        "provider_configured": provider_configured,
    }


@router.get("/usage-report")
@router.get("/v1/usage-report")
async def usage_report(token: str = Depends(verify_internal_token)):
    return make_envelope(True, data=get_usage_report())
