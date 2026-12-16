import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { UpcomingExamsCard } from "@/components/ExamHub";
import { ChallengeTeaserCard } from "@/components/challenges/ChallengeTeaserCard";
import { ClassmateChallengesSection } from "@/components/challenges/ClassmateChallengesSection";
import type { CommunityChallenge } from "@/lib/api/services";
import type { Exam } from "@/lib/exam";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: any) => (
    <a href={typeof to === "string" ? to : "#"} {...rest}>
      {children}
    </a>
  ),
}));

function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("Dashboard Layout Redesign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("groups exams by course, shows nearest 3, applies <3 red / <7 orange / >=7 purple urgency, and opens View all", () => {
    const exams: Exam[] = [
      { id: "1", course: "Algorithms", type: "First", date: futureDate(2) },
      { id: "2", course: "Algorithms", type: "Final", date: futureDate(20) },
      { id: "3", course: "Databases", type: "Mid", date: futureDate(5) },
      { id: "4", course: "Networks", type: "Final", date: futureDate(12) },
      { id: "5", course: "Compilers", type: "Final", date: futureDate(25) },
    ];

    render(<UpcomingExamsCard exams={exams} />);

    const grouped = screen.getByTestId("upcoming-exams-grouped");
    expect(grouped).toHaveTextContent("Algorithms");
    expect(grouped).toHaveTextContent("Databases");
    expect(grouped).toHaveTextContent("Networks");
    expect(grouped).not.toHaveTextContent("Compilers");

    const badges = grouped.querySelectorAll("[data-urgency]");
    expect(badges[0]).toHaveAttribute("data-urgency", "red");
    expect(badges[1]).toHaveAttribute("data-urgency", "orange");
    expect(badges[2]).toHaveAttribute("data-urgency", "purple");

    const viewAllBtn = screen.getByRole("button", { name: "View all (5)" });
    fireEvent.click(viewAllBtn);
    expect(screen.getByText("All Exams")).toBeInTheDocument();
  });

  it("limits ChallengeTeaserCard to 3 non-past items and links See all to /challenges", () => {
    const qc = new QueryClient();
    const list: CommunityChallenge[] = [
      { id: 1, courseId: 1, courseName: "Past Course", examType: "Final", examDate: futureDate(-2), isJoined: false },
      { id: 2, courseId: 2, courseName: "Course A", examType: "First", examDate: futureDate(2), isJoined: false },
      { id: 3, courseId: 3, courseName: "Course B", examType: "Mid", examDate: futureDate(5), isJoined: false },
      { id: 4, courseId: 4, courseName: "Course C", examType: "Final", examDate: futureDate(10), isJoined: false },
      { id: 5, courseId: 5, courseName: "Course D", examType: "Final", examDate: futureDate(15), isJoined: false },
    ];

    render(
      <QueryClientProvider client={qc}>
        <ChallengeTeaserCard
          challenges={list}
          loading={false}
          error={null}
          onRetry={vi.fn()}
          onJoinSubmit={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const items = screen.getAllByTestId("challenge-teaser-item");
    expect(items).toHaveLength(3);
    expect(screen.queryByText("Past Course")).not.toBeInTheDocument();
    expect(screen.queryByText("Course D")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all" })).toHaveAttribute("href", "/challenges");
  });

  it("shows Clear filters state when search/filter matches nothing on /challenges", () => {
    const qc = new QueryClient();
    const list: CommunityChallenge[] = [
      { id: 1, courseId: 1, courseName: "Algorithms", examType: "First", examDate: futureDate(4), isJoined: false },
    ];

    render(
      <QueryClientProvider client={qc}>
        <ClassmateChallengesSection
          challenges={list}
          myJoinedCourses={[]}
          loading={false}
          error={null}
          onRetry={vi.fn()}
          onJoinSubmit={vi.fn()}
          onReportCourse={vi.fn()}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText("Search classmate challenges"), { target: { value: "NonExistent" } });
    expect(screen.getByTestId("challenges-no-filter-results")).toHaveTextContent("No results for these filters");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Algorithms")).toBeInTheDocument();
  });
});
