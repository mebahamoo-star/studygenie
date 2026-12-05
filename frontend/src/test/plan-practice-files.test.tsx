import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider } from "@/lib/app-state";
import { browseService } from "@/lib/api/services";
import { toLocalDateStr } from "@/lib/courses-util";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useRouterState: () => "/plan",
    Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  };
});

vi.mock("@/lib/genie-context", () => ({
  useGenie: () => ({
    explainPage: vi.fn(),
    triggerCelebration: vi.fn(),
    triggerEncourage: vi.fn(),
    triggerWarn: vi.fn(),
  }),
}));

vi.mock("@/lib/api/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/services")>("@/lib/api/services");
  return {
    ...actual,
    browseService: {
      ...actual.browseService,
      getEnrolledCourses: vi.fn(),
      getCourseTopics: vi.fn(),
      getCoursePlans: vi.fn(),
      getCoursePlan: vi.fn(),
      logPracticeAttempt: vi.fn(),
    },
  };
});

describe("Plan page practice file tasks", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("renders file name, question range, Open file button, and opens result-logging popup when file is attached; uses generic task without file", async () => {
    const today = toLocalDateStr(new Date());
    const course = {
      id: 77,
      name: "Algorithms",
      status: "ready" as const,
      courseType: "THEORY" as const,
      topics: [{ id: 10, name: "Graph Traversal" }],
    };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue([
      { id: 10, name: "Graph Traversal" } as any,
    ]);
    vi.mocked(browseService.getCoursePlans).mockResolvedValue([
      {
        exam_type: "FINAL",
        exam_date: today,
        daily_hours: 2.0,
        tasks: [
          {
            id: 501,
            date: today,
            topic_ref: "10",
            topic_title: "Graph Traversal",
            task_type: "PRACTICE_SET",
            minutes: 25,
            description: "Past-Exam Questions (midterm-2024.pdf, Q1-Q6): Graph Traversal",
            practice_file_id: 42,
            practice_file_name: "midterm-2024.pdf",
            question_start: 1,
            question_end: 6,
            is_completed: false,
          },
          {
            id: 502,
            date: today,
            topic_ref: "10",
            topic_title: "Graph Traversal",
            task_type: "PRACTICE_SET",
            minutes: 25,
            description: "Practice Problem Set: Graph Traversal",
            is_completed: false,
          },
        ],
        skipped_topics: [],
        summary: {
          mode: "NORMAL",
          study_days: 3,
          capacity_minutes: 360,
          planned_minutes: 50,
          planned_topics: 1,
          skipped_count: 0,
          feasible: true,
          warnings: [],
        },
      } as any,
    ]);

    const { Route } = await import("@/routes/_shell.plan");
    const PlanComponent = (Route as any).component;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <PlanComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    await screen.findByText(/Past-Exam Questions \(midterm-2024\.pdf, Q1-Q6\): Graph Traversal/);
    expect(screen.getByText(/Practice Problem Set: Graph Traversal/)).toBeInTheDocument();

    const openButtons = screen.getAllByRole("button", { name: /Open file/i });
    expect(openButtons).toHaveLength(1);

    const toggleButtons = screen.getAllByRole("button", { name: /Toggle completed/i });
    fireEvent.click(toggleButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText(/Log Practice Results/i)).toBeInTheDocument();
    });
  }, 15000);
});
