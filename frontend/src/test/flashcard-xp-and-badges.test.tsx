import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BadgeCelebrationModal } from "@/components/BadgeCelebrationModal";
import { FlashcardIntro } from "@/routes/-flashcards/FlashcardIntro";
import { buildFallbackBadgeProgress, getTierStyle, inferBadgeTier, inferBadgeLevel } from "@/lib/badges";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: any) => <a href={to}>{children}</a>,
  useRouterState: () => "/flashcards",
}));

describe("Badge levels & tier styling", () => {
  it("maps progressive tiers and levels accurately", () => {
    expect(inferBadgeTier({ id: "STREAK_3" })).toBe("BRONZE");
    expect(inferBadgeTier({ id: "STREAK_7" })).toBe("SILVER");
    expect(inferBadgeTier({ id: "STREAK_30" })).toBe("GOLD");
    expect(inferBadgeTier({ id: "STREAK_60" })).toBe("PLATINUM");
    expect(inferBadgeTier({ id: "STREAK_100" })).toBe("DIAMOND");
    expect(inferBadgeTier({ id: "STREAK_365" })).toBe("LEGEND");
    expect(inferBadgeLevel({ id: "STREAK_365" })).toBe(6);

    expect(getTierStyle("BRONZE").label).toBe("Bronze");
    expect(getTierStyle("GOLD").label).toBe("Gold");
    expect(getTierStyle("LEGEND").label).toBe("Legend");
  });

  it("builds progressive categories with next goals and thresholds", () => {
    const progress = buildFallbackBadgeProgress(1600, 12);
    const streak = progress.find((c) => c.category === "STREAK");
    expect(streak?.currentLevel).toBe(2);
    expect(streak?.currentTier).toBe("SILVER");
    expect(streak?.nextTarget).toBe(30);
    expect(streak?.nextTier).toBe("GOLD");
    expect(streak?.levels.map((l) => l.threshold)).toEqual([3, 7, 30, 60, 100, 365]);

    const xp = progress.find((c) => c.category === "XP");
    expect(xp?.currentLevel).toBe(2);
    expect(xp?.currentTier).toBe("SILVER");
    expect(xp?.nextTarget).toBe(5000);
    expect(xp?.levels.map((l) => l.threshold)).toEqual([500, 1500, 5000, 10000, 25000]);

    const quiz = progress.find((c) => c.category === "QUIZ");
    expect(quiz?.levels.map((l) => l.threshold)).toEqual([1, 10, 25, 50, 100]);

    const flashcards = progress.find((c) => c.category === "FLASHCARDS");
    expect(flashcards?.levels.map((l) => l.threshold)).toEqual([50, 200, 500, 1000, 2500]);
  });

  it("renders BadgeCelebrationModal with tier and dismisses cleanly", () => {
    const onDismiss = vi.fn();
    render(
      <BadgeCelebrationModal
        badges={[
          {
            id: "STREAK_30",
            name: "30-Day Streak",
            description: "Maintain a 30-day study streak",
            category: "STREAK",
            level: 3,
            tier: "GOLD",
          },
        ]}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByTestId("badge-celebration-modal")).toBeInTheDocument();
    expect(screen.getByText("30-Day Streak")).toBeInTheDocument();
    expect(screen.getByText(/Level 3 · Gold/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Awesome!/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("FlashcardIntro redesign", () => {
  const courses = [
    { id: 1, name: "Data Structures", status: "ACTIVE", topics: [{ id: "t1", name: "Trees" }] },
    { id: 2, name: "Algorithms", status: "ACTIVE", topics: [] },
  ] as any;

  it("renders Today's flashcards header, 4 stat boxes, Genie tip, and Start Flashcards CTA", () => {
    const onStart = vi.fn();
    render(
      <FlashcardIntro
        userName="Renad"
        courseName="Data Structures"
        chapterLabel="Trees"
        courses={courses}
        selectedCourseId="1"
        onChangeCourse={vi.fn()}
        cardCount={12}
        dueCount={4}
        estimatedMinutes={6}
        streak={5}
        xp={350}
        muted={false}
        courseHasContent={true}
        onOpenGenerateModal={vi.fn()}
        onToggleMute={vi.fn()}
        onPlayClick={vi.fn()}
        onStart={onStart}
      />
    );

    expect(screen.getByText(/Today's flashcards/i)).toBeInTheDocument();
    expect(screen.getByText("12 Cards")).toBeInTheDocument();
    expect(screen.getByText(/5 days/i)).toBeInTheDocument();
    expect(screen.getByText(/350 XP/i)).toBeInTheDocument();
    expect(screen.getByText(/~6 min/i)).toBeInTheDocument();
    expect(screen.getByText(/Genie tip:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Start Flashcards/i }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("shows Generate Cards button when course has 0 cards and opens generator modal", () => {
    const onOpenGenerateModal = vi.fn();
    render(
      <FlashcardIntro
        userName="Renad"
        courseName="Algorithms"
        chapterLabel="All chapters"
        courses={courses}
        selectedCourseId="2"
        onChangeCourse={vi.fn()}
        cardCount={0}
        estimatedMinutes={5}
        streak={2}
        xp={100}
        muted={false}
        courseHasContent={true}
        onOpenGenerateModal={onOpenGenerateModal}
        onToggleMute={vi.fn()}
        onPlayClick={vi.fn()}
        onStart={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Cards/i }));
    expect(onOpenGenerateModal).toHaveBeenCalledTimes(1);
  });
});
