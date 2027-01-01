import type { ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import appI18n from "@/lib/i18n";

const mockState = vi.hoisted(() => ({
  isNative: true,
  pathname: "/plan",
  hasEnrolled: true,
  lang: "en" as "en" | "ar",
  navigate: vi.fn(),
  historyBack: vi.fn(),
  minimizeApp: vi.fn(),
  backCallback: null as null | (() => void),
  toastInfo: vi.fn(),
}));

vi.mock("@/hooks/useIsNative", () => ({
  useIsNative: () => mockState.isNative,
}));

vi.mock("@/lib/courses-util", () => ({
  hasUserEnrolledCourses: () => mockState.hasEnrolled,
}));

vi.mock("@/lib/app-state", () => ({
  useApp: () => ({ lang: mockState.lang }),
}));

vi.mock("@/lib/genie-context", () => ({
  useGenie: () => ({ message: null, isVisible: false, dismiss: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: {
    info: (...args: unknown[]) => mockState.toastInfo(...args),
  },
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mockState.isNative,
  },
}));

vi.mock("@capacitor/app", () => ({
  App: {
    addListener: (_event: string, cb: () => void) => {
      mockState.backCallback = cb;
      return Promise.resolve({ remove: vi.fn() });
    },
    minimizeApp: () => mockState.minimizeApp(),
  },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...rest
  }: {
    to: string;
    children: ReactNode;
    preload?: string;
    className?: string;
    [key: string]: unknown;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({
    navigate: mockState.navigate,
    history: { back: mockState.historyBack },
  }),
  useRouterState: ({
    select,
  }: {
    select: (s: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: mockState.pathname } }),
}));

import { StudyToolTiles } from "@/components/mobile/StudyToolTiles";
import { MobileTabBar } from "@/components/mobile/MobileTabBar";
import { NativeBackHandler } from "@/components/mobile/NativeBackHandler";

describe("StudyToolTiles", () => {
  beforeEach(async () => {
    mockState.isNative = true;
    mockState.pathname = "/plan";
    mockState.hasEnrolled = true;
    mockState.lang = "en";
    mockState.navigate.mockReset();
    mockState.historyBack.mockReset();
    mockState.minimizeApp.mockReset();
    mockState.toastInfo.mockReset();
    mockState.backCallback = null;
    await act(async () => {
      await appI18n.changeLanguage("en");
    });
  });

  afterEach(async () => {
    await act(async () => {
      await appI18n.changeLanguage("en");
    });
  });

  it("renders nothing on web (non-native)", () => {
    mockState.isNative = false;
    const { container } = render(<StudyToolTiles />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("study-tool-tiles")).toBeNull();
  });

  it("renders Flashcards, Quiz, and Pomodoro links on native when enrolled", () => {
    render(<StudyToolTiles />);

    const flashcards = screen.getByTestId("study-tile-flashcards");
    const quiz = screen.getByTestId("study-tile-quiz");
    const pomodoro = screen.getByTestId("study-tile-pomodoro");

    expect(flashcards.tagName).toBe("A");
    expect(flashcards).toHaveAttribute("href", "/flashcards");
    expect(quiz.tagName).toBe("A");
    expect(quiz).toHaveAttribute("href", "/quiz");
    expect(pomodoro.tagName).toBe("A");
    expect(pomodoro).toHaveAttribute("href", "/pomodoro");
    expect(screen.queryByTestId("study-tiles-locked-hint")).toBeNull();
  });

  it("locks Flashcards and Quiz with explanation when no courses are enrolled, keeping Pomodoro unlocked", () => {
    mockState.hasEnrolled = false;
    render(<StudyToolTiles />);

    const flashcards = screen.getByTestId("study-tile-flashcards");
    const quiz = screen.getByTestId("study-tile-quiz");
    const pomodoro = screen.getByTestId("study-tile-pomodoro");

    expect(flashcards.tagName).toBe("BUTTON");
    expect(flashcards).toHaveAttribute("aria-disabled", "true");
    expect(flashcards).toHaveAttribute("data-locked", "true");
    expect(quiz.tagName).toBe("BUTTON");
    expect(quiz).toHaveAttribute("aria-disabled", "true");
    expect(quiz).toHaveAttribute("data-locked", "true");

    expect(pomodoro.tagName).toBe("A");
    expect(pomodoro).toHaveAttribute("href", "/pomodoro");
    expect(pomodoro).toHaveAttribute("data-locked", "false");

    const hint = screen.getByTestId("study-tiles-locked-hint");
    expect(hint).toHaveTextContent("Enroll in a course to unlock Flashcards and Quiz.");

    fireEvent.click(flashcards);
    expect(mockState.toastInfo).toHaveBeenCalledWith(
      "Enroll in a course to unlock Flashcards and Quiz."
    );
  });

  it("updates locked state when sg-courses-updated fires", () => {
    mockState.hasEnrolled = false;
    render(<StudyToolTiles />);
    expect(screen.getByTestId("study-tile-flashcards")).toHaveAttribute("data-locked", "true");

    act(() => {
      mockState.hasEnrolled = true;
      window.dispatchEvent(new Event("sg-courses-updated"));
    });

    expect(screen.getByTestId("study-tile-flashcards")).toHaveAttribute("data-locked", "false");
    expect(screen.queryByTestId("study-tiles-locked-hint")).toBeNull();
  });

  it("renders Arabic labels and locked explanation", async () => {
    mockState.lang = "ar";
    mockState.hasEnrolled = false;
    await act(async () => {
      await appI18n.changeLanguage("ar");
    });

    render(<StudyToolTiles />);

    expect(screen.getByText("البطاقات التعليمية")).toBeInTheDocument();
    expect(screen.getByText("الاختبار")).toBeInTheDocument();
    expect(screen.getByText("بومودورو")).toBeInTheDocument();
    expect(screen.getByTestId("study-tiles-locked-hint")).toHaveTextContent(
      "سجّل في مادة لفتح البطاقات التعليمية والاختبار."
    );
  });

  it.each(["/flashcards", "/quiz", "/pomodoro"])(
    "keeps Study tab highlighted in MobileTabBar on %s",
    (route) => {
      mockState.pathname = route;
      render(<MobileTabBar />);

      const studyLink = screen.getByRole("link", { name: "Study" });
      expect(studyLink).toHaveAttribute("aria-current", "page");
    }
  );

  it.each(["/flashcards", "/quiz", "/pomodoro"])(
    "routes Android back from %s to /plan with replace: true",
    (route) => {
      mockState.pathname = route;
      render(<NativeBackHandler />);
      expect(mockState.backCallback).toBeTypeOf("function");

      act(() => {
        mockState.backCallback?.();
      });

      expect(mockState.navigate).toHaveBeenCalledWith({ to: "/plan", replace: true });
      expect(mockState.historyBack).not.toHaveBeenCalled();
    }
  );

  it("closes an open dialog before returning from /quiz to /plan", () => {
    mockState.pathname = "/quiz";
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);

    try {
      render(<NativeBackHandler />);
      act(() => {
        mockState.backCallback?.();
      });
      expect(mockState.navigate).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }
  });
});
