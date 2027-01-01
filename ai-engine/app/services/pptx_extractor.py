import asyncio
import logging
import os
import zipfile

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from app.config import settings
from app.errors import AppError

logger = logging.getLogger(__name__)

REQUIRED_OOXML_PARTS = frozenset(
    {
        "[Content_Types].xml",
        "_rels/.rels",
        "ppt/presentation.xml",
    }
)

FORBIDDEN_EMBEDDED_EXTENSIONS = (
    ".exe",
    ".dll",
    ".bat",
    ".cmd",
    ".ps1",
    ".vbs",
    ".js",
    ".jse",
    ".scr",
    ".msi",
    ".com",
    ".pif",
    ".hta",
)

MACRO_MARKERS = (
    "vbaproject.bin",
    "vbadata.xml",
    "activex/",
)


def validate_pptx_archive(file_path: str) -> bool:
    """Validate that file_path is a safe OOXML PowerPoint ZIP archive.

    Returns True if macro parts were detected (never read or executed).
    Raises AppError(422) for corrupted, non-OOXML, zip-bomb, or executable-bearing archives.
    """
    max_entries = max(1, settings.max_pptx_zip_entries)
    max_uncompressed = max(1, settings.max_pptx_uncompressed_mb) * 1024 * 1024
    max_ratio = max(1, settings.max_pptx_compression_ratio)

    try:
        with zipfile.ZipFile(file_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > max_entries:
                raise AppError(
                    status_code=422,
                    error_code="PPTX_UNSAFE_ARCHIVE",
                    message=f"Presentation archive has too many entries ({len(infos)}, max {max_entries}).",
                )

            names = {info.filename.replace("\\", "/") for info in infos}
            missing = REQUIRED_OOXML_PARTS - names
            if missing:
                raise AppError(
                    status_code=422,
                    error_code="PPTX_CORRUPTED",
                    message="Uploaded file is not a valid PowerPoint (.pptx/.pptm) presentation.",
                )

            total_uncompressed = 0
            has_macros = False
            for info in infos:
                lower = info.filename.replace("\\", "/").lower()
                if lower.endswith(FORBIDDEN_EMBEDDED_EXTENSIONS) and (
                    "embeddings/" in lower or not lower.endswith(".xml")
                ):
                    raise AppError(
                        status_code=422,
                        error_code="PPTX_UNSAFE_ARCHIVE",
                        message="Presentation contains a forbidden embedded executable file.",
                    )

                if any(marker in lower for marker in MACRO_MARKERS):
                    has_macros = True

                total_uncompressed += max(0, info.file_size)
                if total_uncompressed > max_uncompressed:
                    raise AppError(
                        status_code=422,
                        error_code="PPTX_UNSAFE_ARCHIVE",
                        message=f"Presentation uncompressed size exceeds limit of {settings.max_pptx_uncompressed_mb} MB.",
                    )

                if info.compress_size > 0 and (info.file_size / info.compress_size) > max_ratio:
                    raise AppError(
                        status_code=422,
                        error_code="PPTX_UNSAFE_ARCHIVE",
                        message="Presentation archive compression ratio exceeds safe limits.",
                    )

            return has_macros
    except AppError:
        raise
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise AppError(
            status_code=422,
            error_code="PPTX_CORRUPTED",
            message=f"Could not open PowerPoint file (file may be corrupted): {exc!s}",
        ) from exc


def _extract_shape_text(shape, title_shape, slide_texts: list[str], image_blobs: list[tuple[bytes, str]]) -> None:
    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for child in shape.shapes:
            _extract_shape_text(child, title_shape, slide_texts, image_blobs)
        return

    if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
        try:
            img = shape.image
            if img and img.blob:
                mime = img.content_type or "image/jpeg"
                image_blobs.append((img.blob, mime))
        except Exception:
            pass
        return

    if getattr(shape, "has_text_frame", False) and shape != title_shape:
        for paragraph in shape.text_frame.paragraphs:
            p_text = paragraph.text.strip()
            if p_text and p_text not in slide_texts:
                slide_texts.append(p_text)

    if getattr(shape, "has_table", False):
        for row in shape.table.rows:
            row_text = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if row_text:
                slide_texts.append(" | ".join(row_text))


async def extract_pptx_from_path_async(
    file_path: str,
    *,
    enable_ocr: bool = True,
    ocr_provider=None,
    file_sha256: str | None = None,
    course_id: int | None = None,
):
    """Validate and extract text, tables, speaker notes (and optional image OCR) from .pptx/.pptm."""
    from app.services.pdf_extractor import (
        ExtractedDocument,
        ExtractedPage,
        _clean_structured_text,
        chunk_pages_with_overlap,
    )

    warnings: list[str] = []
    has_macros = validate_pptx_archive(file_path)
    if has_macros:
        warnings.append("Macro parts detected in presentation and ignored; only text and notes were extracted.")
        logger.warning("pptx_macros_ignored path=%s", os.path.basename(file_path))

    try:
        prs = Presentation(file_path)
    except Exception as exc:
        raise AppError(
            status_code=422,
            error_code="PPTX_CORRUPTED",
            message=f"Could not parse PowerPoint presentation: {exc!s}",
        ) from exc

    num_slides = len(prs.slides)
    if num_slides > settings.max_pptx_slides:
        raise AppError(
            status_code=422,
            error_code="TOO_MANY_SLIDES",
            message=f"Presentation has {num_slides} slides, max is {settings.max_pptx_slides}",
        )

    pages: list[ExtractedPage] = []
    image_heavy_slides: list[tuple[int, list[tuple[bytes, str]]]] = []

    for idx, slide in enumerate(prs.slides):
        slide_num = idx + 1
        slide_texts: list[str] = []
        image_blobs: list[tuple[bytes, str]] = []

        title_shape = slide.shapes.title
        if title_shape and title_shape.text and title_shape.text.strip():
            slide_texts.append(f"--- Slide {slide_num}: {title_shape.text.strip()} ---")
        else:
            slide_texts.append(f"--- Slide {slide_num} ---")

        for shape in slide.shapes:
            _extract_shape_text(shape, title_shape, slide_texts, image_blobs)

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                slide_texts.append(f"Speaker Notes: {notes}")

        body_text = "\n".join(slide_texts)
        content_only_len = len("".join(s for s in slide_texts[1:]).strip())
        if image_blobs and content_only_len < settings.pptx_min_slide_chars:
            image_heavy_slides.append((slide_num, image_blobs))

        pages.append(ExtractedPage(page_number=slide_num, text=body_text))

    ocr_pages_count = 0
    if image_heavy_slides:
        if enable_ocr and settings.pptx_ocr_image_slides:
            provider = ocr_provider
            ocr_model: str | None = None
            if provider is None:
                from app.llm.factory import get_ocr_provider

                resolved = get_ocr_provider()
                if resolved is not None:
                    provider, ocr_model = resolved

            if provider is not None:
                from app.services.cost_tracker import current_usage_context, usage_context

                _, ctx_course, ctx_user = current_usage_context()
                eff_course = course_id if course_id is not None else ctx_course
                with usage_context(feature="ocr", course_id=eff_course, user_id=ctx_user):
                    for slide_num, blobs in image_heavy_slides:
                        ocr_texts: list[str] = []
                        for blob, mime in blobs:
                            try:
                                text, _usage, _model = await provider.ocr_image_bytes(
                                    image_bytes=blob,
                                    mime_type=mime,
                                    model=ocr_model,
                                    page_number=slide_num,
                                )
                                if text and text.strip():
                                    ocr_texts.append(text.strip())
                            except AppError:
                                raise
                            except Exception as exc:
                                logger.warning("Slide %d OCR failed: %s", slide_num, exc)
                        if ocr_texts:
                            pages[slide_num - 1].text += "\n" + "\n".join(ocr_texts)
                            ocr_pages_count += 1
            else:
                warnings.append(
                    f"{len(image_heavy_slides)} image-only slide(s) detected, but no OCR provider is configured."
                )
        else:
            warnings.append(
                f"{len(image_heavy_slides)} image-only slide(s) had little extractable text."
            )

    full_text = _clean_structured_text("\n\n".join(p.text for p in pages))
    if len(full_text) < 20:
        full_text = f"PowerPoint presentation with {num_slides} slides."
    chunks = chunk_pages_with_overlap(pages)
    return ExtractedDocument(
        text=full_text,
        pages=max(1, num_slides),
        extraction_method="pptx_ocr" if ocr_pages_count > 0 else "pptx_text",
        chunks=chunks,
        ocr_pages=ocr_pages_count,
        warnings=warnings,
    )
