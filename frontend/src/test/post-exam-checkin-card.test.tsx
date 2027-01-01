import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { postExamApi } from "@/features/post-exam/api/postExamApi";
import { PostExamCheckinCard } from "@/features/post-exam/components/PostExamCheckinCard";
import { syncPostExamLanguage } from "@/features/post-exam/i18n";
import type { PendingExamCheckin } from "@/features/post-exam/constants/postExamConstants";

const SAMPLE_CHECKIN: PendingExamCheckin = {
  examId: 77,
  courseId: 12,
  courseName: "Database Systems",
  courseCode: "CS 305",
  examType: "Midterm",
  examDate: "2026-12-26",
  topics: [
    { id: 101, title: "Normalization & BCNF", estimatedMinutes: 90 },
    { id: 102, title: "Indexing", estimatedMinutes: 60 },
  ],
};

describe("PostExamCheckinCard", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    syncPostExamLanguage("en");
    localStorage.setItem("sg_access_token", "test-token");
  });

  afterEach(() => {
    syncPostExamLanguage("en");
    localStorage.clear();
    sessionStorage.clear();
  });

  it("renders null when no pending exam exists and never auto-opens a modal", async () => {
    vi.spyOn(postExamApi, "getPendingCheckin").mockResolvedValue(null);

    const { container } = render(<PostExamCheckinCard />);

    await waitFor(() => {
      expect(postExamApi.getPendingCheckin).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(screen.queryByTestId("post-exam-checkin-card")).toBeNull();
  });

  it("renders one inline card with 3 one-tap options and no modal on mount", async () => {
    vi.spyOn(postExamApi, "getPendingCheckin").mockResolvedValue(SAMPLE_CHECKIN);

    render(<PostExamCheckinCard />);

    const card = await screen.findByTestId("post-exam-checkin-card");
    expect(card).toBeInTheDocument();
    expect(card.className).toContain("bg-card");
    expect(card.className).toContain("text-card-foreground");
    expect(card.className).toContain("border-border");

    expect(
      screen.getByText("How did your Database Systems Midterm go?")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Easy" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Medium" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hard" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves immediately on one tap, shows thank-you with Add details, and preselects difficulty in FeedbackStepper", async () => {
    vi.spyOn(postExamApi, "getPendingCheckin").mockResolvedValue(SAMPLE_CHECKIN);
    const submitSpy = vi
      .spyOn(postExamApi, "submitExamCheckin")
      .mockResolvedValue({ success: true });

    render(<PostExamCheckinCard />);

    fireEvent.click(await screen.findByRole("button", { name: "Hard" }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(77, { difficulty: "HARD" });
    });

    expect(await screen.findByText("Thanks for sharing!")).toBeInTheDocument();
    expect(
      screen.getByText("Saved your Hard rating for Database Systems.")
    ).toBeInTheDocument();

    // Optional Add details opens FeedbackStepper with HARD preselected
    fireEvent.click(screen.getByRole("button", { name: "Add details" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    const hardRadio = screen.getByRole("radio", { name: /Hard/i });
    expect(hardRadio).toHaveAttribute("aria-checked", "true");

    // Advance to topics step and submit details -> upserts via submitExamCheckin
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Hardest for me" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Submit feedback" }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenLastCalledWith(77, {
        difficulty: "HARD",
        hardTopicIds: [101],
        testedTopicIds: [],
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId("post-exam-checkin-card")).toBeNull();
    });
  });

  it("dismisses permanently via server and stays hidden across fresh mount with empty storage", async () => {
    const getSpy = vi
      .spyOn(postExamApi, "getPendingCheckin")
      .mockResolvedValueOnce(SAMPLE_CHECKIN)
      .mockResolvedValueOnce(null);
    const dismissSpy = vi
      .spyOn(postExamApi, "dismissExamCheckin")
      .mockResolvedValue({ success: true });

    const { unmount } = render(<PostExamCheckinCard />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Dismiss exam check-in" })
    );

    await waitFor(() => {
      expect(dismissSpy).toHaveBeenCalledWith(77);
    });
    expect(screen.queryByTestId("post-exam-checkin-card")).toBeNull();

    // Simulate re-login / second device with cleared sessionStorage and fresh mount
    unmount();
    sessionStorage.clear();
    render(<PostExamCheckinCard />);

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId("post-exam-checkin-card")).toBeNull();
  });

  it("renders RTL Arabic copy cleanly", async () => {
    syncPostExamLanguage("ar");
    vi.spyOn(postExamApi, "getPendingCheckin").mockResolvedValue(SAMPLE_CHECKIN);

    render(<PostExamCheckinCard />);

    const card = await screen.findByTestId("post-exam-checkin-card");
    expect(card).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("button", { name: "سهل" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "متوسط" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "صعب" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "إغلاق سؤال الامتحان" })
    ).toBeInTheDocument();
  });
});
