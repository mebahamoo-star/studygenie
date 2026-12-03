import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider } from "@/lib/app-state";
import { browseService, syllabusService, examService } from "@/lib/api/services";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useRouterState: () => "/courses",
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

vi.mock("@/lib/sound", () => ({
  playCelebrationSound: vi.fn(),
}));

vi.mock("@/lib/api/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/services")>("@/lib/api/services");
  return {
    ...actual,
    browseService: {
      ...actual.browseService,
      getEnrolledCourses: vi.fn(),
      getAllCourses: vi.fn(),
      getCourseTopics: vi.fn(),
      createCourse: vi.fn(),
      enrollCourse: vi.fn(),
    },
    syllabusService: {
      ...actual.syllabusService,
      parseSyllabus: vi.fn(),
    },
    examService: {
      ...actual.examService,
      getExams: vi.fn().mockResolvedValue([]),
    },
  };
});

function createTestWrapper(Component: React.ComponentType) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <Component />
      </AppProvider>
    </QueryClientProvider>
  );
}

let CoursesComponent: React.ComponentType;

describe("Course Upload Status Screen", () => {
  beforeAll(async () => {
    const mod = await import("@/routes/_shell.courses");
    CoursesComponent = (mod.Route as any).component;
  }, 15000);

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(browseService.getEnrolledCourses).mockReset();
    vi.mocked(browseService.getAllCourses).mockReset().mockResolvedValue([]);
    vi.mocked(browseService.getCourseTopics).mockReset().mockResolvedValue([]);
    vi.mocked(syllabusService.parseSyllabus).mockReset();
    vi.mocked(examService.getExams).mockReset().mockResolvedValue([]);
  });

  it("shows the uploading page with live per-file status during initial course upload", async () => {
    const emptyCourse = { id: 101, name: "Algorithms", code: "CS201", status: "none" as const, topics: [] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([emptyCourse]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([emptyCourse]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue([]);

    let resolveParse!: (val: any) => void;
    const deferredParse = new Promise((resolve) => {
      resolveParse = resolve;
    });
    vi.mocked(syllabusService.parseSyllabus).mockReturnValueOnce(deferredParse as Promise<any>);

    const { container } = createTestWrapper(CoursesComponent);

    await waitFor(() => {
      expect(browseService.getCourseTopics).toHaveBeenCalledWith(101);
      expect(screen.queryByText(/Loading Course Syllabus/i)).not.toBeInTheDocument();
    });

    const fileInput = await waitFor(() => {
      const el = container.querySelector("#course-file-upload") as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    const pdfFile = new File(["syllabus content"], "Syllabus_Week1.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    // Full MagicLoader upload screen and live status list must be displayed
    const uploadScreen = await screen.findByTestId("initial-upload-screen");
    expect(uploadScreen).toBeInTheDocument();
    const statusList = screen.getByTestId("upload-status-list");
    expect(statusList.textContent).toContain("Syllabus_Week1.pdf");
    expect(statusList.textContent).toMatch(/Uploading\.\.\.|Extracting Chapters\.\.\./i);

    vi.mocked(browseService.getCourseTopics).mockResolvedValue([
      { id: 1, name: "Binary Search Trees", durationMinutes: 90, importance: 4 },
    ]);
    resolveParse({
      topics: [
        {
          orderIndex: 1,
          chapterTitle: "Binary Search Trees",
          estimatedHours: 1.5,
          importance: 4,
          subtopics: ["Insertion", "Deletion"],
        },
      ],
    });

    await waitFor(
      () => {
        expect(screen.queryByTestId("initial-upload-screen")).not.toBeInTheDocument();
        expect(container.textContent).toContain("Binary Search Trees");
      },
      { timeout: 3000 }
    );
  });

  it("shows the uploading page with live status on subsequent + Upload Chapter / Slides uploads", async () => {
    const readyCourse = {
      id: 202,
      name: "Data Structures",
      code: "CS202",
      status: "ready" as const,
      topics: [
        {
          id: 11,
          name: "Arrays & Recursion",
          fileName: "Lecture_1_Arrays.pdf",
          fileIndex: 1,
          durationMinutes: 60,
          importance: 4,
          subtopics: ["Arrays"],
        },
      ],
    };
    localStorage.setItem("sg-guest-courses", JSON.stringify([readyCourse]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([readyCourse]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue([
      ...readyCourse.topics,
      { id: 12, name: "Graph Traversals", durationMinutes: 120, importance: 5 },
    ]);

    let resolveParse!: (val: any) => void;
    const deferredParse = new Promise((resolve) => {
      resolveParse = resolve;
    });
    vi.mocked(syllabusService.parseSyllabus).mockReturnValueOnce(deferredParse as Promise<any>);

    const { container } = createTestWrapper(CoursesComponent);

    await screen.findByText(/Upload Chapter \/ Slides/i);

    const chapterFileInput = container.querySelector('input[type="file"]:not(#course-file-upload)') as HTMLInputElement | null;
    expect(chapterFileInput).not.toBeNull();

    const chapterFile = new File(["chapter 2 slides"], "Lecture_2_Trees.pdf", { type: "application/pdf" });
    fireEvent.change(chapterFileInput!, { target: { files: [chapterFile] } });

    // Full MagicLoader upload screen and per-file status list must be shown instead of only a toast
    const uploadScreen = await screen.findByTestId("chapter-upload-screen");
    expect(uploadScreen).toBeInTheDocument();
    const statusList = screen.getByTestId("upload-status-list");
    expect(statusList.textContent).toContain("Lecture_2_Trees.pdf");
    expect(statusList.textContent).toMatch(/Uploading\.\.\.|Extracting Chapters\.\.\./i);

    resolveParse({
      topics: [
        {
          orderIndex: 2,
          chapterTitle: "Graph Traversals",
          estimatedHours: 2,
          importance: 5,
          subtopics: ["BFS", "DFS"],
        },
      ],
    });

    await waitFor(() => {
      expect(screen.getByTestId("upload-status-list").textContent).toContain("1 topic(s) extracted");
    });

    await waitFor(
      () => {
        expect(screen.queryByTestId("chapter-upload-screen")).not.toBeInTheDocument();
        expect(container.textContent).toContain("Arrays & Recursion");
        expect(container.textContent).toContain("Graph Traversals");
      },
      { timeout: 3000 }
    );
  });
});
