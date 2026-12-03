import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useGenie } from "@/lib/genie-context";
import {
  BookOpen,
  Brain,
  Flame,
  Home,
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
import { UserAvatar } from "./UserAvatar";
import { useApp, useOptionalApp } from "@/lib/app-state";
import appI18n from "@/lib/i18n";
import { useTranslation } from "react-i18next";
import { fetchAndSyncExams, loadExamsForUser, isCourseEnrolled, type Exam } from "@/lib/exam";
import { hasUserEnrolledCourses, getUserCourses } from "@/lib/courses-util";
import { cn } from "@/lib/utils";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";
import { PostExamManager } from "@/features/post-exam/components/PostExamManager";
import { MobileBottomNav } from "./MobileBottomNav";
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
  const toggleDark = () => {
    if (appState) {
      appState.toggleDark();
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
      aria-label="Toggle Focus Mode"
      className={cn(
        "grid h-9 w-9 sm:h-10 sm:w-10 place-items-center rounded-xl bg-card text-foreground shadow-soft transition hover:scale-105",
        className
      )}
    >
      {dark ? <Sun className="h-4 w-4 sm:h-5 sm:w-5 text-gold" /> : <Moon className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { points, streak, lang, user, isBackendOnline, logout } = useApp();
  const { t } = useTranslation("translation", { i18n: appI18n });
  const inStudy = studySub.some((s) => path.startsWith(s.to));
  const [exams, setExams] = useState<Exam[]>([]);
  const { triggerPageWelcome } = useGenie();

  // Auto-greet only on the dashboard; on other pages Genie talks only when the user clicks it
  useEffect(() => {
    if (path === "/dashboard" || path === "/dashboard/") {
      triggerPageWelcome(path, user?.fullName);
    }
  }, [path, triggerPageWelcome, user?.fullName]);

  useEffect(() => {
    const updateExams = async () => {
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

  // Determine overall exam ticker urgency:
  // - green: no exams within 30 days (all > 30 days or no exams)
  // - orange: any exam within 15 to 30 days
  // - red: any exam less than 15 days away
  const upcomingExamDays = exams
    .map((ex) =>
      Math.ceil(
        (new Date(ex.date + "T00:00:00").getTime() - new Date().setHours(0, 0, 0, 0)) /
          (1000 * 60 * 60 * 24)
      )
    )
    .filter((d) => d >= 0);

  const minDays = upcomingExamDays.length > 0 ? Math.min(...upcomingExamDays) : null;

  const tickerStatus: "green" | "orange" | "red" =
    minDays === null || minDays > 30
      ? "green"
      : minDays >= 15
        ? "orange"
        : "red";

  const tickerBadgeStyle =
    tickerStatus === "red"
      ? "border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400"
      : tickerStatus === "orange"
        ? "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400"
        : "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";

  const tickerPointConfig =
    tickerStatus === "red"
      ? {
          pingClass: "animate-ping-fast bg-red-400 opacity-75",
          dotClass: "animate-flash-fast bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]",
          showPing: true,
        }
      : tickerStatus === "orange"
        ? {
            pingClass: "animate-ping-slow bg-amber-400 opacity-60",
            dotClass: "animate-flash-slow bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.6)]",
            showPing: true,
          }
        : {
            pingClass: "",
            dotClass: "bg-emerald-500 shadow-sm",
            showPing: false,
          };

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

      <SidebarInset className="min-w-0 max-w-full overflow-x-hidden">
        <header className="sticky top-0 z-20 flex h-16 w-full max-w-full items-center justify-between gap-2 sm:gap-3 border-b bg-background/80 px-3 sm:px-4 md:px-6 backdrop-blur min-w-0 overflow-x-hidden">
          {/* Start Header Area: Mobile Brand Logo / Desktop Live Exam News Ticker */}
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
            <Separator orientation="vertical" className="me-1 h-5 hidden md:block" />

            {/* Desktop-only Exam News Bar (hidden on mobile) */}
            <div className={cn("hidden md:flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold shadow-sm transition-colors", tickerBadgeStyle)}>
              <span className="relative flex h-2 w-2 items-center justify-center">
                {tickerPointConfig.showPing && (
                  <span className={cn("absolute inline-flex h-full w-full rounded-full", tickerPointConfig.pingClass)}></span>
                )}
                <span className={cn("relative inline-flex h-2 w-2 rounded-full", tickerPointConfig.dotClass)}></span>
              </span>
              <span className="tracking-wider uppercase text-[10px]">
                {tickerStatus === "red"
                  ? t("topbar.tickerDanger")
                  : tickerStatus === "orange"
                    ? t("topbar.tickerModerate")
                    : t("topbar.tickerSafe")}
              </span>
            </div>

            {exams.length > 0 ? (
              <div className="hidden md:flex relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)]">
                <div className="animate-ticker flex items-center gap-6 py-1 whitespace-nowrap">
                  {(exams.length === 1
                    ? [...exams, ...exams, ...exams, ...exams]
                    : exams.length === 2
                      ? [...exams, ...exams, ...exams]
                      : [...exams, ...exams]
                  ).map((ex, idx) => {
                    const days = Math.ceil(
                      (new Date(ex.date + "T00:00:00").getTime() - new Date().setHours(0, 0, 0, 0)) /
                        (1000 * 60 * 60 * 24)
                    );
                    return (
                      <Link
                        key={`${ex.id || ex.course}-${idx}`}
                        to="/dashboard"
                        className="group inline-flex items-center gap-2 text-xs font-medium text-foreground/90 transition hover:text-primary cursor-pointer"
                        title={`${ex.course} · ${ex.type} · ${ex.date}`}
                      >
                        <span className="font-bold text-foreground group-hover:text-primary transition">
                          <bdi>{ex.course}</bdi>
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          <bdi>{ex.type}</bdi>
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold border",
                            days < 15
                              ? "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30 animate-pulse-soft"
                              : days <= 30
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          )}
                        >
                          {days === 0
                            ? t("topbar.todayUrgent")
                            : days === 1
                              ? t("topbar.tomorrowUrgent")
                              : days < 0
                                ? t("topbar.passed")
                                : t("topbar.daysLeft", { count: days })}
                        </span>
                        <span className="ms-3 text-muted-foreground/30 font-bold">✦</span>
                      </Link>
                    );
                  })}
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary/80">
                    <Sparkles className="h-3 w-3 text-gold" /> {t("topbar.studyTip")}
                    <span className="ms-3 text-muted-foreground/30 font-bold">✦</span>
                  </span>
                </div>
              </div>
            ) : (
              <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground truncate">
                <span className="flex h-2 w-2 rounded-full bg-emerald-500 shadow-sm" />
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">{t("topbar.allClear")}</span>
                <span className="text-muted-foreground/50">•</span>
                <span className="truncate">
                  {t("topbar.noExamsSoon")}
                </span>
              </div>
            )}
          </div>

          {/* End Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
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
            <div className="hidden sm:flex items-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs sm:text-sm font-bold shadow-soft">
              <Flame className="h-4 w-4 text-gold" /> <CountingNumber number={streak} fromNumber={0} className="tabular-nums" />
              <span className="hidden md:inline font-normal text-muted-foreground">
                {t("topbar.dayStreak", { count: streak })}
              </span>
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

        <main className="w-full max-w-full min-w-0 flex-1 p-3 pb-28 sm:p-6 sm:pb-8 lg:p-8 overflow-x-hidden">{children}</main>
        <MobileBottomNav />
        <PostExamManager />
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
