import { describe, expect, it, vi, beforeEach } from "vitest";
import { dashboardService } from "@/lib/api/services";
import * as clientModule from "@/lib/api/client";
import { getRouter } from "@/router";

describe("Stage 5 Dashboard Summary & React Query Caching", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("configures 3-minute staleTime on QueryClient to prevent refetch on back navigation", () => {
    const router = getRouter();
    const defaults = router.options.context.queryClient.getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(3 * 60 * 1000);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries?.refetchOnMount).toBe(false);
  });

  it("fetches /api/v1/dashboard/summary in one request and maps courses, plans, exams, and challenges", async () => {
    const fetchSpy = vi.spyOn(clientModule, "fetchApi").mockResolvedValue({
      success: true,
      data: {
        courses: [{ id: 10, name: "Algorithms", status: "READY", courseType: "THEORY", memberCount: 4 }],
        plans: [
          {
            studyPlanId: 100,
            courseId: 10,
            courseName: "Algorithms",
            examDate: "2099-05-10",
            tasks: [{ id: 1, date: "2099-05-01", topic_title: "Dynamic Programming", minutes: 30, is_completed: false }],
          },
        ],
        exams: [{ id: 50, course: "Algorithms", type: "Final", date: "2099-05-10" }],
        challenges: [
          {
            id: 20,
            course_id: 20,
            course_name: "OS",
            exam_type: "Midterm",
            exam_date: "2099-05-15",
            uploader_name: "Peer",
            chapters_count: 6,
            peer_count: 3,
            is_joined: false,
          },
        ],
        challengesProfileIncomplete: false,
      },
    } as any);

    const summary = await dashboardService.getSummary("2099-05-01", "2099-05-07");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/api/v1/dashboard/summary?from=2099-05-01&to=2099-05-07");
    expect(summary.courses).toHaveLength(1);
    expect(summary.courses[0].status).toBe("ready");
    expect(summary.plans).toHaveLength(1);
    expect(summary.plans[0].tasks).toHaveLength(1);
    expect(summary.exams).toHaveLength(1);
    expect(summary.challenges).toHaveLength(1);
    expect(summary.challenges[0].courseName).toBe("OS");
    expect(summary.challengesProfileIncomplete).toBe(false);
  });
});
