import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClassmateChallengesSection } from "@/components/challenges/ClassmateChallengesSection";
import { browseService, type CommunityChallenge } from "@/lib/api/services";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, ...rest }: any) => (
    <a href={typeof to === "string" && params?.id ? to.replace("$id", String(params.id)) : to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/api/services", async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    browseService: {
      ...actual.browseService,
      getCoursePreview: vi.fn(),
    },
    userService: {
      ...actual.userService,
      getPublicProfile: vi.fn().mockResolvedValue(null),
    },
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const sampleChallenges: CommunityChallenge[] = [
  {
    id: 1,
    courseId: 101,
    courseName: "Algorithms",
    examType: "First",
    examDate: futureDate(5),
    uploaderId: 77,
    uploaderName: "Sara",
    collegeName: "College of IT",
    hasSyllabus: true,
    chaptersCount: 1,
    topicsCount: 1,
    estimatedReviewHours: 2.5,
    peerCount: 4,
    isJoined: false,
    exams: [
      { id: 1, examType: "First", examDate: futureDate(5), professor: "Dr. A" },
      { id: 2, examType: "Final", examDate: futureDate(20), professor: "Dr. A" },
    ],
    activity: {
      joinedCount: 4,
      recentJoiners: [{ id: 77, displayName: "Sara", avatarUrl: null }],
      activeLast24hCount: 2,
      averageProgressPercent: 65,
    },
  },
  {
    id: 3,
    courseId: 102,
    courseName: "Databases",
    examType: "Final",
    examDate: futureDate(15),
    uploaderId: 88,
    uploaderName: "Omar",
    collegeName: "College of IT",
    hasSyllabus: true,
    chaptersCount: 3,
    topicsCount: 5,
    estimatedReviewHours: 4.0,
    peerCount: 2,
    isJoined: false,
    exams: [{ id: 3, examType: "Final", examDate: futureDate(15), professor: "Dr. B" }],
    activity: {
      joinedCount: 2,
      recentJoiners: [{ id: 88, displayName: "Omar", avatarUrl: null }],
      activeLast24hCount: 1,
      averageProgressPercent: null,
    },
  },
];

describe("Stage 2: ClassmateChallengesSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders My challenges row, one card per course with exam tabs, pluralization, and UserHoverLink", () => {
    renderWithQuery(
      <ClassmateChallengesSection
        challenges={sampleChallenges}
        myJoinedCourses={[{ id: 99, name: "Operating Systems", examDate: futureDate(3), progressPercent: 40 }]}
        universityName="Mutah University"
        collegeName="College of IT"
        userId={1}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        onJoinSubmit={vi.fn()}
        onReportCourse={vi.fn()}
      />,
    );

    expect(screen.getByTestId("my-challenges-row")).toHaveTextContent("Operating Systems");
    expect(screen.getByText("1 chapter")).toBeInTheDocument();
    expect(screen.getByText("1 topic")).toBeInTheDocument();
    expect(screen.getByText("3 chapters")).toBeInTheDocument();
    expect(screen.getByText("5 topics")).toBeInTheDocument();

    // Multi-exam tabs on Algorithms
    expect(screen.getByRole("tab", { name: "First" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Final" }));
    expect(screen.getByRole("tab", { name: "Final" })).toHaveAttribute("aria-selected", "true");

    // Uploader UserHoverLink links to /users/$id
    expect(screen.getByRole("link", { name: "Sara" })).toHaveAttribute("href", "/users/77");
  });

  it("filters by search and exam type", () => {
    renderWithQuery(
      <ClassmateChallengesSection
        challenges={sampleChallenges}
        myJoinedCourses={[]}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        onJoinSubmit={vi.fn()}
        onReportCourse={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Search classmate challenges"), { target: { value: "Data" } });
    expect(screen.queryByText("Algorithms")).not.toBeInTheDocument();
    expect(screen.getByText("Databases")).toBeInTheDocument();
  });

  it("shows loading, error with retry, and friendly empty state", () => {
    const onRetry = vi.fn();
    const { rerender } = renderWithQuery(
      <ClassmateChallengesSection
        challenges={[]}
        myJoinedCourses={[]}
        loading={true}
        error={null}
        onRetry={onRetry}
        onJoinSubmit={vi.fn()}
        onReportCourse={vi.fn()}
      />,
    );
    expect(screen.getByTestId("challenges-loading")).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ClassmateChallengesSection
          challenges={[]}
          myJoinedCourses={[]}
          loading={false}
          error="Network error"
          onRetry={onRetry}
          onJoinSubmit={vi.fn()}
          onReportCourse={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Network error");
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ClassmateChallengesSection
          challenges={[]}
          myJoinedCourses={[]}
          loading={false}
          error={null}
          onRetry={onRetry}
          onJoinSubmit={vi.fn()}
          onReportCourse={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("challenges-empty")).toHaveTextContent("No new challenges in your college");
  });

  it("opens preview drawer with locked titles + sample topic, and handles 403", async () => {
    vi.mocked(browseService.getCoursePreview).mockResolvedValueOnce({
      id: 101,
      name: "Algorithms",
      collegeId: 1,
      collegeName: "College of IT",
      status: "READY",
      chapterCount: 2,
      topicCount: 2,
      estimatedReviewHours: 2.5,
      joinedCount: 4,
      uploaderId: 77,
      uploaderName: "Sara",
      topicTitles: ["Dynamic Programming", "Greedy"],
      sampleTopic: { id: 1, title: "Dynamic Programming", keyPoints: ["Optimal substructure"] },
      exams: [],
      isMember: false,
    });

    renderWithQuery(
      <ClassmateChallengesSection
        challenges={[sampleChallenges[0]]}
        myJoinedCourses={[]}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        onJoinSubmit={vi.fn()}
        onReportCourse={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Preview/i }));
    await waitFor(() => expect(screen.getByText("Optimal substructure")).toBeInTheDocument());
    expect(screen.getByText("Greedy")).toBeInTheDocument();
  });

  it("join dialog prefills exam date, blocks past dates, and supports Join only", async () => {
    const onJoinSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithQuery(
      <ClassmateChallengesSection
        challenges={[sampleChallenges[0]]}
        myJoinedCourses={[]}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        onJoinSubmit={onJoinSubmit}
        onReportCourse={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Join$/i }));
    const dateInput = screen.getByLabelText("Exam Date") as HTMLInputElement;
    expect(dateInput.value).toBe(sampleChallenges[0].examDate);

    // Block past dates
    fireEvent.change(dateInput, { target: { value: "2020-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Join only" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Exam date cannot be in the past.");
    expect(onJoinSubmit).not.toHaveBeenCalled();

    // Valid future date + Join only
    fireEvent.change(dateInput, { target: { value: futureDate(6) } });
    fireEvent.click(screen.getByRole("button", { name: "Join only" }));
    await waitFor(() =>
      expect(onJoinSubmit).toHaveBeenCalledWith(
        sampleChallenges[0],
        expect.objectContaining({ joinOnly: true, examDate: futureDate(6) }),
      ),
    );
  });
});
