"""Compare Haiku 5.5 vs Sonnet 5.6 (effort=low) on the same PDF without changing default config."""

import argparse
import asyncio
from pathlib import Path
import re
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings
from app.services.cost_tracker import calculate_cost_usd
from app.services.pdf_extractor import extract_document_from_path_async
from app.services.syllabus_parser import parse_syllabus

_SECTION_HEADING_RE = re.compile(r"(?m)^\s*(?:section|chapter|\d+\.\d+)\s*[:\-]?\s*([A-Za-z][^\n]{3,60})", re.I)
_DATE_RE = re.compile(r"\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b", re.I)


def _extract_source_markers(text: str) -> tuple[list[str], list[str]]:
    headings = []
    seen_h = set()
    for m in _SECTION_HEADING_RE.finditer(text):
        val = m.group(1).strip()
        if val.lower() not in seen_h:
            seen_h.add(val.lower())
            headings.append(val)
    dates = sorted(set(_DATE_RE.findall(text)))
    return headings[:25], dates[:20]


def _quality_check(source_headings: list[str], source_dates: list[str], parsed) -> dict:
    combined_out = " ".join(
        [t.chapter_title for t in parsed.topics]
        + [" ".join(t.key_points or []) for t in parsed.topics]
        + [" ".join(f"{kt.term} {kt.definition}" for kt in (t.key_terms or [])) for t in parsed.topics]
    ).lower()

    missing_headings = [h for h in source_headings if h.lower()[:18] not in combined_out]
    missing_dates = [d for d in source_dates if d.lower() not in combined_out]
    avg_kp = round(sum(len(t.key_points or []) for t in parsed.topics) / max(1, len(parsed.topics)), 1)
    return {
        "topic_titles": [t.chapter_title for t in parsed.topics],
        "missing_headings": missing_headings,
        "missing_dates": missing_dates,
        "avg_keypoints": avg_kp,
    }


async def run_comparison(pdf_path: str) -> None:
    extracted = await extract_document_from_path_async(pdf_path, filename=Path(pdf_path).name, enable_ocr=True)
    source_headings, source_dates = _extract_source_markers(extracted.text)

    print(f"PDF: {pdf_path} | pages={extracted.pages} | ocr_pages={extracted.ocr_pages} | chars={len(extracted.text)}")
    print(f"Detected source section headings: {len(source_headings)} | dates: {len(source_dates)}\n")

    models = [
        ("Haiku 5.5", settings.claude_model_fast),
        (f"Sonnet 5.6 (effort={settings.claude_effort_smart or 'default'})", settings.claude_model_smart),
    ]

    orig_parse_model = settings.claude_model_smart
    results = []
    try:
        for label, model_id in models:
            settings.llm_provider = "anthropic"
            settings.claude_model_smart = model_id
            t0 = time.perf_counter()
            parsed = await parse_syllabus(
                file_bytes=b"",
                course_name=Path(pdf_path).stem,
                language_hint="auto",
                extracted_text=extracted.text,
                pages=extracted.pages,
                extraction_method=extracted.extraction_method,
                filename=Path(pdf_path).name,
                input_sha256=f"ab-{model_id}-{Path(pdf_path).name}",
                chunks=extracted.chunks,
                ocr_pages=extracted.ocr_pages,
            )
            elapsed = time.perf_counter() - t0
            in_tok = parsed.meta.usage.prompt_tokens
            out_tok = parsed.meta.usage.output_tokens
            cost = calculate_cost_usd(model_id, in_tok, out_tok)
            qual = _quality_check(source_headings, source_dates, parsed)
            results.append((label, model_id, elapsed, in_tok, out_tok, cost, len(parsed.topics), len(parsed.flashcards), qual))
    finally:
        settings.claude_model_smart = orig_parse_model

    print(f"{'Model':<28} {'Time(s)':>8} {'InTok':>8} {'OutTok':>8} {'Cost($)':>9} {'Topics':>7} {'Cards':>6} {'AvgKP':>6} {'MissHead':>9} {'MissDate':>9}")
    print("-" * 106)
    for label, _, elapsed, in_tok, out_tok, cost, n_top, n_fc, qual in results:
        print(
            f"{label:<28} {elapsed:>8.2f} {in_tok:>8} {out_tok:>8} {cost:>9.5f} "
            f"{n_top:>7} {n_fc:>6} {qual['avg_keypoints']:>6} {len(qual['missing_headings']):>9} {len(qual['missing_dates']):>9}"
        )

    if len(results) == 2:
        haiku_titles = set(t.lower() for t in results[0][8]["topic_titles"])
        sonnet_titles = set(t.lower() for t in results[1][8]["topic_titles"])
        print("\nDifferences:")
        print("  Only in Haiku:", [t for t in results[0][8]["topic_titles"] if t.lower() not in sonnet_titles][:8])
        print("  Only in Sonnet:", [t for t in results[1][8]["topic_titles"] if t.lower() not in haiku_titles][:8])
        print("  Missing headings (Haiku):", results[0][8]["missing_headings"][:6])
        print("  Missing headings (Sonnet):", results[1][8]["missing_headings"][:6])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", default=r"C:\Users\LENOVO\Downloads\Chapter_01.pdf")
    args = parser.parse_args()
    asyncio.run(run_comparison(args.pdf))
