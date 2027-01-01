from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import sqlite3
import threading
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.config import settings
from app.errors import AppError

logger = logging.getLogger(__name__)

_DB_LOCK = threading.Lock()
_INITIALIZED_PATHS: set[str] = set()

_CTX_FEATURE: ContextVar[str] = ContextVar("sg_usage_feature", default="general")
_CTX_COURSE_ID: ContextVar[int | None] = ContextVar("sg_usage_course_id", default=None)
_CTX_USER_ID: ContextVar[int | None] = ContextVar("sg_usage_user_id", default=None)

LIMIT_ERROR_CODES = {
    "BUDGET_EXCEEDED",
    "COURSE_BUDGET_EXCEEDED",
    "DAILY_BUDGET_EXCEEDED",
    "MONTHLY_BUDGET_EXCEEDED",
    "DAILY_UPLOAD_LIMIT_EXCEEDED",
    "OCR_PAGE_LIMIT_EXCEEDED",
    "MODEL_NOT_PRICED",
    "OUTPUT_TRUNCATED",
}


@contextmanager
def usage_context(*, feature: str, course_id: int | None = None, user_id: int | None = None):
    t1 = _CTX_FEATURE.set(feature)
    t2 = _CTX_COURSE_ID.set(course_id)
    t3 = _CTX_USER_ID.set(user_id)
    try:
        yield
    finally:
        _CTX_FEATURE.reset(t1)
        _CTX_COURSE_ID.reset(t2)
        _CTX_USER_ID.reset(t3)


def current_usage_context() -> tuple[str, int | None, int | None]:
    return _CTX_FEATURE.get(), _CTX_COURSE_ID.get(), _CTX_USER_ID.get()


@contextmanager
def ensure_usage_feature(feature: str, *, course_id: int | None = None, user_id: int | None = None):
    _cur_feature, cur_course, cur_user = current_usage_context()
    eff_course = course_id if course_id is not None else cur_course
    eff_user = user_id if user_id is not None else cur_user
    t1 = _CTX_FEATURE.set(feature)
    t2 = _CTX_COURSE_ID.set(eff_course)
    t3 = _CTX_USER_ID.set(eff_user)
    try:
        yield
    finally:
        _CTX_FEATURE.reset(t1)
        _CTX_COURSE_ID.reset(t2)
        _CTX_USER_ID.reset(t3)


def _amman_now() -> datetime:
    try:
        tz = ZoneInfo(settings.budget_timezone)
    except (ZoneInfoNotFoundError, Exception):
        # Jordan (Asia/Amman) is permanent UTC+03:00
        tz = timezone(timedelta(hours=3))
    return datetime.now(tz)


def current_day_and_month() -> tuple[str, str]:
    now = _amman_now()
    return now.strftime("%Y-%m-%d"), now.strftime("%Y-%m")


def _get_db_path() -> str:
    return settings.usage_db_path or "data/usage.db"


def _connect() -> sqlite3.Connection:
    db_path = _get_db_path()
    if db_path != ":memory:":
        parent = Path(db_path).parent
        if str(parent) and not parent.exists():
            parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=30.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    if db_path not in _INITIALIZED_PATHS:
        _init_schema(conn)
        _INITIALIZED_PATHS.add(db_path)
    return conn


def reset_tracker_cache_for_tests() -> None:
    _INITIALIZED_PATHS.clear()


