import asyncio
from dataclasses import dataclass, field
import hashlib
import io
import logging
import os
from pathlib import Path
import re
import struct
import tempfile

import fitz  # PyMuPDF
from PIL import Image
from pptx import Presentation

from app.config import settings
from app.errors import AppError

logger = logging.getLogger(__name__)

_UPLOAD_STREAM_CHUNK_BYTES = 1024 * 1024  # 1 MB


@dataclass
class ExtractedPage:
    page_number: int
    text: str
    used_ocr: bool = False


@dataclass
class ExtractedChunk:
    chunk_index: int
    page_number: int
    text: str


@dataclass
class ExtractedDocument:
    text: str
    pages: int
    extraction_method: str
    chunks: list[ExtractedChunk] = field(default_factory=list)
    ocr_pages: int = 0
    warnings: list[str] = field(default_factory=list)


def _clean_structured_text(raw_text: str) -> str:
    """Cleans up document text while preserving headings, slide boundaries, and paragraphs."""
    if not raw_text:
        return ""
    lines = []
    for line in raw_text.splitlines():
        cleaned = re.sub(r"[ \t]+", " ", line).strip()
        lines.append(cleaned)
    combined = "\n".join(lines)
    combined = re.sub(r"\n{3,}", "\n\n", combined)
    return combined.strip()


def _safe_unlink(path: str | None) -> None:
    if not path:
        return
    try:
        if os.path.exists(path):
            os.unlink(path)
    except OSError as exc:
        logger.warning("Failed to delete temp file %s: %s", path, exc)


async def stream_upload_to_temp_file(
    upload_file,
    *,
    filename: str | None = None,
    max_mb: int | None = None,
) -> tuple[str, int, str]:
    """Stream a FastAPI UploadFile to a temporary file on disk without loading it into RAM.

    Returns (temp_path, total_bytes, sha256_hex).
    Raises AppError(413) if the file exceeds max_mb and always removes the temp file on failure.
    """
    effective_max_mb = settings.max_pdf_mb if max_mb is None else max_mb
    max_bytes = effective_max_mb * 1024 * 1024 if effective_max_mb > 0 else 0
    suffix = Path(filename or getattr(upload_file, "filename", "") or "upload.pdf").suffix or ".bin"

    fd, temp_path = tempfile.mkstemp(prefix="sg_upload_", suffix=suffix)
    hasher = hashlib.sha256()
    total_bytes = 0
    try:
        with os.fdopen(fd, "wb") as tmp:
            while True:
                chunk = await upload_file.read(_UPLOAD_STREAM_CHUNK_BYTES)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise AppError(
                        status_code=413,
                        error_code="FILE_TOO_LARGE",
                        message=f"File exceeds limit of {effective_max_mb}MB",
                    )
                tmp.write(chunk)
                hasher.update(chunk)
        return temp_path, total_bytes, hasher.hexdigest()
    except Exception:
        _safe_unlink(temp_path)
        raise


def _check_size_limit(size_bytes: int, max_mb: int | None = None) -> None:
    effective_max_mb = settings.max_pdf_mb if max_mb is None else max_mb
    max_bytes = effective_max_mb * 1024 * 1024 if effective_max_mb > 0 else 0
    if size_bytes > max_bytes:
        raise AppError(
            status_code=413,
            error_code="FILE_TOO_LARGE",
            message=f"File exceeds limit of {effective_max_mb}MB",
        )


def _render_page_to_jpeg_bytes(page: fitz.Page, dpi: int | None = None, quality: int | None = None) -> bytes:
    """Render a PDF page to a compressed grayscale JPEG to minimize OCR payload size."""
    render_dpi = dpi or settings.ocr_render_dpi
    jpeg_quality = quality or settings.ocr_jpeg_quality
    pix = page.get_pixmap(dpi=render_dpi, colorspace=fitz.csGRAY, alpha=False)
    try:
        img = Image.frombytes("L", [pix.width, pix.height], pix.samples)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
        return buf.getvalue()
    finally:
        pix = None


