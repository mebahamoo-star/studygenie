from fastapi import APIRouter, Depends, Request

from app.errors import make_envelope
from app.schemas.cheat_sheet import GenerateCheatSheetsRequest
from app.security import verify_internal_token
from app.services.cheat_sheet_generator import generate_cheat_sheets

router = APIRouter()


@router.post("/generate-cheat-sheets")
@router.post("/v1/generate-cheat-sheets")
async def generate_cheat_sheets_endpoint(
    req: GenerateCheatSheetsRequest,
    request: Request,
    token: str = Depends(verify_internal_token),
):
    result_data = await generate_cheat_sheets(req)
    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = (
        f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"
    )
    return make_envelope(True, data=result_data.model_dump())
