import logging
import os

import httpx

from app.config import settings
from app.errors import AppError

logger = logging.getLogger(__name__)

OLE2_MAGIC_BYTES = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


def validate_ole2_ppt_file(file_path: str) -> None:
    """Validate OLE2 magic bytes and size limit before sending a legacy .ppt to Gotenberg."""
    max_bytes = max(1, settings.max_pdf_mb) * 1024 * 1024
    file_size = os.path.getsize(file_path)
    if file_size > max_bytes:
        raise AppError(
            status_code=413,
            error_code="FILE_TOO_LARGE",
            message=f"File exceeds limit of {settings.max_pdf_mb}MB",
        )
    try:
        with open(file_path, "rb") as f:
            header = f.read(8)
    except OSError as exc:
        raise AppError(
            status_code=422,
            error_code="PPT_INVALID_FILE",
            message=f"Could not read PowerPoint (.ppt) file: {exc!s}",
        ) from exc

    if header != OLE2_MAGIC_BYTES:
        raise AppError(
            status_code=422,
            error_code="PPT_INVALID_FILE",
            message="Uploaded .ppt file is invalid or corrupted (missing OLE2 header). Please save it as .pptx and re-upload.",
        )


async def convert_ppt_to_pdf_bytes(file_path: str, filename: str | None = None) -> bytes:
    """Convert a validated legacy .ppt file to PDF via the internal Gotenberg HTTP service."""
    validate_ole2_ppt_file(file_path)

    base_url = (settings.gotenberg_url or "").rstrip("/")
    if not base_url:
        raise AppError(
            status_code=503,
            error_code="CONVERTER_UNAVAILABLE",
            message="PowerPoint (.ppt) conversion service is temporarily unavailable. Please try again later or save the file as .pptx.",
        )

    endpoint = f"{base_url}/forms/libreoffice/convert"
    safe_name = os.path.basename(filename or "presentation.ppt") or "presentation.ppt"
    if not safe_name.lower().endswith((".ppt", ".pps")):
        safe_name = f"{safe_name}.ppt"

    timeout = httpx.Timeout(float(max(5, settings.gotenberg_timeout_seconds)))
    try:
        with open(file_path, "rb") as fh:
            files = {"files": (safe_name, fh, "application/vnd.ms-powerpoint")}
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.post(endpoint, files=files)
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        logger.warning("Gotenberg converter unavailable for %s: %s", safe_name, exc)
        raise AppError(
            status_code=503,
            error_code="CONVERTER_UNAVAILABLE",
            message="PowerPoint (.ppt) conversion service is temporarily unavailable. Please try again later or save the file as .pptx.",
        ) from exc

    if response.status_code != 200:
        logger.warning("Gotenberg returned HTTP %d for %s", response.status_code, safe_name)
        raise AppError(
            status_code=503,
            error_code="CONVERTER_UNAVAILABLE",
            message="PowerPoint (.ppt) conversion service is temporarily unavailable. Please try again later or save the file as .pptx.",
        )

    pdf_bytes = response.content or b""
    if not pdf_bytes.startswith(b"%PDF-"):
        raise AppError(
            status_code=503,
            error_code="CONVERTER_UNAVAILABLE",
            message="PowerPoint (.ppt) conversion service returned an invalid PDF. Please save the file as .pptx and try again.",
        )
    return pdf_bytes
