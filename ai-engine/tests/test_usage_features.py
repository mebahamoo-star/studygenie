import sqlite3

import pytest

from app.config import settings
from app.services.cost_tracker import (
    ensure_usage_feature,
    finalize_reservation,
    reserve_budget,
    usage_context,
)


def test_usage_logging_records_distinct_feature_labels():
    features = ["parse", "study_kit", "cheat_sheet", "genie", "ocr"]
    for feat in features:
        ctx = usage_context(feature=feat, course_id=1, user_id=2) if feat == "ocr" else ensure_usage_feature(feat, course_id=1, user_id=2)
        with ctx:
            rid = reserve_budget(
                model="claude-haiku-5-5",
                est_input_tokens=100,
                max_output_tokens=200,
            )
            finalize_reservation(
                rid,
                model="claude-haiku-5-5",
                input_tokens=80,
                output_tokens=50,
            )

    conn = sqlite3.connect(settings.usage_db_path)
    try:
        rows = conn.execute(
            "SELECT feature, COUNT(*) FROM llm_usage_log GROUP BY feature ORDER BY feature"
        ).fetchall()
    finally:
        conn.close()

    result = dict(rows)
    assert result == {
        "cheat_sheet": 1,
        "genie": 1,
        "ocr": 1,
        "parse": 1,
        "study_kit": 1,
    }
    assert "general" not in result
