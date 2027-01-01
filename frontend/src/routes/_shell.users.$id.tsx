import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Brain,
  Crown,
  Flame,
  GraduationCap,
  Landmark,
  Medal,
  Moon,
  Rocket,
  Star,
  Target,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";
import { userService } from "@/lib/api/services";
import type { PublicUserProfile } from "@/lib/api/types";
import { useApp } from "@/lib/app-state";
import { pageHead } from "@/lib/head";
import { getCategoryIcon, getTierStyle, inferBadgeLevel, inferBadgeTier } from "@/lib/badges";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/users/$id")({
  head: pageHead("Scholar Profile", "View scholar stats, rank, and earned badges."),
  component: PublicUserProfilePage,
});

const BADGE_ICON_MAP: Record<string, LucideIcon> = {
  streak_7: Flame,
  streak_30: Rocket,
  first_upload: BookOpen,
  first_step: Star,
  cards_100: Brain,
  perfect_quiz: Target,
  night_owl: Moon,
  speed_run: Zap,
  top_10: Trophy,
  grand_genie: Crown,
};

function getBadgeIcon(badgeId: string): LucideIcon {
  const key = badgeId.toLowerCase();
  if (BADGE_ICON_MAP[key]) return BADGE_ICON_MAP[key];
  if (key.includes("streak")) return Flame;
  if (key.includes("quiz")) return Target;
  if (key.includes("rank") || key.includes("top")) return Trophy;
  return Award;
}

function PublicUserProfilePage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const { user } = useApp();
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.id != null && String(user.id) === String(id)) {
      navigate({ to: "/profile", replace: true });
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    userService
      .getPublicProfile(id)
      .then((data) => {
        if (!cancelled) {
          setProfile(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Could not load this scholar's public profile.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, user?.id, navigate]);

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.history.back();
      return;
    }
    navigate({ to: "/leaderboard" });
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleBack}
          className="gap-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <Card className="h-48 animate-pulse bg-muted/40" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="h-28 animate-pulse bg-muted/40" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleBack}
          className="gap-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <Card className="py-12 text-center space-y-3">
          <Trophy className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <h2 className="text-lg font-semibold text-foreground">
            {error || "Scholar profile not found"}
          </h2>
          <p className="text-sm text-muted-foreground">
            This scholar may no longer be active on the leaderboard.
          </p>
          <div className="pt-2">
            <Button type="button" variant="outline" onClick={handleBack}>
              Back
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const hasUniversity = Boolean(profile.universityName && profile.universityName.trim());
  const hasCollege = Boolean(profile.college && profile.college.trim());
  const badges = profile.badges || [];

  const stats = [
    { icon: Star, v: profile.totalXp.toLocaleString(), l: "Total XP" },
    { icon: Award, v: String(profile.level), l: "Level" },
    {
      icon: Medal,
      v: profile.leaderboardRank > 0 ? `#${profile.leaderboardRank}` : "—",
      l: "Leaderboard Rank",
    },
    { icon: Flame, v: `${profile.dayStreak} d`, l: "Day Streak" },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleBack}
          className="gap-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
      </div>

      <Card className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8 bg-gradient-magic text-primary-foreground text-center sm:text-start">
        <div className="relative shrink-0">
          <UserAvatar
            avatarUrl={profile.avatarUrl}
            name={profile.displayName || "Scholar"}
            className="h-28 w-28 sm:h-36 sm:w-36 ring-4 ring-gold text-3xl sm:text-4xl"
          />
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-gradient-gold px-3 py-1 text-xs font-bold text-gold-foreground whitespace-nowrap">
            LV {profile.level}
          </span>
        </div>

        <div className="flex-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-semibold truncate">
            {profile.displayName}
          </h1>

          {(hasUniversity || hasCollege) && (
            <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-sm opacity-90">
              {hasUniversity && (
                <span className="inline-flex items-center gap-1.5">
                  <Landmark className="h-4 w-4 shrink-0" />
                  <span>{profile.universityName}</span>
                </span>
              )}
              {hasCollege && (
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap className="h-4 w-4 shrink-0" />
                  <span>{profile.college}</span>
                </span>
              )}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs font-semibold opacity-85">
            <span>
              <CountingNumber number={profile.dayStreak} fromNumber={0} className="tabular-nums" />
              -day streak
            </span>
            <span>·</span>
            <span>
              {profile.badgeCount} {profile.badgeCount === 1 ? "badge" : "badges"} earned
            </span>
            {profile.leaderboardRank > 0 && (
              <>
                <span>·</span>
                <span>Rank #{profile.leaderboardRank}</span>
              </>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {stats.map((s) => (
          <Card key={s.l} className="text-center">
            <s.icon className="mx-auto h-6 w-6 text-gold" />
            <div className="mt-2 font-display text-2xl sm:text-3xl font-semibold">
              {s.v}
            </div>
            <div className="text-xs sm:text-sm text-muted-foreground">{s.l}</div>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold">Badges</h2>
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            {profile.badgeCount} earned
          </span>
        </div>

        {badges.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-xl">
            <Award className="mx-auto h-8 w-8 text-muted-foreground/50 mb-2" />
            <p className="font-medium text-foreground">No badges yet</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-4">
            {badges.map((b) => {
              const Icon = getCategoryIcon(b.category || b.id);
              const tier = inferBadgeTier(b);
              const level = inferBadgeLevel(b);
              const tierStyle = getTierStyle(tier);
              return (
                <div
                  key={b.id}
                  title={b.description || b.name}
                  className="flex w-28 shrink-0 flex-col items-center gap-1.5 text-center"
                >
                  <div
                    className={cn(
                      "grid h-20 w-20 place-items-center rounded-2xl",
                      tierStyle.bgClass,
                      tierStyle.textClass,
                      tierStyle.ringClass
                    )}
                  >
                    <Icon className="h-9 w-9" />
                  </div>
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", tierStyle.pillClass)}>
                    Lv {level} · {tierStyle.label}
                  </span>
                  <span className="text-xs font-bold leading-tight">{b.name}</span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
