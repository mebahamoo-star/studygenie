from datetime import date
import httpx
import pytest
import respx

from app.config import settings
from app.llm.anthropic import AnthropicProvider
from app.llm.factory import get_cheat_sheet_provider
from app.schemas.cheat_sheet import (
    CheatSheetLLMResult,
    CheatSheetTopicInput,
    GenerateCheatSheetsRequest,
    default_cheat_sheet_types,
)
from app.schemas.plan import GeneratePlanRequest, TopicPlanInput
from app.services.cheat_sheet_generator import generate_cheat_sheets
from app.services.planner import generate_plan


def test_default_cheat_sheet_types_by_course_type():
    assert default_cheat_sheet_types("THEORY") == ["COMPARISON", "TERMS"]
    assert default_cheat_sheet_types("PROBLEM_SOLVING") == ["FORMULAS", "STEPS"]
    assert default_cheat_sheet_types("MIXED") == ["FORMULAS", "COMPARISON"]


@pytest.mark.asyncio
async def test_generate_cheat_sheets_all_types_and_topic_grounding(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "fake")
    topics = [
        CheatSheetTopicInput(
            id="101",
            title="Newton's Second Law",
            content_excerpt="Net force equals mass times acceleration: F = ma.",
            key_points=["Use net force before dividing by mass"],
            key_terms=[{"term": "Force", "definition": "Mass times acceleration"}],
        ),
        CheatSheetTopicInput(
            id="102",
            title="Work & Energy",
            content_excerpt="Work is force over displacement.",
        ),
    ]
    req = GenerateCheatSheetsRequest(
        course_name="Physics 101",
        course_type="PROBLEM_SOLVING",
        chapter_title="Chapter 1: Mechanics",
        table_types=["FORMULAS", "COMPARISON", "TERMS", "STEPS"],
        topics=topics,
    )
    res = await generate_cheat_sheets(req)
    assert len(res.tables) == 4
    types = [t.type for t in res.tables]
    assert types == ["FORMULAS", "COMPARISON", "TERMS", "STEPS"]

    formulas_table = res.tables[0]
    assert formulas_table.columns == ["Formula", "When to Use", "Example", "Common Mistake"]
    for table in res.tables:
        assert set(table.source_topic_ids).issubset({"101", "102"})
        for row in table.rows:
            assert row.source_topic_id in {"101", "102"}
            assert len(row.cells) == len(table.columns)


@pytest.mark.asyncio
async def test_anthropic_provider_defaults_to_haiku_and_backs_off_on_429_503(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock
    from anthropic import APIStatusError, RateLimitError

    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-ant-test-key")
    monkeypatch.setattr(settings, "llm_max_retries", 2)

    async def fast_sleep(_delay: float):
        return None

    monkeypatch.setattr("app.llm.anthropic.asyncio.sleep", fast_sleep)

    provider, model_name = get_cheat_sheet_provider()
    assert isinstance(provider, AnthropicProvider)
    assert "haiku" in model_name.lower()

    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    resp_429 = httpx.Response(429, request=req, headers={"Retry-After": "1"})
    resp_503 = httpx.Response(503, request=req)
    valid_msg = SimpleNamespace(
        stop_reason="end_turn",
        content=[
            SimpleNamespace(
                type="text",
                text=(
                    '{"tables":[{"type":"TERMS","title":"Stored Terms",'
                    '"columns":["Term","Definition"],'
                    '"rows":[{"cells":["Momentum","Mass times velocity"],"source_topic_id":"101"}],'
                    '"source_topic_ids":["101"]}]}'
                ),
            )
        ],
        usage=SimpleNamespace(input_tokens=50, output_tokens=30),
    )

    provider.client.messages.create = AsyncMock(
        side_effect=[
            RateLimitError("rate limit", response=resp_429, body=None),
            APIStatusError("overloaded", response=resp_503, body=None),
            valid_msg,
        ]
    )
    result, usage, used_model = await provider.generate_json(
        system="sys",
        user="usr",
        model=model_name,
        temperature=0.2,
        max_output_tokens=1024,
        schema=CheatSheetLLMResult,
    )
    assert provider.client.messages.create.call_count == 3
    assert used_model == settings.claude_model_fast
    assert usage == {"prompt_tokens": 50, "output_tokens": 30}
    assert result.tables[0].title == "Stored Terms"


@pytest.mark.parametrize("mode", ["NORMAL", "SURVIVAL"])
def test_planner_schedules_review_cheat_sheets_near_exam(mode: str):
    req = GeneratePlanRequest(
        start_date=date(2026, 12, 1),
        exam_date=date(2026, 12, 6),
        buffer_days_before_exam=1,
        rest_weekdays=[],
        daily_hours=2.0,
        mode=mode,
        topics=[
            TopicPlanInput(ref="11", chapter_title="Kinematics", order_index=1, estimated_hours=1.5, importance=5),
            TopicPlanInput(ref="12", chapter_title="Dynamics", order_index=2, estimated_hours=1.5, importance=4),
        ],
    )
    res = generate_plan(req)
    cheat_tasks = [t for t in res.tasks if t.task_type == "CHEAT_SHEET_REVIEW"]
    assert len(cheat_tasks) == 1
    ct = cheat_tasks[0]
    assert ct.minutes == 10
    assert ct.topic_title == "Review cheat sheets"
    assert ct.date == max(t.date for t in res.tasks)
    assert ct.topic_ref in {"11", "12"}
