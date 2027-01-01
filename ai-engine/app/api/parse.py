from fastapi import APIRouter, Depends, File, Form, Request, UploadFile

from app.errors import make_envelope
from app.llm.factory import get_model_for_task
from app.prompts.parse import PROMPT_VERSION
from app.schemas.parse import ParseResponseData
from app.security import verify_internal_token
from app.services.cost_tracker import (
    check_and_record_user_upload,
    get_cached_parsed_file,
    usage_context,
)
from app.services.pdf_extractor import (
    _safe_unlink,
    extract_document_from_path_async,
    stream_upload_to_temp_file,
)
from app.services.syllabus_parser import parse_syllabus

router = APIRouter()


def _header_int(request: Request, name: str) -> int | None:
    raw = request.headers.get(name)
    if not raw:
        return None
    try:
        return int(raw.strip())
    except ValueError:
        return None


@router.post("/v1/parse-syllabus", response_model=dict)
@router.post("/parse-syllabus", response_model=dict)
async def parse_syllabus_endpoint(
    request: Request,
    file: UploadFile = File(...),
    course_name: str | None = Form(None, max_length=150),
    language_hint: str = Form("auto"),
    token: str = Depends(verify_internal_token),
):
    filename = file.filename or "upload.pdf"
    user_id = _header_int(request, "X-User-Id")
    course_id = _header_int(request, "X-Course-Id")
    temp_path: str | None = None
    try:
        temp_path, _total_bytes, file_sha256 = await stream_upload_to_temp_file(file, filename=filename)

        target_model = get_model_for_task("parse")
        cached = get_cached_parsed_file(file_sha256, target_model, PROMPT_VERSION)
        if cached is not None:
            result_data = ParseResponseData.model_validate(cached)
        else:
            check_and_record_user_upload(user_id, file_sha256)
            with usage_context(feature="parse", course_id=course_id, user_id=user_id):
                extracted = await extract_document_from_path_async(
                    temp_path,
                    filename=filename,
                    enable_ocr=True,
                    file_sha256=file_sha256,
                    course_id=course_id,
                )
                result_data = await parse_syllabus(
                    file_bytes=b"",
                    course_name=course_name,
                    language_hint=language_hint,
                    extracted_text=extracted.text,
                    pages=extracted.pages,
                    extraction_method=extracted.extraction_method,
                    filename=filename,
                    input_sha256=file_sha256,
                    chunks=extracted.chunks,
                    ocr_pages=extracted.ocr_pages,
                    extraction_warnings=extracted.warnings,
                )
    finally:
        await file.close()
        _safe_unlink(temp_path)

    result_data.meta.request_id = getattr(request.state, "request_id", "")
    request.state.token_usage = f"p={result_data.meta.usage.prompt_tokens} o={result_data.meta.usage.output_tokens}"
    return make_envelope(True, data=result_data.model_dump())
