import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { GenerateQuizDialog } from "@/routes/-quiz/GenerateQuizDialog";
import {
  ModeSelector,
  type QuizMode,
  type TimedDuration,
} from "@/routes/-quiz/ModeSelector";
import type { Course, Topic } from "@/lib/api/types";

const mockCourse: Course = {
  id: "course-1",
  name: "Algorithms 101",
  code: "CS101",
  description: "Intro to algorithms",
  color: "#4F46E5",
  progress: 0,
  topicsCount: 1,
};

const mockTopics: Topic[] = [
  {
    id: "topic-1",
    courseId: "course-1",
    title: "Sorting Basics",
    order: 1,
    completed: false,
    mastery: 0,
    estimatedMinutes: 30,
  },
];

describe("GenerateQuizDialog Step 2 Question Type cards", () => {
  it("renders colorful 2x2 Question Type cards, updates selection, and submits selected type", async () => {
    const onGenerate = vi.fn().mockResolvedValue(undefined);

    render(
      <GenerateQuizDialog
        open={true}
        onOpenChange={() => {}}
        course={mockCourse}
        topics={mockTopics}
        isGenerating={false}
        onGenerate={onGenerate}
      />
    );

    // Step 1: Genie speech bubble and real topic info (no "Slides count N/A")
    expect(screen.getByText(/Which chapters should I quiz you on\?/i)).toBeInTheDocument();
    expect(screen.queryByText(/Slides count N\/A/i)).not.toBeInTheDocument();
    expect(screen.getByText(/1 topic/i)).toBeInTheDocument();

    // Proceed from Step 1 to Step 2
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));

    // Step 2: Number of Questions mood label updates with slider
    const slider = await screen.findByRole("slider", { name: /Number of questions/i });
    expect(screen.getByText(/Quick warm-up ☕/i)).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "15" } });
    expect(screen.getByText(/Solid practice 💪/i)).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "25" } });
    expect(screen.getByText(/Boss level 🏆/i)).toBeInTheDocument();

    // All 4 question type cards are rendered with aria-pressed
    const mixedCard = screen.getByRole("button", { name: /Mixed/i });
    const mcqCard = screen.getByRole("button", { name: /Multiple Choice/i });
    const tfCard = screen.getByRole("button", { name: /True \/ False/i });
    const shortCard = screen.getByRole("button", { name: /Short Answer/i });

    expect(mixedCard).toHaveAttribute("aria-pressed", "true");
    expect(mcqCard).toHaveAttribute("aria-pressed", "false");
    expect(tfCard).toHaveAttribute("aria-pressed", "false");
    expect(shortCard).toHaveAttribute("aria-pressed", "false");

    // Select True / False
    fireEvent.click(tfCard);
    expect(tfCard).toHaveAttribute("aria-pressed", "true");
    expect(mixedCard).toHaveAttribute("aria-pressed", "false");

    // Select Short Answer via keyboard
    fireEvent.keyDown(shortCard, { key: "Enter" });
    expect(shortCard).toHaveAttribute("aria-pressed", "true");
    expect(tfCard).toHaveAttribute("aria-pressed", "false");

    // Difficulty cards: Medium is selected by default
    const easyCard = screen.getByRole("button", { name: /Easy/i });
    const mediumCard = screen.getByRole("button", { name: /Medium/i });
    const hardCard = screen.getByRole("button", { name: /Hard/i });

    expect(mediumCard).toHaveAttribute("aria-pressed", "true");
    expect(easyCard).toHaveAttribute("aria-pressed", "false");
    expect(hardCard).toHaveAttribute("aria-pressed", "false");

    // Select Hard difficulty
    fireEvent.click(hardCard);
    expect(hardCard).toHaveAttribute("aria-pressed", "true");
    expect(mediumCard).toHaveAttribute("aria-pressed", "false");

    // Step 2 has "Generate Quiz" directly (no Step 3)
    const generateBtn = screen.getByRole("button", { name: /Generate Quiz/i });
    expect(generateBtn).not.toBeDisabled();
    fireEvent.click(generateBtn);

    expect(onGenerate).toHaveBeenCalledTimes(1);
    expect(onGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        quizType: "SHORT_ANSWER",
        difficulty: "HARD",
        questionCount: 25,
      })
    );
  });

  function makeChapterTopics(count: number): Topic[] {
    return Array.from({ length: count }, (_, idx) => ({
      id: `topic-${idx + 1}`,
      courseId: "course-1",
      title: `Chapter ${idx + 1}: Very Long Chapter Name Number ${idx + 1} About Advanced Systems`,
      fileName: `chapter-${idx + 1}.pdf`,
      order: idx + 1,
      completed: false,
      mastery: 0,
      estimatedMinutes: 20,
    })) as Topic[];
  }

  it("uses 1-column grid and full genie banner for 1 chapter without inner list scroll", () => {
    render(
      <GenerateQuizDialog
        open={true}
        onOpenChange={() => {}}
        course={mockCourse}
        topics={makeChapterTopics(1)}
        isGenerating={false}
        onGenerate={vi.fn()}
      />
    );

    const grid = screen.getByTestId("chapter-cards-grid");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).not.toContain("sm:grid-cols-2");
    expect(grid.className).not.toContain("max-h-60");
    expect(screen.getByText(/Which chapters should I quiz you on\?/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).toBeInTheDocument();
  });

  it("uses 2-column grid, wider dialog, and compact cards for 6 chapters", () => {
    render(
      <GenerateQuizDialog
        open={true}
        onOpenChange={() => {}}
        course={mockCourse}
        topics={makeChapterTopics(6)}
        isGenerating={false}
        onGenerate={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("860px");
    const grid = screen.getByTestId("chapter-cards-grid");
    expect(grid.className).toContain("sm:grid-cols-2");
    expect(grid.className).not.toContain("lg:grid-cols-3");
    expect(screen.getByText(/Which chapters should I quiz you on\?/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).toBeInTheDocument();
  });

  it("uses 3-column grid, widest dialog, hides genie banner, and truncates with hover title for 15 chapters", () => {
    render(
      <GenerateQuizDialog
        open={true}
        onOpenChange={() => {}}
        course={mockCourse}
        topics={makeChapterTopics(15)}
        isGenerating={false}
        onGenerate={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("1040px");
    const grid = screen.getByTestId("chapter-cards-grid");
    expect(grid.className).toContain("lg:grid-cols-3");
    expect(screen.queryByText(/Which chapters should I quiz you on\?/i)).not.toBeInTheDocument();

    const firstCard = screen.getByRole("button", { name: /Chapter 1: chapter-1/i });
    expect(firstCard).toHaveAttribute("title", "Chapter 1: chapter-1");
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).toBeInTheDocument();
  });
});

describe("ModeSelector time controls & mode selection", () => {
  function Harness({ initialDuration = 10 }: { initialDuration?: number }) {
    const [mode, setMode] = useState<QuizMode | null>(null);
    const [duration, setDuration] = useState<TimedDuration>(initialDuration);
    return (
      <div>
        <ModeSelector
          mode={mode}
          duration={duration}
          onSelectMode={setMode}
          onSelectDuration={setDuration}
        />
        <button type="button" disabled={!mode}>
          I&apos;m Ready!
        </button>
        <div data-testid="time-limit-stat">
          {mode === "timed" ? `${duration} min` : mode === "relax" ? "No limit" : "—"}
        </div>
      </div>
    );
  }

  it("starts with no mode selected, syncs -/+ buttons and slider, and enforces 1-30 bounds", () => {
    render(<Harness initialDuration={2} />);

    const readyBtn = screen.getByRole("button", { name: /I'm Ready!/i });
    const timedCard = screen.getByRole("button", { name: /Timed Challenge/i });
    const relaxCard = screen.getByRole("button", { name: /Relax Mode/i });
    const decBtn = screen.getByRole("button", { name: /Decrease time limit/i });
    const incBtn = screen.getByRole("button", { name: /Increase time limit/i });
    const slider = screen.getByRole("slider", { name: /Quiz minutes slider/i });

    expect(readyBtn).toBeDisabled();
    expect(timedCard).toHaveAttribute("aria-pressed", "false");
    expect(relaxCard).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("time-limit-stat")).toHaveTextContent("—");

    // Clicking - decrements to 1, selects Timed Challenge, and disables - at 1
    fireEvent.click(decBtn);
    expect(timedCard).toHaveAttribute("aria-pressed", "true");
    expect(readyBtn).not.toBeDisabled();
    expect(decBtn).toBeDisabled();
    expect(screen.getByTestId("time-limit-stat")).toHaveTextContent("1 min");

    // Clicking + increments to 2 and re-enables -
    fireEvent.click(incBtn);
    expect(decBtn).not.toBeDisabled();
    expect(screen.getByTestId("time-limit-stat")).toHaveTextContent("2 min");

    // Slider to 30 disables +
    fireEvent.change(slider, { target: { value: "30" } });
    expect(incBtn).toBeDisabled();
    expect(screen.getByTestId("time-limit-stat")).toHaveTextContent("30 min");

    // Relax Mode shows "No limit"
    fireEvent.click(relaxCard);
    expect(relaxCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("time-limit-stat")).toHaveTextContent("No limit");
  });
});
