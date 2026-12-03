import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { CoursePicker } from "@/components/CoursePicker";
import type { Course } from "@/lib/api/types";

let mockHref = "/quiz";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    onClick,
    className,
  }: {
    to: string;
    children: ReactNode;
    onClick?: () => void;
    className?: string;
  }) => (
    <a href={to} onClick={onClick} className={className}>
      {children}
    </a>
  ),
  useRouterState: ({ select }: { select: (state: { location: { href: string } }) => unknown }) =>
    select({ location: { href: mockHref } }),
}));

const sampleCourses: Course[] = [
  { id: 1, name: "Biology 101", code: "BIO101" } as Course,
  { id: 2, name: "Linear Algebra", code: "MATH201" } as Course,
];

const manyCourses: Course[] = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  name: `Course ${i + 1}`,
  code: `C-${i + 1}`,
})) as Course[];

function mockMatchMedia(isMobile: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("639px") ? isMobile : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("CoursePicker", () => {
  beforeEach(() => {
    mockHref = "/quiz";
    document.documentElement.dir = "ltr";
    document.body.style.overflow = "";
    mockMatchMedia(false);
    Object.defineProperty(window, "innerWidth", { writable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { writable: true, value: 800 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the desktop popover in a portal outside an overflow-hidden parent with opaque bg-card and z-[1000]", async () => {
    const onSelectCourse = vi.fn();
    render(
      <div data-testid="banner" style={{ overflow: "hidden" }}>
        <CoursePicker
          courses={sampleCourses}
          selectedCourseId="1"
          onSelectCourse={onSelectCourse}
        />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: /change course/i });
    fireEvent.click(trigger);

    const listbox = await screen.findByRole("listbox", { name: /select course/i });
    const banner = screen.getByTestId("banner");

    // Popover is portaled to document.body, not inside the overflow-hidden banner
    expect(banner.contains(listbox)).toBe(false);
    expect(document.body.contains(listbox)).toBe(true);

    // "+ Add course" link is visible inside the popover
    expect(screen.getByText("Add course")).toBeInTheDocument();

    // Popover wrapper has opaque bg-card, border, shadow, and z-[1000]
    const popoverContainer = listbox.closest("div.z-\\[1000\\]");
    expect(popoverContainer).not.toBeNull();
    expect(popoverContainer?.className).toContain("bg-card");
    expect(popoverContainer?.className).toContain("border-border");
  });

  it("aligns to end edge in LTR, start edge in RTL, and flips above when space below is insufficient", async () => {
    const onSelectCourse = vi.fn();
    const { rerender } = render(
      <CoursePicker courses={sampleCourses} selectedCourseId="1" onSelectCourse={onSelectCourse} />,
    );

    const trigger = screen.getByRole("button", { name: /change course/i });
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 680,
      bottom: 710,
      left: 700,
      right: 820,
      width: 120,
      height: 30,
      x: 700,
      y: 680,
      toJSON: () => {},
    });

    fireEvent.click(trigger);

    const listbox = await screen.findByRole("listbox");
    const popoverContainer = listbox.closest("div.z-\\[1000\\]") as HTMLElement;
    await waitFor(() => {
      expect(popoverContainer.style.visibility).toBe("visible");
    });

    // Flips above because spaceBelow (800 - 710 - 8 - 12 = 70) < measuredHeight
    expect(popoverContainer.style.bottom).toBe("128px");
    // LTR end-aligned: 820 - 288 = 532px
    expect(popoverContainer.style.left).toBe("532px");

    // Close and test RTL
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    document.documentElement.dir = "rtl";
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 60,
      bottom: 90,
      left: 100,
      right: 220,
      width: 120,
      height: 30,
      x: 100,
      y: 60,
      toJSON: () => {},
    });

    rerender(
      <CoursePicker courses={sampleCourses} selectedCourseId="1" onSelectCourse={onSelectCourse} />,
    );

    fireEvent.click(trigger);
    const rtlListbox = await screen.findByRole("listbox");
    const rtlPopover = rtlListbox.closest("div.z-\\[1000\\]") as HTMLElement;
    await waitFor(() => {
      expect(rtlPopover.style.visibility).toBe("visible");
    });
    expect(rtlPopover.style.left).toBe("100px");
    expect(rtlPopover.style.top).toBe("98px");
  });

  it("closes on Escape (restoring focus), outside click, window resize, and closeSignal change", async () => {
    const onSelectCourse = vi.fn();
    const { rerender } = render(
      <div>
        <button type="button">Outside</button>
        <CoursePicker
          courses={manyCourses}
          selectedCourseId="1"
          onSelectCourse={onSelectCourse}
          closeSignal="intro"
        />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: /change course/i });

    // 1. Escape closes and restores focus
    fireEvent.click(trigger);
    await screen.findByRole("listbox");
    expect(screen.getByPlaceholderText("Search courses...")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });

    // 2. Outside click closes
    fireEvent.click(trigger);
    await screen.findByRole("listbox");
    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    // 3. Window resize closes
    fireEvent.click(trigger);
    await screen.findByRole("listbox");
    fireEvent(window, new Event("resize"));
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    // 4. closeSignal (quiz phase) change closes
    fireEvent.click(trigger);
    await screen.findByRole("listbox");
    rerender(
      <div>
        <button type="button">Outside</button>
        <CoursePicker
          courses={manyCourses}
          selectedCourseId="1"
          onSelectCourse={onSelectCourse}
          closeSignal="countdown"
        />
      </div>,
    );
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });
  });

  it("locks body scroll on mobile bottom sheet and unlocks on close", async () => {
    mockMatchMedia(true);
    const onSelectCourse = vi.fn();
    render(
      <CoursePicker courses={sampleCourses} selectedCourseId="1" onSelectCourse={onSelectCourse} />,
    );

    const trigger = screen.getByRole("button", { name: /change course/i });
    fireEvent.click(trigger);

    await screen.findByText("Select a course");
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(screen.getByRole("button", { name: /close course picker/i }));
    await waitFor(() => {
      expect(screen.queryByText("Select a course")).not.toBeInTheDocument();
    });
    expect(document.body.style.overflow).toBe("");
  });
});
