from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, Field, model_validator


class TopicPlanInput(BaseModel):
    ref: str
    chapter_title: str
    order_index: int = 1
    complexity: str = Field(default="medium")
    is_core: bool = True
    custom_minutes: int | None = None
    estimated_hours: float = Field(default=0.17, ge=0.05, le=60)
    importance: int = Field(default=3, ge=1, le=5)
    subtopics: list[str] = Field(default_factory=list)
    is_heavily_tested: bool = False
    is_hard: bool = False
    is_weak_quiz: bool = False
    quiz_score: float | None = None

    @model_validator(mode="before")
    @classmethod
    def normalize_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            ref = data.get("ref") or data.get("topicRef") or data.get("topic_ref") or data.get("id") or "1"
            title = data.get("chapter_title") or data.get("chapterTitle") or data.get("name") or data.get("title") or f"Chapter {ref}"
            order = data.get("order_index") or data.get("orderIndex") or 1
            try:
                order = int(order)
            except (ValueError, TypeError):
                order = 1

            hours = data.get("estimated_hours") or data.get("estimatedHours") or data.get("hours") or 1.0
            try:
                hours = float(hours)
                if hours < 0.05:
                    hours = 0.05
                elif hours > 60:
                    hours = 60.0
            except (ValueError, TypeError):
                hours = 1.0

            imp = data.get("importance") or 3
            try:
                imp = int(imp)
                if imp < 1:
                    imp = 1
                elif imp > 5:
                    imp = 5
            except (ValueError, TypeError):
                imp = 3

            raw_subtopics = data.get("subtopics") or []
            if isinstance(raw_subtopics, list):
                subtopics = [str(s) for s in raw_subtopics if s]
            else:
                subtopics = []

            raw_heavily_tested = (
                data.get("is_heavily_tested")
                or data.get("isHeavilyTested")
                or data.get("heavily_tested")
                or data.get("heavilyTested")
                or False
            )
            raw_hard = (
                data.get("is_hard")
                or data.get("isHard")
                or data.get("hard_topic")
                or data.get("hardTopic")
                or False
            )
            raw_weak_quiz = (
                data.get("is_weak_quiz")
                or data.get("isWeakQuiz")
                or data.get("weak_quiz")
                or data.get("weakQuiz")
                or False
            )
            raw_quiz_score = data.get("quiz_score") if data.get("quiz_score") is not None else data.get("quizScore")
            quiz_score: float | None = None
            if raw_quiz_score is not None:
                try:
                    qs = float(raw_quiz_score)
                    if 0.0 < qs <= 1.0:
                        qs *= 100.0
                    quiz_score = max(0.0, min(100.0, qs))
                    if quiz_score < 60.0:
                        raw_weak_quiz = True
                except (ValueError, TypeError):
                    quiz_score = None

            raw_complexity = str(data.get("complexity") or "medium").lower().strip()
            if raw_complexity not in ("light", "medium", "heavy"):
                raw_complexity = "medium"
            raw_is_core = bool(data.get("is_core", data.get("isCore", imp >= 3)))
            raw_custom_mins = data.get("custom_minutes", data.get("customMinutes"))
            custom_minutes: int | None = None
            if raw_custom_mins is not None:
                try:
                    cm = int(raw_custom_mins)
                    if cm > 0:
                        custom_minutes = min(240, cm)
                except (ValueError, TypeError):
                    custom_minutes = None

            return {
                "ref": str(ref),
                "chapter_title": str(title),
                "order_index": order,
                "complexity": raw_complexity,
                "is_core": raw_is_core,
                "custom_minutes": custom_minutes,
                "estimated_hours": hours,
                "importance": imp,
                "subtopics": subtopics,
                "is_heavily_tested": bool(raw_heavily_tested),
                "is_hard": bool(raw_hard),
                "is_weak_quiz": bool(raw_weak_quiz),
                "quiz_score": quiz_score,
            }
        return data


