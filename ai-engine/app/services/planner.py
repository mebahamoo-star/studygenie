import math
from datetime import timedelta

from app.errors import AppError
from app.schemas.plan import GeneratePlanRequest, PlanResponseData, PlanSummary, SkippedTopic, Task, TopicPlanInput


def _round_to_5(minutes: float) -> int:
    return int(math.ceil(minutes / 5.0)) * 5


def _scaled_review_offsets(
    comp_idx: int, num_days: int, mode: str, is_weak_quiz: bool = False
) -> list[int]:
    """Scale spaced-repetition offsets to remaining days, adding reinforcement for weak-quiz topics."""
    rem_days = (num_days - 1) - comp_idx
    if mode == "SURVIVAL":
        offsets = [rem_days] if rem_days >= 1 else [0]
    elif rem_days >= 7:
        offsets = [1, 3, 7]
    elif rem_days >= 3:
        offsets = sorted({1, max(2, round(rem_days / 2)), rem_days})
    elif rem_days == 2:
        offsets = [1, 2]
    elif rem_days == 1:
        offsets = [1]
    else:
        offsets = [0]

    if is_weak_quiz and rem_days >= 2:
        for candidate in [1, 2, 3, 4, 5, 6, rem_days]:
            if candidate <= rem_days and candidate not in offsets:
                offsets = sorted([*offsets, candidate])
                break

    return offsets


