import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Award, Flame, Medal, Trophy } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Skeleton } from "@/components/ui/skeleton";
import { userService } from "@/lib/api/services";
import { cn } from "@/lib/utils";

export interface UserHoverLinkProps {
  userId?: number | string | null;
  name: string;
  className?: string;
}

export function UserHoverLink({ userId, name, className }: UserHoverLinkProps) {
  const [open, setOpen] = useState(false);
  const idStr = userId !== null && userId !== undefined ? String(userId).trim() : "";
  const hasId = idStr.length > 0;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["public-profile", idStr],
    queryFn: () => userService.getPublicProfile(idStr),
    enabled: hasId && open,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  if (!hasId) {
    return <span className={className}>{name}</span>;
  }

  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={250} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Link
          to="/users/$id"
          params={{ id: idStr }}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 rounded-xs",
            className,
          )}
        >
          {name}
        </Link>
      </HoverCardTrigger>
      <HoverCardContent
        align="start"
        onClick={(e) => e.stopPropagation()}
        className="w-72 rounded-xl p-3.5"
      >
        {isLoading ? (
          <div className="space-y-3" data-testid="user-hover-skeleton">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-10 w-10 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3 w-36" />
              </div>
            </div>
            <Skeleton className="h-8 w-full" />
          </div>
        ) : isError || !data ? (
          <div className="py-1 text-xs text-muted-foreground">
            Profile unavailable
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <UserAvatar
                avatarUrl={data.avatarUrl}
                name={data.displayName}
                className="h-10 w-10 text-xs font-bold"
              />
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-foreground">
                  {data.displayName}
                </div>
                {(data.universityName || data.college) && (
                  <div className="truncate text-[11px] text-muted-foreground">
                    {[data.universityName, data.college].filter(Boolean).join(" · ")}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted/40 p-2 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1">
                <Award className="h-3.5 w-3.5 text-primary" />
                <span>Level {data.level}</span>
              </div>
              <div className="flex items-center gap-1">
                <Flame className="h-3.5 w-3.5 text-amber-500" />
                <span>{data.dayStreak}d streak</span>
              </div>
              <div className="flex items-center gap-1">
                <Medal className="h-3.5 w-3.5 text-indigo-500" />
                <span>
                  Rank {data.leaderboardRank > 0 ? `#${data.leaderboardRank}` : "—"}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <Trophy className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {data.badgeCount} {data.badgeCount === 1 ? "badge" : "badges"}
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <Link
                to="/users/$id"
                params={{ id: idStr }}
                onClick={(e) => e.stopPropagation()}
                className="text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xs"
              >
                View profile →
              </Link>
            </div>
          </div>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
