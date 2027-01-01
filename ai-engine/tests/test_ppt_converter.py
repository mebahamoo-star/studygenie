import fitz
import httpx
import pytest
import respx

from app.config import settings
from app.errors import AppError
from app.services.pdf_extractor import extract_document_from_path_async
from app.services.ppt_converter import OLE2_MAGIC_BYTES, convert_ppt_to_pdf_bytes


def _make_pdf_bytes(num_pages: int = 1, text: str = "Converted PPT Slide 1") -> bytes:
    doc = fitz.open()
    for i in range(num_pages):
        page = doc.new_page()
        page.insert_text((72, 72), f"{text} (page {i + 1})")
    data = doc.tobytes()
    doc.close()
    return data


@pytest.mark.asyncio
async def test_ppt_invalid_ole2_magic_rejected_without_converter_call(tmp_path):
    bad = tmp_path / "fake.ppt"
    bad.write_bytes(b"NOT_OLE2_CONTENT")

    with respx.mock(assert_all_called=False) as router:
        route = router.post(f"{settings.gotenberg_url}/forms/libreoffice/convert").mock(
            return_value=httpx.Response(200, content=_make_pdf_bytes())
        )
        with pytest.raises(AppError) as exc:
            await convert_ppt_to_pdf_bytes(str(bad), filename="fake.ppt")
        assert exc.value.status_code == 422
        assert exc.value.error_code == "PPT_INVALID_FILE"
        assert route.call_count == 0


@pytest.mark.asyncio
async def test_ppt_converter_down_returns_503_unavailable(tmp_path, monkeypatch):
    ppt = tmp_path / "legacy.ppt"
    ppt.write_bytes(OLE2_MAGIC_BYTES + b"\x00" * 64)
    monkeypatch.setattr(settings, "gotenberg_url", "http://gotenberg-test:3000")

    with respx.mock(assert_all_called=True) as router:
        router.post("http://gotenberg-test:3000/forms/libreoffice/convert").mock(
            side_effect=httpx.ConnectError("Connection refused")
        )
        with pytest.raises(AppError) as exc:
            await extract_document_from_path_async(str(ppt), filename="legacy.ppt", enable_ocr=False)
        assert exc.value.status_code == 503
        assert exc.value.error_code == "CONVERTER_UNAVAILABLE"


@pytest.mark.asyncio
async def test_ppt_converter_success_feeds_pdf_path(tmp_path, monkeypatch):
    ppt = tmp_path / "lecture.ppt"
    ppt.write_bytes(OLE2_MAGIC_BYTES + b"\x00" * 64)
    monkeypatch.setattr(settings, "gotenberg_url", "http://gotenberg-test:3000")

    with respx.mock(assert_all_called=True) as router:
        router.post("http://gotenberg-test:3000/forms/libreoffice/convert").mock(
            return_value=httpx.Response(
                200,
                content=_make_pdf_bytes(num_pages=2, text="Legacy Slide Content about Operating Systems, Virtual Memory, Paging, Scheduling, and Deadlocks. " * 2),
                headers={"Content-Type": "application/pdf"},
            )
        )
        extracted = await extract_document_from_path_async(str(ppt), filename="lecture.ppt", enable_ocr=False)

    assert extracted.pages == 2
    assert "Legacy Slide Content" in extracted.text
    assert extracted.extraction_method in ("pdf", "pdf_text")


@pytest.mark.asyncio
async def test_ppt_converter_rejects_over_page_limit(tmp_path, monkeypatch):
    ppt = tmp_path / "huge.ppt"
    ppt.write_bytes(OLE2_MAGIC_BYTES + b"\x00" * 64)
    monkeypatch.setattr(settings, "gotenberg_url", "http://gotenberg-test:3000")
    monkeypatch.setattr(settings, "max_pdf_pages", 2)

    with respx.mock(assert_all_called=True) as router:
        router.post("http://gotenberg-test:3000/forms/libreoffice/convert").mock(
            return_value=httpx.Response(
                200,
                content=_make_pdf_bytes(num_pages=3, text="Slide"),
                headers={"Content-Type": "application/pdf"},
            )
        )
        with pytest.raises(AppError) as exc:
            await extract_document_from_path_async(str(ppt), filename="huge.ppt", enable_ocr=False)
        assert exc.value.status_code == 422
        assert exc.value.error_code == "TOO_MANY_PAGES"
