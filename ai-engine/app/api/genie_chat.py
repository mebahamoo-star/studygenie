from fastapi import APIRouter, Depends, File, Request, UploadFile

from app.errors import make_envelope
from app.schemas.genie_chat import (
    ExtractMaterialChunkItem,
    ExtractMaterialTextResponseData,
    GenieChatRequest,
)
from app.security import verify_internal_token
from app.services.cost_tracker import usage_context
from app.services.genie_rag import answer_genie_question
from app.services.pdf_extractor import (
    _safe_unlink,
    extract_document_from_path_async,
    stream_upload_to_temp_file,
)

router = APIRouter()


def _header_int(request: Request, name: str) -> int | None:
    raw = request.headers.get(name)
    if not raw:
        return None
    try:
        return int(raw.strip())
    except ValueError:
        return None


@router.post("/genie-chat")
@router.post("/v1/genie-chat")
async def genie_chat_endpoint(
    req: GenieChatRequest,
    request: Request,
    token: str = Depends(verify_internal_token),
):
    user_id = _header_int(request, "X-User-Id")
    course_id = _header_int(request, "X-Course-Id") or req.course_id
    with usage_context(feature="genie", course_id=course_id, user_id=user_id):
        result_data = await answer_genie_question(req)
    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = (
        f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"
    )
    return make_envelope(True, data=result_data.model_dump())


@router.post("/extract-material-text")
@router.post("/v1/extract-material-text")
async def extract_material_text_endpoint(
    request: Request,
    file: UploadFile = File(...),
    token: str = Depends(verify_internal_token),
):
    filename = file.filename or "material.pdf"
    user_id = _header_int(request, "X-User-Id")
    course_id = _header_int(request, "X-Course-Id")
    temp_path: str | None = None
    try:
        temp_path, _total_bytes, file_sha256 = await stream_upload_to_temp_file(file, filename=filename)
        with usage_context(feature="extract_material", course_id=course_id, user_id=user_id):
            extracted = await extract_document_from_path_async(
                temp_path,
                filename=filename,
                enable_ocr=True,
                file_sha256=file_sha256,
                course_id=course_id,
            )
        limited_chunks = extracted.chunks[:120]
        result_data = ExtractMaterialTextResponseData(
            chunks=[c.text for c in limited_chunks],
            chunk_items=[
                ExtractMaterialChunkItem(
                    chunk_index=c.chunk_index,
                    page_number=c.page_number,
                    text=c.text,
                )
                for c in limited_chunks
            ],
            total_chars=len(extracted.text),
            pages=extracted.pages,
            ocr_pages=extracted.ocr_pages,
        )
    finally:
        await file.close()
        _safe_unlink(temp_path)
    return make_envelope(True, data=result_data.model_dump())
