import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { examService, type CommunityChallenge } from "@/lib/api/services";
import { useChallenges } from "@/hooks/useChallenges";
import { formatDaysLeftLabel, getDaysLeftInTimezone } from "@/lib/challenge-date";
import { ChallengeTeaserCard } from "@/components/challenges/ChallengeTeaserCard";
import { ClassmateChallengesSection } from "@/components/challenges/ClassmateChallengesSection";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, children, ...props }: any) => (
      <a href={typeof to === "string" ? to : "/"} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/lib/app-state", () => ({
  useApp: () => ({
    user: { id: 10, fullName: "Student A", timezone: "Asia/Amman" },
    isAuthenticated: true,
  }),
}));

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function SharedConsumers({ scope }: { scope: "discover" | "all" }) {
  const { challenges, loading, error, isProfileIncomplete, refetch } = useChallenges({ scope });
  return (
    <div>
      <ChallengeTeaserCard
        challenges={challenges}
        loading={loading}
        error={error}
        isProfileIncomplete={isProfileIncomplete}
        timezone="Asia/Amman"
        onRetry={() => void refetch()}
        onJoinSubmit={async () => {}}
      />
      <ClassmateChallengesSection
        challenges={challenges}
        myJoinedCourses={[]}
        loading={loading}
        error={error}
        isProfileIncomplete={isProfileIncomplete}
        timezone="Asia/Amman"
        onRetry={() => void refetch()}
        onJoinSubmit={async () => {}}
        onReportCourse={() => {}}
      />
    </div>
  );
}

describe("Shared challenges hook, timezone & teaser/see-all consistency", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("uses one shared React Query call for the same scope and agrees across teaser and section", async () => {
    const sample: CommunityChallenge[] = [
      {
        id: 1,
        courseId: 101,
        courseName: "Algorithms",
        examType: "Midterm",
        examDate: "2099-12-20",
        uploaderName: "Peer A",
        chaptersCount: 5,
        peerCount: 3,
        isJoined: false,
      },
    ];
    const spy = vi.spyOn(examService, "getCommunityChallenges").mockResolvedValue(sample);
    const client = makeClient();

    render(
      <QueryClientProvider client={client}>
        <SharedConsumers scope="discover" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("Algorithms").length).toBeGreaterThanOrEqual(2);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ scope: "discover", page: 0, size: 20 });
  });

  it("shows Choose your college CTA when PROFILE_INCOMPLETE is returned", async () => {
    vi.spyOn(examService, "getCommunityChallenges").mockRejectedValue({
      message: "Choose your college to see challenges",
      code: "PROFILE_INCOMPLETE",
    });
    const client = makeClient();

    render(
      <QueryClientProvider client={client}>
        <SharedConsumers scope="discover" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("teaser-profile-incomplete")).toBeInTheDocument();
      expect(screen.getByTestId("challenges-profile-incomplete")).toBeInTheDocument();
    });
  });

  it("computes days left around Asia/Amman midnight consistently", () => {
    // 2026-12-16T21:30:00Z is 2026-12-17 00:30:00 in Asia/Amman
    const now = new Date("2026-12-16T21:30:00Z");
    expect(getDaysLeftInTimezone("2026-12-16", "Asia/Amman", now)).toBe(-1);
    expect(formatDaysLeftLabel("2026-12-17", "Asia/Amman", now)).toEqual({ text: "Today", days: 0 });
    expect(formatDaysLeftLabel("2026-12-18", "Asia/Amman", now)).toEqual({ text: "Tomorrow", days: 1 });
  });
});
