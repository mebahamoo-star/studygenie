import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import ResponseMeta

CheatSheetType = Literal["FORMULAS", "COMPARISON", "TERMS", "STEPS"]

DEFAULT_FORMULA_COLUMNS_EN = ["Formula", "When to Use", "Example", "Common Mistake"]
DEFAULT_FORMULA_COLUMNS_AR = ["الصيغة", "متى تُستخدم", "مثال", "خطأ شائع"]


def _has_arabic(text: str) -> bool:
    return bool(re.search(r"[\u0600-\u06FF]", text or ""))


def default_cheat_sheet_types(course_type: str | None) -> list[CheatSheetType]:
    norm = str(course_type or "THEORY").strip().upper().replace("-", "_").replace(" ", "_")
    if norm == "PROBLEM_SOLVING":
        return ["FORMULAS", "STEPS"]
    if norm == "MIXED":
        return ["FORMULAS", "COMPARISON"]
    return ["COMPARISON", "TERMS"]


class CheatSheetTopicInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=255)
    content_excerpt: str = Field(default="", max_length=25000)
    key_points: list[str] = Field(default_factory=list)
    key_terms: list[dict[str, str]] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_topic(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            tid = d.get("id") or d.get("topicId") or d.get("topic_id") or d.get("ref") or ""
            title = d.get("title") or d.get("chapterTitle") or d.get("chapter_title") or d.get("name") or ""
            excerpt = d.get("content_excerpt") or d.get("contentExcerpt") or ""
            kps = d.get("key_points") if "key_points" in d else d.get("keyPoints", [])
            kts = d.get("key_terms") if "key_terms" in d else d.get("keyTerms", [])
            return {
                "id": str(tid),
                "title": str(title).strip(),
                "content_excerpt": str(excerpt or "").strip(),
                "key_points": [str(x).strip() for x in (kps or []) if str(x).strip()],
                "key_terms": [
                    {
                        "term": str(item.get("term", "")).strip(),
                        "definition": str(item.get("definition", "")).strip(),
                    }
                    for item in (kts or [])
                    if isinstance(item, dict) and str(item.get("term", "")).strip()
                ],
            }
        return data


class CheatSheetRow(BaseModel):
    cells: list[str] = Field(..., min_length=1, max_length=8)
    source_topic_id: str = Field(default="", max_length=64)

    @model_validator(mode="before")
    @classmethod
    def normalize_row(cls, data: Any) -> Any:
        if isinstance(data, list):
            return {"cells": [str(c).strip() for c in data], "source_topic_id": ""}
        if isinstance(data, dict):
            d = dict(data)
            raw_cells = d.get("cells") or []
            raw_sid = d.get("source_topic_id") if "source_topic_id" in d else d.get("sourceTopicId", "")
            return {
                "cells": [str(c).strip() for c in raw_cells],
                "source_topic_id": str(raw_sid or "").strip(),
            }
        return data


class CheatSheetTable(BaseModel):
    type: CheatSheetType
    title: str = Field(..., min_length=1, max_length=255)
    columns: list[str] = Field(..., min_length=2, max_length=6)
    rows: list[CheatSheetRow] = Field(..., min_length=1, max_length=30)
    source_topic_ids: list[str] = Field(default_factory=list)

    @field_validator("type", mode="before")
    @classmethod
    def normalize_type(cls, v: Any) -> str:
        s = str(v or "TERMS").strip().upper().replace("-", "_").replace(" ", "_")
        if s in ("FORMULA", "FORMULAS"):
            return "FORMULAS"
        if s in ("COMPARE", "COMPARISON", "CONTRAST"):
            return "COMPARISON"
        if s in ("TERM", "TERMS", "DEFINITIONS", "KEY_TERMS"):
            return "TERMS"
        if s in ("STEP", "STEPS", "PROCEDURE", "ALGORITHM"):
            return "STEPS"
        return "TERMS"

    @model_validator(mode="before")
    @classmethod
    def normalize_table(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            raw_cols = [str(c).strip() for c in (d.get("columns") or []) if str(c).strip()]
            raw_type = cls.normalize_type(d.get("type"))
            if raw_type == "FORMULAS":
                has_ar = any(_has_arabic(c) for c in raw_cols) or _has_arabic(str(d.get("title", "")))
                if len(raw_cols) != 4:
                    raw_cols = list(DEFAULT_FORMULA_COLUMNS_AR if has_ar else DEFAULT_FORMULA_COLUMNS_EN)
            d["type"] = raw_type
            d["columns"] = raw_cols[:6]
            if "source_topic_ids" not in d and "sourceTopicIds" in d:
                d["source_topic_ids"] = d["sourceTopicIds"]
            raw_sids = d.get("source_topic_ids") or []
            d["source_topic_ids"] = [str(s).strip() for s in raw_sids if str(s).strip()]
            return d
        return data

    @model_validator(mode="after")
    def align_row_cells(self) -> "CheatSheetTable":
        col_count = len(self.columns)
        normalized_rows: list[CheatSheetRow] = []
        for row in self.rows:
            cells = list(row.cells)
            if len(cells) < col_count:
                cells.extend([""] * (col_count - len(cells)))
            elif len(cells) > col_count:
                head = cells[: col_count - 1]
                tail = " — ".join(c for c in cells[col_count - 1 :] if c)
                cells = [*head, tail]
            normalized_rows.append(CheatSheetRow(cells=cells, source_topic_id=row.source_topic_id))
        self.rows = normalized_rows
        return self


class CheatSheetLLMResult(BaseModel):
    tables: list[CheatSheetTable] = Field(..., min_length=1, max_length=6)


class GenerateCheatSheetsRequest(BaseModel):
    course_name: str = Field(..., min_length=1, max_length=180)
    course_type: str = Field(default="THEORY", max_length=32)
    chapter_title: str = Field(..., min_length=1, max_length=255)
    language: str = Field(default="auto", max_length=16)
    table_types: list[CheatSheetType] = Field(default_factory=list)
    topics: list[CheatSheetTopicInput] = Field(..., min_length=1, max_length=40)

    @model_validator(mode="before")
    @classmethod
    def normalize_request(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            if "course_name" not in d and "courseName" in d:
                d["course_name"] = d["courseName"]
            if "course_type" not in d and "courseType" in d:
                d["course_type"] = d["courseType"]
            if "chapter_title" not in d and "chapterTitle" in d:
                d["chapter_title"] = d["chapterTitle"]
            if "table_types" not in d and "tableTypes" in d:
                d["table_types"] = d["tableTypes"]
            raw_types = d.get("table_types") or []
            norm_types = []
            for item in raw_types:
                norm_types.append(CheatSheetTable.normalize_type(item))
            d["table_types"] = list(dict.fromkeys(norm_types))
            return d
        return data


class CheatSheetResponseData(BaseModel):
    tables: list[CheatSheetTable]
    meta: ResponseMeta
