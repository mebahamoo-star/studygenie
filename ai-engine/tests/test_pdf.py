import io
import os
import tempfile

import fitz
from fpdf import FPDF
import pytest
from starlette.datastructures import UploadFile

from app.config import settings
from app.errors import AppError
from app.services.pdf_extractor import (
    ExtractedPage,
    chunk_pages_with_overlap,
    extract_document_from_path_async,
    extract_pdf_content,
    stream_upload_to_temp_file,
)


def create_pdf(text="Hello", pages=1):
    pdf = FPDF()
    for _ in range(pages):
        pdf.add_page()
        pdf.set_font("Helvetica", size=12)
        pdf.cell(200, 10, text=text, new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())


def test_extract_pdf_valid():
    pdf_bytes = create_pdf("Valid PDF Text")
    text, num_pages, method = extract_pdf_content(pdf_bytes)
    assert num_pages == 1
    assert method == "pdf_vision"
    assert "Valid PDF Text" in text


def test_extract_pdf_too_large(monkeypatch):
    monkeypatch.setattr(settings, "max_pdf_mb", 0)
    with pytest.raises(AppError) as exc:
        extract_pdf_content(b"%PDF-1.4\n12345")
    assert exc.value.status_code == 413
    assert exc.value.error_code == "FILE_TOO_LARGE"


def test_not_a_pdf():
    with pytest.raises(AppError) as exc:
        extract_pdf_content(b"just text")
    assert exc.value.status_code == 415


def test_too_many_pages(monkeypatch):
    monkeypatch.setattr(settings, "max_pdf_pages", 1)
    pdf_bytes = create_pdf("Page", pages=2)
    with pytest.raises(AppError) as exc:
        extract_pdf_content(pdf_bytes)
    assert exc.value.status_code == 422
    assert exc.value.error_code == "TOO_MANY_PAGES"


def test_corrupted_pdf_returns_422():
    with pytest.raises(AppError) as exc:
        extract_pdf_content(b"%PDF-1.4\nnot-actually-valid-pdf-bytes", filename="broken.pdf")
    assert exc.value.status_code == 422
    assert exc.value.error_code == "PDF_CORRUPTED"


def test_encrypted_pdf_returns_422():
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Secret course chapter text that is long enough to pass threshold.")
    encrypted_bytes = doc.tobytes(
        encryption=fitz.PDF_ENCRYPT_AES_256,
        owner_pw="owner123",
        user_pw="student123",
    )
    doc.close()

    with pytest.raises(AppError) as exc:
        extract_pdf_content(encrypted_bytes, filename="locked.pdf")
    assert exc.value.status_code == 422
    assert exc.value.error_code == "PDF_ENCRYPTED"


def test_chunk_pages_with_overlap_tracks_page_number():
    p1 = ExtractedPage(
        page_number=1,
        text=("Paragraph one about Newton's laws and force. " * 25).strip()
        + "\n\n"
        + ("Paragraph two about mass and acceleration. " * 25).strip(),
    )
    p2 = ExtractedPage(
        page_number=2,
        text=("Paragraph three on page two about momentum and impulse. " * 20).strip(),
    )
    chunks = chunk_pages_with_overlap([p1, p2], target_chars=1200, overlap_chars=150)
    assert len(chunks) >= 3
    assert chunks[0].page_number == 1
    assert any(c.page_number == 2 for c in chunks)
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))


@pytest.mark.asyncio
async def test_hybrid_ocr_for_scanned_page(monkeypatch):
    class FakeGeminiOCR:
        def __init__(self):
            self.calls: list[tuple[int, bytes, str]] = []

        async def ocr_image_bytes(self, image_bytes: bytes, mime_type: str = "image/jpeg", model=None, prompt=None, page_number=None):
            self.calls.append((page_number, image_bytes, mime_type))
            return "Scanned page OCR text: Ohm's law V = IR and المقاومة الكهربائية.", {"prompt_tokens": 10, "output_tokens": 10}, "fake-gemini"

    doc = fitz.open()
    p1 = doc.new_page()
    long_p1 = "Page 1 native digital text explaining voltage, current, and basic electric circuits clearly. " * 25
    p1.insert_textbox(fitz.Rect(50, 50, 550, 780), long_p1)
    doc.new_page()  # Page 2 has no text (< 30 chars) -> triggers OCR
    fd, temp_path = tempfile.mkstemp(prefix="sg_test_hybrid_", suffix=".pdf")
    os.close(fd)
    try:
        doc.save(temp_path)
        doc.close()

        ocr_client = FakeGeminiOCR()
        extracted = await extract_document_from_path_async(
            temp_path,
            filename="hybrid.pdf",
            enable_ocr=True,
            gemini_provider=ocr_client,
        )
        assert extracted.pages == 2
        assert extracted.ocr_pages == 1
        assert extracted.extraction_method == "pdf_hybrid_ocr"
        assert len(ocr_client.calls) == 1
        assert ocr_client.calls[0][0] == 2
        assert ocr_client.calls[0][2] == "image/jpeg"
        assert ocr_client.calls[0][1].startswith(b"\xff\xd8")  # JPEG magic bytes
        assert "Ohm's law" in extracted.text
        assert "المقاومة الكهربائية" in extracted.text
        assert any(c.page_number == 2 for c in extracted.chunks)
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


@pytest.mark.asyncio
async def test_stream_upload_to_temp_file_enforces_limit_and_cleans_up():
    upload = UploadFile(file=io.BytesIO(b"hello world" * 100), filename="chapter.pdf")
    temp_path, total, digest = await stream_upload_to_temp_file(upload, max_mb=1)
    try:
        assert total == 1100
        assert len(digest) == 64
        assert os.path.exists(temp_path)
    finally:
        os.unlink(temp_path)
    assert not os.path.exists(temp_path)

    # Exceeding limit raises 413 and leaves no leaked temp file
    too_big = UploadFile(file=io.BytesIO(b"x" * 10), filename="big.pdf")
    with pytest.raises(AppError) as exc:
        await stream_upload_to_temp_file(too_big, max_mb=0)
    assert exc.value.status_code == 413
