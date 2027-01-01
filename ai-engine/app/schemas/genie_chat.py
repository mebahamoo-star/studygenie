from typing import Any

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import ResponseMeta


class GenieTopicContext(BaseModel):
    id: str = Field(..., max_length=64)
    chapter_number: int = 1
    title: str = Field(..., max_length=255)
    parent_title: str | None = Field(default=None, max_length=255)
    subtopics: list[str] = Field(default_factory=list)
    content_excerpt: str | None = Field(default=None, max_length=8000)
    key_points: list[str] = Field(default_factory=list)
    key_terms: list[dict[str, str]] = Field(default_factory=list)


class GenieMaterialChunkInput(BaseModel):
    source_type: str = Field(default="MATERIAL", max_length=32)
    source_title: str = Field(default="Material", max_length=255)
    topic_ids: list[str] = Field(default_factory=list)
    text: str = Field(..., min_length=1, max_length=4000)


class GenieChatRequest(BaseModel):
    course_id: int
    course_name: str = Field(..., min_length=1, max_length=150)
    course_type: str = Field(default="THEORY", max_length=24)
    question: str = Field(..., min_length=1, max_length=1500)
    focus_topic_id: str | None = Field(default=None, max_length=64)
    topics: list[GenieTopicContext] = Field(default_factory=list)
    material_chunks: list[GenieMaterialChunkInput] = Field(default_factory=list)


class GenieTopicSelectionResult(BaseModel):
    topic_ids: list[str] = Field(default_factory=list)


class GenieLLMResult(BaseModel):
    in_material: bool
    language: str = "en"
    answer: str
    source_topic_ids: list[str] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def _accept_legacy_cited_topic_ids(cls, data: Any) -> Any:
        if isinstance(data, dict) and "source_topic_ids" not in data and "cited_topic_ids" in data:
            return {**data, "source_topic_ids": data.get("cited_topic_ids") or []}
        return data


class GenieCitationItem(BaseModel):
    topic_id: str
    chapter_number: int
    label: str


class GenieChatResponseData(BaseModel):
    in_material: bool
    language: str
    answer: str
    citations: list[GenieCitationItem] = Field(default_factory=list)
    meta: ResponseMeta


class ExtractMaterialChunkItem(BaseModel):
    chunk_index: int
    page_number: int = 1
    text: str


class ExtractMaterialTextResponseData(BaseModel):
    chunks: list[str] = Field(default_factory=list)
    chunk_items: list[ExtractMaterialChunkItem] = Field(default_factory=list)
    total_chars: int = 0
    pages: int = 1
    ocr_pages: int = 0
