import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserHoverLink } from "@/components/UserHoverLink";
import { userService } from "@/lib/api/services";
import { Route as UserProfileRoute } from "@/routes/_shell.users.$id";

const mockNavigate = vi.fn();
const mockHistoryBack = vi.fn();

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    createFileRoute: () => (opts: any) => ({
      ...opts,
      useParams: () => ({ id: "42" }),
    }),
    useNavigate: () => mockNavigate,
    useRouter: () => ({ history: { back: mockHistoryBack } }),
    Link: ({ to, params, children, onClick, ...rest }: any) => {
      const href = params?.id ? String(to).replace("$id", String(params.id)) : String(to);
      return (
        <a
          href={href}
          onClick={(e) => {
            e.preventDefault();
            onClick?.(e);
            mockNavigate({ to, params });
          }}
          {...rest}
        >
          {children}
        </a>
      );
    },
  };
});

vi.mock("@/lib/api/services", () => ({
  userService: {
    getPublicProfile: vi.fn(),
  },
}));

vi.mock("@/lib/app-state", () => ({
  useApp: () => ({
    user: { id: 42, fullName: "Current User" },
  }),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("UserHoverLink & public profile redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders plain text when userId is missing", () => {
    renderWithQuery(<UserHoverLink userId={null} name="Peer Student" />);
    expect(screen.getByText("Peer Student").tagName).toBe("SPAN");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(userService.getPublicProfile).not.toHaveBeenCalled();
  });

  it("loads public profile once on hover/focus, shows card, and navigates without bubbling", async () => {
    vi.mocked(userService.getPublicProfile).mockResolvedValue({
      id: 77,
      displayName: "Peer Alice",
      avatarUrl: null,
      universityName: "Jordan University",
      college: "Engineering",
      level: 5,
      totalXp: 1200,
      leaderboardRank: 3,
      dayStreak: 9,
      badgeCount: 4,
      badges: [],
    });

    const parentClick = vi.fn();
    renderWithQuery(
      <div onClick={parentClick}>
        <UserHoverLink userId={77} name="Peer Alice" />
      </div>,
    );

    const link = screen.getByRole("link", { name: "Peer Alice" });
    expect(link).toHaveAttribute("href", "/users/77");

    // Focus opens HoverCard immediately and fetches once
    fireEvent.focus(link);

    await screen.findByText("Jordan University · Engineering");
    expect(screen.getByText("Level 5")).toBeInTheDocument();
    expect(screen.getByText("9d streak")).toBeInTheDocument();
    expect(screen.getByText("Rank #3")).toBeInTheDocument();
    expect(screen.getByText("4 badges")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View profile/i })).toHaveAttribute("href", "/users/77");
    expect(userService.getPublicProfile).toHaveBeenCalledTimes(1);
    expect(userService.getPublicProfile).toHaveBeenCalledWith("77");

    // Clicking name navigates to /users/77 and stops propagation
    fireEvent.click(link);
    expect(parentClick).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/users/$id", params: { id: "77" } });
  });

  it("shows friendly Profile unavailable state on error without breaking the name", async () => {
    vi.mocked(userService.getPublicProfile).mockRejectedValue(new Error("User not found"));

    renderWithQuery(<UserHoverLink userId={99} name="Inactive Scholar" />);
    const link = screen.getByRole("link", { name: "Inactive Scholar" });
    fireEvent.focus(link);

    await screen.findByText("Profile unavailable");
    expect(screen.getByRole("link", { name: "Inactive Scholar" })).toBeInTheDocument();
  });

  it("redirects /users/$id to /profile when id matches the current user", async () => {
    const Page = (UserProfileRoute as any).component;
    renderWithQuery(<Page />);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/profile", replace: true });
    });
  });
});
