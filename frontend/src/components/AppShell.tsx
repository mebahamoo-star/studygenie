import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useGenie } from "@/lib/genie-context";
import {
  AlertTriangle,
  BookOpen,
  Brain,
  Flame,
  Home,
  Hourglass,
  Lock,
  LogOut,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trophy,
  User,
} from "lucide-react";
import type { ReactNode } from "react";
import { Genie } from "./Genie";
import { NotificationCenter } from "./NotificationCenter";
import { UserAvatar } from "./UserAvatar";
import { useApp, useOptionalApp } from "@/lib/app-state";
import appI18n from "@/lib/i18n";
import { useTranslation } from "react-i18next";
import { fetchAndSyncExams, loadExamsForUser, isCourseEnrolled, type Exam } from "@/lib/exam";
import { hasUserEnrolledCourses, getUserCourses } from "@/lib/courses-util";
import { cn } from "@/lib/utils";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";
import { MobileBottomNav } from "./MobileBottomNav";
import { LateGenieManager } from "./LateGenieManager";
import { MobileHeader } from "./mobile/MobileHeader";
import { MobileTabBar } from "./mobile/MobileTabBar";
import { useIsNative } from "@/hooks/useIsNative";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";

const nav = [
  { to: "/dashboard", key: "nav.home", icon: Home, match: ["/dashboard"] },
  { to: "/courses", key: "nav.courses", icon: BookOpen, match: ["/courses"] },
  { to: "/plan", key: "nav.study", icon: Brain, match: ["/plan", "/pomodoro", "/flashcards", "/quiz"] },
  { to: "/leaderboard", key: "nav.leaderboard", icon: Trophy, match: ["/leaderboard"] },
  { to: "/profile", key: "nav.profile", icon: User, match: ["/profile"] },
] as const;

const studySub = [
  { to: "/plan", key: "nav.studyPlan" },
  { to: "/pomodoro", key: "nav.pomodoro" },
  { to: "/flashcards", key: "nav.flashcards" },
  { to: "/quiz", key: "nav.quiz" },
] as const;

