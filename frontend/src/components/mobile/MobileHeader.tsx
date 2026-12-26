import { Link } from "@tanstack/react-router";
import { Flame, Hourglass, Star } from "lucide-react";
import { Genie } from "@/components/Genie";
import { NotificationCenter } from "@/components/NotificationCenter";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";
import { useApp } from "@/lib/app-state";
import { cn } from "@/lib/utils";

/**
 * Compact native-only top app bar (~56px + top safe area).
 * Shows only: logo, streak, XP, and notifications.
 * Avatar, Settings, Theme toggle, and Logout are intentionally omitted
 * (Settings, Admin, and Logout live on Profile).
 */
export function MobileHeader() {
  const { points, streak, studiedToday, streakState } = useApp();
  const displayStreak = streakState === "LOST" || streakState === "NONE" ? 0 : streak;

  return (
    <header
      className="sticky top-0 z-30 w-full border-b border-border/80 bg-background/90 backdrop-blur-md"
      style={{
        paddingTop: "var(--safe-area-top)",
        paddingLeft: "max(0.75rem, var(--safe-area-left))",
        paddingRight: "max(0.75rem, var(--safe-area-right))",
      }}
    >
      <div className="flex h-[var(--mobile-header-height)] w-full items-center justify-between gap-2 min-w-0">
        {/* Brand Logo */}
        <Link
          to="/dashboard"
          className="flex min-h-[44px] min-w-0 shrink-0 items-center gap-2 rounded-xl pe-1 outline-none"
        >
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent shadow-xs">
            <Genie className="h-7 w-7" />
          </div>
          <span className="truncate font-display text-base font-bold leading-none text-gradient-magic">
            StudyGenie
          </span>
        </Link>

        {/* End Status Cluster: Streak, XP, Notifications */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            title={
              streakState === "HOURGLASS"
                ? "Study today to keep your streak"
                : studiedToday
                  ? "Today's study goal completed!"
                  : "Complete a study activity to start your streak"
            }
            aria-label={`Streak: ${displayStreak}`}
            className={cn(
              "flex h-9 items-center gap-1 rounded-xl px-2 text-xs font-bold shadow-soft",
              streakState === "HOURGLASS"
                ? "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40 dark:text-amber-300"
                : "bg-card text-foreground"
            )}
          >
            {streakState === "HOURGLASS" ? (
              <Hourglass className="h-3.5 w-3.5 shrink-0 text-amber-500 animate-pulse" />
            ) : (
              <Flame
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  streakState === "NORMAL" && streak > 0
                    ? "text-gold"
                    : "text-muted-foreground"
                )}
              />
            )}
            <CountingNumber number={displayStreak} fromNumber={0} className="tabular-nums" />
          </div>

          <div
            aria-label={`XP: ${points}`}
            className="flex h-9 items-center gap-1 rounded-xl bg-card px-2 text-xs font-bold text-foreground shadow-soft"
          >
            <Star className="h-3.5 w-3.5 shrink-0 fill-gold text-gold" />
            <CountingNumber
              number={points}
              fromNumber={0}
              className="tabular-nums"
              thousandSeparator=","
            />
          </div>

          <NotificationCenter />
        </div>
      </div>
    </header>
  );
}
