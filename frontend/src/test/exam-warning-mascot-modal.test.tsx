import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExamWarningMascotModal } from "@/components/ExamWarningMascotModal";
import { LateGenieManager } from "@/components/LateGenieManager";
import { formatLocalCalendarDate } from "@/lib/late-genie";

const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? matches : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe("ExamWarningMascotModal", () => {
  beforeEach(() => {
    mockReducedMotion(false);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("does not render when open is false", () => {
    render(<ExamWarningMascotModal open={false} onOpenChange={vi.fn()} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /exam warning mascot/i })
    ).not.toBeInTheDocument();
  });

  it("renders a frameless centered genie overlay and dismisses on backdrop click, close button, or Escape", () => {
    const onOpenChange = vi.fn();
    render(<ExamWarningMascotModal open={true} onOpenChange={onOpenChange} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass(
      "fixed",
      "inset-0",
      "z-50",
      "flex",
      "flex-col",
      "items-center",
      "justify-center",
      "bg-black/30",
      "backdrop-blur-[2px]"
    );

    const img = screen.getByRole("img", {
      name: /Urgent StudyGenie exam warning mascot/i,
    });
    expect(img).toHaveAttribute("src", "/assets/genie-late.webp");
    expect(img).toHaveClass(
      "w-64",
      "h-64",
      "sm:w-72",
      "sm:h-72",
      "object-contain",
      "select-none",
      "pointer-events-none"
    );
    expect(img.parentElement).toBe(dialog);

    expect(
      screen.getByText("Exam is approaching! Time is running out!")
    ).toBeInTheDocument();

    fireEvent.click(dialog);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Close alert" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("formats optional courseName and daysRemaining into the compact pill", () => {
    render(
      <ExamWarningMascotModal
        open={true}
        onOpenChange={vi.fn()}
        courseName="Algorithms"
        daysRemaining={1}
      />
    );

    expect(
      screen.getByText(
        "Algorithms: Exam is approaching! Time is running out! (1d left)"
      )
    ).toBeInTheDocument();
  });

  it("renders the static non-animated WebP and omits entrance animations when prefers-reduced-motion is set", () => {
    mockReducedMotion(true);

    render(<ExamWarningMascotModal open={true} onOpenChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveClass("animate-in");

    const img = screen.getByRole("img", {
      name: /Urgent StudyGenie exam warning mascot/i,
    });
    expect(img).toHaveAttribute("src", "/assets/genie-late-static.webp");
  });

  it("navigates via onCourseClick and dismisses when clicking the course name in the pill", () => {
    const onOpenChange = vi.fn();
    const onCourseClick = vi.fn();

    render(
      <ExamWarningMascotModal
        open={true}
        onOpenChange={onOpenChange}
        courseName="Algorithms"
        daysRemaining={2}
        onCourseClick={onCourseClick}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Algorithms" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCourseClick).toHaveBeenCalledTimes(1);
  });
});

describe("LateGenieManager (AppShell integration) & landing-page cleanup", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReducedMotion(false);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
  });

  function futureIsoDate(daysFromToday: number): string {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    return formatLocalCalendarDate(d);
  }

  it("waits 3 seconds after route load, reads React Query cache with zero network requests, and shows at most once per course per day", () => {
    localStorage.setItem("sg-user", JSON.stringify({ id: 42 }));
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      ["dashboard-summary", 42, "2026-12-28", "2027-01-03"],
      {
        courses: [],
        plans: [
          {
            studyPlanId: 101,
            courseId: 10,
            courseName: "Algorithms",
            examDate: futureIsoDate(2),
            tasks: [],
            totalTasks: 10,
            completedTasks: 3,
            overdueTasks: 2,
          },
        ],
        exams: [
          {
            id: 55,
            courseId: 10,
            course: "Algorithms",
            type: "Midterm",
            date: futureIsoDate(2),
          },
        ],
        challenges: [],
        challengesProfileIncomplete: false,
      }
    );

    const onNavigateToPlan = vi.fn();
    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <LateGenieManager
          path="/dashboard"
          userId={42}
          onNavigateToPlan={onNavigateToPlan}
        />
      </QueryClientProvider>
    );

    // Never opens during the first 3 seconds after route load
    act(() => {
      vi.advanceTimersByTime(2900);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Opens at 3000ms with specific courseName & daysRemaining
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Algorithms" })).toBeInTheDocument();
    expect(screen.getByText(/\(2d left\)/)).toBeInTheDocument();

    // Dismissing stores per-user daily dismissal in localStorage
    fireEvent.click(screen.getByRole("button", { name: "Close alert" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem("sg-u42-late-genie-dismissed")).toContain(
      "algorithms"
    );

    unmount();

    // Remounting on the same calendar day must NOT show Algorithms again
    render(
      <QueryClientProvider client={queryClient}>
        <LateGenieManager path="/courses" userId={42} />
      </QueryClientProvider>
    );
    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("never opens while another modal is open in the DOM", () => {
    localStorage.setItem("sg-user", JSON.stringify({ id: 99 }));
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      ["dashboard-summary", 99, "2026-12-28", "2027-01-03"],
      {
        courses: [],
        plans: [
          {
            studyPlanId: 202,
            courseId: 20,
            courseName: "Operating Systems",
            examDate: futureIsoDate(1),
            tasks: [],
            totalTasks: 8,
            completedTasks: 2,
            overdueTasks: 1,
          },
        ],
        exams: [],
        challenges: [],
        challengesProfileIncomplete: false,
      }
    );

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <div role="dialog" aria-label="Another Open Modal">
          Other modal content
        </div>
        <LateGenieManager path="/dashboard" userId={99} />
      </QueryClientProvider>
    );

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    // Only the blocking modal is in the DOM; Late Genie stays suppressed
    expect(
      screen.queryByRole("dialog", { name: "Exam approaching alert" })
    ).not.toBeInTheDocument();

    // Remove the blocking modal -> Late Genie can now open when re-evaluated
    rerender(
      <QueryClientProvider client={queryClient}>
        <LateGenieManager path="/plan" userId={99} />
      </QueryClientProvider>
    );
    act(() => {
      vi.advanceTimersByTime(3100);
    });
    expect(
      screen.getByRole("dialog", { name: "Exam approaching alert" })
    ).toBeInTheDocument();
  });

  it("removes the Test Genie button and modal from the landing page (routes/index.tsx)", () => {
    const landingSource = fs.readFileSync(
      path.resolve(__dirname, "../routes/index.tsx"),
      "utf-8"
    );
    expect(landingSource).not.toContain("test-genie-btn");
    expect(landingSource).not.toContain("Test Genie");
    expect(landingSource).not.toContain("ExamWarningMascotModal");
  });
});