def _split_oversized_paragraph(para: str, max_chars: int) -> list[str]:
    """Split a paragraph larger than max_chars on sentence or whitespace boundaries."""
    parts: list[str] = []
    start = 0
    length = len(para)
    while start < length:
        end = min(length, start + max_chars)
        if end < length:
            window = para[start:end]
            cut = -1
            for sep in (". ", "! ", "? ", "؟ ", "; ", "\n", " "):
                pos = window.rfind(sep)
                if pos > max_chars // 2:
                    cut = pos + len(sep)
                    break
            if cut > 0:
                end = start + cut
        piece = para[start:end].strip()
        if piece:
            parts.append(piece)
        start = end
    return parts


def _tail_overlap(text: str, overlap_chars: int) -> str:
    if overlap_chars <= 0 or not text:
        return ""
    if len(text) <= overlap_chars:
        return text
    tail = text[-overlap_chars:]
    space_idx = tail.find(" ")
    if 0 < space_idx < len(tail) - 10:
        tail = tail[space_idx + 1 :]
    return tail.strip()


def chunk_pages_with_overlap(
    pages: list[ExtractedPage],
    *,
    target_chars: int | None = None,
    overlap_chars: int | None = None,
) -> list[ExtractedChunk]:
    """Split extracted pages into clean overlapping chunks while tracking page_number metadata."""
    chunk_size = max(200, target_chars or settings.chunk_target_chars)
    overlap = max(0, min(chunk_size // 3, overlap_chars if overlap_chars is not None else settings.chunk_overlap_chars))

    chunks: list[ExtractedChunk] = []
    buf = ""
    buf_page = 1

    for page in pages:
        cleaned_page = _clean_structured_text(page.text)
        if not cleaned_page:
            continue

        paragraphs = [p.strip() for p in cleaned_page.split("\n\n") if p.strip()]
        units: list[str] = []
        for para in paragraphs:
            if len(para) <= chunk_size:
                units.append(para)
            else:
                units.extend(_split_oversized_paragraph(para, chunk_size))

        if buf and buf_page != page.page_number:
            chunks.append(ExtractedChunk(chunk_index=len(chunks), page_number=buf_page, text=buf))
            carry = _tail_overlap(buf, overlap)
            buf = ""
            buf_page = page.page_number
        else:
            carry = ""

        for unit in units:
            if not buf:
                if carry and len(carry) + 2 + len(unit) <= chunk_size:
                    buf = f"{carry}\n\n{unit}"
                else:
                    buf = unit
                carry = ""
                buf_page = page.page_number
                continue

            if len(buf) + 2 + len(unit) <= chunk_size:
                buf = f"{buf}\n\n{unit}"
            else:
                chunks.append(ExtractedChunk(chunk_index=len(chunks), page_number=buf_page, text=buf))
                next_carry = _tail_overlap(buf, overlap)
                if next_carry and len(next_carry) + 2 + len(unit) <= chunk_size:
                    buf = f"{next_carry}\n\n{unit}"
                else:
                    buf = unit
                buf_page = page.page_number

    if buf.strip():
        chunks.append(ExtractedChunk(chunk_index=len(chunks), page_number=buf_page, text=buf.strip()))

    return chunks


def _read_ole2_stream(file_bytes: bytes, target_name: str) -> bytes | None:
    """Minimal pure-Python OLE2 Compound File stream reader."""
    if len(file_bytes) < 512 or file_bytes[:8] != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return None
    sector_shift = struct.unpack_from("<H", file_bytes, 30)[0]
    sector_size = 1 << sector_shift
    if sector_size < 64 or sector_size > 4096:
        return None

    first_dir_sec = struct.unpack_from("<I", file_bytes, 48)[0]
    difat = list(struct.unpack_from("<109I", file_bytes, 76))
    fat_sectors = [s for s in difat if s < 0xFFFFFFFC]

    fat: list[int] = []
    for sec in fat_sectors:
        off = (sec + 1) * sector_size
        if off + sector_size <= len(file_bytes):
            fat.extend(struct.unpack_from(f"<{sector_size // 4}I", file_bytes, off))

    def read_chain(start_sec: int, max_bytes: int | None = None) -> bytes:
        chunks = []
        sec = start_sec
        seen = set()
        total = 0
        while sec < 0xFFFFFFFC and sec not in seen and sec < len(fat):
            seen.add(sec)
            off = (sec + 1) * sector_size
            if off + sector_size > len(file_bytes):
                break
            chunks.append(file_bytes[off : off + sector_size])
            total += sector_size
            if max_bytes is not None and total >= max_bytes:
                break
            sec = fat[sec]
        data = b"".join(chunks)
        return data[:max_bytes] if max_bytes is not None else data

    dir_data = read_chain(first_dir_sec)
    target_lower = target_name.lower()
    for off in range(0, len(dir_data) - 127, 128):
        name_len = struct.unpack_from("<H", dir_data, off + 64)[0]
        obj_type = dir_data[off + 66]
        if obj_type != 2 or name_len < 2 or name_len > 64:
            continue
        name = dir_data[off : off + name_len - 2].decode("utf-16le", errors="ignore")
        if name.lower() == target_lower:
            start_sec = struct.unpack_from("<I", dir_data, off + 116)[0]
            stream_size = struct.unpack_from("<I", dir_data, off + 120)[0]
            return read_chain(start_sec, stream_size)
    return None


def _count_ppt_slides(file_bytes: bytes) -> int:
    """Counts slides in a legacy .ppt (MS-PPT OLE2) file, defaulting to 1 if unreadable."""
    try:
        ppt_stream = _read_ole2_stream(file_bytes, "PowerPoint Document")
        if ppt_stream and len(ppt_stream) >= 8:
            def scan_records(buf: bytes, start: int, end: int) -> int:
                pos = start
                while pos + 8 <= end:
                    ver_inst, rec_type, rec_len = struct.unpack_from("<HHI", buf, pos)
                    rec_ver = ver_inst & 0x0F
                    rec_inst = (ver_inst >> 4) & 0x0FFF
                    body_start = pos + 8
                    body_end = min(end, body_start + rec_len)
                    if rec_type == 0x0FF0 and rec_inst == 0:
                        count = 0
                        cpos = body_start
                        while cpos + 8 <= body_end:
                            _, c_type, c_len = struct.unpack_from("<HHI", buf, cpos)
                            if c_type == 0x03F3:
                                count += 1
                            cpos += 8 + c_len
                        if count > 0:
                            return count
                    if rec_ver == 0x0F and body_end > body_start:
                        found = scan_records(buf, body_start, body_end)
                        if found > 0:
                            return found
                    pos = body_end if rec_len > 0 else pos + 8
                return 0

            slides = scan_records(ppt_stream, 0, len(ppt_stream))
            if slides > 0:
                return slides
    except Exception:
        pass
    return 1


def _is_pdf_header(file_path: str, filename: str | None) -> bool:
    lower_filename = (filename or "").lower()
    if lower_filename.endswith(".pdf"):
        return True
    try:
        with open(file_path, "rb") as f:
            return f.read(5).startswith(b"%PDF-")
    except OSError:
        return False


def _is_pptx_file(file_path: str, filename: str | None) -> bool:
    lower_filename = (filename or "").lower()
    if lower_filename.endswith((".pptx", ".ppsx", ".potx", ".pptm")):
        return True
    try:
        with open(file_path, "rb") as f:
            header = f.read(5)
            return header.startswith(b"PK\x03\x04") and not header.startswith(b"%PDF-")
    except OSError:
        return False


def _extract_pptx_from_path(file_path: str) -> ExtractedDocument:
    prs = Presentation(file_path)
    num_slides = len(prs.slides)
    if num_slides > 150:
        raise AppError(
            status_code=422,
            error_code="TOO_MANY_SLIDES",
            message=f"Presentation has {num_slides} slides, max is 150",
        )

    pages: list[ExtractedPage] = []
    for idx, slide in enumerate(prs.slides):
        slide_texts = []
        if slide.shapes.title and slide.shapes.title.text:
            title_text = slide.shapes.title.text.strip()
            if title_text:
                slide_texts.append(f"--- Slide {idx + 1}: {title_text} ---")
        else:
            slide_texts.append(f"--- Slide {idx + 1} ---")

        for shape in slide.shapes:
            if shape.has_text_frame and shape != slide.shapes.title:
                for paragraph in shape.text_frame.paragraphs:
                    p_text = paragraph.text.strip()
                    if p_text and p_text not in slide_texts:
                        slide_texts.append(p_text)
            if shape.has_table:
                for row in shape.table.rows:
                    row_text = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if row_text:
                        slide_texts.append(" | ".join(row_text))

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                slide_texts.append(f"Speaker Notes: {notes}")

        pages.append(ExtractedPage(page_number=idx + 1, text="\n".join(slide_texts)))

    full_text = _clean_structured_text("\n\n".join(p.text for p in pages))
    if len(full_text) < 20:
        full_text = f"PowerPoint presentation with {num_slides} slides."
    chunks = chunk_pages_with_overlap(pages)
    return ExtractedDocument(
        text=full_text,
        pages=max(1, num_slides),
        extraction_method="pptx_text",
        chunks=chunks,
    )


def _open_pdf_document(file_path: str) -> fitz.Document:
    try:
        doc = fitz.open(file_path)
    except Exception as exc:
        raise AppError(
            status_code=422,
            error_code="PDF_CORRUPTED",
            message=f"Could not open PDF (file may be corrupted): {exc!s}",
        ) from exc

    if doc.is_encrypted or doc.needs_pass:
        doc.close()
        raise AppError(
            status_code=422,
            error_code="PDF_ENCRYPTED",
            message="PDF is password-protected or encrypted. Please upload an unlocked PDF.",
        )

    num_pages = doc.page_count
    if num_pages <= 0:
        doc.close()
        raise AppError(
            status_code=422,
            error_code="PDF_CORRUPTED",
            message="PDF contains no readable pages.",
        )
    if num_pages > settings.max_pdf_pages:
        doc.close()
        raise AppError(
            status_code=422,
            error_code="TOO_MANY_PAGES",
            message=f"PDF has {num_pages} pages, max is {settings.max_pdf_pages}",
        )
    return doc


def _ocr_single_page_sync_guard(ocr_provider, page_number: int, jpeg_bytes: bytes, ocr_model: str | None = None):
    return ocr_provider.ocr_image_bytes(
        image_bytes=jpeg_bytes,
        mime_type="image/jpeg",
        model=ocr_model,
        page_number=page_number,
    )


async def extract_document_from_path_async(
    file_path: str,
    filename: str | None = None,
    *,
    enable_ocr: bool = True,
    gemini_provider=None,
    ocr_provider=None,
    file_sha256: str | None = None,
    course_id: int | None = None,
) -> ExtractedDocument:
    """Extract text & overlapping chunks from a file on disk using PyMuPDF page-by-page + Gemini OCR fallback."""
    file_size = os.path.getsize(file_path)
    _check_size_limit(file_size)

    lower_filename = (filename or "").lower()

    # 1. PowerPoint (.pptx / .pptm / .ppsx / .potx)
    if _is_pptx_file(file_path, filename):
        from app.services.pptx_extractor import extract_pptx_from_path_async

        return await extract_pptx_from_path_async(
            file_path,
            enable_ocr=enable_ocr,
            ocr_provider=ocr_provider,
            file_sha256=file_sha256,
            course_id=course_id,
        )

    # 2. Legacy PowerPoint (.ppt / .pps) -> Gotenberg HTTP converter -> existing PDF path
    if lower_filename.endswith((".ppt", ".pps")):
        from app.services.ppt_converter import convert_ppt_to_pdf_bytes

        pdf_bytes = await convert_ppt_to_pdf_bytes(file_path, filename=filename)
        fd, converted_path = tempfile.mkstemp(prefix="sg_ppt_pdf_", suffix=".pdf")
        try:
            with os.fdopen(fd, "wb") as out:
                out.write(pdf_bytes)
            converted_name = (os.path.splitext(filename or "presentation.ppt")[0] or "presentation") + ".pdf"
            return await extract_document_from_path_async(
                converted_path,
                filename=converted_name,
                enable_ocr=enable_ocr,
                gemini_provider=gemini_provider,
                ocr_provider=ocr_provider,
                file_sha256=file_sha256,
                course_id=course_id,
            )
        finally:
            if os.path.exists(converted_path):
                try:
                    os.unlink(converted_path)
                except OSError:
                    pass

    # 3. PDF (PyMuPDF page-by-page + Gemini Vision OCR for scanned pages)
    if _is_pdf_header(file_path, filename):
        doc = _open_pdf_document(file_path)
        pages: list[ExtractedPage] = []
        scanned_indices: list[int] = []
        warnings: list[str] = []
        ocr_pages_count = 0

        try:
            num_pages = doc.page_count
            for idx in range(num_pages):
                page = doc.load_page(idx)
                try:
                    raw_text = page.get_text("text") or ""
                except Exception as exc:
                    warnings.append(f"Failed text extraction on page {idx + 1}: {exc!s}")
                    raw_text = ""

                cleaned_page = _clean_structured_text(raw_text)
                if len(cleaned_page) < settings.ocr_min_page_chars:
                    scanned_indices.append(idx)
                pages.append(ExtractedPage(page_number=idx + 1, text=cleaned_page, used_ocr=False))

            # Hybrid OCR step for scanned pages in small batches with pre-flight limits & page resume cache
            if scanned_indices and enable_ocr:
                from app.services.cost_tracker import (
                    LIMIT_ERROR_CODES,
                    estimate_and_check_pdf_preflight,
                    get_cached_ocr_pages,
                    save_cached_ocr_page,
                    usage_context,
                )
                from app.llm.factory import get_model_for_task

                if len(scanned_indices) > settings.max_ocr_pages:
                    raise AppError(
                        status_code=422,
                        error_code="OCR_PAGE_LIMIT_EXCEEDED",
                        message=f"PDF has {len(scanned_indices)} scanned pages, which exceeds the maximum of {settings.max_ocr_pages} OCR pages.",
                    )

                provider = ocr_provider or gemini_provider
                ocr_model: str | None = None
                if provider is None:
                    from app.llm.factory import get_ocr_provider

                    resolved_ocr = get_ocr_provider()
                    if resolved_ocr is not None:
                        provider, ocr_model = resolved_ocr

                if provider is not None:
                    eff_ocr_model = ocr_model or settings.claude_model_ocr or settings.claude_model_fast
                    ocr_prompt_ver = "ocr-v1"
                    cached_pages = (
                        get_cached_ocr_pages(file_sha256, eff_ocr_model, ocr_prompt_ver)
                        if file_sha256
                        else {}
                    )
                    remaining_indices: list[int] = []
                    for p_idx in scanned_indices:
                        cached_txt = cached_pages.get(p_idx + 1)
                        if cached_txt:
                            pages[p_idx].text = cached_txt
                            pages[p_idx].used_ocr = True
                            ocr_pages_count += 1
                        else:
                            remaining_indices.append(p_idx)

                    if remaining_indices:
                        parse_model = get_model_for_task("parse")
                        text_chars_so_far = sum(len(p.text) for p in pages)
                        # Only run budget pre-flight when using priced models (skip for Fake/unconfigured tests)
                        if not eff_ocr_model.startswith("fake") and provider.__class__.__name__ == "AnthropicProvider":
                            estimate_and_check_pdf_preflight(
                                scanned_pages=len(remaining_indices),
                                text_chars=text_chars_so_far,
                                parse_model=parse_model,
                                ocr_model=eff_ocr_model,
                                course_id=course_id,
                            )

                        batch_size = max(1, settings.ocr_batch_size)
                        from app.services.cost_tracker import current_usage_context

                        _, ctx_course, ctx_user = current_usage_context()
                        eff_course = course_id if course_id is not None else ctx_course
                        with usage_context(feature="ocr", course_id=eff_course, user_id=ctx_user):
                            for b_start in range(0, len(remaining_indices), batch_size):
                                batch_idxs = remaining_indices[b_start : b_start + batch_size]
                                tasks = []
                                for p_idx in batch_idxs:
                                    page = doc.load_page(p_idx)
                                    jpeg_bytes = _render_page_to_jpeg_bytes(page)
                                    tasks.append(_ocr_single_page_sync_guard(provider, p_idx + 1, jpeg_bytes, ocr_model=ocr_model))

                                results = await asyncio.gather(*tasks, return_exceptions=True)
                                for p_idx, res in zip(batch_idxs, results):
                                    if isinstance(res, AppError) and res.error_code in LIMIT_ERROR_CODES:
                                        raise res
                                    if isinstance(res, Exception):
                                        logger.warning("OCR failed for page %d of %s: %s", p_idx + 1, filename, res)
                                        warnings.append(f"OCR failed on scanned page {p_idx + 1}: {res!s}")
                                        continue
                                    ocr_text = _clean_structured_text(res[0])
                                    if ocr_text:
                                        pages[p_idx].text = ocr_text
                                        pages[p_idx].used_ocr = True
                                        ocr_pages_count += 1
                                        if file_sha256:
                                            save_cached_ocr_page(file_sha256, p_idx + 1, eff_ocr_model, ocr_prompt_ver, ocr_text)
                elif scanned_indices:
                    warnings.append(
                        f"{len(scanned_indices)} scanned page(s) detected, but no OCR API key (ANTHROPIC_API_KEY/GEMINI_API_KEY) is configured."
                    )

            combined_text = _clean_structured_text("\n\n".join(p.text for p in pages if p.text))
            chunks = chunk_pages_with_overlap(pages)
            if ocr_pages_count > 0 and ocr_pages_count < num_pages:
                method = "pdf_hybrid_ocr"
            elif ocr_pages_count > 0:
                method = "pdf_ocr"
            elif len(combined_text) < settings.min_text_chars_for_text_mode:
                method = "pdf_vision"
            else:
                method = "pdf"

            return ExtractedDocument(
                text=combined_text,
                pages=num_pages,
                extraction_method=method,
                chunks=chunks,
                ocr_pages=ocr_pages_count,
                warnings=warnings,
            )
        finally:
            doc.close()

    # 4. Plain text / markdown / csv
    if lower_filename.endswith((".txt", ".md", ".csv")):
        try:
            with open(file_path, "rb") as f:
                text = _clean_structured_text(f.read().decode("utf-8", errors="ignore"))
            pages = [ExtractedPage(page_number=1, text=text)]
            return ExtractedDocument(
                text=text,
                pages=1,
                extraction_method="text",
                chunks=chunk_pages_with_overlap(pages),
            )
        except Exception:
            pass

    raise AppError(
        status_code=415,
        error_code="UNSUPPORTED_FORMAT",
        message="Unsupported file type. Please upload a PDF (.pdf) or PowerPoint (.pptx, .ppt) presentation.",
    )


def extract_document_content(file_bytes: bytes, filename: str | None = None) -> tuple[str, int, str]:
    """Backward-compatible in-memory extraction wrapper (writes to a temp file and cleans up in finally)."""
    _check_size_limit(len(file_bytes))
    suffix = Path(filename or "upload.pdf").suffix or (".pdf" if file_bytes.startswith(b"%PDF-") else ".bin")
    fd, temp_path = tempfile.mkstemp(prefix="sg_bytes_", suffix=suffix)
    try:
        with os.fdopen(fd, "wb") as tmp:
            tmp.write(file_bytes)
        doc = asyncio.run(extract_document_from_path_async(temp_path, filename=filename, enable_ocr=False))
        return doc.text, doc.pages, doc.extraction_method
    finally:
        _safe_unlink(temp_path)


def extract_pdf_content(file_bytes: bytes, filename: str | None = None) -> tuple[str, int, str]:
    """Backward compatibility wrapper."""
    return extract_document_content(file_bytes, filename)
