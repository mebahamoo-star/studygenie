import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import settingsI18n from "@/features/settings/i18n";
import { DEFAULT_ENROLLED_COURSES } from "@/features/settings/constants/settingsConstants";
import { CoursesSection } from "@/features/settings/sections/CoursesSection";
import { mockPostExamApi } from "@/features/post-exam/api/postExamApi.mock";
import { syncPostExamLanguage } from "@/features/post-exam/i18n";
import { CourseReportPage } from "@/features/post-exam/pages/CourseReportPage";

const originalResizeObserver = globalThis.ResizeObserver;

describe("Post-Exam Phase 4: NextStepCard & My Courses Integration", () => {
  beforeEach(() => {
    localStorage.clear();
    syncPostExamLanguage("en");
    mockPostExamApi.resetMockPostExamState();
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
    syncPostExamLanguage("en");
  });

  it("renders NextStepCard with freed hours, nearest upcoming course, and Rest Day / Streak Freeze option on CourseReportPage", async () => {
    render(<CourseReportPage enrollmentId="enroll_cs305" />);

    expect(
      await screen.findByText("You have 6 free hours/week now.")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Design & Analysis of Algorithms/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Accept/i }));
    expect(
      screen.getByText(
        "Redirected 6 hrs/week toward Design & Analysis of Algorithms!"
      )
    ).toBeInTheDocument();

    expect(screen.getByText("Take a well-earned rest day?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use Streak Freeze" }));
    expect(
      screen.getByText(
        "Streak Freeze activation is waiting on backend support — rest guilt-free!"
      )
    ).toBeInTheDocument();
  });

  it("hides mock-backed Completed, Archived, View report, Reopen, and Archive entry points when using mock API", () => {
    render(
      <I18nextProvider i18n={settingsI18n}>
        <CoursesSection
          courses={DEFAULT_ENROLLED_COURSES}
          onUpdateExamDate={vi.fn()}
          onLeaveChallenge={vi.fn()}
          onShowToast={vi.fn()}
        />
      </I18nextProvider>
    );

    expect(screen.getByText("Active Courses")).toBeInTheDocument();
    expect(screen.queryByText("Completed Courses")).not.toBeInTheDocument();
    expect(screen.queryByText(/Archived Courses/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "View report" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reopen challenge" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Archive" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Rank #/)).not.toBeInTheDocument();
    expect(screen.queryByText(/hrs studied/)).not.toBeInTheDocument();
  });
});