class PracticeFilePlanInput(BaseModel):
    id: int | str
    title: str = ""
    file_name: str
    file_type: str = "PROBLEM_SHEET"  # PROBLEM_SHEET | PAST_EXAM
    question_count: int = Field(default=10, ge=1, le=500)
    linked_topic_ids: list[str] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_practice_file(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            fid = d.get("id") if d.get("id") is not None else d.get("fileId")
            fname = d.get("file_name") or d.get("fileName") or d.get("title") or "practice.pdf"
            title = d.get("title") or fname
            ftype = str(d.get("file_type") or d.get("fileType") or "PROBLEM_SHEET").strip().upper()
            if "EXAM" in ftype:
                ftype = "PAST_EXAM"
            else:
                ftype = "PROBLEM_SHEET"
            raw_qc = d.get("question_count") if d.get("question_count") is not None else d.get("questionCount")
            try:
                qc = int(raw_qc) if raw_qc is not None else 10
                qc = max(1, min(500, qc))
            except (ValueError, TypeError):
                qc = 10
            raw_topics = d.get("linked_topic_ids") if "linked_topic_ids" in d else d.get("linkedTopicIds")
            linked = [str(x) for x in raw_topics] if isinstance(raw_topics, list) else []
            return {
                "id": fid if fid is not None else 0,
                "title": str(title),
                "file_name": str(fname),
                "file_type": ftype,
                "question_count": qc,
                "linked_topic_ids": linked,
            }
        return data


class GeneratePlanRequest(BaseModel):
    start_date: date
    exam_date: date
    topics: list[TopicPlanInput] = Field(..., min_length=1, max_length=40)
    daily_hours: float = Field(default=2.0, ge=0.25, le=24.0)
    rest_weekdays: list[int] = Field(default_factory=lambda: [4]) # 0 = Monday .. 6 = Sunday (default Friday = 4)
    mode: str = Field(default="NORMAL") # NORMAL | SURVIVAL
    buffer_days_before_exam: int = Field(default=1, ge=0, le=7)
    review_ratio: float = Field(default=0.15, ge=0.0, le=0.4)
    course_difficulty: str | None = None # EASY | MEDIUM | HARD
    weekday_hours: dict[int, float] | None = None # 0 = Monday .. 6 = Sunday
    completed_today_minutes: int = Field(default=0, ge=0)
    prioritize_hard_topics: bool = False
    course_type: str = Field(default="THEORY") # THEORY | PROBLEM_SOLVING | MIXED
    existing_load_by_date: dict[str, int] | None = None
    practice_files: list[PracticeFilePlanInput] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_plan_request(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            # Normalize date aliases
            if "start_date" not in d and "startDate" in d:
                d["start_date"] = d["startDate"]
            if not d.get("start_date"):
                d["start_date"] = date.today()

            if "exam_date" not in d and "examDate" in d:
                d["exam_date"] = d["examDate"]
            if not d.get("exam_date"):
                d["exam_date"] = date.today() + timedelta(days=14)

            # Daily hours
            if "daily_hours" not in d and "dailyHours" in d:
                d["daily_hours"] = d["dailyHours"]
            try:
                dh = float(d.get("daily_hours", 2.0))
                if dh < 0.25:
                    d["daily_hours"] = 0.25
                elif dh > 24.0:
                    d["daily_hours"] = 24.0
            except (ValueError, TypeError):
                d["daily_hours"] = 2.0

            # Rest weekdays (0 = Monday .. 6 = Sunday, default Friday = 4)
            if "rest_weekdays" not in d:
                if "restWeekdays" in d:
                    d["rest_weekdays"] = d["restWeekdays"]
                elif "restDays" in d:
                    d["rest_weekdays"] = d["restDays"]
                elif "rest_days" in d:
                    d["rest_weekdays"] = d["rest_days"]
                else:
                    d["rest_weekdays"] = [4]
            if d.get("rest_weekdays") is None or not isinstance(d.get("rest_weekdays"), list):
                d["rest_weekdays"] = [4]

            # Mode
            mode = d.get("mode", "NORMAL")
            d["mode"] = str(mode).upper()

            # Buffer days
            if "buffer_days_before_exam" not in d:
                b = d.get("bufferDaysBeforeExam") or d.get("bufferDays") or d.get("buffer_days") or 1
                try:
                    d["buffer_days_before_exam"] = min(7, max(0, int(b)))
                except (ValueError, TypeError):
                    d["buffer_days_before_exam"] = 1

            # Review ratio
            if "review_ratio" not in d:
                rr = d.get("reviewRatio") or d.get("review_ratio") or 0.15
                try:
                    d["review_ratio"] = min(0.4, max(0.0, float(rr)))
                except (ValueError, TypeError):
                    d["review_ratio"] = 0.15

            # Course difficulty from student feedback
            if "course_difficulty" not in d:
                diff = d.get("courseDifficulty") or d.get("difficulty")
                if diff:
                    d["course_difficulty"] = str(diff).upper()
            elif d.get("course_difficulty"):
                d["course_difficulty"] = str(d["course_difficulty"]).upper()

            # Per-weekday availability hours
            raw_wh = d.get("weekday_hours") if "weekday_hours" in d else d.get("weekdayHours")
            if isinstance(raw_wh, dict):
                parsed_wh: dict[int, float] = {}
                for k, v in raw_wh.items():
                    parsed_wh[int(k)] = float(v)
                d["weekday_hours"] = parsed_wh

            # Minutes already completed today
            raw_ctm = (
                d.get("completed_today_minutes")
                if "completed_today_minutes" in d
                else d.get("completedTodayMinutes")
            )
            if raw_ctm is not None:
                try:
                    d["completed_today_minutes"] = max(0, int(raw_ctm))
                except (ValueError, TypeError):
                    d["completed_today_minutes"] = 0

            # Course type
            ct = d.get("course_type") or d.get("courseType") or "THEORY"
            ct_norm = str(ct).strip().upper().replace("-", "_").replace(" ", "_")
            if ct_norm not in ("THEORY", "PROBLEM_SOLVING", "MIXED"):
                ct_norm = "THEORY"
            d["course_type"] = ct_norm

            raw_load = d.get("existing_load_by_date") if "existing_load_by_date" in d else d.get("existingLoadByDate")
            if isinstance(raw_load, dict):
                d["existing_load_by_date"] = {str(k): max(0, int(v)) for k, v in raw_load.items()}

            raw_pfiles = d.get("practice_files") if "practice_files" in d else d.get("practiceFiles")
            if isinstance(raw_pfiles, list):
                d["practice_files"] = raw_pfiles

            return d
        return data


class Task(BaseModel):
    date: date
    topic_ref: str
    topic_title: str | None = None
    task_type: str # STUDY | REVIEW | PRACTICE_SET | TIMED_MOCK_EXAM | ...
    minutes: int
    description: str | None = None
    subtopics: list[str] = Field(default_factory=list)
    practice_file_id: int | str | None = None
    practice_file_name: str | None = None
    question_start: int | None = None
    question_end: int | None = None


class SkippedTopic(BaseModel):
    ref: str
    reason: str


class PlanSummary(BaseModel):
    mode: str
    study_days: int
    capacity_minutes: int
    planned_minutes: int
    planned_topics: int
    skipped_count: int
    feasible: bool
    warnings: list[str]


class PlanResponseData(BaseModel):
    tasks: list[Task]
    skipped_topics: list[SkippedTopic]
    summary: PlanSummary