def _init_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS llm_usage_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            day_key TEXT NOT NULL,
            month_key TEXT NOT NULL,
            feature TEXT NOT NULL,
            model TEXT NOT NULL,
            course_id INTEGER,
            user_id INTEGER,
            input_tokens INTEGER NOT NULL DEFAULT 0,
            output_tokens INTEGER NOT NULL DEFAULT 0,
            cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
            cache_read_tokens INTEGER NOT NULL DEFAULT 0,
            estimated_cost_usd REAL NOT NULL DEFAULT 0.0,
            status TEXT NOT NULL DEFAULT 'COMPLETED',
            created_at TEXT NOT NULL
        );
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_usage_day ON llm_usage_log(day_key);")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_usage_month ON llm_usage_log(month_key);")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_usage_course ON llm_usage_log(course_id);")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_upload_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            day_key TEXT NOT NULL,
            file_sha256 TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_upload_user_day ON user_upload_log(user_id, day_key);")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS ocr_page_cache (
            file_sha256 TEXT NOT NULL,
            page_number INTEGER NOT NULL,
            ocr_model TEXT NOT NULL,
            prompt_version TEXT NOT NULL,
            ocr_text TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (file_sha256, page_number, ocr_model, prompt_version)
        );
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS parsed_file_cache (
            file_sha256 TEXT NOT NULL,
            model TEXT NOT NULL,
            prompt_version TEXT NOT NULL,
            response_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (file_sha256, model, prompt_version)
        );
        """
    )


def get_model_rates(model: str, total_prompt_tokens: int = 0) -> dict[str, float]:
    """Return USD per 1M token rates for `model`, or raise MODEL_NOT_PRICED if unconfigured."""
    norm = (model or "").strip()
    if norm == "fake" or norm.startswith("fake-"):
        return {"input": 0.0, "output": 0.0, "cache_write": 0.0, "cache_read": 0.0}

    if settings.model_pricing_json:
        try:
            custom = json.loads(settings.model_pricing_json)
            if isinstance(custom, dict) and norm in custom:
                entry = custom[norm]
                return {
                    "input": float(entry["input"]),
                    "output": float(entry["output"]),
                    "cache_write": float(entry.get("cache_write", float(entry["input"]) * 1.25)),
                    "cache_read": float(entry.get("cache_read", float(entry["input"]) * 0.1)),
                }
        except Exception as exc:
            logger.warning("Invalid MODEL_PRICING_JSON config: %s", exc)

    lower = norm.lower()
    if lower in ("claude-haiku-5-5", "claude-haiku-5.5"):
        if total_prompt_tokens > settings.claude_haiku_55_long_prompt_threshold:
            return {
                "input": settings.claude_haiku_55_long_input_per_mtok,
                "output": settings.claude_haiku_55_long_output_per_mtok,
                "cache_write": settings.claude_haiku_55_long_cache_write_per_mtok,
                "cache_read": settings.claude_haiku_55_long_cache_read_per_mtok,
            }
        return {
            "input": settings.claude_haiku_55_input_per_mtok,
            "output": settings.claude_haiku_55_output_per_mtok,
            "cache_write": settings.claude_haiku_55_cache_write_per_mtok,
            "cache_read": settings.claude_haiku_55_cache_read_per_mtok,
        }

    if lower in ("claude-sonnet-5-6", "claude-sonnet-5.6"):
        return {
            "input": settings.claude_sonnet_56_input_per_mtok,
            "output": settings.claude_sonnet_56_output_per_mtok,
            "cache_write": settings.claude_sonnet_56_cache_write_per_mtok,
            "cache_read": settings.claude_sonnet_56_cache_read_per_mtok,
        }

    raise AppError(
        status_code=400,
        error_code="MODEL_NOT_PRICED",
        message=f"Model '{model}' has no configured price in ai-engine and is blocked.",
    )


def calculate_cost_usd(
    model: str,
    input_tokens: int,
    output_tokens: int,
    cache_creation_tokens: int = 0,
    cache_read_tokens: int = 0,
) -> float:
    total_prompt = max(0, input_tokens) + max(0, cache_creation_tokens) + max(0, cache_read_tokens)
    rates = get_model_rates(model, total_prompt_tokens=total_prompt)
    cost = (
        (max(0, input_tokens) * rates["input"])
        + (max(0, output_tokens) * rates["output"])
        + (max(0, cache_creation_tokens) * rates["cache_write"])
        + (max(0, cache_read_tokens) * rates["cache_read"])
    ) / 1_000_000.0
    return round(cost, 8)


def _active_spend_totals(conn: sqlite3.Connection, day_key: str, month_key: str, course_id: int | None) -> tuple[float, float, float]:
    row_d = conn.execute(
        "SELECT COALESCE(SUM(estimated_cost_usd), 0.0) AS total FROM llm_usage_log WHERE day_key = ? AND status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')",
        (day_key,),
    ).fetchone()
    row_m = conn.execute(
        "SELECT COALESCE(SUM(estimated_cost_usd), 0.0) AS total FROM llm_usage_log WHERE month_key = ? AND status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')",
        (month_key,),
    ).fetchone()
    course_spent = 0.0
    if course_id is not None:
        row_c = conn.execute(
            "SELECT COALESCE(SUM(estimated_cost_usd), 0.0) AS total FROM llm_usage_log WHERE course_id = ? AND status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')",
            (course_id,),
        ).fetchone()
        course_spent = float(row_c["total"] or 0.0)
    return float(row_d["total"] or 0.0), float(row_m["total"] or 0.0), course_spent


def _check_limits_or_raise(
    daily_spent: float,
    monthly_spent: float,
    course_spent: float,
    projected_add: float,
    course_id: int | None,
) -> None:
    if settings.daily_budget_usd > 0 and (daily_spent + projected_add) > settings.daily_budget_usd + 1e-9:
        raise AppError(
            status_code=429,
            error_code="DAILY_BUDGET_EXCEEDED",
            message=f"Daily AI budget (${settings.daily_budget_usd:.2f} in {settings.budget_timezone}) reached. Please try again tomorrow.",
        )
    if settings.monthly_budget_usd > 0 and (monthly_spent + projected_add) > settings.monthly_budget_usd + 1e-9:
        raise AppError(
            status_code=429,
            error_code="MONTHLY_BUDGET_EXCEEDED",
            message=f"Monthly AI budget (${settings.monthly_budget_usd:.2f}) reached.",
        )
    if (
        course_id is not None
        and settings.max_cost_per_course_usd > 0
        and (course_spent + projected_add) > settings.max_cost_per_course_usd + 1e-9
    ):
        raise AppError(
            status_code=429,
            error_code="COURSE_BUDGET_EXCEEDED",
            message=f"Course AI spending limit (${settings.max_cost_per_course_usd:.2f}) reached for this course.",
        )


def get_remaining_budgets(course_id: int | None = None) -> tuple[float, float]:
    """Return (remaining_daily_usd, remaining_course_usd) from active usage totals."""
    day_key, month_key = current_day_and_month()
    with _DB_LOCK:
        conn = _connect()
        try:
            daily_spent, _monthly_spent, course_spent = _active_spend_totals(conn, day_key, month_key, course_id)
        finally:
            conn.close()
    remaining_daily = max(0.0, settings.daily_budget_usd - daily_spent)
    remaining_course = max(0.0, settings.max_cost_per_course_usd - course_spent)
    return remaining_daily, remaining_course


_REF_PARSE_INPUT_TOKENS = 79852
_REF_PARSE_OUTPUT_TOKENS = 82467
_REF_PARSE_OUTPUT_RATIO = _REF_PARSE_OUTPUT_TOKENS / _REF_PARSE_INPUT_TOKENS


def expected_parse_output_tokens(est_input_tokens: int) -> tuple[int, str]:
    """Estimate output tokens from last 50 parse calls, falling back to observed $0.98 course ratio."""
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                """
                SELECT output_tokens
                FROM llm_usage_log
                WHERE feature = 'parse' AND status = 'FINALIZED'
                ORDER BY id DESC
                LIMIT 50
                """
            ).fetchall()
        finally:
            conn.close()

    cap = int(settings.llm_max_output_tokens_parse)
    if len(rows) >= 50:
        avg_out = int(round(sum(int(r[0] or 0) for r in rows) / len(rows)))
        return min(cap, max(100, avg_out)), "last_50_parse_avg"

    ref_out = int(round(max(100, est_input_tokens) * _REF_PARSE_OUTPUT_RATIO))
    return min(cap, max(100, ref_out)), "observed_0.98_course_ref"


def reserve_budget(
    *,
    feature: str | None = None,
    model: str,
    est_input_tokens: int,
    max_output_tokens: int,
    course_id: int | None = None,
    user_id: int | None = None,
) -> int:
    """Atomically reserve worst-case cost before making an LLM call."""
    ctx_feature, ctx_course, ctx_user = current_usage_context()
    eff_feature = feature or ctx_feature or "general"
    eff_course = course_id if course_id is not None else ctx_course
    eff_user = user_id if user_id is not None else ctx_user

    worst_case_cost = calculate_cost_usd(model, max(0, est_input_tokens), max(0, max_output_tokens))
    day_key, month_key = current_day_and_month()
    now_iso = _amman_now().isoformat()

    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            daily_spent, monthly_spent, course_spent = _active_spend_totals(conn, day_key, month_key, eff_course)
            _check_limits_or_raise(daily_spent, monthly_spent, course_spent, worst_case_cost, eff_course)
            cur = conn.execute(
                """
                INSERT INTO llm_usage_log (
                    day_key, month_key, feature, model, course_id, user_id,
                    input_tokens, output_tokens, cache_creation_tokens, cache_read_tokens,
                    estimated_cost_usd, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'RESERVED', ?)
                """,
                (
                    day_key,
                    month_key,
                    eff_feature,
                    model,
                    eff_course,
                    eff_user,
                    max(0, est_input_tokens),
                    max(0, max_output_tokens),
                    worst_case_cost,
                    now_iso,
                ),
            )
            conn.execute("COMMIT;")
            return int(cur.lastrowid)
        except Exception:
            try:
                conn.execute("ROLLBACK;")
            except Exception:
                pass
            raise
        finally:
            conn.close()


def finalize_reservation(
    reservation_id: int,
    *,
    model: str,
    input_tokens: int,
    output_tokens: int,
    cache_creation_tokens: int = 0,
    cache_read_tokens: int = 0,
) -> float:
    """Replace reserved worst-case cost with actual cost from response.usage."""
    actual_cost = calculate_cost_usd(
        model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cache_creation_tokens=cache_creation_tokens,
        cache_read_tokens=cache_read_tokens,
    )
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            conn.execute(
                """
                UPDATE llm_usage_log
                SET input_tokens = ?,
                    output_tokens = ?,
                    cache_creation_tokens = ?,
                    cache_read_tokens = ?,
                    estimated_cost_usd = ?,
                    status = 'COMPLETED'
                WHERE id = ?
                """,
                (
                    max(0, input_tokens),
                    max(0, output_tokens),
                    max(0, cache_creation_tokens),
                    max(0, cache_read_tokens),
                    actual_cost,
                    reservation_id,
                ),
            )
            conn.execute("COMMIT;")
        except Exception:
            try:
                conn.execute("ROLLBACK;")
            except Exception:
                pass
            raise
        finally:
            conn.close()
    return actual_cost


def mark_reservation_timed_out(reservation_id: int) -> None:
    """Keep the reserved worst-case cost when a call times out and usage is unknown."""
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            conn.execute("UPDATE llm_usage_log SET status = 'TIMED_OUT' WHERE id = ?", (reservation_id,))
            conn.execute("COMMIT;")
        except Exception:
            try:
                conn.execute("ROLLBACK;")
            except Exception:
                pass
        finally:
            conn.close()


def release_reservation(reservation_id: int) -> None:
    """Release reservation only when no API call occurred (e.g., invalid local request / auth failure)."""
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            conn.execute("UPDATE llm_usage_log SET estimated_cost_usd = 0.0, status = 'RELEASED' WHERE id = ?", (reservation_id,))
            conn.execute("COMMIT;")
        except Exception:
            try:
                conn.execute("ROLLBACK;")
            except Exception:
                pass
        finally:
            conn.close()


def check_and_record_user_upload(user_id: int | None, file_sha256: str) -> None:
    """Enforce MAX_UPLOADS_PER_USER_PER_DAY in Asia/Amman timezone."""
    if user_id is None:
        return
    day_key, _ = current_day_and_month()
    now_iso = _amman_now().isoformat()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM user_upload_log WHERE user_id = ? AND day_key = ?",
                (user_id, day_key),
            ).fetchone()
            count = int(row["cnt"] or 0)
            if settings.max_uploads_per_user_per_day > 0 and count >= settings.max_uploads_per_user_per_day:
                raise AppError(
                    status_code=429,
                    error_code="DAILY_UPLOAD_LIMIT_EXCEEDED",
                    message=f"Daily upload limit ({settings.max_uploads_per_user_per_day} uploads/day) reached. Please try again tomorrow.",
                )
            conn.execute(
                "INSERT INTO user_upload_log (user_id, day_key, file_sha256, created_at) VALUES (?, ?, ?, ?)",
                (user_id, day_key, file_sha256, now_iso),
            )
            conn.execute("COMMIT;")
        except Exception:
            try:
                conn.execute("ROLLBACK;")
            except Exception:
                pass
            raise
        finally:
            conn.close()


def estimate_and_check_pdf_preflight(
    *,
    scanned_pages: int,
    text_chars: int,
    parse_model: str,
    ocr_model: str | None,
    course_id: int | None = None,
) -> float:
    """Check MAX_OCR_PAGES and estimated OCR + parse cost against remaining budgets before calling LLMs."""
    if scanned_pages > settings.max_ocr_pages:
        raise AppError(
            status_code=422,
            error_code="OCR_PAGE_LIMIT_EXCEEDED",
            message=f"PDF has {scanned_pages} scanned pages, which exceeds the maximum of {settings.max_ocr_pages} OCR pages.",
        )

    estimated_total = 0.0
    if scanned_pages > 0 and ocr_model:
        # ~1,500 input tokens per compressed JPEG page + ~1,000 output tokens expected per page
        estimated_total += scanned_pages * calculate_cost_usd(ocr_model, 1500, 1000)

    est_parse_input = max(1000, (text_chars // 4) + (scanned_pages * 400) + 800)
    estimated_total += calculate_cost_usd(parse_model, est_parse_input, settings.llm_max_output_tokens_parse)

    day_key, month_key = current_day_and_month()
    with _DB_LOCK:
        conn = _connect()
        try:
            daily_spent, monthly_spent, course_spent = _active_spend_totals(conn, day_key, month_key, course_id)
        finally:
            conn.close()

    _check_limits_or_raise(daily_spent, monthly_spent, course_spent, estimated_total, course_id)
    return round(estimated_total, 6)


def get_cached_ocr_pages(file_sha256: str, ocr_model: str, prompt_version: str) -> dict[int, str]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT page_number, ocr_text FROM ocr_page_cache WHERE file_sha256 = ? AND ocr_model = ? AND prompt_version = ?",
                (file_sha256, ocr_model, prompt_version),
            ).fetchall()
            return {int(r["page_number"]): str(r["ocr_text"]) for r in rows}
        finally:
            conn.close()


def save_cached_ocr_page(file_sha256: str, page_number: int, ocr_model: str, prompt_version: str, ocr_text: str) -> None:
    now_iso = _amman_now().isoformat()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            conn.execute(
                """
                INSERT OR REPLACE INTO ocr_page_cache (file_sha256, page_number, ocr_model, prompt_version, ocr_text, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (file_sha256, page_number, ocr_model, prompt_version, ocr_text, now_iso),
            )
            conn.execute("COMMIT;")
        finally:
            conn.close()


