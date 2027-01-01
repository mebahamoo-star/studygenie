import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider } from "@/lib/app-state";
import { browseService, studyService } from "@/lib/api/services";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useRouterState: () => "/study",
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

vi.mock("@lucasmarkes/hairline/react", () => ({
  Riffle: ({ className }: { className?: string }) => <div className={className} data-testid="riffle-mock" />,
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
      getProgress: vi.fn(),
      getDueCards: vi.fn(),
      reviewCards: vi.fn(),
      getQuizQuestions: vi.fn(),
      checkQuizAnswer: vi.fn(),
      submitQuiz: vi.fn(),
    },
  };
});

describe("Phase 4: Flashcards & Quiz UX", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("loads flashcards by courseId with due cards first, progress counts, Again requeue, and keyboard shortcuts", async () => {
    const course = { id: 10, name: "Algorithms", status: "ready" as const, topics: [{ id: 1, name: "Trees" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));
    // Polluted global active-cards must be ignored
    localStorage.setItem("sg-active-cards", JSON.stringify([{ id: "stale", q: "Stale Q", a: "Stale A" }]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([
      {
        kitId: "kit-algo-10",
        courseId: 10,
        language: "en",
        topics: [
          {
            ref: "1",
            chapterTitle: "Trees",
            flashcards: [
              { cardId: "c1", front: "Not Due First In List", back: "Back 1" },
              { cardId: "c2", front: "Due Card Priority", back: "Back 2" },
            ],
            quiz: [],
          },
        ],
      },
    ]);
    vi.mocked(studyService.getProgress).mockResolvedValue({
      totalCards: 2,
      newCards: 1,
      learningCards: 1,
      matureCards: 0,
      dueToday: 1,
    });
    vi.mocked(studyService.getDueCards).mockResolvedValue([{ cardId: "c2" }]);
    vi.mocked(studyService.reviewCards).mockResolvedValue({
      reviewed: 1,
      counted: 1,
      againCount: 1,
      hardCount: 0,
      goodCount: 0,
      easyCount: 0,
    });

    const { Route } = await import("@/routes/_shell.flashcards");
    const FlashcardsComponent = (Route as any).component;
    const queryClient = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <FlashcardsComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    const openBtn = await screen.findByRole("button", { name: /Open Flashcards/i });
    fireEvent.click(openBtn);

    // Due card c2 should be shown FIRST, not c1 or stale card
    await waitFor(() => {
      expect(container.textContent).toContain("Due Card Priority");
      expect(container.textContent).not.toContain("Stale Q");
      expect(screen.getByTestId("deck-progress-counts").textContent).toContain("New");
      expect(screen.getByTestId("deck-progress-counts").textContent).toContain("Learning");
      expect(screen.getByTestId("deck-progress-counts").textContent).toContain("Mature");
    });

    // Space flips, "1" rates AGAIN -> requeues c2 to the end (now 3 cards total, index moves to c1)
    fireEvent.keyDown(window, { code: "Space", key: " " });
    fireEvent.keyDown(window, { key: "1" });

    await waitFor(() => {
      expect(container.textContent).toContain("Not Due First In List");
      expect(container.textContent).toContain("Card 2 of 3");
    });

    // Rate c1 Good with "Space" + "3" -> advances to requeued c2 ("Card 3 of 3")
    fireEvent.keyDown(window, { code: "Space", key: " " });
    fireEvent.keyDown(window, { key: "3" });

    await waitFor(() => {
      expect(container.textContent).toContain("Due Card Priority");
      expect(container.textContent).toContain("Card 3 of 3");
      expect(container.textContent).toContain("Requeued");
    });

    // Rate requeued c2 Good ("Space" + "3") -> completes session!
    fireEvent.keyDown(window, { code: "Space", key: " " });
    fireEvent.keyDown(window, { key: "3" });

    await waitFor(() => {
      expect(container.textContent).toContain("Study Session Complete!");
    });
  });

  it("shows review of wrong answers and supports Retry Wrong Only on quiz completion", async () => {
    const course = { id: 20, name: "Databases", status: "ready" as const, topics: [{ id: 2, name: "SQL" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([
      {
        kitId: "kit-db-20",
        courseId: 20,
        language: "en",
        topics: [
          {
            ref: "2",
            chapterTitle: "SQL Joins",
            flashcards: [],
            quiz: [
              { questionId: "q1", type: "MCQ", question: "What is INNER JOIN?", options: ["Intersection", "Union"] },
              { questionId: "q2", type: "MCQ", question: "What is DDL?", options: ["Data Definition", "Data Display"] },
            ],
          },
        ],
      },
    ]);

    vi.mocked(studyService.checkQuizAnswer)
      .mockResolvedValueOnce({
        questionId: "q1",
        correct: false,
        correctOptionIndex: 0,
        correctAnswerText: "Intersection",
        explanation: "INNER JOIN keeps matching rows.",
      })
      .mockResolvedValueOnce({
        questionId: "q2",
        correct: true,
        correctOptionIndex: 0,
        correctAnswerText: "Data Definition",
        explanation: "DDL defines schema.",
      });

    vi.mocked(studyService.submitQuiz).mockResolvedValue({
      score: 1,
      total: 2,
      percentage: 50,
      passed: false,
      xpEligible: false,
      results: [
        { questionId: "q1", correct: false, correctOptionIndex: 0, correctAnswerText: "Intersection", explanation: "INNER JOIN keeps matching rows." },
        { questionId: "q2", correct: true, correctOptionIndex: 0, correctAnswerText: "Data Definition", explanation: "DDL defines schema." },
      ],
    });

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    // Click "I'm Ready!" on the intro screen and fast-forward through the 3-2-1-GO countdown
    const readyBtn = await screen.findByRole("button", { name: /I'm Ready/i });
    fireEvent.click(readyBtn);

    // Question 1: pick wrong option "Union"
    const unionBtn = await screen.findByText("Union", {}, { timeout: 5000 });
    fireEvent.click(unionBtn);
    await screen.findByText(/Not quite\./);
    fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));

    // Question 2: pick right option "Data Definition"
    const ddlBtn = await screen.findByText("Data Definition");
    fireEvent.click(ddlBtn);
    await screen.findByText(/Correct!/);
    fireEvent.click(screen.getByRole("button", { name: /See results/i }));

    // Review wrong answers + Retry Wrong Only (1)
    const reviewBox = await screen.findByTestId("wrong-answers-review");
    expect(reviewBox.textContent).toContain("What is INNER JOIN?");
    expect(reviewBox.textContent).toContain("Your answer: Union");
    expect(reviewBox.textContent).toContain("Correct answer: Intersection");
    expect(reviewBox.textContent).toContain("INNER JOIN keeps matching rows.");

    const retryWrongBtn = screen.getByTestId("retry-wrong-only");
    expect(retryWrongBtn.textContent).toContain("Retry Wrong Only (1)");
    fireEvent.click(retryWrongBtn);

    await waitFor(() => {
      expect(screen.getByText("What is INNER JOIN?")).toBeInTheDocument();
      expect(screen.getByText("1 / 1")).toBeInTheDocument();
    });
  }, 10000);

  it("advances to the next flashcard immediately without waiting for slow server sync", async () => {
    const course = { id: 30, name: "Networks", status: "ready" as const, topics: [{ id: 3, name: "TCP/IP" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([
      {
        kitId: "kit-net-30",
        courseId: 30,
        language: "en",
        topics: [
          {
            ref: "3",
            chapterTitle: "TCP/IP",
            flashcards: [
              { cardId: "n1", front: "Card One Front", back: "Card One Back" },
              { cardId: "n2", front: "Card Two Front", back: "Card Two Back" },
            ],
            quiz: [],
          },
        ],
      },
    ]);
    vi.mocked(studyService.getDueCards).mockResolvedValue([{ cardId: "n1" }, { cardId: "n2" }]);

    let resolveReview!: (value: any) => void;
    let resolveUpdatedProgress!: (value: any) => void;
    const deferredReview = new Promise((resolve) => {
      resolveReview = resolve;
    });
    const deferredUpdatedProgress = new Promise((resolve) => {
      resolveUpdatedProgress = resolve;
    });

    vi.mocked(studyService.getProgress)
      .mockResolvedValueOnce({
        totalCards: 2,
        newCards: 2,
        learningCards: 0,
        matureCards: 0,
        dueToday: 2,
      })
      .mockReturnValueOnce(deferredUpdatedProgress as Promise<any>);

    vi.mocked(studyService.reviewCards).mockReturnValueOnce(deferredReview as Promise<any>);

    const { Route } = await import("@/routes/_shell.flashcards");
    const FlashcardsComponent = (Route as any).component;
    const queryClient = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <FlashcardsComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    const openBtn = await screen.findByRole("button", { name: /Open Flashcards/i });
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(container.textContent).toContain("Card One Front");
      expect(container.textContent).toContain("Card 1 of 2");
    });

    // Flip Card 1 and click "Good" while reviewCards & updated getProgress remain unresolved
    fireEvent.click(screen.getByRole("button", { name: /Card One Front/i }));
    const goodBtn = screen.getByRole("button", { name: /Good/i });
    fireEvent.click(goodBtn);

    // Must immediately show Card 2 synchronously without awaiting reviewCards/getProgress
    expect(container.textContent).toContain("Card Two Front");
    expect(container.textContent).toContain("Card 2 of 2");

    await waitFor(() => {
      expect(studyService.reviewCards).toHaveBeenCalledWith("kit-net-30", [{ cardId: "n1", rating: "GOOD" }]);
    });

    // Resolve deferred backend sync calls and ensure UI stays cleanly on Card 2
    resolveReview({
      reviewed: 1,
      counted: 1,
      againCount: 0,
      hardCount: 0,
      goodCount: 1,
      easyCount: 0,
    });
    resolveUpdatedProgress({
      totalCards: 2,
      newCards: 1,
      learningCards: 1,
      matureCards: 0,
      dueToday: 1,
    });

    await waitFor(() => {
      expect(screen.getByTestId("deck-progress-counts").textContent).toContain("1Learning");
      expect(container.textContent).toContain("Card Two Front");
      expect(container.textContent).toContain("Card 2 of 2");
    });
  });

  it("shows loading state instead of flashing old quiz history while fetching quiz, and seeds cached quiz immediately", async () => {
    const course = { id: 20, name: "Databases", status: "ready" as const, topics: [{ id: 2, name: "SQL" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));
    localStorage.setItem(
      "sg-guest-quiz-scores",
      JSON.stringify([
        { id: "old-1", courseName: "Old Course", score: 2, total: 5, percentage: 40, date: new Date().toISOString() },
      ])
    );

    let resolveKits!: (val: any) => void;
    const deferredKits = new Promise((resolve) => {
      resolveKits = resolve;
    });

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(studyService.getStudyKits).mockReturnValueOnce(deferredKits as Promise<any>);

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;
    const queryClient = new QueryClient();
    const { container, unmount } = render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    // Must show Loading Quiz instead of flashing Saved Quiz History / No active quizzes
    expect(screen.getByTestId("quiz-loading-screen")).toBeInTheDocument();
    expect(container.textContent).not.toContain("Saved Quiz History");
    expect(container.textContent).not.toContain("No active quizzes for this course");

    resolveKits([
      {
        kitId: "kit-db-20",
        courseId: 20,
        language: "en",
        topics: [
          {
            ref: "2",
            chapterTitle: "SQL Joins",
            flashcards: [],
            quiz: [{ questionId: "q1", type: "MCQ", question: "What is INNER JOIN?", options: ["Intersection", "Union"] }],
          },
        ],
      },
    ]);

    await screen.findByRole("button", { name: /I'm Ready/i });
    expect(screen.queryByTestId("quiz-loading-screen")).not.toBeInTheDocument();
    unmount();

    // When cached course quiz exists in localStorage, render QuizIntro immediately without loading/history flash
    localStorage.setItem(
      "sg-guest-course-quiz-20",
      JSON.stringify({
        kitId: "kit-db-20",
        courseId: 20,
        courseName: "Databases",
        chapterTitle: "SQL Joins",
        language: "en",
        questions: [{ id: "q1", type: "MCQ", q: "What is INNER JOIN?", options: ["Intersection", "Union"] }],
      })
    );
    vi.mocked(studyService.getStudyKits).mockResolvedValueOnce([
      {
        kitId: "kit-db-20",
        courseId: 20,
        language: "en",
        topics: [
          {
            ref: "2",
            chapterTitle: "SQL Joins",
            flashcards: [],
            quiz: [{ questionId: "q1", type: "MCQ", question: "What is INNER JOIN?", options: ["Intersection", "Union"] }],
          },
        ],
      },
    ]);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: /I'm Ready/i })).toBeInTheDocument();
    expect(screen.queryByTestId("quiz-loading-screen")).not.toBeInTheDocument();
  });

  it("lets user pick whole-quiz minutes up to 30 and keeps timer running across questions", async () => {
    const course = { id: 20, name: "Databases", status: "ready" as const, topics: [{ id: 2, name: "SQL Joins" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([course]));

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([
      {
        kitId: "kit-db-20",
        courseId: 20,
        language: "en",
        topics: [
          {
            ref: "2",
            chapterTitle: "SQL Joins",
            flashcards: [],
            quiz: [
              { questionId: "q1", type: "MCQ", question: "What is INNER JOIN?", options: ["Intersection", "Union"] },
              { questionId: "q2", type: "MCQ", question: "What is DDL?", options: ["Data Definition", "Data Delete"] },
            ],
          },
        ],
      },
    ]);
    vi.mocked(studyService.checkQuizAnswer).mockResolvedValueOnce({
      questionId: "q1",
      correct: true,
      correctOptionIndex: 0,
      correctAnswerText: "Intersection",
      explanation: "INNER JOIN keeps matching rows.",
    });

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    await screen.findAllByText(/2 Questions/i);
    const minutesInput = (await screen.findByLabelText(/Quiz time in minutes/i)) as HTMLInputElement;
    expect(minutesInput.value).toBe("10");

    // Attempting > 30 minutes clamps to 30
    fireEvent.change(minutesInput, { target: { value: "45" } });
    expect(minutesInput.value).toBe("30");
    expect(screen.getByLabelText(/Increase quiz minutes/i)).toBeDisabled();

    // Selecting 5m preset updates whole-quiz time
    fireEvent.click(screen.getByRole("button", { name: "5m" }));
    expect(minutesInput.value).toBe("5");

    // Set to 1 minute, start quiz, and verify timer starts at 1:00 and does not reset on Next
    fireEvent.change(minutesInput, { target: { value: "1" } });
    expect(minutesInput.value).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: /I'm Ready/i }));
    const opt1 = await screen.findByText("Intersection", {}, { timeout: 7000 });
    expect(screen.getByText(/^(1:00|0:5\d)$/)).toBeInTheDocument();

    await new Promise((r) => setTimeout(r, 1100));
    fireEvent.click(opt1);
    await screen.findByText(/Correct!/);
    fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));

    await screen.findByText("What is DDL?");
    // Whole-quiz timer should remain below 1:00 (not reset back to 1:00)
    expect(screen.getByText(/^0:5\d$/)).toBeInTheDocument();
  }, 15000);

  it("does not leak another course's global active-kit quiz into a course with no quiz", async () => {
    const courseB = { id: 99, name: "Physics", status: "ready" as const, topics: [{ id: 9, name: "Optics" }] };
    localStorage.setItem("sg-guest-courses", JSON.stringify([courseB]));
    localStorage.setItem("sg-active-kit", "kit-from-other-course");
    localStorage.setItem("sg-guest-active-kit", "kit-from-other-course");

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([courseB]);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([]);
    vi.mocked(studyService.getQuizQuestions).mockResolvedValue([
      { questionId: "other-q1", type: "MCQ", question: "Other course question?", options: ["A", "B"] },
    ] as any);

    const { Route } = await import("@/routes/_shell.quiz");
    const QuizComponent = (Route as any).component;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppProvider>
          <QuizComponent />
        </AppProvider>
      </QueryClientProvider>
    );

    await screen.findByText(/No active quizzes for this course/i);
    expect(studyService.getQuizQuestions).not.toHaveBeenCalledWith("kit-from-other-course");
    expect(screen.queryByText("Other course question?")).not.toBeInTheDocument();
  });
});
