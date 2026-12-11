import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider } from "@/lib/app-state";
import { browseService, studyService } from "@/lib/api/services";
import * as apiClient from "@/lib/api/client";
import { saveUserCourses } from "@/lib/courses-util";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useRouterState: ({ select }: any = {}) =>
      typeof select === "function" ? select({ location: { href: "/quiz" } }) : "/quiz",
    Link: ({ to, children, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} {...props}>
        {children}
      </a>
    ),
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
      getCourseTopics: vi.fn(),
    },
    studyService: {
      ...actual.studyService,
      getStudyKits: vi.fn(),
      getQuizQuestions: vi.fn(),
      checkQuizAnswer: vi.fn(),
      submitQuiz: vi.fn(),
    },
  };
});

describe("Quiz unified new design across all courses", () => {
  const bioCourse = {
    id: 101,
    name: "Biology 101",
    code: "BIO101",
    status: "ready" as const,
    topics: [{ id: 1, name: "Cell Structure" }],
  };
  const mathCourse = {
    id: 102,
    name: "Linear Algebra",
    code: "MATH201",
    status: "ready" as const,
    topics: [{ id: 2, name: "Eigenvalues" }],
  };
  const chemCourse = {
    id: 103,
    name: "Chemistry 101",
    code: "CHEM101",
    status: "none" as const,
    topics: [],
  };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it("keeps the new design when switching between a course with a quiz, one without a quiz, and one without content, and remembers the last selected course", async () => {
    localStorage.setItem("sg-guest-courses", JSON.stringify([bioCourse, mathCourse, chemCourse]));
    localStorage.setItem(
      "sg-guest-quiz-scores",
      JSON.stringify([
        {
          id: "s-bio",
          courseName: "Biology 101",
          score: 4,
          total: 5,
          percentage: 80,
          xpAwarded: 40,
          date: new Date().toISOString(),
        },
        {
          id: "s-math",
          courseName: "Linear Algebra",
          score: 3,
          total: 5,
          percentage: 60,
          xpAwarded: 30,
          date: new Date().toISOString(),
        },
      ])
    );

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([bioCourse, mathCourse, chemCourse]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue([]);
    vi.mocked(studyService.getStudyKits).mockImplementation(async (courseId?: number | string) => {
      if (String(courseId) === "101") {
        return [
          {
            kitId: "kit-bio-101",
            courseId: 101,
            language: "en",
            topics: [
              {
                ref: "1",
                chapterTitle: "Cell Structure",
                flashcards: [],
                quiz: [
                  {
                    questionId: "q-bio-1",
                    type: "MCQ",
                    question: "What is the powerhouse of the cell?",
                    options: ["Mitochondria", "Nucleus"],
                  },
                ],
              },
            ],
          },
        ];
      }
      return [];
    });

    const fetchApiSpy = vi.spyOn(apiClient, "fetchApi").mockResolvedValue({
      data: {
        kitId: "kit-math-102",
        topics: [
          {
            ref: "2",
            chapterTitle: "Eigenvalues",
            quiz: [
              {
                questionId: "q-math-1",
                type: "MCQ",
                question: "What is det(A - λI) = 0?",
                options: ["Characteristic equation", "Identity matrix"],
              },
            ],
          },
        ],
      },
    } as any);

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;

    const { container, unmount } = render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    // 1. Course with quiz (Biology 101) renders new QuizIntro design + filtered history
    await screen.findByRole("button", { name: /I'm Ready/i });
    expect(container.textContent).toContain("Biology 101");
    expect(container.textContent).toContain("Cell Structure");
    expect(container.textContent).toContain("1 Question");
    expect(container.textContent).toContain("Saved Quiz History");
    expect(container.textContent).toContain("4/5 (80%)");
    expect(container.textContent).not.toContain("3/5 (60%)");
    expect(screen.queryByLabelText("Select quiz course")).not.toBeInTheDocument();

    // 2. Switch via Change course dropdown to Linear Algebra (has content, no quiz yet)
    fireEvent.click(screen.getByRole("button", { name: /change course/i }));
    const listbox = await screen.findByRole("listbox", { name: /select course/i });
    expect(listbox).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Linear Algebra/i }));

    await screen.findByRole("button", { name: /Generate Quiz/i });
    expect(container.textContent).toContain("Linear Algebra");
    expect(container.textContent).toContain("Eigenvalues");
    expect(container.textContent).toContain("Saved Quiz History");
    expect(container.textContent).toContain("3/5 (60%)");
    expect(container.textContent).not.toContain("4/5 (80%)");
    expect(container.textContent).not.toContain("No active quizzes for this course");
    expect(screen.queryByLabelText("Select quiz course")).not.toBeInTheDocument();

    // 3. Click Generate Quiz inside the new design -> updates in-place to show I'm Ready!
    fireEvent.click(screen.getByRole("button", { name: /Generate Quiz/i }));
    await screen.findByRole("button", { name: /I'm Ready/i });
    expect(fetchApiSpy).toHaveBeenCalledWith(
      "/api/v1/study-kits/generate",
      expect.objectContaining({ method: "POST" })
    );
    expect(container.textContent).toContain("1 Question");

    // 4. Switch to Chemistry 101 (no content) -> keeps new design and shows My Courses link
    fireEvent.click(screen.getByRole("button", { name: /change course/i }));
    await screen.findByRole("listbox", { name: /select course/i });
    fireEvent.click(screen.getByRole("option", { name: /Chemistry 101/i }));

    const addContentLink = await screen.findByRole("link", { name: /Add content in My Courses/i });
    expect(addContentLink).toHaveAttribute("href", "/courses");
    expect(container.textContent).toContain("Chemistry 101");
    expect(container.textContent).not.toContain("Course Syllabus Required");
    expect(screen.queryByLabelText("Select quiz course")).not.toBeInTheDocument();

    // 5. Remembers last selected course (Chemistry 101 = 103) across remount
    expect(localStorage.getItem("sg-guest-selected-quiz-course-id")).toBe("103");
    unmount();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Add content in My Courses/i })).toBeInTheDocument();
    });
    expect(document.body.textContent).toContain("Chemistry 101");
  }, 15000);

  it("dynamically picks up a newly added course in Change course and renders it with the new design", async () => {
    localStorage.setItem("sg-guest-courses", JSON.stringify([bioCourse]));
    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([bioCourse]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue([]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([]);

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;

    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    await screen.findByRole("button", { name: /Generate Quiz/i });

    // Add a brand-new course dynamically after initial load
    const newCourse = {
      id: 999,
      name: "Quantum Computing",
      code: "CS499",
      status: "ready" as const,
      topics: [{ id: 9, name: "Qubits & Entanglement" }],
    };
    act(() => {
      saveUserCourses([bioCourse, newCourse]);
    });

    // Open Change course dropdown and verify the newly added course appears
    fireEvent.click(screen.getByRole("button", { name: /change course/i }));
    await screen.findByRole("listbox", { name: /select course/i });
    const newCourseOption = await screen.findByRole("option", { name: /Quantum Computing/i });
    fireEvent.click(newCourseOption);

    // Selecting it updates the new QuizIntro design dynamically with its name, initials, and chapter
    await screen.findByRole("button", { name: /Generate Quiz/i });
    expect(container.textContent).toContain("Quantum Computing");
    expect(container.textContent).toContain("QC");
    expect(container.textContent).toContain("Qubits & Entanglement");
    expect(container.textContent).toContain("Today's quiz");
    expect(screen.queryByLabelText("Select quiz course")).not.toBeInTheDocument();
  }, 15000);
});