def get_cached_parsed_file(file_sha256: str, model: str, prompt_version: str) -> dict | None:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT response_json FROM parsed_file_cache WHERE file_sha256 = ? AND model = ? AND prompt_version = ?",
                (file_sha256, model, prompt_version),
            ).fetchone()
            if row:
                return json.loads(row["response_json"])
            return None
        finally:
            conn.close()


def save_cached_parsed_file(file_sha256: str, model: str, prompt_version: str, payload: dict) -> None:
    now_iso = _amman_now().isoformat()
    serialized = json.dumps(payload, ensure_ascii=False)
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")
            conn.execute(
                """
                INSERT OR REPLACE INTO parsed_file_cache (file_sha256, model, prompt_version, response_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (file_sha256, model, prompt_version, serialized, now_iso),
            )
            conn.execute("COMMIT;")
        finally:
            conn.close()


def get_usage_report() -> dict[str, Any]:
    day_key, month_key = current_day_and_month()
    with _DB_LOCK:
        conn = _connect()
        try:
            daily_spent, monthly_spent, _ = _active_spend_totals(conn, day_key, month_key, None)
            by_course = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT course_id,
                           COUNT(*) AS calls,
                           COALESCE(SUM(input_tokens), 0) AS input_tokens,
                           COALESCE(SUM(output_tokens), 0) AS output_tokens,
                           COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                           COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                           ROUND(COALESCE(SUM(estimated_cost_usd), 0.0), 6) AS total_cost_usd
                    FROM llm_usage_log
                    WHERE status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')
                    GROUP BY course_id
                    ORDER BY total_cost_usd DESC
                    """
                ).fetchall()
            ]
            by_feature = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT feature,
                           COUNT(*) AS calls,
                           COALESCE(SUM(input_tokens), 0) AS input_tokens,
                           COALESCE(SUM(output_tokens), 0) AS output_tokens,
                           COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                           COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                           ROUND(COALESCE(SUM(estimated_cost_usd), 0.0), 6) AS total_cost_usd
                    FROM llm_usage_log
                    WHERE status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')
                    GROUP BY feature
                    ORDER BY total_cost_usd DESC
                    """
                ).fetchall()
            ]
            by_day = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT day_key AS day,
                           COUNT(*) AS calls,
                           COALESCE(SUM(input_tokens), 0) AS input_tokens,
                           COALESCE(SUM(output_tokens), 0) AS output_tokens,
                           COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                           COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                           ROUND(COALESCE(SUM(estimated_cost_usd), 0.0), 6) AS total_cost_usd
                    FROM llm_usage_log
                    WHERE status IN ('RESERVED', 'COMPLETED', 'TIMED_OUT')
                    GROUP BY day_key
                    ORDER BY day_key DESC
                    LIMIT 31
                    """
                ).fetchall()
            ]
        finally:
            conn.close()

    return {
        "timezone": settings.budget_timezone,
        "today": day_key,
        "month": month_key,
        "budgets": {
            "daily_budget_usd": settings.daily_budget_usd,
            "daily_spent_usd": round(daily_spent, 6),
            "monthly_budget_usd": settings.monthly_budget_usd,
            "monthly_spent_usd": round(monthly_spent, 6),
            "max_cost_per_course_usd": settings.max_cost_per_course_usd,
        },
        "by_course": by_course,
        "by_feature": by_feature,
        "by_day": by_day,
    }
