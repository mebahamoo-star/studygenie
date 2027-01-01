import { getUserStoragePrefix } from "./courses-util";

export const LATE_GENIE_MIN_DAYS = 0;
export const LATE_GENIE_MAX_DAYS = 3;
export const LATE_GENIE_MIN_OVERDUE_TASKS = 1;
export const LATE_GENIE_MAX_COMPLETION_RATIO = 0.7;
export const LATE_GENIE_ROUTE_DELAY_MS = 3000;

export interface LateGeniePlanInput {
  studyPlanId?: number | null;
  courseId?: number | string | null;
  courseName?: string | null;
  examDate?: string | null;
  examType?: string | null;
  totalTasks?: number | null;
  completedTasks?: number | null;
  overdueTasks?: number | null;
}

export interface LateGenieExamInput {
  course?: string | null;
  courseId?: number | string | null;
  type?: string | null;
  date?: string | null;
}

export interface LateGenieDecision {
  courseName: string;
  daysRemaining: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function normalizeCourseKey(name?: string | null): string {
  return (name ?? "").trim().toLowerCase();
}

/**
 * Computes the whole calendar-day difference between a `YYYY-MM-DD` date string
 * and `now` in the user's local timezone (0 = today, 1 = tomorrow, -1 = yesterday).
 */
export function getCalendarDaysFromNow(
  dateStr?: string | null,
  now: Date = new Date()
): number | null {
  if (!dateStr || typeof dateStr !== "string") return null;
  const match = ISO_DATE_RE.exec(dateStr.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const examUtcMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(examUtcMidnight);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const todayUtcMidnight = Date.UTC(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );

  return Math.round((examUtcMidnight - todayUtcMidnight) / MS_PER_DAY);
}

/**
 * Pure decision function for the urgent "Late Genie" alert.
 *
 * A course triggers when ALL hold:
 * 1. Its nearest upcoming exam (date >= today, ignoring past exams) is 0..3 calendar days away.
 * 2. overdueTasks >= 1.
 * 3. totalTasks > 0 and completedTasks / totalTasks < 0.7.
 *
 * Returns `{ courseName, daysRemaining }` for the qualifying course with the nearest exam, or `null`.
 */
export function shouldShowLateGenie(
  plans: readonly LateGeniePlanInput[] | null | undefined,
  exams: readonly LateGenieExamInput[] | null | undefined,
  now: Date = new Date()
): LateGenieDecision | null {
  if (!Array.isArray(plans) || plans.length === 0) return null;
  const examList = Array.isArray(exams) ? exams : [];

  // Count how many plans belong to each course so expired per-exam plans can be skipped
  // when a course has multiple plans (e.g. a past Midterm plan + an active Final plan).
  const planCountByCourse = new Map<string, number>();
  for (const plan of plans) {
    const key =
      plan?.courseId != null && String(plan.courseId).trim() !== ""
        ? `id:${String(plan.courseId).trim()}`
        : `name:${normalizeCourseKey(plan?.courseName)}`;
    planCountByCourse.set(key, (planCountByCourse.get(key) ?? 0) + 1);
  }

  let best: LateGenieDecision | null = null;

  for (const plan of plans) {
    if (!plan) continue;
    const displayName = (plan.courseName ?? "").trim();
    const normPlanCourse = normalizeCourseKey(displayName);
    if (!displayName) continue;

    const totalTasks = Number(plan.totalTasks ?? 0);
    const completedTasks = Number(plan.completedTasks ?? 0);
    const overdueTasks = Number(plan.overdueTasks ?? 0);

    if (!Number.isFinite(totalTasks) || totalTasks <= 0) continue;
    if (!Number.isFinite(overdueTasks) || overdueTasks < LATE_GENIE_MIN_OVERDUE_TASKS) {
      continue;
    }
    if (
      !Number.isFinite(completedTasks) ||
      completedTasks / totalTasks >= LATE_GENIE_MAX_COMPLETION_RATIO
    ) {
      continue;
    }

    const courseGroupKey =
      plan.courseId != null && String(plan.courseId).trim() !== ""
        ? `id:${String(plan.courseId).trim()}`
        : `name:${normPlanCourse}`;
    const ownPlanDays = getCalendarDaysFromNow(plan.examDate, now);
    if (
      (planCountByCourse.get(courseGroupKey) ?? 0) > 1 &&
      ownPlanDays !== null &&
      ownPlanDays < LATE_GENIE_MIN_DAYS
    ) {
      continue;
    }

    const matchingExams = examList.filter((ex) => {
      if (!ex) return false;
      if (
        ex.courseId != null &&
        plan.courseId != null &&
        String(ex.courseId).trim() !== "" &&
        String(plan.courseId).trim() !== "" &&
        String(ex.courseId).trim() === String(plan.courseId).trim()
      ) {
        return true;
      }
      const normExamCourse = normalizeCourseKey(ex.course);
      return normExamCourse !== "" && normExamCourse === normPlanCourse;
    });

    const rawCandidateDates =
      matchingExams.length > 0
        ? matchingExams.map((ex) => ex.date)
        : [plan.examDate];

    let nearestUpcomingDays: number | null = null;
    for (const dateStr of rawCandidateDates) {
      const days = getCalendarDaysFromNow(dateStr, now);
      // Ignore missing/invalid dates and past exams (days < 0)
      if (days === null || days < LATE_GENIE_MIN_DAYS) continue;
      if (nearestUpcomingDays === null || days < nearestUpcomingDays) {
        nearestUpcomingDays = days;
      }
    }

    if (
      nearestUpcomingDays === null ||
      nearestUpcomingDays > LATE_GENIE_MAX_DAYS
    ) {
      continue;
    }

    if (best === null || nearestUpcomingDays < best.daysRemaining) {
      best = {
        courseName: displayName,
        daysRemaining: nearestUpcomingDays,
      };
    }
  }

  return best;
}

export function formatLocalCalendarDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getLateGenieDismissalStorageKey(): string {
  const prefix = getUserStoragePrefix();
  return `sg-${prefix}-late-genie-dismissed`;
}

export function isLateGenieDismissedToday(
  courseName: string,
  now: Date = new Date()
): boolean {
  const courseKey = normalizeCourseKey(courseName);
  if (!courseKey || typeof localStorage === "undefined") return false;
  try {
    const raw = localStorage.getItem(getLateGenieDismissalStorageKey());
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    return map?.[courseKey] === formatLocalCalendarDate(now);
  } catch {
    return false;
  }
}

export function markLateGenieDismissedToday(
  courseName: string,
  now: Date = new Date()
): void {
  const courseKey = normalizeCourseKey(courseName);
  if (!courseKey || typeof localStorage === "undefined") return;
  try {
    const storageKey = getLateGenieDismissalStorageKey();
    const todayKey = formatLocalCalendarDate(now);
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const next: Record<string, string> = {};
    // Keep only today's entries so storage stays bounded over time
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        if (v === todayKey) {
          next[k] = v;
        }
      }
    }
    next[courseKey] = todayKey;
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Ignore storage quota / private mode errors
  }
}
