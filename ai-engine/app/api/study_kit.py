from fastapi import APIRouter, Depends, Request

from app.errors import make_envelope
from app.schemas.study_kit import GenerateStudyKitRequest
from app.security import verify_internal_token
from app.services.cost_tracker import usage_context
from app.services.study_kit_generator import generate_study_kit

router = APIRouter()


def _header_int(request: Request, name: str) -> int | None:
    raw = request.headers.get(name)
    if not raw:
        return None
    try:
        return int(raw.strip())
    except ValueError:
        return None


@router.post("/generate-study-kit")
@router.post("/v1/generate-study-kit")
async def generate_study_kit_endpoint(
    req: GenerateStudyKitRequest,
    request: Request,
    token: str = Depends(verify_internal_token),
):
    user_id = _header_int(request, "X-User-Id")
    course_id = _header_int(request, "X-Course-Id") or req.course_id
    with usage_context(feature="study_kit", course_id=course_id, user_id=user_id):
        result_data = await generate_study_kit(req)

    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"

    return make_envelope(True, data=result_data.model_dump())
