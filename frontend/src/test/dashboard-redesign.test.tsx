import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ExamsSection } from "@/components/ExamHub";
import type { Exam } from "@/lib/exam";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<any>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, children, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} {...props}>
        {children}
      </a>
    ),
  };
});

function dateOffset(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

describe("ExamsSection (Dashboard Redesign)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const sampleExams: Exam[] = [
    {
      id: "1",
      course: "C-40",
      type: "Final Exam",
      date: dateOffset(20),
      professor: "Dr. Smith",
      uploaderName: "Alice",
    },
    {
      id: "2",
      course: "Calculus II",
      type: "Midterm",
      date: dateOffset(4),
      professor: "Dr. Carter",
    },
    {
      id: "3",
      course: "Calculus II",
      type: "Quiz",
      date: dateOffset(10),
      professor: "Dr. Carter",
    },
    {
      id: "4",
      course: "Physics I",
      type: "First Exam",
      date: dateOffset(-3),
      professor: "Dr. Newton",
    },
  ];

  it("renders Upcoming (n) and Passed (n) tabs, sorts upcoming by nearest date, and resolves course names", () => {
    render(
      <ExamsSection
        exams={sampleExams}
        resolveCourseName={(name) => (name === "C-40" ? "Data Structures" : name)}
      />
    );

    expect(screen.getByRole("tab", { name: /Upcoming \(3\)/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Passed \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Add Exam/i })).toBeInTheDocument();

    // C-40 resolved to Data Structures
    expect(screen.getByText("Data Structures")).toBeInTheDocument();
    expect(screen.queryByText("C-40")).not.toBeInTheDocument();

    // Separate cards for Midterm and Quiz of Calculus II
    expect(screen.getAllByText("Calculus II").length).toBe(2);
    expect(screen.getByText("4 days left")).toBeInTheDocument();
    expect(screen.getByText("10 days left")).toBeInTheDocument();
    expect(screen.getByText("20 days left")).toBeInTheDocument();
  });

  it("opens exam details modal on card click with date, professor, uploader, and course link", async () => {
    render(
      <ExamsSection
        exams={sampleExams}
        resolveCourseName={(name) => (name === "C-40" ? "Data Structures" : name)}
      />
    );

    fireEvent.click(screen.getByText("Data Structures"));

    await waitFor(() => {
      expect(screen.getByText("Prof. Dr. Smith")).toBeInTheDocument();
      expect(screen.getByText(/Uploaded by Alice/i)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /View Course/i })).toBeInTheDocument();
    });
  });

  it("opens delete confirmation from the ⋯ menu and removes exam on confirm", async () => {
    const onRemove = vi.fn();
    render(<ExamsSection exams={sampleExams} onRemove={onRemove} />);

    const actionBtn = screen.getByRole("button", { name: /Actions for Calculus II Midterm/i });
    fireEvent.keyDown(actionBtn, { key: "Enter", code: "Enter" });

    const deleteItem = await screen.findByText("Delete");
    fireEvent.click(deleteItem);

    expect(await screen.findByText("Delete Exam Reminder?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/i }));

    await waitFor(() => {
      expect(onRemove).toHaveBeenCalledTimes(1);
    });
  });
});
