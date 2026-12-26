import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  AppProvider,
  AUTH_ME_STALE_TIME_MS,
  CURRENT_USER_QUERY_KEY,
  useApp,
} from "@/lib/app-state";
import {
  fetchApi,
  getDevEndpointCount,
  getStoredAccessToken,
  resetDevRequestCounts,
} from "@/lib/api/client";
import { browseService } from "@/lib/api/services";
import { settingsApi } from "@/features/settings/api/settingsApi";
import { settingsAxiosClient } from "@/features/settings/api/axiosClient";
import { Route as DashboardRoute } from "@/routes/_shell.dashboard";
import { Route as PlanRoute } from "@/routes/_shell.plan";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => ({ options: opts }),
  Link: ({ children, to, ...rest }: any) => (
    <a href={typeof to === "string" ? to : "#"} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouterState: () => ({ location: { pathname: "/dashboard" } }),
}));

vi.mock("@/lib/genie-context", () => ({
  useGenie: () => ({
    triggerCelebration: vi.fn(),
    triggerEncourage: vi.fn(),
    triggerPageWelcome: vi.fn(),
  }),
  GenieProvider: ({ children }: any) => <>{children}</>,
}));

vi.mock("@/features/post-exam/api/postExamApi", () => ({
  USE_POST_EXAM_MOCK_API: true,
  postExamApi: {
    getPending: vi.fn().mockResolvedValue([]),
    getPendingCheckin: vi.fn().mockResolvedValue(null),
  },
}));

const MOCK_USER = {
  id: 1,
  fullName: "Test Student",
  email: "student@test.local",
  role: "STUDENT",
  status: "ACTIVE",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Amman",
  universityId: 1,
  universityName: "Test Uni",
  collegeId: 10,
  college: "Engineering",
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 3 * 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        retry: false,
      },
    },
  });
}

