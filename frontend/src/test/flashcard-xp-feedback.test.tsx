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
    useRouterState: () => "/flashcards",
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
    },
  };
});

async function renderFlashcardsSession() {
  const course = { id: 10, name: "Algorithms", status: "ready" as const, topics: [{ id: 1, name: "Graphs" }] };
  localStorage.setItem("sg-guest-courses", JSON.stringify([course]));

  vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([course]);
  vi.mocked(studyService.getStudyKits).mockResolvedValue([
    {
      kitId: "kit-algo-10",
      courseId: 10,
      language: "en",
      topics: [
        {
          ref: "1",
          chapterTitle: "Graphs",
          flashcards: [
            { cardId: "c1", front: "BFS uses?", back: "Queue" },
            { cardId: "c2", front: "DFS uses?", back: "Stack" },
          ],
          quiz: [],
        },
      ],
    },
  ]);
  vi.mocked(studyService.getProgress).mockResolvedValue({
    totalCards: 2,
    newCards: 2,
    learningCards: 0,
    matureCards: 0,
    dueToday: 2,
  });
  vi.mocked(studyService.getDueCards).mockResolvedValue([]);
  vi.mocked(studyService.reviewCards).mockImplementation(async (_kitId, items) => {
    const rating = items[0]?.rating ?? "AGAIN";
    const xpMap: Record<string, number> = { AGAIN: 0, HARD: 5, GOOD: 15, EASY: 25 };
    return {
      reviewed: 1,
      counted: 1,
      againCount: rating === "AGAIN" ? 1 : 0,
      hardCount: rating === "HARD" ? 1 : 0,
      goodCount: rating === "GOOD" ? 1 : 0,
      easyCount: rating === "EASY" ? 1 : 0,
      xpEarned: xpMap[rating] ?? 0,
    };
  });

  const { Route } = await import("@/routes/_shell.flashcards");
  const FlashcardsComponent = (Route as any).component;
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <FlashcardsComponent />
      </AppProvider>
    </QueryClientProvider>
  );

  const startBtn = await screen.findByRole("button", { name: /Start Flashcards/i });
  fireEvent.click(startBtn);

  await screen.findByText("BFS uses?");
}

describe("Flashcards study view without XP text below card", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("shows only time intervals on rating buttons, no session XP line, and no floating XP popup while still syncing reviewCards", async () => {
    await renderFlashcardsSession();

    expect(screen.getByRole("button", { name: /Again/i }).textContent).toContain("<1m");
    expect(screen.getByRole("button", { name: /Hard/i }).textContent).toContain("6m");
    expect(screen.getByRole("button", { name: /Good/i }).textContent).toContain("1d");
    expect(screen.getByRole("button", { name: /Easy/i }).textContent).toContain("4d");

    expect(screen.queryByText(/0 XP|\+5 XP|\+15 XP|\+25 XP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/XP earned this session/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("session-xp-total")).not.toBeInTheDocument();

    // Flip and click Good
    fireEvent.click(screen.getByRole("button", { name: /BFS uses\?/i }));
    fireEvent.click(screen.getByRole("button", { name: /Good/i }));

    expect(screen.queryByTestId("flashcard-xp-popup")).not.toBeInTheDocument();
    expect(screen.queryByText(/XP earned this session/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(studyService.reviewCards).toHaveBeenCalledWith("kit-algo-10", [{ cardId: "c1", rating: "GOOD" }]);
    });

    // Flip and press "4" (Easy)
    fireEvent.keyDown(window, { code: "Space", key: " " });
    fireEvent.keyDown(window, { key: "4" });

    expect(screen.queryByTestId("flashcard-xp-popup")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(studyService.reviewCards).toHaveBeenCalledWith("kit-algo-10", [{ cardId: "c2", rating: "EASY" }]);
      expect(screen.getByText(/Study Session Complete!/i)).toBeInTheDocument();
    });
  });
});
