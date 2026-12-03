import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { AppProvider } from "@/lib/app-state";
import type { UserSummary } from "@/lib/api/types";

let mockPathname = "/admin/overview";
const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useLocation: () => ({ pathname: mockPathname }),
  useNavigate: () => mockNavigate,
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: mockPathname } }),
}));

vi.mock("@/lib/api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    getStoredAccessToken: () => "test-token",
  };
});

vi.mock("@/lib/api/services", () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 1,
      fullName: "Platform Admin",
      email: "admin@studygenie.local",
      universityId: null,
      universityName: null,
      major: "CS",
      studyStyle: null,
      preferredLanguage: "en",
      avatarUrl: null,
      academicYear: 4,
      dailyAvailableHours: 4,
      onboardingCompleted: true,
      geniePoints: 500,
      streakCount: 10,
      longestStreakDays: 10,
      lastStudyDate: null,
      role: "ADMIN",
      status: "ACTIVE",
    }),
  },
}));

const mockAdmin: UserSummary = {
  id: 1,
  fullName: "Platform Admin",
  email: "admin@studygenie.local",
  universityId: null,
  universityName: null,
  major: "CS",
  studyStyle: null,
  preferredLanguage: "en",
  avatarUrl: null,
  academicYear: 4,
  dailyAvailableHours: 4,
  onboardingCompleted: true,
  geniePoints: 500,
  streakCount: 10,
  longestStreakDays: 10,
  lastStudyDate: null,
  role: "ADMIN",
  status: "ACTIVE",
};

function renderAdminShell(children: ReactNode = <div data-testid="admin-child">Content</div>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AdminShell initialAdminUser={mockAdmin}>{children}</AdminShell>
      </AppProvider>
    </QueryClientProvider>,
  );
}

describe("AdminShell fixed sidebar layout", () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = "/admin/overview";
    mockNavigate.mockReset();
    window.innerWidth = 1280;
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn(
        () => ({ finished: Promise.resolve(), cancel: vi.fn() }) as unknown as Animation,
      );
    }
  });

  it("locks root to h-dvh overflow-hidden and makes main content the scroll container", () => {
    renderAdminShell();

    const root = screen.getByTestId("admin-shell");
    expect(root.className).toContain("h-dvh");
    expect(root.className).toContain("overflow-hidden");
    expect(root).toHaveAttribute("dir", "ltr");

    const sidebarContainer = root.querySelector('[data-slot="sidebar-container"]');
    expect(sidebarContainer).not.toBeNull();
    expect(sidebarContainer?.className).toContain("fixed");
    expect(sidebarContainer?.className).toContain("h-dvh");

    const sidebarContent = root.querySelector('[data-sidebar="content"]');
    expect(sidebarContent?.className).toContain("min-h-0");
    expect(sidebarContent?.className).toContain("flex-1");
    expect(sidebarContent?.className).toContain("overflow-y-auto");

    const sidebarFooter = root.querySelector('[data-sidebar="footer"]');
    expect(sidebarFooter?.className).toContain("shrink-0");
    expect(sidebarFooter?.textContent).toContain("Platform Admin");
    expect(sidebarFooter?.textContent).toContain("admin@studygenie.local");
    expect(sidebarFooter?.textContent).toContain("Back to Student App");
    expect(sidebarFooter?.textContent).toContain("Log out");

    const main = root.querySelector("main");
    expect(main).not.toBeNull();
    expect(main?.className).toContain("overflow-y-auto");
    expect(main?.className).toContain("flex-1");
    expect(main?.className).toContain("min-w-0");

    const header = main?.querySelector("header");
    expect(header?.className).toContain("sticky");
    expect(header?.className).toContain("top-0");
  });

  it("toggles desktop sidebar collapse/expand state via SidebarTrigger", () => {
    renderAdminShell();
    const root = screen.getByTestId("admin-shell");
    const peer = root.querySelector(".peer");
    expect(peer).toHaveAttribute("data-state", "expanded");

    const trigger = root.querySelector('[data-sidebar="trigger"]') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    fireEvent.click(trigger);
    expect(peer).toHaveAttribute("data-state", "collapsed");

    fireEvent.click(trigger);
    expect(peer).toHaveAttribute("data-state", "expanded");
  });

  it("switches sidebar side to right and dir to rtl in Arabic", async () => {
    renderAdminShell();
    const root = screen.getByTestId("admin-shell");

    const langBtn = screen.getByRole("button", { name: "العربية" });
    fireEvent.click(langBtn);

    await waitFor(() => {
      expect(root).toHaveAttribute("dir", "rtl");
      const sidebarContainer = root.querySelector('[data-slot="sidebar-container"]');
      expect(sidebarContainer).toHaveAttribute("data-side", "right");
    });
  });

  it("opens mobile drawer with h-dvh and pinned footer", async () => {
    renderAdminShell();

    const menuBtn = screen.getByRole("button", { name: /open admin navigation/i });
    fireEvent.click(menuBtn);

    await waitFor(() => {
      const dialog = screen.getByRole("dialog");
      expect(dialog.className).toContain("h-dvh");
      expect(dialog.textContent).toContain("Platform Admin");
      expect(dialog.textContent).toContain("Back to Student App");
      expect(dialog.textContent).toContain("Log out");
    });
  });

  it("resets main scroll position to top when admin route changes", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AdminShell initialAdminUser={mockAdmin}>
            <div>Overview</div>
          </AdminShell>
        </AppProvider>
      </QueryClientProvider>,
    );

    const main = screen.getByTestId("admin-shell").querySelector("main") as HTMLElement;
    main.scrollTop = 420;

    mockPathname = "/admin/users";
    rerender(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AdminShell initialAdminUser={mockAdmin}>
            <div>Users</div>
          </AdminShell>
        </AppProvider>
      </QueryClientProvider>,
    );

    expect(main.scrollTop).toBe(0);
  });
});
