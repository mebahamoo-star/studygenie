import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminReportsPage from "@/components/admin/AdminReportsPage";
import { adminService, authService } from "@/lib/api/services";
import { AppProvider } from "@/lib/app-state";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<any>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ children, to, ...props }: any) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

describe("AdminReportsPage tabs & moderation actions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authService, "getMe").mockResolvedValue({
      id: "1",
      fullName: "Mod User",
      email: "mod@studygenie.local",
      universityId: null,
      universityName: null,
      major: "CS",
      studyStyle: null,
      preferredLanguage: "en",
      avatarUrl: null,
      academicYear: 2,
      dailyAvailableHours: 4,
      onboardingCompleted: true,
      geniePoints: 0,
      streakCount: 0,
      longestStreakDays: 0,
      lastStudyDate: null,
      role: "MODERATOR",
      status: "ACTIVE",
    });

    vi.spyOn(adminService, "getReportCounts").mockResolvedValue({
      openCourseReports: 2,
      openChatReports: 3,
      openGenieReports: 1,
    });

    vi.spyOn(adminService, "getReports").mockResolvedValue({
      items: [],
      page: 0,
      size: 15,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
    });

    vi.spyOn(adminService, "getChatReports").mockResolvedValue({
      items: [
        {
          id: 42,
          reportType: "CHAT",
          messageId: 900,
          courseId: 10,
          courseName: "CS101 Algorithms",
          reporterId: 5,
          reporterName: "Reporter Student",
          reporterEmail: "rep@studygenie.local",
          reason: "SPAM",
          details: "Spam links",
          status: "PENDING",
          adminNote: null,
          resolvedById: null,
          resolvedBy: null,
          resolvedAt: null,
          updatedAt: null,
          createdAt: "2026-12-12T10:00:00",
          messageContentSnapshot: "Buy cheap essays now!",
          messageAuthorId: 77,
          messageAuthorName: "Spammer",
          messageCreatedAt: "2026-12-12T09:55:00",
          messageDeleted: false,
          authorMuted: false,
          reportCount: 4,
          reasons: ["SPAM", "HARASSMENT"],
        },
      ],
      page: 0,
      size: 15,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    vi.spyOn(adminService, "getGenieReports").mockResolvedValue({
      items: [
        {
          id: 99,
          reportType: "GENIE",
          messageId: 901,
          courseId: 10,
          courseName: "CS101 Algorithms",
          reporterId: 5,
          reporterName: "Reporter Student",
          reporterEmail: "rep@studygenie.local",
          reason: "INACCURATE",
          details: "Wrong complexity",
          status: "PENDING",
          adminNote: null,
          resolvedById: null,
          resolvedBy: null,
          resolvedAt: null,
          updatedAt: null,
          createdAt: "2026-12-12T10:00:00",
          messageContentSnapshot: "Quicksort is O(1) always.",
          messageAuthorId: null,
          messageAuthorName: "Genie",
          messageCreatedAt: "2026-12-12T09:58:00",
          messageDeleted: false,
          authorMuted: false,
          reportCount: 1,
          reasons: ["INACCURATE"],
        },
      ],
      page: 0,
      size: 15,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
  });

  function renderPage() {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <AdminReportsPage />
        </AppProvider>
      </QueryClientProvider>,
    );
  }

  it("renders Courses, Chat messages, and Genie answers tabs with open-count badges and moderation dialogs", async () => {
    const deleteSpy = vi
      .spyOn(adminService, "deleteReportedChatMessage")
      .mockResolvedValue({
        id: 42,
        reportType: "CHAT",
        messageId: 900,
        courseId: 10,
        courseName: "CS101 Algorithms",
        reporterId: 5,
        reporterName: "Reporter Student",
        reporterEmail: "rep@studygenie.local",
        reason: "SPAM",
        details: "Spam links",
        status: "PENDING",
        messageContentSnapshot: "Buy cheap essays now!",
        messageAuthorId: 77,
        messageAuthorName: "Spammer",
        messageDeleted: true,
        authorMuted: false,
        reportCount: 4,
      });

    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId("reports-tab-badge-courses")).toHaveTextContent("2");
      expect(screen.getByTestId("reports-tab-badge-chat")).toHaveTextContent("3");
      expect(screen.getByTestId("reports-tab-badge-genie")).toHaveTextContent("1");
    });

    fireEvent.click(screen.getByTestId("reports-tab-chat"));

    await waitFor(() => {
      expect(screen.getByText("Buy cheap essays now!")).toBeInTheDocument();
      expect(screen.getByText("4 reports")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Inspect/i }));

    await waitFor(() => {
      expect(screen.getByTestId("chat-report-delete-message-btn")).toBeInTheDocument();
      expect(screen.getByTestId("chat-report-mute-author-btn")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("chat-report-delete-message-btn"));
    await waitFor(() => {
      expect(screen.getByText("Delete Reported Message?")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(42);
    });

    // Switch to Genie answers tab
    fireEvent.click(screen.getByTestId("reports-tab-genie"));
    await waitFor(() => {
      expect(screen.getByText("Quicksort is O(1) always.")).toBeInTheDocument();
    });
  });
});
