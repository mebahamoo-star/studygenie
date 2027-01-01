import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider } from "@/lib/app-state";
import { Route as QuizRoute } from "@/routes/_shell.quiz";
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

function renderQuizPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const QuizComponent = (QuizRoute as any).component;
  return render(
    <QueryClientProvider client={qc}>
      <AppProvider>
        <QuizComponent />
      </AppProvider>
    </QueryClientProvider>
  );
}

describe("Quiz page Relax Mode & Timed Challenge start flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    const course = {
      id: "1",
      name: "Biology 101",
      code: "BIO101",
      description: "Intro bio",
      color: "#10B981",
      progress: 0,
      topicsCount: 1,
      topics: [{ id: "t1", courseId: "1", title: "Cells", order: 1, completed: false, mastery: 0, estimatedMinutes: 20 }],
    };
    saveUserCourses([course as any]);

    localStorage.setItem("sg-guest-selected-quiz-course-id", "1");
    localStorage.setItem(
      "sg-guest-course-quiz-1",
      JSON.stringify({
        kitId: "kit-local-1",
        courseId: "1",
        courseName: "Biology 101",
        chapterTitle: "Chapter 1: Cells",
        chapters: ["Chapter 1: Cells"],
        language: "en",
        difficulty: "MEDIUM",
        questions: [
          {
            id: "q-1",
            type: "MCQ",
            q: "What is the powerhouse of the cell?",
            options: ["Mitochondria", "Nucleus", "Ribosome", "Golgi"],
            chapter: "Chapter 1: Cells",
          },
        ],
      })
    );
    localStorage.setItem(
      "sg-guest-quiz-scores",
      JSON.stringify([
        {
          id: "score-1",
          courseName: "Biology 101",
          score: 8,
          total: 10,
          percentage: 80,
          xpAwarded: 80,
          date: new Date().toISOString(),
        },
      ])
    );

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course as any]);
    vi.mocked(browseService.getCourseTopics).mockResolvedValue(course.topics as any);
    vi.mocked(studyService.getStudyKits).mockResolvedValue([]);
  });

  it("keeps I'm Ready! disabled until a mode is chosen, switches modes, and starts Relax Mode directly without countdown or timer", async () => {
    renderQuizPage();

    const readyBtn = await screen.findByRole("button", { name: /I'm Ready!/i });
    const timedCard = screen.getByRole("button", { name: /Timed Challenge/i });
    const relaxCard = screen.getByRole("button", { name: /Relax Mode/i });

    // Saved Quiz History is rendered
    expect(screen.getByText(/Saved Quiz History/i)).toBeInTheDocument();

    // No mode is preselected and I'm Ready! is disabled
    expect(timedCard).toHaveAttribute("aria-pressed", "false");
    expect(relaxCard).toHaveAttribute("aria-pressed", "false");
    expect(readyBtn).toBeDisabled();

    // Switch to Timed Challenge -> enabled, then switch to Relax Mode -> enabled
    fireEvent.click(timedCard);
    expect(timedCard).toHaveAttribute("aria-pressed", "true");
    expect(readyBtn).not.toBeDisabled();

    fireEvent.click(relaxCard);
    expect(relaxCard).toHaveAttribute("aria-pressed", "true");
    expect(timedCard).toHaveAttribute("aria-pressed", "false");
    expect(readyBtn).not.toBeDisabled();

    // Click I'm Ready! in Relax Mode -> opens full-screen focus mode dialog directly, no countdown, no timer
    fireEvent.click(readyBtn);
    const dialog = await screen.findByRole("dialog", { name: /Biology 101 Quiz/i });
    expect(dialog).toBeInTheDocument();
    expect(await screen.findByText(/What is the powerhouse of the cell\?/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Question 1 of 1/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Get Ready/i)).not.toBeInTheDocument();

    // Pressing Escape must not close focus mode
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: /Biology 101 Quiz/i })).toBeInTheDocument();

    // Clicking Exit shows in-app confirmation, and confirming returns to Quiz intro
    fireEvent.click(screen.getByRole("button", { name: /Exit/i }));
    expect(screen.getByText(/Are you sure\? Your progress will be lost\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Exit Quiz/i }));
    expect(await screen.findByRole("button", { name: /I'm Ready!/i })).toBeInTheDocument();
  }, 15000);

  it("starts Timed Challenge with countdown when Timed Challenge is selected", async () => {
    renderQuizPage();

    const readyBtn = await screen.findByRole("button", { name: /I'm Ready!/i });
    const timedCard = screen.getByRole("button", { name: /Timed Challenge/i });

    fireEvent.click(timedCard);
    fireEvent.click(readyBtn);

    // Timed Challenge enters countdown phase
    expect(screen.queryByText(/What is the powerhouse of the cell\?/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /I'm Ready!/i })).not.toBeInTheDocument();
  });

  it("opens Previous Quizzes dialog from History button, handles older entries without chapters/difficulty, supports Review and Retake", async () => {
    localStorage.setItem(
      "sg-guest-quiz-scores",
      JSON.stringify([
        {
          id: "legacy-score-no-date",
          courseName: "Biology 101",
          date: "",
          score: 5,
          total: 10,
          percentage: 50,
          xpAwarded: 0,
        },
        {
          id: "score-new",
          title: "Cellular Respiration & ATP Basics",
          courseId: "1",
          courseName: "Biology 101",
          date: "2026-02-15T14:32:00.000Z",
          chapters: ["Chapter 1: Cells", "Chapter 2: Metabolism"],
          quizType: "MCQ",
          difficulty: "HARD",
          score: 1,
          total: 1,
          percentage: 100,
          xpAwarded: 50,
          questions: [
            {
              id: "q-hist-1",
              type: "MCQ",
              q: "Which organelle synthesizes ATP?",
              options: ["Mitochondria", "Nucleus"],
              chapter: "Chapter 1: Cells",
            },
          ],
          reviewItems: [
            {
              questionId: "q-hist-1",
              question: "Which organelle synthesizes ATP?",
              userAnswer: "Mitochondria",
              correctAnswer: "Mitochondria",
              correct: true,
              explanation: "Mitochondria produce ATP.",
            },
          ],
        },
      ])
    );

    renderQuizPage();

    const historyBtn = await screen.findByRole("button", { name: /History/i });
    fireEvent.click(historyBtn);

    const historyDialog = await screen.findByRole("dialog");
    expect(within(historyDialog).getByText(/Previous Quizzes/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText("Cellular Respiration & ATP Basics")).toBeInTheDocument();
    // Topic chips list is removed (Chapter 2: Metabolism should not appear as a chip)
    expect(within(historyDialog).queryByText("Chapter 2: Metabolism")).not.toBeInTheDocument();
    // Old attempt without questions shows score, hides missing fields, and disables Review/Retake with note
    expect(within(historyDialog).queryByText(/incomplete old/i)).not.toBeInTheDocument();
    expect(within(historyDialog).getByText(/15 Feb 2026/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/Questions weren't saved for this older quiz\./i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/1\/1 \(100%\)/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/5\/10 \(50%\)/i)).toBeInTheDocument();

    const reviewBtns = within(historyDialog).getAllByRole("button", { name: /Review/i });
    const retakeBtns = within(historyDialog).getAllByRole("button", { name: /Retake/i });
    expect(reviewBtns[0]).not.toBeDisabled();
    expect(retakeBtns[0]).not.toBeDisabled();
    expect(reviewBtns[1]).toBeDisabled();
    expect(retakeBtns[1]).toBeDisabled();

    // Review the completed newer quiz
    fireEvent.click(reviewBtns[0]!);
    expect(await within(historyDialog).findByText(/Which organelle synthesizes ATP\?/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/Your answer:/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/Correct answer:/i)).toBeInTheDocument();

    fireEvent.click(within(historyDialog).getByRole("button", { name: /Back to History/i }));

    // Retake loads the quiz onto the Quiz page with no mode preselected
    fireEvent.click(within(historyDialog).getAllByRole("button", { name: /Retake/i })[0]!);
    const readyBtn = await screen.findByRole("button", { name: /I'm Ready!/i });
    expect(readyBtn).toBeDisabled();
  }, 15000);

  it("lists only taken quizzes, shows AI name and date after taking, and supports Review and Retake", async () => {
    localStorage.removeItem("sg-guest-course-quiz-1");
    localStorage.removeItem("sg-guest-quiz-scores");
    localStorage.removeItem("sg-guest-generated-quizzes");

    const fetchSpy = vi.spyOn(apiClient, "fetchApi").mockResolvedValue({
      data: {
        kitId: "kit-gen-1",
        quizTitle: "Cell Structure & Energy",
        createdAt: "2026-03-01T14:32:00.000Z",
        topics: [
          {
            ref: "t1",
            chapterTitle: "Chapter 1: Cells",
            quiz: [
              {
                questionId: "gq-1",
                type: "MCQ",
                question: "Which organelle makes ATP?",
                options: ["Mitochondria", "Ribosome"],
                correctOptionIndex: 0,
                explanation: "Mitochondria make ATP.",
              },
              {
                questionId: "gq-2",
                type: "MCQ",
                question: "Which organelle stores DNA?",
                options: ["Nucleus", "Golgi"],
                correctOptionIndex: 0,
                explanation: "Nucleus stores DNA.",
              },
            ],
          },
        ],
      },
    } as any);

    let attemptIndex = 0;
    const attemptScores = [
      { score: 1, percentage: 50, q1Correct: true, q2Correct: false },
      { score: 2, percentage: 100, q1Correct: true, q2Correct: true },
      { score: 0, percentage: 0, q1Correct: false, q2Correct: false },
    ];

    vi.mocked(studyService.checkQuizAnswer).mockImplementation(async (_kitId, sub) => {
      const current = attemptScores[attemptIndex]!;
      const isQ1 = sub.questionId === "gq-1";
      return {
        questionId: sub.questionId,
        correct: isQ1 ? current.q1Correct : current.q2Correct,
        correctOptionIndex: 0,
        explanation: "Explanation",
      } as any;
    });

    vi.mocked(studyService.submitQuiz).mockImplementation(async () => {
      const current = attemptScores[attemptIndex]!;
      return {
        score: current.score,
        total: 2,
        percentage: current.percentage,
        passed: current.score >= 1,
        xpEligible: current.score >= 1,
        results: [
          { questionId: "gq-1", correct: current.q1Correct, correctOptionIndex: 0, explanation: "Explanation" },
          { questionId: "gq-2", correct: current.q2Correct, correctOptionIndex: 0, explanation: "Explanation" },
        ],
      } as any;
    });

    renderQuizPage();

    // Auto-opened Generate Quiz dialog -> Step 1 -> Step 2 -> Generate Quiz
    fireEvent.click(await screen.findByRole("button", { name: /Next/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Generate Quiz/i }));

    // Back on Quiz intro page after generation
    const readyBtn = await screen.findByRole("button", { name: /I'm Ready!/i });
    expect(readyBtn).toBeDisabled();

    // Untaken quiz is NOT listed in Previous Quizzes yet (shows friendly empty state)
    fireEvent.click(screen.getByRole("button", { name: /History/i }));
    let historyDialog = await screen.findByRole("dialog");
    expect(within(historyDialog).getByText(/No previous quizzes yet/i)).toBeInTheDocument();
    fireEvent.click(within(historyDialog).getAllByRole("button", { name: /Close/i })[0]!);

    // Helper to take the quiz in Relax Mode
    const completeQuizAttempt = async () => {
      fireEvent.click(await screen.findByRole("button", { name: /Relax Mode/i }));
      fireEvent.click(screen.getByRole("button", { name: /I'm Ready!/i }));
      fireEvent.click(await screen.findByRole("button", { name: /Mitochondria/i }));
      const nextBtn = screen.getByRole("button", { name: /^Next$/i });
      await waitFor(() => expect(nextBtn).not.toBeDisabled());
      fireEvent.click(nextBtn);
      await screen.findByText(/Which organelle stores DNA\?/i, {}, { timeout: 3000 });
      fireEvent.click(await screen.findByRole("button", { name: /Nucleus/i }, { timeout: 3000 }));
      const resultsBtn = screen.getByRole("button", { name: /See results/i });
      await waitFor(() => expect(resultsBtn).not.toBeDisabled());
      fireEvent.click(resultsBtn);
      await screen.findByText(/Results/i);
      fireEvent.click(screen.getByRole("button", { name: /Close/i }));
    };

    // Take 1st time (1/2 = 50%) -> appears with AI name, date, score, Review & Retake
    await completeQuizAttempt();
    attemptIndex = 1;

    fireEvent.click(await screen.findByRole("button", { name: /History/i }));
    historyDialog = await screen.findByRole("dialog");
    expect(within(historyDialog).getAllByText("Cell Structure & Energy")).toHaveLength(1);
    expect(within(historyDialog).getByText(/1\/2 \(50%\)/i)).toBeInTheDocument();

    // Open Review
    fireEvent.click(within(historyDialog).getByRole("button", { name: /Review/i }));
    expect(await within(historyDialog).findByText(/Which organelle makes ATP\?/i)).toBeInTheDocument();
    fireEvent.click(within(historyDialog).getByRole("button", { name: /Back to History/i }));

    // Retake (2/2 = 100%) -> still one card, Latest: 2/2 (100%), Best: 2/2 (100%)
    fireEvent.click(within(historyDialog).getByRole("button", { name: /Retake/i }));
    await completeQuizAttempt();

    fireEvent.click(await screen.findByRole("button", { name: /History/i }));
    historyDialog = await screen.findByRole("dialog");
    expect(within(historyDialog).getAllByText("Cell Structure & Energy")).toHaveLength(1);
    expect(within(historyDialog).getByText(/Latest: 2\/2 \(100%\)/i)).toBeInTheDocument();
    expect(within(historyDialog).getByText(/Best: 2\/2 \(100%\)/i)).toBeInTheDocument();

    fetchSpy.mockRestore();
  }, 20000);
});