function installFetchMock() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
    const url = typeof input === "string" ? input : input?.url || "";
    const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];

    if (path === "/api/health") {
      return jsonResponse({ status: "UP" });
    }
    if (path === "/api/auth/me") {
      return jsonResponse(MOCK_USER);
    }
    if (path === "/api/v1/gamification/profile") {
      return jsonResponse({
        userId: 1,
        displayName: "Test Student",
        currentXp: 120,
        currentLevel: 2,
        currentStreakDays: 3,
        longestStreakDays: 5,
        studiedToday: true,
        streakAtRisk: false,
        streakState: "NORMAL",
        expiresAt: null,
        unlockedBadges: [],
      });
    }
    if (path === "/api/v1/dashboard/summary") {
      return jsonResponse({
        courses: [
          { id: 1, name: "Course 1", status: "READY", courseType: "THEORY", memberCount: 2 },
          { id: 2, name: "Course 2", status: "READY", courseType: "THEORY", memberCount: 2 },
          { id: 3, name: "Course 3", status: "READY", courseType: "THEORY", memberCount: 2 },
          { id: 4, name: "Course 4", status: "READY", courseType: "THEORY", memberCount: 2 },
          { id: 5, name: "Course 5", status: "READY", courseType: "THEORY", memberCount: 2 },
          { id: 42, name: "Course 42", status: "READY", courseType: "THEORY", memberCount: 2 },
        ],
        plans: [],
        exams: [],
        challenges: [],
        challengesProfileIncomplete: false,
      });
    }
    if (path === "/api/v1/courses/enrolled") {
      return jsonResponse([
        { id: 42, name: "Course 42", status: "READY", courseType: "THEORY", memberCount: 2 },
      ]);
    }
    if (path === "/api/v1/exams") {
      return jsonResponse([]);
    }
    if (path === "/api/v1/courses/42/plan") {
      return jsonResponse({
        tasks: [],
        skipped_topics: [],
        summary: {
          mode: "NORMAL",
          study_days: 0,
          capacity_minutes: 0,
          planned_minutes: 0,
          planned_topics: 0,
          skipped_count: 0,
          feasible: true,
        },
      });
    }
    if (path === "/api/v1/courses/27/plan") {
      return new Response(null, { status: 204 });
    }
    if (path === "/api/v1/courses/403/plan") {
      return new Response(JSON.stringify({ success: false, message: "You are not a member of this course." }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/v1/courses/999/plan") {
      return new Response(JSON.stringify({ success: false, message: "Course not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/v1/courses/500/plan") {
      return new Response(JSON.stringify({ success: false, message: "Internal error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/auth/login") {
      return jsonResponse({
        accessToken: "login-jwt",
        refreshToken: "login-refresh",
        user: { ...MOCK_USER, fullName: "Logged In Student" },
      });
    }
    if (path === "/api/auth/me/university") {
      return jsonResponse({ ...MOCK_USER, universityId: 2, universityName: "Updated Uni", collegeId: 20, college: "Science" });
    }
    return jsonResponse({});
  });
}

describe("Dashboard & Auth/Me Request Dedup + Empty Plan Handling", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    resetDevRequestCounts();
    localStorage.setItem("sg_access_token", "fake-jwt-token");
    localStorage.setItem("sg_user", JSON.stringify(MOCK_USER));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    window.history.replaceState({}, "", "/dashboard");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("requests /api/auth/me, /courses/enrolled, /gamification/profile, /exams and /api/health at most once per dashboard load", async () => {
    installFetchMock();
    const qc = makeQueryClient();
    const Dashboard = (DashboardRoute.options as any).component as React.ComponentType;

    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <Dashboard />
        </AppProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(getDevEndpointCount("/api/v1/dashboard/summary")).toBe(1);
    });

    // Wait a tick for async effects to settle
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(getDevEndpointCount("/api/auth/me")).toBeLessThanOrEqual(1);
    expect(getDevEndpointCount("/api/v1/courses/enrolled")).toBeLessThanOrEqual(1);
    expect(getDevEndpointCount("/api/v1/gamification/profile")).toBeLessThanOrEqual(1);
    expect(getDevEndpointCount("/api/v1/exams")).toBeLessThanOrEqual(1);
    expect(getDevEndpointCount("/api/health")).toBeLessThanOrEqual(1);
    // All 6 enrolled courses are loaded via /api/v1/dashboard/summary; 0 per-course /plan calls
    for (const cid of [1, 2, 3, 4, 5, 42]) {
      expect(getDevEndpointCount(`/api/v1/courses/${cid}/plan`)).toBe(0);
    }

    // Focus and visibilitychange while fresh (<5 min) must NOT re-request /api/auth/me
    const beforeFocusCount = getDevEndpointCount("/api/auth/me");
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(beforeFocusCount);
  });

  it("does not fire /api/auth/me on initial load/focus when cache is already fresh and removes 15s polling", async () => {
    vi.useFakeTimers();
    installFetchMock();
    const qc = makeQueryClient();
    qc.setQueryData(CURRENT_USER_QUERY_KEY, MOCK_USER);

    function Probe() {
      const { user } = useApp();
      return <div data-testid="email">{user?.email}</div>;
    }

    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <Probe />
        </AppProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(0);

    // Advance 60s (4x old 15s interval) + fire focus/visibility: still 0 requests while < 5 min
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(0);

    // Explicit sg-user-sync event without detail triggers a single refresh
    await act(async () => {
      window.dispatchEvent(new CustomEvent("sg-user-sync"));
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(1);

    // 401 event triggers refresh
    await act(async () => {
      window.dispatchEvent(new Event("sg-auth-401"));
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(2);

    // Advancing 600s reaches the next 5m interval tick after the 401 refresh -> 1 slow periodic refresh
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTH_ME_STALE_TIME_MS * 2);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(3);

    // When tab is hidden, even another 5m tick must NOT refresh
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTH_ME_STALE_TIME_MS);
    });
    expect(getDevEndpointCount("/api/auth/me")).toBe(3);
  });

  it("treats 200 empty plan and 204 as empty while surfacing real 403/404/5xx errors, and shows Generate plan CTA on Study Plan page", async () => {
    installFetchMock();

    const plan42 = await browseService.getCoursePlan(42);
    expect(plan42.tasks).toEqual([]);

    const plan27 = await browseService.getCoursePlan(27);
    expect(plan27.tasks).toEqual([]);

    await expect(browseService.getCoursePlan(403)).rejects.toMatchObject({ status: 403 });
    await expect(browseService.getCoursePlan(999)).rejects.toMatchObject({ status: 404 });
    await expect(browseService.getCoursePlan(500)).rejects.toMatchObject({ status: 500 });

    // Seed enrolled ready course 42 cleanly so Study Plan page renders the empty-plan card
    localStorage.setItem(
      "sg-1-courses",
      JSON.stringify([{ id: 42, name: "Course 42", status: "ready", topics: [{ id: 1, title: "Intro" }] }]),
    );
    const qc = makeQueryClient();
    const PlanPage = (PlanRoute.options as any).component as React.ComponentType;
    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <PlanPage />
        </AppProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Generate plan/i)).toBeInTheDocument();
    });
  });

  it("attempts a single token refresh on 401 and logs out cleanly without infinite loops", async () => {
    localStorage.setItem("sg_refresh_token", "fake-refresh-token");
    let refreshCalls = 0;
    let protectedCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = typeof input === "string" ? input : input?.url || "";
      const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
      if (path === "/api/auth/refresh") {
        refreshCalls += 1;
        return jsonResponse({
          accessToken: "refreshed-token",
          refreshToken: "fake-refresh-token-2",
          user: MOCK_USER,
        });
      }
      if (path === "/api/v1/protected-resource") {
        protectedCalls += 1;
        return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return jsonResponse({});
    });

    await expect(fetchApi("/api/v1/protected-resource")).rejects.toMatchObject({ status: 401 });
    expect(refreshCalls).toBe(1);
    expect(protectedCalls).toBe(2); // initial 401 + single retry 401 -> logout
    expect(getStoredAccessToken()).toBeNull();
  });

  it("updates user and course caches immediately on university, profile/avatar, login/logout, and join/leave", async () => {
    installFetchMock();
    vi.spyOn(settingsAxiosClient, "patch").mockResolvedValue({
      data: { data: { fullName: "Renamed Student", avatarUrl: "/a.jpg" } },
    } as any);
    vi.spyOn(settingsAxiosClient, "post").mockResolvedValue({
      data: { data: { avatarUrl: "/uploads/avatars/new.jpg" } },
    } as any);
    vi.spyOn(settingsAxiosClient, "delete").mockResolvedValue({
      data: { data: { avatarUrl: null } },
    } as any);
    const qc = makeQueryClient();
    qc.setQueryData(CURRENT_USER_QUERY_KEY, MOCK_USER);
    qc.setQueryData(["courses", "enrolled"], [{ id: 1, name: "Course 1" }]);
    qc.setQueryData(["dashboard-summary"], { courses: [{ id: 1, name: "Course 1" }] });
    qc.setQueryData(["community-challenges", 1, "discover", 0, 20], []);

    function Probe() {
      const { user, login, logout } = useApp();
      return (
        <div>
          <span data-testid="uni">{user?.universityName ?? ""}</span>
          <span data-testid="name">{user?.fullName ?? ""}</span>
          <span data-testid="avatar">{user?.avatarUrl ?? "none"}</span>
          <button onClick={() => void login("student@test.local", "pw")}>Login</button>
          <button onClick={() => void logout()}>Logout</button>
        </div>
      );
    }

    render(
      <QueryClientProvider client={qc}>
        <AppProvider>
          <Probe />
        </AppProvider>
      </QueryClientProvider>,
    );

    // 1. University change updates user cache immediately
    await act(async () => {
      await browseService.setMyUniversity(2, 20);
    });
    expect(screen.getByTestId("uni")).toHaveTextContent("Updated Uni");
    expect((qc.getQueryData(CURRENT_USER_QUERY_KEY) as any)?.universityName).toBe("Updated Uni");

    // 2. Profile & avatar changes update user cache immediately
    await act(async () => {
      await settingsApi.updateProfile({ displayName: "Renamed Student", avatarUrl: "/a.jpg" });
    });
    expect(screen.getByTestId("name")).toHaveTextContent("Renamed Student");
    await act(async () => {
      await settingsApi.uploadAvatar(new Blob(["img"], { type: "image/jpeg" }));
    });
    expect(screen.getByTestId("avatar")).toHaveTextContent("/uploads/avatars/new.jpg");
    await act(async () => {
      await settingsApi.removeAvatar();
    });
    expect(screen.getByTestId("avatar")).toHaveTextContent("none");

    // 3. Join & leave course invalidate enrolled/dashboard/challenges caches immediately
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    await act(async () => {
      await browseService.joinCourse(42, { examDate: "2099-05-01", dailyHours: 2, mode: "normal" });
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["courses", "enrolled"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["dashboard-summary"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["community-challenges"] });

    invalidateSpy.mockClear();
    await act(async () => {
      await browseService.leaveCourse(42, true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["courses", "enrolled"] });

    // 4. Logout clears query cache & user state, then login repopulates it immediately
    await act(async () => {
      screen.getByRole("button", { name: "Logout" }).click();
    });
    expect(screen.getByTestId("name")).toHaveTextContent("");
    expect(qc.getQueryData(CURRENT_USER_QUERY_KEY)).toBeUndefined();

    await act(async () => {
      screen.getByRole("button", { name: "Login" }).click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByTestId("name")).toHaveTextContent("Logged In Student");
    expect((qc.getQueryData(CURRENT_USER_QUERY_KEY) as any)?.fullName).toBe("Logged In Student");
  });
});
