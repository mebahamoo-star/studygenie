import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MakePlanDialog } from "@/components/MakePlanDialog";
import { browseService } from "@/lib/api/services";

vi.mock("@/lib/api/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/services")>("@/lib/api/services");
  return {
    ...actual,
    browseService: {
      ...actual.browseService,
      estimateAutoDailyTime: vi.fn(),
    },
  };
});

describe("MakePlanDialog urgent exam dates (today, tomorrow, 2 days) in Asia/Amman", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(browseService.estimateAutoDailyTime).mockResolvedValue({
      totalMinutes: 120,
      studyDays: 1,
      dailyMinutes: 120,
      exceedsMax: false,
      zeroStudyDays: false,
      unfinishedTopicCount: 1,
      reviewMinutes: 60,
      reviewShare: 0.5,
      otherPlansDailyMinutes: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const sampleCourse: any = {
    id: 12,
    name: "Operating Systems",
    status: "ready",
    courseType: "MIXED",
    topics: [{ id: 101, name: "Processes & Threads", durationMinutes: 60, importance: 5 }],
  };
  const sampleChapters: any = [
    { id: "101", title: "Processes & Threads", topics: sampleCourse.topics },
  ];

  it("allows exam today (including near midnight Asia/Amman), shows Survival suggestion, and displays clear error if generation fails", async () => {
    // 23:55 in Asia/Amman (+03:00) on 2026-12-05
    vi.setSystemTime(new Date("2026-12-05T23:55:00+03:00"));
    const onGenerate = vi.fn().mockRejectedValueOnce(new Error("AI Engine is temporarily busy"));

    render(
      <MakePlanDialog
        open={true}
        onOpenChange={() => {}}
        course={sampleCourse}
        chapters={sampleChapters}
        matchingExams={[{ id: "ex1", course: "Operating Systems", type: "Final", date: "2026-12-05" } as any]}
        existingPlans={[]}
        initialSelectedChapterIds={new Set(["101"])}
        initialRestWeekdays={[4]}
        submitting={false}
        onGenerate={onGenerate}
      />
    );

    expect(screen.getByText(/Exam is today — we'll create a short same-day review plan/i)).toBeInTheDocument();
    const nextBtn = screen.getByRole("button", { name: /Next/i });
    expect(nextBtn).not.toBeDisabled();
    fireEvent.click(nextBtn);

    const submitBtn = await screen.findByRole("button", { name: /Generate Plan/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onGenerate).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/AI Engine is temporarily busy/i)).toBeInTheDocument();
    });
  });

  it("allows exam tomorrow and 2 days away and recommends Survival mode", async () => {
    // 00:05 in Asia/Amman (+03:00) on 2026-12-06
    vi.setSystemTime(new Date("2026-12-06T00:05:00+03:00"));
    const onGenerate = vi.fn().mockResolvedValue(undefined);

    const { unmount } = render(
      <MakePlanDialog
        open={true}
        onOpenChange={() => {}}
        course={sampleCourse}
        chapters={sampleChapters}
        matchingExams={[{ id: "ex2", course: "Operating Systems", type: "Final", date: "2026-12-07" } as any]}
        existingPlans={[]}
        initialSelectedChapterIds={new Set(["101"])}
        initialRestWeekdays={[4]}
        submitting={false}
        onGenerate={onGenerate}
      />
    );

    expect(screen.getByText(/Exam is in 1 day — Survival mode is recommended/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).not.toBeDisabled();
    unmount();

    render(
      <MakePlanDialog
        open={true}
        onOpenChange={() => {}}
        course={sampleCourse}
        chapters={sampleChapters}
        matchingExams={[{ id: "ex3", course: "Operating Systems", type: "Final", date: "2026-12-08" } as any]}
        existingPlans={[]}
        initialSelectedChapterIds={new Set(["101"])}
        initialRestWeekdays={[4]}
        submitting={false}
        onGenerate={onGenerate}
      />
    );

    expect(screen.getByText(/Exam is in 2 days — Survival mode is recommended/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).not.toBeDisabled();
  });
});
