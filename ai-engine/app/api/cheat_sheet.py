from fastapi import APIRouter, Depends, Request

from app.errors import make_envelope
from app.schemas.cheat_sheet import GenerateCheatSheetsRequest
from app.security import verify_internal_token
from app.services.cheat_sheet_generator import generate_cheat_sheets
from app.services.cost_tracker import usage_context

router = APIRouter()


def _header_int(request: Request, name: str) -> int | None:
    raw = request.headers.get(name)
    if not raw:
        return None
    try:
        return int(raw.strip())
    except ValueError:
        return None


@router.post("/generate-cheat-sheets")
@router.post("/v1/generate-cheat-sheets")
async def generate_cheat_sheets_endpoint(
    req: GenerateCheatSheetsRequest,
    request: Request,
    token: str = Depends(verify_internal_token),
):
    user_id = _header_int(request, "X-User-Id")
    course_id = _header_int(request, "X-Course-Id")
    with usage_context(feature="cheat_sheet", course_id=course_id, user_id=user_id):
        result_data = await generate_cheat_sheets(req)
    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = (
        f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"
    )
    return make_envelope(True, data=result_data.model_dump())
