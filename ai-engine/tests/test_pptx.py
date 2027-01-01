import io
import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

from app.config import settings
from app.errors import AppError
from app.services.pptx_extractor import extract_pptx_from_path_async


def _save_pptx(prs: Presentation, path) -> str:
    prs.save(str(path))
    return str(path)


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), color=(255, 255, 255))
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_pptx_text_only_and_tables(tmp_path):
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Linear Algebra"
    slide.placeholders[1].text = "Eigenvalues and eigenvectors"

    table_shape = slide.shapes.add_table(2, 2, Inches(1), Inches(3), Inches(4), Inches(1))
    table_shape.table.cell(0, 0).text = "Term"
    table_shape.table.cell(0, 1).text = "Meaning"
    table_shape.table.cell(1, 0).text = "Det"
    table_shape.table.cell(1, 1).text = "Determinant"

    path = _save_pptx(prs, tmp_path / "text_only.pptx")
    extracted = await extract_pptx_from_path_async(path, enable_ocr=False)

    assert extracted.extraction_method == "pptx_text"
    assert extracted.pages == 1
    assert "Linear Algebra" in extracted.text
    assert "Eigenvalues and eigenvectors" in extracted.text
    assert "Term | Meaning" in extracted.text
    assert "Det | Determinant" in extracted.text
    assert extracted.chunks[0].page_number == 1
    assert extracted.ocr_pages == 0


@pytest.mark.asyncio
async def test_pptx_speaker_notes_extracted(tmp_path):
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Operating Systems"
    slide.placeholders[1].text = "Virtual Memory"
    slide.notes_slide.notes_text_frame.text = "Remember page fault handling for the midterm."

    path = _save_pptx(prs, tmp_path / "notes.pptx")
    extracted = await extract_pptx_from_path_async(path, enable_ocr=False)

    assert "Speaker Notes: Remember page fault handling for the midterm." in extracted.text


@pytest.mark.asyncio
async def test_pptx_image_heavy_warns_when_ocr_off_and_uses_mock_when_on(tmp_path, monkeypatch):
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank layout
    img_stream = io.BytesIO(_make_png_bytes())
    slide.shapes.add_picture(img_stream, Inches(1), Inches(1), width=Inches(2))

    path = _save_pptx(prs, tmp_path / "images.pptx")

    # Default off: warns and makes 0 OCR calls
    monkeypatch.setattr(settings, "pptx_ocr_image_slides", False)
    res_off = await extract_pptx_from_path_async(path, enable_ocr=True)
    assert res_off.ocr_pages == 0
    assert any("image-only" in w for w in res_off.warnings)

    # On: calls mocked OCR provider
    monkeypatch.setattr(settings, "pptx_ocr_image_slides", True)
    mock_ocr = AsyncMock(return_value=("OCR text from slide diagram", {"prompt_tokens": 100, "output_tokens": 20}, "claude-haiku-5-5"))
    res_on = await extract_pptx_from_path_async(
        path,
        enable_ocr=True,
        ocr_provider=SimpleNamespace(ocr_image_bytes=mock_ocr),
    )
    assert mock_ocr.call_count == 1
    assert res_on.ocr_pages == 1
    assert "OCR text from slide diagram" in res_on.text
    assert res_on.extraction_method == "pptx_ocr"


@pytest.mark.asyncio
async def test_pptx_corrupted_file_rejected(tmp_path):
    bad = tmp_path / "corrupt.pptx"
    bad.write_bytes(b"not a zip file at all")

    with pytest.raises(AppError) as exc:
        await extract_pptx_from_path_async(str(bad))
    assert exc.value.status_code == 422
    assert exc.value.error_code == "PPTX_CORRUPTED"


@pytest.mark.asyncio
async def test_pptx_embedded_executable_rejected(tmp_path):
    prs = Presentation()
    prs.slides.add_slide(prs.slide_layouts[1]).shapes.title.text = "Slide"
    base = tmp_path / "base.pptx"
    prs.save(str(base))

    unsafe = tmp_path / "unsafe.pptx"
    with zipfile.ZipFile(base, "r") as zin, zipfile.ZipFile(unsafe, "w") as zout:
        for item in zin.infolist():
            zout.writestr(item, zin.read(item.filename))
        zout.writestr("ppt/embeddings/payload.exe", b"MZfake")

    with pytest.raises(AppError) as exc:
        await extract_pptx_from_path_async(str(unsafe))
    assert exc.value.status_code == 422
    assert exc.value.error_code == "PPTX_UNSAFE_ARCHIVE"


@pytest.mark.asyncio
async def test_pptx_zip_bomb_entry_count_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "max_pptx_zip_entries", 5)
    prs = Presentation()
    prs.slides.add_slide(prs.slide_layouts[1]).shapes.title.text = "Slide"
    path = _save_pptx(prs, tmp_path / "many_entries.pptx")

    with pytest.raises(AppError) as exc:
        await extract_pptx_from_path_async(path)
    assert exc.value.status_code == 422
    assert exc.value.error_code == "PPTX_UNSAFE_ARCHIVE"


@pytest.mark.asyncio
async def test_pptx_too_many_slides_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "max_pptx_slides", 2)
    prs = Presentation()
    for i in range(3):
        prs.slides.add_slide(prs.slide_layouts[1]).shapes.title.text = f"Slide {i + 1}"
    path = _save_pptx(prs, tmp_path / "too_many.pptx")

    with pytest.raises(AppError) as exc:
        await extract_pptx_from_path_async(path)
    assert exc.value.status_code == 422
    assert exc.value.error_code == "TOO_MANY_SLIDES"


@pytest.mark.asyncio
async def test_pptm_ignores_macros_and_extracts_text_and_notes(tmp_path):
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Macro Deck Title"
    slide.placeholders[1].text = "Safe body text"
    slide.notes_slide.notes_text_frame.text = "Safe speaker note"
    base = tmp_path / "base.pptx"
    prs.save(str(base))

    pptm = tmp_path / "lecture.pptm"
    with zipfile.ZipFile(base, "r") as zin, zipfile.ZipFile(pptm, "w") as zout:
        for item in zin.infolist():
            zout.writestr(item, zin.read(item.filename))
        zout.writestr("ppt/vbaProject.bin", b"FAKE_MACRO_BINARY")

    extracted = await extract_pptx_from_path_async(str(pptm), enable_ocr=False)
    assert "Macro Deck Title" in extracted.text
    assert "Safe body text" in extracted.text
    assert "Safe speaker note" in extracted.text
    assert "FAKE_MACRO_BINARY" not in extracted.text
    assert any("Macro parts detected" in w for w in extracted.warnings)
