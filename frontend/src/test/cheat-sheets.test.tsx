import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CheatSheetsTab } from "@/components/CheatSheetsTab";
import { browseService } from "@/lib/api/services";
import type { CheatSheetItem, Course, Topic } from "@/lib/api/types";
import type { ChapterFileGroup } from "@/lib/chapter-utils";

const navigateMock = vi.fn();

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => navigateMock,
    useRouterState: () => "/courses/10/chapters/1",
    Link: ({ children, to, params, search, ...props }: any) => (
      <a href={String(to || "#")} data-search={search ? JSON.stringify(search) : ""} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/lib/api/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/services")>("@/lib/api/services");
  return {
    ...actual,
    browseService: {
      ...actual.browseService,
      getCheatSheets: vi.fn(),
      generateCheatSheets: vi.fn(),
      updateCheatSheet: vi.fn(),
      regenerateCheatSheet: vi.fn(),
      deleteCheatSheet: vi.fn(),
      getCourseTopics: vi.fn(),
      getEnrolledCourses: vi.fn().mockResolvedValue([]),
      getAllCourses: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock("@/lib/app-state", () => ({
  useApp: () => ({ addPoints: vi.fn(), streak: 1, points: 50 }),
}));

vi.mock("@/lib/genie-context", () => ({
  useGenie: () => ({
    openGenie: vi.fn(),
    setGenieCourse: vi.fn(),
    isOpen: false,
  }),
}));

vi.mock("@/components/AppShell", async () => {
  const actual = await vi.importActual<typeof import("@/components/AppShell")>("@/components/AppShell");
  return {
    ...actual,
    PageTitle: ({ title }: { title: string }) => <h1>{title}</h1>,
  };
});

describe("CheatSheetsTab & Review Mode Table button", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  const sampleCourse: Course = {
    id: 10,
    name: "Physics 101",
    status: "ready",
    courseType: "PROBLEM_SOLVING",
  };

  const sampleTopics: Topic[] = [
    {
      id: 101,
      name: "Newton's Second Law / قانون نيوتن",
      durationMinutes: 30,
      contentExcerpt: "F = ma",
    },
  ];

  const sampleChapters: ChapterFileGroup[] = [
    {
      id: "chap-1-mech",
      chapterNumber: 1,
      fileName: "Chapter_1.pdf",
      chapterTitle: "Chapter 1: Mechanics",
      durationMinutes: 30,
      topics: sampleTopics,
    },
  ];

  const sampleFormulaSheet: CheatSheetItem = {
    id: 501,
    courseId: 10,
    chapterId: "chap-1-mech",
    chapterNumber: 1,
    chapterTitle: "Chapter 1: Mechanics",
    contentHash: "abc123",
    tableType: "FORMULAS",
    title: "Mechanics Formulas / قوانين الحركة",
    columns: ["Formula", "When to Use", "Example", "Common Mistake"],
    rows: [
      {
        cells: ["$F = ma$", "Net force / القوة المحصلة", "$F = 2 \\cdot 5 = 10$", "Forgetting sign"],
        sourceTopicId: 101,
        sourceTopicTitle: "Newton's Second Law / قانون نيوتن",
      },
    ],
    sourceTopicIds: [101],
    pinned: false,
    selfTestResults: {},
    modelUsed: "claude-haiku-4-5-20251001",
  };

  it("renders AI disclaimer, course-type suggested chips, KaTeX math, Arabic/English dir=auto, mobile cards, editing, pin, Test me, and delete", async () => {
    vi.mocked(browseService.getCheatSheets).mockResolvedValue({
      sheets: [sampleFormulaSheet],
      suggestedTypes: ["FORMULAS", "STEPS"],
      dailyUsed: 1,
      dailyLimit: 15,
      cached: false,
    });
    vi.mocked(browseService.updateCheatSheet).mockImplementation(async (_cid, _sid, patch) => ({
      ...sampleFormulaSheet,
      ...patch,
      title: patch.title ?? sampleFormulaSheet.title,
      pinned: patch.pinned ?? sampleFormulaSheet.pinned,
      rows: patch.rows ?? sampleFormulaSheet.rows,
      selfTestResults: (patch.selfTestResults as any) ?? sampleFormulaSheet.selfTestResults,
    }));
    vi.mocked(browseService.deleteCheatSheet).mockResolvedValue(undefined);

    const { container } = render(
      <CheatSheetsTab course={sampleCourse} topics={sampleTopics} chapters={sampleChapters} />
    );

    // AI-generated notice & suggested chips for PROBLEM_SOLVING
    expect(await screen.findByText(/AI-generated strictly from your chapter's stored topics/i)).toBeInTheDocument();
    expect(screen.getByText(/Suggested for Problem-Solving: formulas, steps/i)).toBeInTheDocument();

    // Card header, chapter link, source topic link, KaTeX math, dir=auto, mobile stacked cards
    await screen.findByText("Mechanics Formulas / قوانين الحركة");
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(container.querySelector('[dir="auto"]')).not.toBeNull();
    expect(screen.getByTestId("cheat-sheet-mobile-cards-501")).toBeInTheDocument();
    expect(screen.getAllByText(/Newton's Second Law/).length).toBeGreaterThan(0);

    // Pin star button
    fireEvent.click(screen.getByRole("button", { name: /Pin table/i }));
    await waitFor(() => {
      expect(browseService.updateCheatSheet).toHaveBeenCalledWith(10, 501, { pinned: true });
    });

    // Test me mode: hides Formula column (default for FORMULAS), reveals on click, saves Got it self-rating
    fireEvent.click(screen.getByRole("button", { name: /Test me/i }));
    expect(screen.getByText(/Hide column:/i)).toBeInTheDocument();
    const revealButtons = screen.getAllByRole("button", { name: /^Reveal$/i });
    fireEvent.click(revealButtons[0]!);
    const gotItBtns = await screen.findAllByRole("button", { name: /Got it/i });
    fireEvent.click(gotItBtns[0]!);
    await waitFor(() => {
      expect(browseService.updateCheatSheet).toHaveBeenCalledWith(10, 501, {
        selfTestResults: { "0": "GOT_IT" },
      });
    });

    // Exit Test me, open "⋯" menu, test Edit cells -> save, and Delete
    fireEvent.click(screen.getByRole("button", { name: /Test me/i }));
    fireEvent.keyDown(screen.getByRole("button", { name: /Table actions/i }), {
      key: "Enter",
      code: "Enter",
    });
    const editItem = await screen.findByText(/Edit cells/i);
    fireEvent.click(editItem);
    const saveBtn = await screen.findByRole("button", { name: /Save changes/i });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(browseService.updateCheatSheet).toHaveBeenCalledWith(
        10,
        501,
        expect.objectContaining({ title: sampleFormulaSheet.title })
      );
    });

    fireEvent.keyDown(screen.getByRole("button", { name: /Table actions/i }), {
      key: "Enter",
      code: "Enter",
    });
    const deleteItem = await screen.findByText(/Delete/i);
    fireEvent.click(deleteItem);
    await waitFor(() => {
      expect(browseService.deleteCheatSheet).toHaveBeenCalledWith(10, 501);
    });
  });

  it("navigates from Review Mode Table button to Courses Cheat Sheets tab", async () => {
    localStorage.setItem(
      "sg-guest-courses",
      JSON.stringify([{ ...sampleCourse, topics: sampleTopics }])
    );
    vi.mocked(browseService.getCourseTopics).mockResolvedValue(sampleTopics);

    const { Route } = await import("@/routes/_shell.courses_.$courseId.chapters.$chapterId");
    const ReviewComp = (Route as any).component;
    // Provide useParams/useSearch stubs cleanly via Route
    (Route as any).useParams = () => ({ courseId: "10", chapterId: "1" });
    (Route as any).useSearch = () => ({});

    render(<ReviewComp />);
    const tableBtn = await screen.findByRole("button", { name: /^Table$/i });
    fireEvent.click(tableBtn);

    const stored = JSON.parse(sessionStorage.getItem("sg-open-course-tab") || "{}");
    expect(stored.tab).toBe("cheatsheets");
    expect(stored.chapterNumber).toBe(1);
    expect(navigateMock).toHaveBeenCalledWith({ to: "/courses" });
  });

  it("opens the referenced course's Cheat Sheets tab instead of the first course", async () => {
    const wirelessCourse: Course = {
      id: 1,
      name: "Wireless",
      status: "ready",
      courseType: "THEORY",
      topics: [{ id: 101, name: "Chapter 1: Antennas", orderIndex: 1 }],
    };
    const gradExamCourse: Course = {
      id: 10,
      name: "Graduation Exam",
      status: "ready",
      courseType: "PROBLEM_SOLVING",
      topics: sampleTopics,
    };
    localStorage.setItem("sg-guest-courses", JSON.stringify([wirelessCourse, gradExamCourse]));
    sessionStorage.setItem(
      "sg-open-course-tab",
      JSON.stringify({ courseId: "10", tab: "cheatsheets", chapterNumber: 1 })
    );

    vi.mocked(browseService.getEnrolledCourses).mockResolvedValue([wirelessCourse, gradExamCourse]);
    vi.mocked(browseService.getCheatSheets).mockResolvedValue({
      sheets: [],
      dailyUsed: 0,
      dailyLimit: 15,
    });

    const { Route } = await import("@/routes/_shell.courses");
    const CoursesComp = (Route as any).component;
    render(<CoursesComp />);

    await waitFor(() => {
      expect(browseService.getCheatSheets).toHaveBeenCalledWith(10);
    }, { timeout: 10000 });
    expect(browseService.getCheatSheets).not.toHaveBeenCalledWith(1);
  }, 30000);
});
