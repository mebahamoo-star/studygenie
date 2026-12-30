import { beforeEach, describe, expect, it } from "vitest";
import {
  LATE_GENIE_MAX_COMPLETION_RATIO,
  LATE_GENIE_MAX_DAYS,
  LATE_GENIE_MIN_DAYS,
  LATE_GENIE_MIN_OVERDUE_TASKS,
  getLateGenieDismissalStorageKey,
  isLateGenieDismissedToday,
  markLateGenieDismissedToday,
  shouldShowLateGenie,
} from "@/lib/late-genie";

describe("shouldShowLateGenie", () => {
  // Local reference date: May 10, 2026 at 21:30 local time
  const now = new Date(2026, 4, 10, 21, 30, 0);

  it("exposes the expected threshold constants", () => {
    expect(LATE_GENIE_MIN_DAYS).toBe(0);
    expect(LATE_GENIE_MAX_DAYS).toBe(3);
    expect(LATE_GENIE_MIN_OVERDUE_TASKS).toBe(1);
    expect(LATE_GENIE_MAX_COMPLETION_RATIO).toBe(0.7);
  });

  it("triggers when exam is 0..3 days away, overdueTasks >= 1, and completion < 0.7", () => {
    const result = shouldShowLateGenie(
      [
        {
          studyPlanId: 1,
          courseId: 10,
          courseName: "Algorithms",
          totalTasks: 10,
          completedTasks: 6, // 0.6 < 0.7
          overdueTasks: 1,
        },
      ],
      [{ courseId: 10, course: "Algorithms", type: "Midterm", date: "2026-05-12" }],
      now
    );

    expect(result).toEqual({ courseName: "Algorithms", daysRemaining: 2 });
  });

  it("includes boundary exam dates at 0 days (today) and 3 days, and rejects 4 days", () => {
    const basePlan = {
      courseId: 10,
      courseName: "Operating Systems",
      totalTasks: 10,
      completedTasks: 2,
      overdueTasks: 2,
    };

    expect(
      shouldShowLateGenie(
        [basePlan],
        [{ course: "Operating Systems", date: "2026-05-10" }],
        now
      )
    ).toEqual({ courseName: "Operating Systems", daysRemaining: 0 });

    expect(
      shouldShowLateGenie(
        [basePlan],
        [{ course: "Operating Systems", date: "2026-05-13" }],
        now
      )
    ).toEqual({ courseName: "Operating Systems", daysRemaining: 3 });

    expect(
      shouldShowLateGenie(
        [basePlan],
        [{ course: "Operating Systems", date: "2026-05-14" }],
        now
      )
    ).toBeNull();
  });

  it("returns null when overdueTasks is 0", () => {
    expect(
      shouldShowLateGenie(
        [
          {
            courseId: 10,
            courseName: "Databases",
            totalTasks: 10,
            completedTasks: 2,
            overdueTasks: 0,
          },
        ],
        [{ course: "Databases", date: "2026-05-11" }],
        now
      )
    ).toBeNull();
  });

  it("returns null when completedTasks / totalTasks is >= 0.7 or totalTasks is 0", () => {
    expect(
      shouldShowLateGenie(
        [
          {
            courseId: 10,
            courseName: "Networks",
            totalTasks: 10,
            completedTasks: 7, // exactly 0.7 -> does not trigger
            overdueTasks: 2,
          },
        ],
        [{ course: "Networks", date: "2026-05-11" }],
        now
      )
    ).toBeNull();

    expect(
      shouldShowLateGenie(
        [
          {
            courseId: 10,
            courseName: "Empty Plan",
            totalTasks: 0,
            completedTasks: 0,
            overdueTasks: 1,
          },
        ],
        [{ course: "Empty Plan", date: "2026-05-11" }],
        now
      )
    ).toBeNull();
  });

  it("returns null for past exam dates and missing or malformed exam dates", () => {
    const behindPlan = {
      courseId: 10,
      courseName: "Compilers",
      totalTasks: 8,
      completedTasks: 1,
      overdueTasks: 3,
    };

    // Past exam (yesterday)
    expect(
      shouldShowLateGenie(
        [behindPlan],
        [{ course: "Compilers", date: "2026-05-09" }],
        now
      )
    ).toBeNull();

    // Missing exam date (no matching exam and no plan.examDate)
    expect(shouldShowLateGenie([behindPlan], [], now)).toBeNull();

    // Empty / invalid exam date string
    expect(
      shouldShowLateGenie(
        [{ ...behindPlan, examDate: "not-a-date" }],
        [{ course: "Compilers", date: "" }],
        now
      )
    ).toBeNull();
  });

  it("picks the nearest UPCOMING exam (date >= today) and ignores past exams when a course has several exams", () => {
    const plan = {
      courseId: 42,
      courseName: "Software Engineering",
      totalTasks: 12,
      completedTasks: 3,
      overdueTasks: 2,
    };

    // Course has a past Midterm (-5d), an upcoming Final (+30d), and an upcoming Quiz/Midterm 2 (+2d)
    const result = shouldShowLateGenie(
      [plan],
      [
        { courseId: 42, course: "Software Engineering", type: "Midterm 1", date: "2026-05-05" },
        { courseId: 42, course: "Software Engineering", type: "Final", date: "2026-06-09" },
        { courseId: 42, course: "Software Engineering", type: "Midterm 2", date: "2026-05-12" },
      ],
      now
    );
    expect(result).toEqual({
      courseName: "Software Engineering",
      daysRemaining: 2,
    });

    // Course has a past Midterm (-2d) and an upcoming Final (+15d) -> past ignored, nearest upcoming > 3d -> null
    const farUpcomingOnly = shouldShowLateGenie(
      [plan],
      [
        { courseId: 42, course: "Software Engineering", type: "Midterm", date: "2026-05-08" },
        { courseId: 42, course: "Software Engineering", type: "Final", date: "2026-05-25" },
      ],
      now
    );
    expect(farUpcomingOnly).toBeNull();
  });

  it("picks the course with the nearest upcoming exam when multiple courses qualify", () => {
    const result = shouldShowLateGenie(
      [
        {
          courseId: 1,
          courseName: "Linear Algebra",
          examDate: "2026-05-13", // 3 days
          totalTasks: 10,
          completedTasks: 2,
          overdueTasks: 1,
        },
        {
          courseId: 2,
          courseName: "Discrete Math",
          examDate: "2026-05-11", // 1 day
          totalTasks: 10,
          completedTasks: 4,
          overdueTasks: 2,
        },
      ],
      [],
      now
    );

    expect(result).toEqual({ courseName: "Discrete Math", daysRemaining: 1 });
  });
});

describe("late-genie daily per-user dismissal storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("stores dismissals per user prefix, per course, and resets on the next calendar day", () => {
    const day1 = new Date(2026, 4, 10, 14, 0, 0);
    const day2 = new Date(2026, 4, 11, 8, 0, 0);

    localStorage.setItem("sg-user", JSON.stringify({ id: 77 }));
    expect(getLateGenieDismissalStorageKey()).toBe("sg-u77-late-genie-dismissed");

    expect(isLateGenieDismissedToday("Algorithms", day1)).toBe(false);
    markLateGenieDismissedToday("Algorithms", day1);

    expect(isLateGenieDismissedToday("algorithms", day1)).toBe(true);
    expect(isLateGenieDismissedToday("Databases", day1)).toBe(false);
    // Next calendar day -> eligible again
    expect(isLateGenieDismissedToday("Algorithms", day2)).toBe(false);

    // Different user on same day -> isolated storage key
    localStorage.setItem("sg-user", JSON.stringify({ id: 88 }));
    expect(isLateGenieDismissedToday("Algorithms", day1)).toBe(false);
  });
});
