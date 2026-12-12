from fastapi import APIRouter, Depends, File, Request, UploadFile

from app.errors import make_envelope
from app.schemas.genie_chat import GenieChatRequest
from app.security import verify_internal_token
from app.services.genie_rag import answer_genie_question, extract_material_chunks

router = APIRouter()


@router.post("/genie-chat")
@router.post("/v1/genie-chat")
async def genie_chat_endpoint(
    req: GenieChatRequest,
    request: Request,
    token: str = Depends(verify_internal_token),
):
    result_data = await answer_genie_question(req)
    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = (
        f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"
    )
    return make_envelope(True, data=result_data.model_dump())


@router.post("/extract-material-text")
@router.post("/v1/extract-material-text")
async def extract_material_text_endpoint(
    file: UploadFile = File(...),
    token: str = Depends(verify_internal_token),
):
    file_bytes = await file.read()
    filename = file.filename or "material.pdf"
    result_data = extract_material_chunks(file_bytes, filename)
    return make_envelope(True, data=result_data.model_dump())