export function ThemeToggle({ className }: { className?: string }) {
  let appState: ReturnType<typeof useApp> | null = null;
  try {
    appState = useApp();
  } catch {
    // Graceful fallback if rendered during initial route mounting or error boundary
  }
  const [localDark, setLocalDark] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sg-theme") === "dark";
    }
    return false;
  });

  const dark = appState ? appState.dark : localDark;
  const isAuto = appState?.themeMode === "auto";
  const toggleDark = () => {
    if (appState) {
      // Cycle: light -> dark -> auto -> light
      const cur = appState.themeMode;
      const next = cur === "light" ? "dark" : cur === "dark" ? "auto" : "light";
      appState.setThemeMode(next);
    } else {
      const next = !localDark;
      setLocalDark(next);
      if (typeof window !== "undefined") {
        localStorage.setItem("sg-theme", next ? "dark" : "light");
        document.documentElement.classList.toggle("dark", next);
      }
    }
  };

  return (
    <button
      onClick={toggleDark}
      aria-label="Toggle Theme Mode"
      title={
        isAuto
          ? `Auto (${dark ? "Night" : "Day"}) — click to switch to Light`
          : dark
            ? "Night Mode — click for Auto"
            : "Light Mode — click for Night"
      }
      className={cn(
        "relative grid h-9 w-9 sm:h-10 sm:w-10 place-items-center rounded-xl bg-card text-foreground shadow-soft transition hover:scale-105",
        className
      )}
    >
      {dark ? <Sun className="h-4 w-4 sm:h-5 sm:w-5 text-gold" /> : <Moon className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />}
      {isAuto && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-primary px-1 text-[9px] font-bold leading-tight text-primary-foreground shadow-xs">
          A
        </span>
      )}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const isNative = useIsNative();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { points, streak, studiedToday, streakState, expiresAt, lang, user, isBackendOnline, logout } = useApp();
  const [countdownLabel, setCountdownLabel] = useState<string>("");

  useEffect(() => {
    if (streakState !== "HOURGLASS" || !expiresAt) {
      setCountdownLabel("");
      return;
    }
    const updateCountdown = () => {
      const diffMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
      const totalMins = Math.floor(diffMs / 60_000);
      const hrs = String(Math.floor(totalMins / 60)).padStart(2, "0");
      const mins = String(totalMins % 60).padStart(2, "0");
      setCountdownLabel(`${hrs}:${mins}`);
    };
    updateCountdown();
    const id = setInterval(updateCountdown, 15_000);
    return () => clearInterval(id);
  }, [streakState, expiresAt]);
  const { t } = useTranslation("translation", { i18n: appI18n });
  const inStudy = studySub.some((s) => path.startsWith(s.to));
  const [exams, setExams] = useState<Exam[]>([]);
  const [devLateGeniePreviewOpen, setDevLateGeniePreviewOpen] = useState(false);
  const { triggerPageWelcome } = useGenie();

  // Auto-greet only on the dashboard on web; never auto-open in the native app
  useEffect(() => {
    if (isNative) return;
    if (path === "/dashboard" || path === "/dashboard/") {
      triggerPageWelcome(path, user?.fullName);
    }
  }, [isNative, path, triggerPageWelcome, user?.fullName]);

  useEffect(() => {
    const isDashboard = path === "/dashboard" || path === "/dashboard/";
    const updateExams = async () => {
      if (isDashboard) {
        // Dashboard loads exams via GET /api/v1/dashboard/summary and fires sg-exams-updated
        setExams(loadExamsForUser());
        return;
      }
      try {
        const userExams = await fetchAndSyncExams();
        setExams(userExams);
      } catch {
        setExams(loadExamsForUser());
      }
    };
    updateExams();

    const handleUpdate = () => {
      setExams(loadExamsForUser());
    };
    window.addEventListener("sg-exams-updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("sg-exams-updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, [path]);

  // Only show a static alert line in the top bar when an exam is within 3 days
  const urgentExams = exams
    .map((ex) => ({
      exam: ex,
      days: Math.ceil(
        (new Date(ex.date + "T00:00:00").getTime() - new Date().setHours(0, 0, 0, 0)) /
          (1000 * 60 * 60 * 24)
      ),
    }))
    .filter((item) => item.days >= 0 && item.days <= 3)
    .sort((a, b) => a.days - b.days);

  const nearestUrgentExam = urgentExams[0] ?? null;

  const initials = (user?.fullName || "Scholar")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "S";

  const handleLogout = async () => {
    await logout();
    navigate({ to: "/login" });
  };

  return (
    <SidebarProvider defaultOpen={true}>
      <Sidebar collapsible="icon" side={lang === "ar" ? "right" : "left"}>
        <SidebarHeader className="border-b border-sidebar-border px-3 py-3">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild className="hover:bg-transparent data-[state=open]:hover:bg-transparent">
                <Link to="/dashboard" preload="intent" className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent shadow-sm">
                    <Genie className="h-8 w-8" />
                  </div>
                  <div className="flex flex-col truncate group-data-[collapsible=icon]:hidden">
                    <span className="font-display text-base font-bold text-gradient-magic leading-none">
                      StudyGenie
                    </span>
                    <span className="text-[10px] text-muted-foreground font-medium mt-1">
                      {t("nav.aiPartner")}
                    </span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent className="px-2 py-3">
          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70 group-data-[collapsible=icon]:hidden">
              {t("nav.navigation")}
            </SidebarGroupLabel>
            <SidebarMenu className="gap-1.5">
              {nav.map((n) => {
                const active = n.match.some((m) => path.startsWith(m));
                return (
                  <SidebarMenuItem key={n.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={t(n.key)}
                      className={cn(
                        "rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors",
                        active
                          ? "bg-primary bg-gradient-magic text-white shadow-glow hover:bg-primary hover:text-white hover:brightness-105 data-[active=true]:bg-primary data-[active=true]:bg-gradient-magic data-[active=true]:text-white data-[active=true]:hover:bg-primary data-[active=true]:hover:text-white"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )}
                    >
                      <Link to={n.to} preload="intent">
                        <n.icon className="h-5 w-5 shrink-0" />
                        <span>{t(n.key)}</span>
                      </Link>
                    </SidebarMenuButton>
                    {n.to === "/plan" && inStudy && (
                      <SidebarMenuSub className="my-1.5 ms-5 border-s-2 border-sidebar-border ps-2.5">
                        {studySub.map((s) => {
                          const isLocked =
                            !hasUserEnrolledCourses() && (s.to === "/flashcards" || s.to === "/quiz");
                          const subActive = path === s.to;
                          return (
                            <SidebarMenuSubItem key={s.to}>
                              <SidebarMenuSubButton asChild isActive={subActive}>
                                <Link
                                  to={s.to}
                                  preload="intent"
                                  className={cn(
                                    "flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors",
                                    subActive
                                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-bold data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"
                                      : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
                                    isLocked && "opacity-70"
                                  )}
                                >
                                  <span>{t(s.key)}</span>
                                  {isLocked && <Lock className="h-3 w-3 text-muted-foreground/80 shrink-0" />}
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    )}
                  </SidebarMenuItem>
                );
              })}
              {(user?.role === "ADMIN" || user?.role === "MODERATOR") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={path.startsWith("/admin")}
                    tooltip={t("nav.adminPanel")}
                    className={cn(
                      "rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors",
                      path.startsWith("/admin")
                        ? "bg-primary bg-gradient-magic text-white shadow-glow hover:bg-primary hover:text-white hover:brightness-105"
                        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    )}
                  >
                    <Link
                      to={user.role === "MODERATOR" ? "/admin/reports" : "/admin/overview"}
                      preload="intent"
                      data-testid="sidebar-admin-link"
                    >
                      <ShieldCheck className="h-5 w-5 shrink-0" />
                      <span>{t("nav.admin")}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border p-2">
          <SidebarMenu className="gap-1">
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={path.startsWith("/settings")}
                tooltip={t("nav.settings")}
                className={cn(
                  "rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors",
                  path.startsWith("/settings")
                    ? "bg-primary bg-gradient-magic text-white shadow-glow hover:bg-primary hover:text-white hover:brightness-105 data-[active=true]:bg-primary data-[active=true]:bg-gradient-magic data-[active=true]:text-white data-[active=true]:hover:bg-primary data-[active=true]:hover:text-white"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Link to="/settings">
                  <Settings className="h-5 w-5 shrink-0" />
                  <span>{t("nav.settings")}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={handleLogout}
                tooltip={t("nav.logout")}
                className="rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut className="h-5 w-5 shrink-0" />
                <span>{t("nav.logout")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>

      <SidebarInset className="min-w-0 max-w-full overflow-x-clip">
        {isNative ? (
          <MobileHeader />
        ) : (
        <header className="sticky top-0 z-30 flex h-16 w-full max-w-full items-center justify-between gap-2 sm:gap-3 border-b bg-background/85 px-3 sm:px-4 md:px-6 backdrop-blur min-w-0 overflow-x-clip">
          {/* Start Header Area: Mobile Brand Logo / Static Urgent Exam Alert (<= 3 days) */}
          <div className="flex min-w-0 flex-1 items-center gap-3 me-4">
            <SidebarTrigger className="-ms-1 hidden md:flex" />
            <Link to="/dashboard" className="flex md:hidden items-center gap-2 shrink-0">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent shadow-xs">
                <Genie className="h-7 w-7" />
              </div>
              <span className="font-display text-base font-bold text-gradient-magic leading-none">
                StudyGenie
              </span>
            </Link>

            {nearestUrgentExam && (
              <>
                <Separator orientation="vertical" className="me-1 h-5 hidden md:block" />
                <Link
                  to="/dashboard"
                  className="hidden md:inline-flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-600 dark:text-red-400 transition hover:bg-red-500/15"
                  title={`${nearestUrgentExam.exam.course} (${nearestUrgentExam.exam.type}) · ${nearestUrgentExam.exam.date}`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    <bdi>{nearestUrgentExam.exam.course}</bdi> ({nearestUrgentExam.exam.type}) —{" "}
                    {nearestUrgentExam.days === 0
                      ? t("topbar.todayUrgent")
                      : nearestUrgentExam.days === 1
                        ? t("topbar.tomorrowUrgent")
                        : t("topbar.daysLeft", { count: nearestUrgentExam.days })}
                    {urgentExams.length > 1 ? ` (+${urgentExams.length - 1})` : ""}
                  </span>
                </Link>
              </>
            )}
          </div>

          {/* End Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {import.meta.env.DEV && (
              <button
                type="button"
                data-testid="dev-preview-late-genie"
                onClick={() => setDevLateGeniePreviewOpen(true)}
                title="DEV-only preview of the Late Genie alert"
                className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-900 shadow-2xs transition hover:bg-amber-100 cursor-pointer"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>Preview Genie</span>
              </button>
            )}
            {isBackendOnline !== null && (
              <span
                className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  isBackendOnline ? "bg-emerald-500/15 text-emerald-600" : "bg-amber-500/15 text-amber-600"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isBackendOnline ? "bg-emerald-500" : "bg-amber-500"}`} />
                {isBackendOnline ? t("topbar.apiOnline") : t("topbar.offlineDemo")}
              </span>
            )}
            <NotificationCenter />
            <div
              title={
                streakState === "HOURGLASS"
                  ? "Study today to keep your streak"
                  : studiedToday
                    ? "Today's study goal completed!"
                    : "Complete a study activity to start your streak"
              }
              className={`hidden sm:flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs sm:text-sm font-bold shadow-soft ${
                streakState === "HOURGLASS"
                  ? "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40 dark:text-amber-300"
                  : "bg-card"
              }`}
            >
              {streakState === "HOURGLASS" ? (
                <Hourglass className="h-4 w-4 text-amber-500 animate-pulse" />
              ) : (
                <Flame
                  className={`h-4 w-4 ${
                    streakState === "NORMAL" && streak > 0
                      ? "text-gold"
                      : "text-muted-foreground"
                  }`}
                />
              )}{" "}
              <CountingNumber
                number={streakState === "LOST" || streakState === "NONE" ? 0 : streak}
                fromNumber={0}
                className="tabular-nums"
              />
              <span className="hidden md:inline font-normal text-muted-foreground">
                {t("topbar.dayStreak", {
                  count: streakState === "LOST" || streakState === "NONE" ? 0 : streak,
                })}
              </span>
              {streakState === "HOURGLASS" && (
                <span className="hidden lg:inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  {countdownLabel ? `${countdownLabel} · ` : ""}Study now to keep your streak
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-card px-2 sm:px-2.5 py-1.5 text-xs sm:text-sm font-bold shadow-soft">
              <Star className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-gold text-gold" /> <CountingNumber number={points} fromNumber={0} className="tabular-nums" thousandSeparator="," />
            </div>
            {/* Dark mode toggle on desktop header only; on mobile it is managed inside Settings */}
            <ThemeToggle className="hidden md:grid" />
            {/* Settings button on mobile upper panel only (desktop uses main sidebar) */}
            <Link
              to="/settings"
              aria-label={t("nav.settings")}
              title={t("nav.settings")}
              className="grid md:hidden h-9 w-9 sm:h-10 sm:w-10 place-items-center rounded-xl bg-card text-muted-foreground shadow-soft transition hover:scale-105 hover:text-primary"
            >
              <Settings className="h-4 w-4 sm:h-5 sm:w-5" />
            </Link>
            <Link
              to="/profile"
              aria-label={t("nav.profile")}
              title={t("nav.profile")}
              className="rounded-xl shadow-soft transition hover:scale-105"
            >
              <UserAvatar
                avatarUrl={user?.avatarUrl}
                name={user?.fullName || "Scholar"}
                alt={user?.fullName || t("nav.profile")}
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl text-xs sm:text-sm"
              />
            </Link>
            {/* Log out button on mobile upper panel only (desktop uses main sidebar) */}
            <button
              onClick={handleLogout}
              aria-label={t("nav.signOut")}
              title={t("nav.signOut")}
              className="grid md:hidden h-9 w-9 sm:h-10 sm:w-10 place-items-center rounded-xl bg-card text-muted-foreground shadow-soft transition hover:scale-105 hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
          </div>
        </header>
        )}

        <main
          className={cn(
            "w-full max-w-full min-w-0 flex-1 overflow-x-clip",
            isNative
              ? "p-3 pb-[calc(var(--mobile-tabbar-total)+16px)] pl-[max(0.75rem,var(--safe-area-left))] pr-[max(0.75rem,var(--safe-area-right))]"
              : "p-3 pb-28 sm:p-6 sm:pb-8 lg:p-8"
          )}
        >
          {children}
        </main>
        {isNative ? <MobileTabBar /> : <MobileBottomNav />}
        <LateGenieManager
          path={path}
          userId={user?.id}
          fallbackExams={exams}
          onNavigateToPlan={() => navigate({ to: "/plan" })}
          devPreviewOpen={devLateGeniePreviewOpen}
          onDevPreviewOpenChange={setDevLateGeniePreviewOpen}
        />
      </SidebarInset>
    </SidebarProvider>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0 max-w-full rounded-2xl border bg-card p-4 sm:p-6 text-card-foreground shadow-soft", className)}>
      {children}
    </div>
  );
}

export function PageTitle({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { explainPage } = useGenie();
  const lang = useOptionalApp()?.lang ?? "en";
  const isAr = lang === "ar";

  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl sm:text-3xl font-semibold">{title}</h1>
          <button
            type="button"
            onClick={() => explainPage(path)}
            className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary transition-all hover:bg-primary/20 hover:scale-105 active:scale-95 shadow-2xs cursor-pointer"
            title={
              isAr
                ? "اضغط لطلب شرح تفاعلي من الجني لهذه الصفحة"
                : "Click for an interactive Genie guide of this page"
            }
          >
            <Sparkles className="h-3 w-3 text-gold" />
            <span>{isAr ? "دليل الجني 🧞‍♂️" : "Genie Guide 🧞‍♂️"}</span>
          </button>
        </div>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