def generate_plan(req: GeneratePlanRequest) -> PlanResponseData:
    if any(isinstance(d, bool) or not isinstance(d, int) or d < 0 or d > 6 for d in req.rest_weekdays):
        raise AppError(
            status_code=422,
            error_code="INVALID_REST_DAYS",
            message="rest_weekdays must contain integers between 0 (Monday) and 6 (Sunday)",
        )

    if req.weekday_hours is not None:
        for k, v in req.weekday_hours.items():
            if isinstance(k, bool) or not isinstance(k, int) or k < 0 or k > 6:
                raise AppError(
                    status_code=422,
                    error_code="INVALID_WEEKDAY_HOURS",
                    message="weekday_hours keys must be integers between 0 (Monday) and 6 (Sunday)",
                )
            if v < 0.0 or v > 8.0:
                raise AppError(
                    status_code=422,
                    error_code="INVALID_WEEKDAY_HOURS",
                    message="weekday_hours values must be between 0.0 and 8.0 hours",
                )

    if req.exam_date < req.start_date:
        raise AppError(
            status_code=422,
            error_code="INVALID_DATES",
            message="exam_date cannot be before start_date",
        )

    days_between = (req.exam_date - req.start_date).days
    effective_rest_weekdays = set(req.rest_weekdays)
    if req.weekday_hours is not None:
        for wk, hrs in req.weekday_hours.items():
            if hrs <= 0.0:
                effective_rest_weekdays.add(wk)

    if days_between > 3 and effective_rest_weekdays >= {0, 1, 2, 3, 4, 5, 6}:
        raise AppError(
            status_code=422,
            error_code="NO_STUDY_DAYS",
            message="No valid study days in window: all weekdays are marked as rest days.",
        )

    warnings: list[str] = []
    if days_between <= 3 and req.mode != "SURVIVAL":
        warnings.append(
            f"Exam is in {days_between} day(s) — Survival mode is recommended to focus on core topics."
            if days_between > 0
            else "Exam is today — Survival mode is recommended for a focused same-day review."
        )

    NORMAL_MINUTES = {"light": 5, "medium": 10, "heavy": 15}
    SURVIVAL_MINUTES = {"light": 3, "medium": 5, "heavy": 10}

    # Calibrate topics based on deterministic complexity mapping & exam feedback
    all_topic_titles: dict[str, str] = {t.ref: t.chapter_title for t in req.topics}
    calibrated_topics: list[TopicPlanInput] = []
    pre_skipped: list[SkippedTopic] = []
    has_heavily_tested = False
    has_hard_topics = False
    has_weak_quiz = False

    for t in req.topics:
        imp = t.importance
        comp = (t.complexity or "medium").lower().strip()
        if comp not in NORMAL_MINUTES:
            comp = "medium"

        # Survival mode includes core topics only
        if req.mode == "SURVIVAL" and not t.is_core and imp < 3:
            pre_skipped.append(SkippedTopic(ref=t.ref, reason="NOT_CORE"))
            continue

        if t.custom_minutes and t.custom_minutes > 0:
            assigned_mins = t.custom_minutes
        elif req.mode == "SURVIVAL":
            assigned_mins = SURVIVAL_MINUTES[comp]
        else:
            assigned_mins = NORMAL_MINUTES[comp]

        hrs = round(assigned_mins / 60.0, 2)
        is_weak = bool(t.is_weak_quiz or (t.quiz_score is not None and t.quiz_score < 60.0))

        # Boost priority of topics past students reported as heavily tested on exams
        if t.is_heavily_tested:
            imp = min(5, imp + 1)
            has_heavily_tested = True

        # Boost priority of topics with weak quiz performance (< 60%)
        if is_weak:
            imp = min(5, imp + 1)
            has_weak_quiz = True

        if t.is_hard:
            has_hard_topics = True

        calibrated_topics.append(
            TopicPlanInput(
                ref=t.ref,
                chapter_title=t.chapter_title,
                order_index=t.order_index,
                complexity=comp,
                is_core=t.is_core,
                custom_minutes=assigned_mins,
                estimated_hours=hrs,
                importance=imp,
                subtopics=t.subtopics or [],
                is_heavily_tested=t.is_heavily_tested,
                is_hard=t.is_hard,
                is_weak_quiz=is_weak,
                quiz_score=t.quiz_score,
            )
        )

    if req.mode == "SURVIVAL" and pre_skipped:
        warnings.append(f"Survival Mode: Focused on core topics only ({len(pre_skipped)} non-core topic(s) skipped).")

    if has_heavily_tested:
        warnings.append("Adaptive Planner: Prioritized high-yield topics heavily tested on past exams.")
    if has_hard_topics:
        warnings.append("Adaptive Planner: Allocated extra study time for topics rated hard by students.")
    if has_weak_quiz:
        warnings.append("Adaptive Planner: Added extra review sessions for topics with weak quiz scores (<60%).")

    if req.course_difficulty == "HARD":
        warnings.append("Adaptive Planner: Course rated HARD by students; reinforced study and review intervals.")
    elif req.course_difficulty == "EASY":
        warnings.append("Adaptive Planner: Course rated EASY by students; streamlined study schedule.")

    topic_map: dict[str, TopicPlanInput] = {t.ref: t for t in calibrated_topics}

    days_between = (req.exam_date - req.start_date).days
    is_same_day_exam = days_between == 0
    is_urgent_window = days_between <= 3

    if is_same_day_exam:
        effective_buffer = 0
        study_dates = [req.start_date]
        if req.start_date.weekday() in effective_rest_weekdays:
            warnings.append(
                "Exam is today and today was marked as a rest day — included today for a short same-day review."
            )
        else:
            warnings.append("Exam is today — scheduled a focused same-day review.")
    elif is_urgent_window:
        # With 3 days or fewer, skip mandatory buffer and rest days so study time isn't lost
        effective_buffer = 0
        last_possible = req.exam_date - timedelta(days=1)
        all_window_dates = []
        curr = req.start_date
        while curr <= last_possible:
            all_window_dates.append(curr)
            curr += timedelta(days=1)
        non_rest_dates = [d for d in all_window_dates if d.weekday() not in effective_rest_weekdays]
        skipped_rest = [d for d in all_window_dates if d.weekday() in effective_rest_weekdays]
        study_dates = all_window_dates if skipped_rest else non_rest_dates
        if skipped_rest:
            if not non_rest_dates:
                warnings.append(
                    "Your chosen rest day(s) left no study days before the exam — skipped rest days so you can study."
                )
            else:
                warnings.append(
                    "Exam is within 3 days — skipped mandatory rest and buffer days to maximize study time."
                )
    else:
        if req.buffer_days_before_exam > 0:
            effective_buffer = min(req.buffer_days_before_exam, max(1, days_between - 1))
        else:
            effective_buffer = 0
        end_date = req.exam_date - timedelta(days=effective_buffer)

        study_dates = []
        curr = req.start_date
        while curr <= end_date:
            if curr.weekday() not in effective_rest_weekdays:
                study_dates.append(curr)
            curr += timedelta(days=1)

        if not study_dates and effective_buffer > 0:
            curr = req.start_date
            last_possible = req.exam_date - timedelta(days=1)
            while curr <= last_possible:
                if curr.weekday() not in effective_rest_weekdays:
                    study_dates.append(curr)
                curr += timedelta(days=1)
            if study_dates:
                warnings.append("Buffer days before exam were reduced to fit available study days.")

        if not study_dates:
            raise AppError(
                status_code=422,
                error_code="NO_STUDY_DAYS",
                message="No valid study days in window given the selected rest days.",
            )

    today_remaining_cap: int | None = None
    if req.completed_today_minutes > 0 and study_dates and study_dates[0] == req.start_date:
        today_hrs = (
            req.weekday_hours.get(study_dates[0].weekday(), req.daily_hours)
            if req.weekday_hours is not None
            else req.daily_hours
        )
        base_today_cap = _round_to_5(max(0.25, today_hrs) * 60)
        rem_today_cap = max(0, ((base_today_cap - req.completed_today_minutes) // 5) * 5)
        if rem_today_cap == 0 and len(study_dates) > 1:
            study_dates = study_dates[1:]
        else:
            today_remaining_cap = rem_today_cap

    num_days = len(study_dates)
    day_cap_map: dict[int, int] = {}
    day_study_cap_map: dict[int, int] = {}
    day_review_cap_map: dict[int, int] = {}

    course_type_norm = (req.course_type or "THEORY").upper()
    practice_share = (
        0.70 if course_type_norm == "PROBLEM_SOLVING"
        else 0.50 if course_type_norm == "MIXED"
        else 0.20
    )
    practice_files = list(req.practice_files or [])
    has_practice_files = len(practice_files) > 0

    for i, d_obj in enumerate(study_dates):
        if i == 0 and today_remaining_cap is not None:
            d_cap = today_remaining_cap
        else:
            day_hrs = (
                req.weekday_hours.get(d_obj.weekday(), req.daily_hours)
                if req.weekday_hours is not None
                else req.daily_hours
            )
            d_cap = _round_to_5(max(0.25, day_hrs) * 60)
        if req.existing_load_by_date:
            other_used = req.existing_load_by_date.get(d_obj.isoformat(), 0)
            if other_used > 0:
                d_cap = min(d_cap, max(0, 480 - other_used))
        day_cap_map[i] = d_cap
        course_type_norm = (req.course_type or "THEORY").upper()
        practice_share = (
            0.70 if course_type_norm == "PROBLEM_SOLVING"
            else 0.50 if course_type_norm == "MIXED"
            else 0.20
        )
        if d_cap <= 0:
            day_review_cap_map[i] = 0
            day_study_cap_map[i] = 0
        elif req.mode == "SURVIVAL":
            if practice_files and num_days >= 1 and d_cap >= 30:
                r_cap = min(d_cap // 3, _round_to_5(d_cap * min(0.35, practice_share)))
                day_review_cap_map[i] = r_cap
                day_study_cap_map[i] = max(0, d_cap - r_cap)
            else:
                day_review_cap_map[i] = 0
                day_study_cap_map[i] = d_cap
        else:
            # Reserve practice_share (or review_ratio minimum) for review + practice tasks
            # For same-day exam, reserve a small slice only if practice_files exist and capacity allows
            if is_same_day_exam:
                effective_non_study_ratio = min(0.25, practice_share) if (practice_files and d_cap >= 45) else 0.0
            else:
                effective_non_study_ratio = max(req.review_ratio, practice_share) if num_days > 1 and d_cap >= 20 else (
                    min(0.35, practice_share) if (practice_files and d_cap >= 45) else 0.0
                )
            r_cap = _round_to_5(d_cap * effective_non_study_ratio) if effective_non_study_ratio > 0 else 0
            r_cap = min(d_cap, r_cap)
            day_review_cap_map[i] = r_cap
            day_study_cap_map[i] = max(0, d_cap - r_cap)

    total_capacity = sum(day_cap_map.values())
    total_required_study_mins = sum(
        t.custom_minutes if (t.custom_minutes and t.custom_minutes > 0) else max(1, int(round(t.estimated_hours * 60)))
        for t in calibrated_topics
    )

    # Reserve final study day(s) exclusively for cumulative review when capacity allows
    if num_days >= 14 and sum(day_study_cap_map[i] for i in range(num_days - 2)) >= total_required_study_mins:
        reserved_review_days = 2
    elif num_days >= 3 and sum(day_study_cap_map[i] for i in range(num_days - 1)) >= total_required_study_mins:
        reserved_review_days = 1
    else:
        reserved_review_days = 0

    study_window_days = max(1, num_days - reserved_review_days)
    available_study_capacity = sum(day_study_cap_map[i] for i in range(study_window_days))

    tasks: list[Task] = []
    skipped: list[SkippedTopic] = list(pre_skipped)
    feasible = True

    # Importance-first selection whenever capacity is insufficient or in SURVIVAL mode
    if total_required_study_mins <= available_study_capacity and req.mode != "SURVIVAL":
        selected_topics = list(calibrated_topics)
    else:
        priority_topics = sorted(
            calibrated_topics,
            key=lambda t: (
                1 if (t.is_weak_quiz or t.is_hard) else 0,
                t.importance,
                t.importance / t.estimated_hours,
                -t.order_index,
            ),
            reverse=True,
        )
        selected_topics = []
        used_cap = 0
        skip_reason = "NOT_ESSENTIAL" if req.mode == "SURVIVAL" else "NO_CAPACITY"
        for t in priority_topics:
            t_mins = t.custom_minutes if (t.custom_minutes and t.custom_minutes > 0) else max(1, int(round(t.estimated_hours * 60)))
            if used_cap + t_mins <= available_study_capacity:
                selected_topics.append(t)
                used_cap += t_mins
            elif not selected_topics and available_study_capacity >= 5:
                # Never leave the plan empty if at least 5 minutes exist; fit highest-priority topic in remaining cap
                capped = t.model_copy(update={"custom_minutes": available_study_capacity})
                selected_topics.append(capped)
                topic_map[capped.ref] = capped
                used_cap += available_study_capacity
            else:
                skipped.append(SkippedTopic(ref=t.ref, reason=skip_reason))

        if skipped:
            left_out_titles = [
                all_topic_titles.get(s.ref, f"Topic {s.ref}")
                for s in skipped
            ]
            preview = ", ".join(left_out_titles[:5])
            if len(left_out_titles) > 5:
                preview += f" (+{len(left_out_titles) - 5} more)"
            warnings.append(f"Left out {len(skipped)} lower-priority topic(s) due to limited time: {preview}.")

        if req.mode == "SURVIVAL":
            imp5_all_selected = all((t in selected_topics) for t in calibrated_topics if t.importance == 5)
            if not imp5_all_selected:
                feasible = False
                warnings.append("Could not fit all importance-5 topics in SURVIVAL mode.")
        else:
            if skipped:
                feasible = False
                warnings.append(
                    "Some topics could not fit. Prioritized highest-importance topics; "
                    "we recommend trying SURVIVAL mode or increasing daily hours."
                )

    # Schedule selected topics (hard/weak topics first when prioritize_hard_topics is enabled)
    if req.prioritize_hard_topics:
        selected_topics.sort(
            key=lambda t: (
                -(1 if (t.is_hard or t.is_weak_quiz) else 0),
                -(1 if t.is_heavily_tested else 0),
                -t.importance,
                t.order_index,
            )
        )
    else:
        selected_topics.sort(key=lambda t: t.order_index)
    planned_topics_count = len(selected_topics)

    # Load-balanced daily study budget across study_window_days weighted by per-day capacity
    total_selected_study_mins = sum(
        t.custom_minutes if (t.custom_minutes and t.custom_minutes > 0) else max(1, int(round(t.estimated_hours * 60)))
        for t in selected_topics
    )
    day_study_budget: dict[int, int] = {}
    rem_pool = total_selected_study_mins
    rem_cap_pool = sum(day_study_cap_map[d] for d in range(study_window_days))
    for d in range(study_window_days):
        d_cap = day_study_cap_map[d]
        if rem_pool <= 0 or rem_cap_pool <= 0 or d_cap <= 0:
            day_study_budget[d] = 0
        else:
            ideal = _round_to_5(rem_pool * (d_cap / rem_cap_pool))
            budget = min(d_cap, max(5, min(rem_pool, ideal)))
            day_study_budget[d] = budget
            rem_pool -= budget
            rem_cap_pool -= d_cap

    if rem_pool > 0:
        for d in range(study_window_days):
            if rem_pool <= 0:
                break
            extra_cap = day_study_cap_map[d] - day_study_budget[d]
            if extra_cap > 0:
                add = min(rem_pool, extra_cap)
                day_study_budget[d] += add
                rem_pool -= add

    day_study_used: dict[int, int] = {i: 0 for i in range(num_days)}
    topic_completion_day: dict[str, int] = {}

    day_idx = 0
    for t in selected_topics:
        rem = t.custom_minutes if (t.custom_minutes and t.custom_minutes > 0) else max(1, int(round(t.estimated_hours * 60)))
        subtopics_str = ", ".join(t.subtopics[:3]) if t.subtopics else ""
        desc = f"Study {t.chapter_title}"
        if t.is_heavily_tested:
            desc += " [High-Yield Exam Focus]"
        elif t.is_weak_quiz:
            desc += " [Weak Quiz Focus]"
        elif t.is_hard:
            desc += " [Challenging Concept Focus]"
        if subtopics_str:
            desc += f" (Focus: {subtopics_str})"

        last_study_day_idx = min(day_idx, study_window_days - 1)
        while rem > 0 and day_idx < study_window_days:
            avail = day_study_budget[day_idx] - day_study_used[day_idx]
            if avail <= 0:
                day_idx += 1
                continue

            take = min(rem, avail)
            tasks.append(
                Task(
                    date=study_dates[day_idx],
                    topic_ref=t.ref,
                    topic_title=t.chapter_title,
                    task_type="STUDY",
                    minutes=take,
                    description=desc,
                    subtopics=t.subtopics or [],
                )
            )
            day_study_used[day_idx] += take
            rem -= take
            last_study_day_idx = day_idx

        topic_completion_day[t.ref] = last_study_day_idx

    # Spaced-repetition & cumulative reviews (never exceeding per-day cap)
    day_review_used: dict[int, int] = {i: 0 for i in range(num_days)}
    scheduled_topic_reviews: set[tuple[int, str]] = set()
    unscheduled_review_count = 0

    def avail_on_day(d_idx: int) -> int:
        return max(0, day_cap_map[d_idx] - day_study_used[d_idx] - day_review_used[d_idx])

    def make_review_desc(t_obj: TopicPlanInput, cumulative: bool = False) -> str:
        subtopics_str = ", ".join(t_obj.subtopics[:2]) if t_obj.subtopics else ""
        if cumulative:
            prefix = "Cumulative Review & Practice Quiz"
        elif t_obj.is_weak_quiz:
            prefix = "Weak Quiz Reinforcement & Active Recall"
        elif t_obj.is_heavily_tested:
            prefix = "Active Recall (High-Yield Focus)"
        else:
            prefix = "Active Recall & Practice Quiz"
        d_txt = f"{prefix}: {t_obj.chapter_title}"
        if subtopics_str:
            d_txt += f" (Practice: {subtopics_str})"
        return d_txt

    topic_offsets = {
        t.ref: _scaled_review_offsets(
            topic_completion_day[t.ref], num_days, req.mode, is_weak_quiz=t.is_weak_quiz
        )
        for t in selected_topics
        if t.ref in topic_completion_day
    }

    review_priority_topics = sorted(
        [t for t in selected_topics if t.ref in topic_completion_day],
        key=lambda t: (1 if t.is_weak_quiz else 0, t.importance, -t.order_index),
        reverse=True,
    )

    min_review_mins = 15 if req.mode != "SURVIVAL" else 5

    # Pass 1: Guarantee at least one review per planned topic when capacity allows
    for t in review_priority_topics:
        comp_idx = topic_completion_day[t.ref]
        first_offset = topic_offsets[t.ref][0]
        target_start = min(num_days - 1, comp_idx + first_offset)

        candidate_days = list(range(target_start, num_days)) + list(range(comp_idx, target_start))
        placed = False
        for r_idx in candidate_days:
            if (r_idx, t.ref) in scheduled_topic_reviews:
                continue
            avail = avail_on_day(r_idx)
            if avail >= min_review_mins:
                take = min(15, avail)
                take = (take // 5) * 5
                if take >= min_review_mins:
                    tasks.append(
                        Task(
                            date=study_dates[r_idx],
                            topic_ref=t.ref,
                            topic_title=t.chapter_title,
                            task_type="REVIEW",
                            minutes=take,
                            description=make_review_desc(t),
                            subtopics=t.subtopics or [],
                        )
                    )
                    day_review_used[r_idx] += take
                    scheduled_topic_reviews.add((r_idx, t.ref))
                    placed = True
                    break

        if not placed:
            unscheduled_review_count += 1

    # Pass 2: Additional scaled spaced-repetition intervals (NORMAL mode, or weak-quiz topics in SURVIVAL)
    for t in review_priority_topics:
        if t.ref not in topic_completion_day:
            continue
        if req.mode == "SURVIVAL" and not t.is_weak_quiz:
            continue
        comp_idx = topic_completion_day[t.ref]
        for offset in topic_offsets[t.ref][1:]:
            target_idx = min(num_days - 1, comp_idx + offset)
            placed = False
            for r_idx in range(target_idx, num_days):
                if (r_idx, t.ref) in scheduled_topic_reviews:
                    continue
                if avail_on_day(r_idx) >= min_review_mins:
                    take = min(15, avail_on_day(r_idx))
                    take = (take // 5) * 5
                    if take >= min_review_mins:
                        tasks.append(
                            Task(
                                date=study_dates[r_idx],
                                topic_ref=t.ref,
                                topic_title=t.chapter_title,
                                task_type="REVIEW",
                                minutes=take,
                                description=make_review_desc(t),
                                subtopics=t.subtopics or [],
                            )
                        )
                        day_review_used[r_idx] += take
                        scheduled_topic_reviews.add((r_idx, t.ref))
                        placed = True
                        break
            if not placed:
                unscheduled_review_count += 1

    # Pass 3: Cumulative review on reserved final day(s)
    if reserved_review_days > 0 and selected_topics:
        final_review_days = list(range(study_window_days, num_days))
        for r_idx in final_review_days:
            for t in review_priority_topics:
                avail = avail_on_day(r_idx)
                if avail < 15:
                    break
                if (r_idx, t.ref) in scheduled_topic_reviews:
                    continue
                take = min(30, avail)
                take = (take // 5) * 5
                if take >= 15:
                    tasks.append(
                        Task(
                            date=study_dates[r_idx],
                            topic_ref=t.ref,
                            topic_title=t.chapter_title,
                            task_type="REVIEW",
                            minutes=take,
                            description=make_review_desc(t, cumulative=True),
                            subtopics=t.subtopics or [],
                        )
                    )
                    day_review_used[r_idx] += take
                    scheduled_topic_reviews.add((r_idx, t.ref))

    # Pass 4: Course-type practice tasks (min 25m per session; grouped on fewer days if needed)
    # Course type sets practice share: THEORY=20%, MIXED=50%, PROBLEM_SOLVING=70%.
    # Practice files (when uploaded) apply to ALL course types including THEORY.
    course_type_norm = (req.course_type or "THEORY").upper()
    practice_share = (
        0.70 if course_type_norm == "PROBLEM_SOLVING"
        else 0.50 if course_type_norm == "MIXED"
        else 0.20
    )
    practice_files = list(req.practice_files or [])
    has_practice_files = len(practice_files) > 0

    if selected_topics and num_days >= 1:
        practice_labels = {
            "FORMULAS": "Formulas & Key Concepts",
            "WORKED_EXAMPLE": "Worked Examples",
            "PRACTICE_SET": "Practice Problem Set",
            "REDO_MISTAKES": "Redo Mistakes",
            "TIMED_MOCK_EXAM": "Timed Mock Exam",
        }
        min_practice_mins = 20 if course_type_norm == "THEORY" else 25
        carried_practice = 0
        p_idx = 0
        early_end = max(1, num_days // 3)
        mid_end = max(early_end + 1, (2 * num_days) // 3) if num_days >= 3 else num_days - 1

        # Track latest STUDY/REVIEW day per topic so THEORY schedules past-exam questions after review
        latest_study_review_day: dict[str, int] = {}
        for existing_t in tasks:
            if existing_t.task_type in ("STUDY", "REVIEW"):
                try:
                    day_idx = study_dates.index(existing_t.date)
                    prev_idx = latest_study_review_day.get(existing_t.topic_ref, -1)
                    if day_idx > prev_idx:
                        latest_study_review_day[existing_t.topic_ref] = day_idx
                except ValueError:
                    pass

        file_cursor: dict[str, int] = {str(pf.id): 1 for pf in practice_files}

        def pick_practice_file(topic_ref: str, prefer_exam: bool = False):
            if not practice_files:
                return None
            linked = [
                pf for pf in practice_files
                if not pf.linked_topic_ids or topic_ref in pf.linked_topic_ids
            ]
            pool = linked if linked else practice_files
            if prefer_exam:
                exams = [pf for pf in pool if pf.file_type == "PAST_EXAM"]
                if exams:
                    return exams[p_idx % len(exams)]
            else:
                sheets = [pf for pf in pool if pf.file_type == "PROBLEM_SHEET"]
                if sheets:
                    return sheets[p_idx % len(sheets)]
            return pool[p_idx % len(pool)]

        def assign_question_range(pf, mins: int, is_mock: bool = False) -> tuple[int, int, bool]:
            fid = str(pf.id)
            total_q = max(1, int(pf.question_count or 10))
            chunk = max(3, min(10, mins // 4)) if is_mock else max(2, min(8, mins // 5))
            start_q = file_cursor.get(fid, 1)
            wrapped = False
            if start_q > total_q:
                start_q = 1
                wrapped = True
            end_q = min(total_q, start_q + chunk - 1)
            file_cursor[fid] = end_q + 1
            return start_q, end_q, wrapped

        for r_idx in range(num_days):
            target_for_day = _round_to_5(day_cap_map[r_idx] * practice_share)
            carried_practice += target_for_day
            avail = avail_on_day(r_idx)
            if avail < min_practice_mins or carried_practice < min_practice_mins:
                continue

            take = min(avail, max(min_practice_mins, carried_practice))
            take = (take // 5) * 5
            if take < min_practice_mins:
                continue

            carried_practice = max(0, carried_practice - take)

            # For THEORY with practice files, prefer topics already studied/reviewed by day r_idx
            if course_type_norm == "THEORY" and has_practice_files:
                reviewed_candidates = [
                    t for t in review_priority_topics
                    if latest_study_review_day.get(t.ref, 0) <= r_idx
                ]
                topic_pool = reviewed_candidates if reviewed_candidates else review_priority_topics
            else:
                topic_pool = review_priority_topics

            topic_obj = topic_pool[p_idx % len(topic_pool)]
            is_mock_day = (r_idx == num_days - 1 and num_days >= 2)

            if course_type_norm == "THEORY" and not has_practice_files:
                # Theory without uploaded files uses quiz/flashcard tasks
                p_idx += 1
                tasks.append(
                    Task(
                        date=study_dates[r_idx],
                        topic_ref=topic_obj.ref,
                        topic_title=topic_obj.chapter_title,
                        task_type="REVIEW",
                        minutes=take,
                        description=f"Quiz & Flashcards: {topic_obj.chapter_title}",
                        subtopics=topic_obj.subtopics or [],
                    )
                )
                day_review_used[r_idx] += take
                continue

            if has_practice_files:
                if is_mock_day:
                    p_type = "TIMED_MOCK_EXAM"
                elif course_type_norm == "THEORY":
                    p_type = "PRACTICE_SET"
                elif r_idx < early_end:
                    p_type = "PRACTICE_SET" if p_idx % 2 == 0 else "WORKED_EXAMPLE"
                elif r_idx < mid_end:
                    p_type = "PRACTICE_SET"
                else:
                    p_type = "REDO_MISTAKES" if (topic_obj.is_weak_quiz or topic_obj.is_hard or p_idx % 2 == 0) else "PRACTICE_SET"

                pf = pick_practice_file(
                    topic_obj.ref,
                    prefer_exam=(p_type == "TIMED_MOCK_EXAM" or course_type_norm == "THEORY"),
                )
                q_start, q_end, wrapped = assign_question_range(pf, take, is_mock=(p_type == "TIMED_MOCK_EXAM"))
                if wrapped and p_type == "PRACTICE_SET":
                    p_type = "REDO_MISTAKES"
                q_range = f"Q{q_start}-Q{q_end}" if q_end > q_start else f"Q{q_start}"
                if course_type_norm == "THEORY" and p_type == "PRACTICE_SET":
                    label = "Past-Exam Questions" if pf.file_type == "PAST_EXAM" else "Practice Questions"
                else:
                    label = practice_labels[p_type]
                desc = f"{label} ({pf.file_name}, {q_range}): {topic_obj.chapter_title}"
                p_idx += 1
                tasks.append(
                    Task(
                        date=study_dates[r_idx],
                        topic_ref=topic_obj.ref,
                        topic_title=topic_obj.chapter_title,
                        task_type=p_type,
                        minutes=take,
                        description=desc,
                        subtopics=topic_obj.subtopics or [],
                        practice_file_id=pf.id,
                        practice_file_name=pf.file_name,
                        question_start=q_start,
                        question_end=q_end,
                    )
                )
            else:
                # Problem-solving & Mixed without files: generic practice tasks
                if is_mock_day:
                    p_type = "TIMED_MOCK_EXAM"
                elif r_idx < early_end:
                    p_type = "FORMULAS" if p_idx % 2 == 0 else "WORKED_EXAMPLE"
                elif r_idx < mid_end:
                    p_type = "PRACTICE_SET" if p_idx % 3 != 2 else "WORKED_EXAMPLE"
                else:
                    p_type = "REDO_MISTAKES" if (topic_obj.is_weak_quiz or topic_obj.is_hard or p_idx % 2 == 0) else "PRACTICE_SET"

                p_idx += 1
                tasks.append(
                    Task(
                        date=study_dates[r_idx],
                        topic_ref=topic_obj.ref,
                        topic_title=topic_obj.chapter_title,
                        task_type=p_type,
                        minutes=take,
                        description=f"{practice_labels[p_type]}: {topic_obj.chapter_title}",
                        subtopics=topic_obj.subtopics or [],
                    )
                )
            day_review_used[r_idx] += take

    if unscheduled_review_count > 0:
        warnings.append(
            f"Could not schedule {unscheduled_review_count} review session(s) due to limited daily capacity."
        )

    # Pass 5: "Review cheat sheets" task (10 min, near the exam, included in NORMAL and SURVIVAL)
    if selected_topics and num_days >= 1:
        last_idx = num_days - 1
        last_date = study_dates[last_idx]
        if day_cap_map.get(last_idx, 0) >= 15:
            avail_last = avail_on_day(last_idx)
            if avail_last < 10:
                needed = 10 - avail_last
                day_tasks = [t for t in tasks if t.date == last_date and t.minutes >= 20]
                day_tasks.sort(key=lambda t: (t.task_type == "TIMED_MOCK_EXAM", -t.minutes))
                if day_tasks:
                    donor = day_tasks[0]
                    shrink = min(needed, donor.minutes - 10)
                    if shrink > 0:
                        donor.minutes -= shrink
                        if donor.task_type == "STUDY":
                            day_study_used[last_idx] = max(0, day_study_used[last_idx] - shrink)
                        else:
                            day_review_used[last_idx] = max(0, day_review_used[last_idx] - shrink)
            avail_last = avail_on_day(last_idx)
            if avail_last >= 10:
                cheat_topic = selected_topics[-1]
                tasks.append(
                    Task(
                        date=last_date,
                        topic_ref=cheat_topic.ref,
                        topic_title="Review cheat sheets",
                        task_type="CHEAT_SHEET_REVIEW",
                        minutes=10,
                        description="Review cheat sheets",
                        subtopics=[],
                    )
                )
                day_review_used[last_idx] += 10

    # Sort tasks by date, then task type (STUDY before REVIEW), then syllabus order_index
    tasks.sort(
        key=lambda x: (
            x.date,
            0 if x.task_type == "STUDY" else 1,
            topic_map[x.topic_ref].order_index if x.topic_ref in topic_map else 999,
            x.topic_ref,
        )
    )

    planned_minutes = sum(t.minutes for t in tasks)

    summary = PlanSummary(
        mode=req.mode,
        study_days=num_days,
        capacity_minutes=total_capacity,
        planned_minutes=planned_minutes,
        planned_topics=planned_topics_count,
        skipped_count=len(skipped),
        feasible=feasible,
        warnings=warnings,
    )

    return PlanResponseData(tasks=tasks, skipped_topics=skipped, summary=summary)
