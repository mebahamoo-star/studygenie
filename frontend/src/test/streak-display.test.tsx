import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProvider, useApp } from "@/lib/app-state";
import { authService, gamificationService } from "@/lib/api/services";

vi.mock("@/lib/api/services", () => ({
  authService: {
    getMe: vi.fn(),
    login: vi.fn(),
    updateTimezone: vi.fn(),
    logout: vi.fn(),
  },
  browseService: {
    getEnrolledCourses: vi.fn().mockResolvedValue([]),
  },
  gamificationService: {
    getProfile: vi.fn(),
    syncProgress: vi.fn().mockResolvedValue({}),
    recordActivity: vi.fn(),
  },
}));

function StreakProbe() {
  const { streak, studiedToday, streakAtRisk, streakState, expiresAt } = useApp();
  return (
    <div>
      <span data-testid="streak">{streak}</span>
      <span data-testid="studied">{String(studiedToday)}</span>
      <span data-testid="risk">{String(streakAtRisk)}</span>
      <span data-testid="state">{streakState}</span>
      <span data-testid="expiresAt">{expiresAt ?? "null"}</span>
    </div>
  );
}

describe("Streak display & hourglass deadline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("sg_access_token", "test-token");
    localStorage.setItem(
      "sg_user",
      JSON.stringify({ id: 1, fullName: "Test", email: "t@mutah.edu.jo", timezone: "Asia/Amman" }),
    );
    (authService.getMe as any).mockResolvedValue({
      id: 1,
      fullName: "Test",
      email: "t@mutah.edu.jo",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Amman",
    });
  });

  it("shows real 0 streak in LOST state and ignores stale localStorage streak", async () => {
    localStorage.setItem("sg-streak", "99");
    (gamificationService.getProfile as any).mockResolvedValue({
      userId: 1,
      displayName: "Test",
      currentXp: 0,
      currentLevel: 1,
      currentStreakDays: 0,
      longestStreakDays: 3,
      studiedToday: false,
      streakAtRisk: false,
      streakState: "LOST",
      expiresAt: null,
      unlockedBadges: [],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <StreakProbe />
        </AppProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("streak").textContent).toBe("0");
      expect(screen.getByTestId("state").textContent).toBe("LOST");
      expect(screen.getByTestId("risk").textContent).toBe("false");
      expect(screen.getByTestId("expiresAt").textContent).toBe("null");
    });
  });

  it("exposes HOURGLASS state with expiresAt deadline from server", async () => {
    (gamificationService.getProfile as any).mockResolvedValue({
      userId: 1,
      displayName: "Test",
      currentXp: 100,
      currentLevel: 2,
      currentStreakDays: 4,
      longestStreakDays: 4,
      studiedToday: false,
      streakAtRisk: true,
      streakState: "HOURGLASS",
      expiresAt: "2026-12-12T21:00:00Z",
      unlockedBadges: [],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <StreakProbe />
        </AppProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("streak").textContent).toBe("4");
      expect(screen.getByTestId("state").textContent).toBe("HOURGLASS");
      expect(screen.getByTestId("risk").textContent).toBe("true");
      expect(screen.getByTestId("expiresAt").textContent).toBe("2026-12-12T21:00:00Z");
    });
  });
});
