import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Flame,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  Star,
  Target,
  Trophy,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { UserAvatar } from "@/components/UserAvatar";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";
import { useApp } from "@/lib/app-state";
import { getUserAcademicProfile, getQuizScores, type SavedQuizScore } from "@/lib/courses-util";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useIsNative } from "@/hooks/useIsNative";
import appI18n from "@/lib/i18n";
import { useTranslation } from "react-i18next";
import { pageHead } from "@/lib/head";
import { gamificationService } from "@/lib/api/services";
import type { GamificationProfile } from "@/lib/api/types";
import {
  buildFallbackBadgeProgress,
  getCategoryIcon,
  getTierStyle,
} from "@/lib/badges";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/profile")({
  head: pageHead("Profile", "Your level, stats and badge collection."),
  component: Profile,
});

function Profile() {
  const { user, points, streak, lang, logout } = useApp();
  const isNative = useIsNative();
  const navigate = useNavigate();
  const { t } = useTranslation("translation", { i18n: appI18n });
  const isAr = lang === "ar";
  const isAdminOrMod = user?.role === "ADMIN" || user?.role === "MODERATOR";
  const [profileData, setProfileData] = useState<GamificationProfile | null>(null);
  const [uniName, setUniName] = useState<string>("");
  const [majorName, setMajorName] = useState<string>("");
  const [savedQuizzes, setSavedQuizzes] = useState<SavedQuizScore[]>([]);

  useEffect(() => {
    try {
      const profile = getUserAcademicProfile();
      if (profile.uni?.name) setUniName(profile.uni.name);
      if (profile.major?.name) setMajorName(profile.major.name);
    } catch {}

    const refreshScores = () => {
      try {
        setSavedQuizzes(getQuizScores());
      } catch {}
    };
    refreshScores();

    window.addEventListener("storage", refreshScores);
    window.addEventListener("sg-quiz-saved", refreshScores);

    gamificationService
      .getProfile()
      .then((data) => {
        if (data) setProfileData(data);
      })
      .catch(() => {});

    return () => {
      window.removeEventListener("storage", refreshScores);
      window.removeEventListener("sg-quiz-saved", refreshScores);
    };
  }, []);

  const currentLevel = profileData?.currentLevel || 1;
  const currentXp = profileData?.currentXp ?? points ?? 0;
  const currentStreak = profileData?.currentStreakDays ?? streak ?? 0;
  const longestStreak = profileData?.longestStreakDays || currentStreak;

  const badgeCategories =
    profileData?.badgeProgress && profileData.badgeProgress.length > 0
      ? profileData.badgeProgress
      : buildFallbackBadgeProgress(currentXp, longestStreak);

  const totalBadgeLevels = badgeCategories.reduce((sum, cat) => sum + cat.levels.length, 0);
  const unlockedLevelsCount = badgeCategories.reduce(
    (sum, cat) => sum + cat.levels.filter((l) => l.unlocked).length,
    0
  );

  const stats = [
    { icon: Star, v: currentXp.toLocaleString(), l: "XP Points" },
    { icon: Award, v: String(currentLevel), l: "Level" },
    { icon: Flame, v: `${longestStreak} d`, l: "Longest streak" },
    { icon: Trophy, v: `${unlockedLevelsCount} / ${totalBadgeLevels}`, l: "Badges" },
  ];

  return (
    <div className={cn("mx-auto max-w-4xl pb-6 sm:pb-14", isNative ? "space-y-4" : "space-y-6")}>
      <Card
        className={cn(
          "bg-gradient-magic text-primary-foreground",
          isNative
            ? "flex flex-col items-center gap-3 p-5 text-center"
            : "flex items-center gap-8"
        )}
      >
        <div className="relative shrink-0">
          {user?.avatarUrl ? (
            <UserAvatar
              avatarUrl={user.avatarUrl}
              name={user?.fullName || profileData?.displayName || "Scholar"}
              className={cn(
                "ring-4 ring-gold",
                isNative ? "h-24 w-24 text-2xl" : "h-36 w-36 text-4xl"
              )}
            />
          ) : (
            <div
              className={cn(
                "grid place-items-center rounded-full bg-card/20 ring-4 ring-gold",
                isNative ? "h-24 w-24" : "h-36 w-36"
              )}
            >
              <Genie
                pose={currentXp > 100 ? "high" : "mid"}
                className={isNative ? "h-20 w-20" : "h-32 w-32"}
              />
            </div>
          )}
          <span
            className={cn(
              "absolute left-1/2 -translate-x-1/2 rounded-full bg-gradient-gold font-bold text-gold-foreground whitespace-nowrap",
              isNative ? "-bottom-1.5 px-2.5 py-0.5 text-[11px]" : "-bottom-2 px-3 py-1 text-xs"
            )}
          >
            LV {currentLevel}
          </span>
        </div>
        <div className={cn("min-w-0", isNative ? "w-full" : "flex-1")}>
          <h1
            className={cn(
              "font-semibold",
              isNative ? "mt-1 break-words text-2xl leading-tight" : "text-3xl"
            )}
          >
            {user?.fullName || profileData?.displayName || "Scholar"}
          </h1>
          {isNative ? (
            <div className="mt-1 w-full min-w-0 space-y-0.5 opacity-85">
              {user?.email && (
                <p className="w-full truncate text-sm" dir="ltr">
                  {user.email}
                </p>
              )}
              <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-xs">
                {majorName && <span className="truncate max-w-full">{majorName} ·</span>}
                {uniName && <span className="truncate max-w-full">{uniName} ·</span>}
                <span>
                  <CountingNumber number={currentStreak} fromNumber={0} className="tabular-nums" />-day streak
                </span>
              </p>
            </div>
          ) : (
            <p className="opacity-80">
              {user?.email ? `${user.email} · ` : ""}
              {majorName ? `${majorName} · ` : ""}
              {uniName ? `${uniName} · ` : ""}
              <><CountingNumber number={currentStreak} fromNumber={0} className="tabular-nums" />-day streak</>
            </p>
          )}
          <div
            className={cn(
              "h-3 overflow-hidden rounded-full bg-card/25",
              isNative ? "mx-auto mt-3 w-full" : "mt-4 max-w-md"
            )}
          >
            <div
              className="h-full rounded-full bg-gradient-gold transition-all"
              style={{ width: `${Math.min(100, (currentXp % 1000) / 10)}%` }}
            />
          </div>
          <p className="mt-1 text-xs font-bold opacity-80">
            {currentXp % 1000} / 1000 XP to Level {currentLevel + 1}
          </p>
        </div>
      </Card>

      {isNative && (
        <div
          dir={isAr ? "rtl" : "ltr"}
          className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-soft divide-y divide-border/70"
        >
          <Link
            to="/settings"
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/50 active:bg-muted"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                <Settings className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-foreground">
                  {t("nav.settings")}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {isAr ? "الحساب، المظهر، اللغة وتفضيلات الدراسة" : "Account, theme, language & study preferences"}
                </span>
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground rtl:rotate-180" />
          </Link>

          {isAdminOrMod && (
            <Link
              to={user?.role === "MODERATOR" ? "/admin/reports" : "/admin/overview"}
              data-testid="profile-admin-link"
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/50 active:bg-muted"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {t("nav.adminPanel")}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {isAr ? "إدارة المحتوى والبلاغات والمستخدمين" : "Manage content, reports & users"}
                  </span>
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground rtl:rotate-180" />
            </Link>
          )}

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                type="button"
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-destructive/5 active:bg-destructive/10"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive">
                    <LogOut className="h-4 w-4" />
                  </span>
                  <span className="truncate text-sm font-semibold text-destructive">
                    {t("nav.logout")}
                  </span>
                </span>
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent dir={isAr ? "rtl" : "ltr"} className="max-w-[calc(100vw-2rem)] rounded-2xl">
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {isAr ? "هل تريد تسجيل الخروج؟" : "Log out of StudyGenie?"}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {isAr
                    ? "سيتم حفظ تقدمك ونقاطك، ويمكنك تسجيل الدخول مجدداً في أي وقت."
                    : "Your progress and XP are safely saved. You can sign back in anytime."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="min-h-[44px] rounded-xl">
                  {t("common.cancel")}
                </AlertDialogCancel>
                <AlertDialogAction
                  className="min-h-[44px] rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={async () => {
                    await logout();
                    navigate({ to: "/login" });
                  }}
                >
                  {t("nav.logout")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      <div className={cn("grid", isNative ? "grid-cols-2 gap-3" : "grid-cols-4 gap-4")}>
        {stats.map((s) => (
          <Card key={s.l} className="text-center">
            <s.icon className="mx-auto h-6 w-6 text-gold" />
            <div className="mt-2 font-display text-3xl font-semibold">{s.v}</div>
            <div className="text-sm text-muted-foreground">{s.l}</div>
          </Card>
        ))}
      </div>
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold">Badges &amp; Levels</h2>
            <p className="text-xs text-muted-foreground">
              Unlock progressive badge tiers as you build your study habits.
            </p>
          </div>
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            {unlockedLevelsCount} / {totalBadgeLevels} unlocked
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="badge-categories-grid">
          {badgeCategories.map((cat) => {
            const Icon = getCategoryIcon(cat.category);
            const tierStyle = getTierStyle(cat.currentTier);
            const isMaxed = cat.nextTarget == null;
            const target = cat.nextTarget ?? cat.levels[cat.levels.length - 1]?.threshold ?? 1;
            const pct = isMaxed ? 100 : Math.min(100, Math.round((cat.currentValue / Math.max(1, target)) * 100));
            const nextTierStyle = cat.nextTier ? getTierStyle(cat.nextTier) : null;

            return (
              <div
                key={cat.category}
                data-testid={`badge-category-${cat.category}`}
                className={cn(
                  "flex flex-col gap-3 rounded-2xl border p-4 transition",
                  cat.currentLevel > 0 ? tierStyle.borderClass : "border-border/60 bg-muted/20"
                )}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={cn(
                      "relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl",
                      cat.currentLevel > 0
                        ? [tierStyle.bgClass, tierStyle.textClass, tierStyle.ringClass]
                        : "bg-muted text-muted-foreground opacity-60"
                    )}
                  >
                    <Icon className="h-7 w-7" />
                    {cat.currentLevel === 0 && (
                      <Lock className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-card p-0.5 text-muted-foreground" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-foreground truncate">{cat.title}</h3>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0", tierStyle.pillClass)}>
                        {cat.currentLevel > 0 ? `Lv ${cat.currentLevel} · ${tierStyle.label}` : "Locked"}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                      {isMaxed ? (
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Max Level Reached! ({cat.currentValue.toLocaleString()} {cat.unit})
                        </span>
                      ) : (
                        <>
                          <span>
                            Next:{" "}
                            <strong className="text-foreground">
                              {nextTierStyle?.label} ({target.toLocaleString()} {cat.unit})
                            </strong>
                          </span>
                          <span className="font-bold tabular-nums text-foreground">
                            {cat.currentValue.toLocaleString()}/{target.toLocaleString()}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          cat.currentLevel > 0 ? tierStyle.bgClass : "bg-primary"
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {cat.levels.map((lvl) => {
                    const lvlStyle = getTierStyle(lvl.tier);
                    return (
                      <span
                        key={lvl.badgeId}
                        title={`${lvl.name} — ${lvl.description}`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition",
                          lvl.unlocked
                            ? lvlStyle.pillClass
                            : "border border-border/50 bg-muted/40 text-muted-foreground/60"
                        )}
                      >
                        {lvl.tier.charAt(0) + lvl.tier.slice(1).toLowerCase()} ({lvl.threshold.toLocaleString()})
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-semibold">Saved Quiz Scores & History</h2>
            <p className="text-sm text-muted-foreground">
              All quiz completions and earned XP are permanently stored for your account.
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/quiz">Practice Quiz</Link>
          </Button>
        </div>

        {savedQuizzes.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground border border-dashed rounded-xl">
            <Target className="mx-auto h-8 w-8 text-muted-foreground/50 mb-2" />
            <p className="font-medium text-foreground">No quiz scores recorded yet</p>
            <p className="mt-1">Complete a quiz from any course to build your record and earn XP!</p>
          </div>
        ) : (
          <div className="space-y-2">
            {savedQuizzes.slice(0, 5).map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between rounded-xl border border-border/40 bg-muted/20 px-4 py-3 transition hover:bg-muted/40"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "grid h-10 w-10 place-items-center rounded-lg font-bold text-xs",
                      q.percentage >= 80
                        ? "bg-emerald-500/10 text-emerald-500 ring-1 ring-emerald-500/20"
                        : q.percentage >= 60
                          ? "bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/20"
                          : "bg-rose-500/10 text-rose-500 ring-1 ring-rose-500/20"
                    )}
                  >
                    {q.percentage}%
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      {q.courseName || "General Quiz"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(q.date).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-sm font-bold text-foreground">
                    {q.score} / {q.total} correct
                  </div>
                  <div className="text-xs font-semibold text-gold">
                    +{q.xpAwarded} XP
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
