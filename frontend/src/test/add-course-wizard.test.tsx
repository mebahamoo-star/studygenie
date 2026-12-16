import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AddCourseWizard } from "@/components/AddCourseWizard";
import { browseService } from "@/lib/api/services";

describe("AddCourseWizard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("resumes an unfinished draft, enforces Next disabled until READY, allows retry, and confirms", async () => {
    vi.spyOn(browseService, "getCurrentDraft").mockResolvedValue({
      id: 50,
      name: "Compilers",
      code: "CS 420",
      courseType: "THEORY",
      jobs: [
        {
          id: 9,
          courseId: 50,
          fileName: "ch1.pdf",
          status: "FAILED",
          progress: 0,
          topicCount: 0,
          fileStored: true,
          errorMessage: "AI service busy (rate limit). Please retry in a moment.",
        },
      ],
      topics: [{ id: 700, chapterTitle: "Lexing", estimatedHours: 2 }],
    });

    vi.spyOn(browseService, "retryDraftJob").mockResolvedValue({
      id: 9,
      courseId: 50,
      fileName: "ch1.pdf",
      status: "READY",
      progress: 100,
      topicCount: 1,
      fileStored: true,
      suggestedCourseType: "PROBLEM_SOLVING",
      errorMessage: null,
    });

    const confirmSpy = vi.spyOn(browseService, "confirmDraft").mockResolvedValue({
      id: 50,
      name: "Compilers",
      status: "ready",
      topics: [],
    });

    const onCourseConfirmed = vi.fn();
    render(
      <AddCourseWizard
        open={true}
        onOpenChange={() => {}}
        collegeCatalog={[]}
        enrolledCourses={[]}
        onEnrollExisting={async () => {}}
        onCourseConfirmed={onCourseConfirmed}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("resume-draft-banner")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Draft has 1 topic so resumes to Step 3; go Back to Step 2 to test Next disabled & Retry
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const nextBtn = screen.getByRole("button", { name: "Next" });
    expect(nextBtn).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Next" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(screen.getByTestId("draft-topics-list")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add to My Courses" }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(onCourseConfirmed).toHaveBeenCalled();
    });
  });

  it("joins an existing course in 1 click without uploading", async () => {
    vi.spyOn(browseService, "getCurrentDraft").mockResolvedValue(null);
    const onEnroll = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();

    render(
      <AddCourseWizard
        open={true}
        onOpenChange={onOpenChange}
        collegeCatalog={[{ id: 12, name: "Operating Systems", code: "CS 301", status: "ready", topics: [] }]}
        enrolledCourses={[]}
        onEnrollExisting={onEnroll}
        onCourseConfirmed={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Operating Systems/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Operating Systems/i }));

    await waitFor(() => {
      expect(onEnroll).toHaveBeenCalledTimes(1);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });
});
