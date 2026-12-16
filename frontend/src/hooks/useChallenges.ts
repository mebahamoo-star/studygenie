import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/lib/app-state";
import { examService, type CommunityChallenge } from "@/lib/api/services";
import { getDaysLeftInTimezone } from "@/lib/challenge-date";

export type ChallengeScope = "discover" | "all";

export function getChallengesQueryKey(
  userId?: number | string | null,
  scope: ChallengeScope = "discover",
  page = 0,
  size = 20,
) {
  return ["community-challenges", userId ?? "anon", scope, page, size] as const;
}

export interface UseChallengesOptions {
  scope?: ChallengeScope;
  page?: number;
  size?: number;
  enabled?: boolean;
}

export function useChallenges(options: UseChallengesOptions = {}) {
  const { scope = "discover", page = 0, size = 20, enabled = true } = options;
  const { user, isAuthenticated } = useApp();
  const queryClient = useQueryClient();

  const queryKey = getChallengesQueryKey(user?.id, scope, page, size);

  const query = useQuery<CommunityChallenge[], any>({
    queryKey,
    enabled: enabled && isAuthenticated,
    staleTime: 3 * 60 * 1000,
    retry: (failureCount, err: any) => {
      const code = err?.code || err?.data?.errorCode;
      if (code === "PROFILE_INCOMPLETE" || (typeof err?.message === "string" && /choose your college/i.test(err.message))) {
        return false;
      }
      return failureCount < 1;
    },
    queryFn: async () => {
      const remote = await examService.getCommunityChallenges({ scope, page, size });
      if (import.meta.env.DEV) {
        console.debug("[useChallenges]", {
          scope,
          page,
          size,
          userId: user?.id,
          count: remote.length,
        });
      }
      return remote;
    },
  });

  const challenges = useMemo(() => {
    const items = query.data ?? [];
    return items.filter((item) => !item.examDate || getDaysLeftInTimezone(item.examDate, user?.timezone) >= 0);
  }, [query.data, user?.timezone]);

  const errCode = (query.error as any)?.code || (query.error as any)?.data?.errorCode;
  const errMessage = (query.error as any)?.message || null;
  const isProfileIncomplete =
    errCode === "PROFILE_INCOMPLETE" ||
    (typeof errMessage === "string" && /choose your college/i.test(errMessage));

  const invalidateChallenges = useCallback(() => {
    return queryClient.invalidateQueries({ queryKey: ["community-challenges"] });
  }, [queryClient]);

  return {
    challenges,
    loading: query.isLoading,
    error: query.isError ? errMessage || "Failed to load classmate challenges." : null,
    isProfileIncomplete,
    refetch: query.refetch,
    invalidateChallenges,
  };
}
