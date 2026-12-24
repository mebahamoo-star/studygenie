import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  FileWarning,
  Globe,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { ThemeToggle } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { AUTH_ME_STALE_TIME_MS, CURRENT_USER_QUERY_KEY, useApp } from "@/lib/app-state";
import { getStoredAccessToken } from "@/lib/api/client";
import { authService } from "@/lib/api/services";
import type { UserSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

interface AdminNavItem {
  to: "/admin/overview" | "/admin/reports" | "/admin/courses" | "/admin/users" | "/admin/audit-log";
  label: string;
  ar: string;
  icon: typeof LayoutDashboard;
  roles: Array<"ADMIN" | "MODERATOR">;
}

const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    to: "/admin/overview",
    label: "Overview",
    ar: "نظرة عامة",
    icon: LayoutDashboard,
    roles: ["ADMIN"],
  },
  {
    to: "/admin/reports",
    label: "Reports Inbox",
    ar: "صندوق البلاغات",
    icon: FileWarning,
    roles: ["ADMIN", "MODERATOR"],
  },
  {
    to: "/admin/courses",
    label: "Courses & Catalog",
    ar: "المواد والجامعات",
    icon: BookOpen,
    roles: ["ADMIN"],
  },
  {
    to: "/admin/users",
    label: "Users",
    ar: "المستخدمون",
    icon: Users,
    roles: ["ADMIN"],
  },
  {
    to: "/admin/audit-log",
    label: "Audit Log",
    ar: "سجل التدقيق",
    icon: Activity,
    roles: ["ADMIN"],
  },
];

export function AdminShell({
  children,
  initialAdminUser,
}: {
  children: ReactNode;
  initialAdminUser?: UserSummary | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { lang, setLang, logout, user: appUser } = useApp();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mainScrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMobileNavOpen(false);
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [location.pathname]);

  const hasToken = typeof window !== "undefined" ? Boolean(getStoredAccessToken()) : false;

  const {
    data: verifiedUser,
    isLoading,
    isError,
  } = useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: () => authService.getMe(),
    initialData: initialAdminUser ?? undefined,
    enabled: typeof window !== "undefined" && hasToken,
    staleTime: AUTH_ME_STALE_TIME_MS,
    retry: false,
  });

  const activeRole = verifiedUser?.role ?? initialAdminUser?.role ?? appUser?.role;
  const isAuthorizedRole = activeRole === "ADMIN" || activeRole === "MODERATOR";
  const isModeratorRestrictedRoute =
    activeRole === "MODERATOR" && !location.pathname.startsWith("/admin/reports");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!hasToken) {
      navigate({ to: "/login", replace: true });
      return;
    }
    if (!isLoading && (isError || !isAuthorizedRole)) {
      navigate({ to: "/dashboard", replace: true });
      return;
    }
    if (!isLoading && isModeratorRestrictedRoute) {
      navigate({ to: "/admin/reports", replace: true });
    }
  }, [hasToken, isLoading, isError, isAuthorizedRole, isModeratorRestrictedRoute, navigate]);

  if (!hasToken || isLoading) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-foreground"
        data-testid="admin-verifying-loader"
      >
        <LoaderCircle className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm font-semibold text-muted-foreground">
          {lang === "ar"
            ? "جاري التحقق من صلاحيات المشرف..."
            : "Verifying administrator privileges..."}
        </p>
      </div>
    );
  }

  if (isError || !verifiedUser || !isAuthorizedRole || isModeratorRestrictedRoute) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center text-foreground"
        data-testid="admin-access-denied"
      >
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-destructive/10 text-destructive">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold">
          {lang === "ar" ? "غير مصرح بالوصول (403)" : "Access Denied (403)"}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {lang === "ar"
            ? "هذه الصفحة مخصصة للمشرفين المعتمدين فقط."
            : "This area requires backend-verified administrator permissions."}
        </p>
        <Button asChild>
          <Link to="/dashboard">{lang === "ar" ? "العودة للرئيسية" : "Return to Dashboard"}</Link>
        </Button>
      </div>
    );
  }

  const visibleNav = ADMIN_NAV_ITEMS.filter((item) =>
    activeRole === "ADMIN"
      ? true
      : activeRole === "MODERATOR"
        ? item.roles.includes("MODERATOR")
        : false,
  );

  const handleLogout = async () => {
    await logout();
    navigate({ to: "/login" });
  };

  const brandTo = activeRole === "MODERATOR" ? "/admin/reports" : "/admin/overview";
  const roleSubtitle =
    lang === "ar"
      ? activeRole === "MODERATOR"
        ? "إدارة البلاغات والمحتوى"
        : "لوحة التحكم والأمان"
      : activeRole === "MODERATOR"
        ? "Reports & Moderation"
        : "Security & Operations";

  const adminIdentityCard = (
    <div className="flex items-center gap-2.5 rounded-xl bg-muted/50 px-3 py-2 text-xs group-data-[collapsible=icon]:hidden">
      <UserAvatar
        avatarUrl={verifiedUser.avatarUrl}
        name={verifiedUser.fullName}
        className="h-8 w-8 text-[11px]"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 font-bold text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="truncate">{verifiedUser.fullName}</span>
        </div>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{verifiedUser.email}</p>
      </div>
    </div>
  );

  return (
    <div
      dir={lang === "ar" ? "rtl" : "ltr"}
      className="h-dvh w-full overflow-hidden bg-background text-foreground"
      data-testid="admin-shell"
    >
      <SidebarProvider defaultOpen={true} className="h-full min-h-0 overflow-hidden">
        {/* Desktop Fixed Sidebar (matches student AppShell) */}
        <Sidebar
          collapsible="icon"
          side={lang === "ar" ? "right" : "left"}
          className="h-dvh"
        >
          <SidebarHeader className="shrink-0 border-b border-sidebar-border px-3 py-3">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="lg"
                  asChild
                  className="hover:bg-transparent data-[state=open]:hover:bg-transparent"
                >
                  <Link to={brandTo} className="flex items-center gap-2.5">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent shadow-sm">
                      <Genie className="h-7 w-7" />
                    </div>
                    <div className="flex flex-col truncate group-data-[collapsible=icon]:hidden">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display text-base font-bold leading-none text-gradient-magic">
                          StudyGenie
                        </span>
                        <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                          {verifiedUser.role}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">{roleSubtitle}</p>
                    </div>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>

          <SidebarContent className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
            <SidebarGroup>
              <SidebarGroupLabel className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70 group-data-[collapsible=icon]:hidden">
                {lang === "ar" ? "لوحة المشرف" : "Admin"}
              </SidebarGroupLabel>
              <SidebarMenu
                aria-label={lang === "ar" ? "تنقل المشرف" : "Admin Navigation"}
                className="gap-1.5"
              >
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname.startsWith(item.to);
                  const label = lang === "ar" ? item.ar : item.label;
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={label}
                        className={cn(
                          "rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors",
                          active
                            ? "bg-primary bg-gradient-magic text-white shadow-glow hover:bg-primary hover:text-white hover:brightness-105 data-[active=true]:bg-primary data-[active=true]:bg-gradient-magic data-[active=true]:text-white data-[active=true]:hover:bg-primary data-[active=true]:hover:text-white"
                            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <Link to={item.to} preload="intent">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter className="shrink-0 border-t border-sidebar-border p-3">
            {adminIdentityCard}
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip={lang === "ar" ? "العودة لتطبيق الطالب" : "Back to Student App"}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-accent hover:text-foreground"
                >
                  <Link to="/dashboard">
                    <ArrowLeft className="h-4 w-4 shrink-0 rtl:rotate-180" />
                    <span>{lang === "ar" ? "العودة لتطبيق الطالب" : "Back to Student App"}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={handleLogout}
                  tooltip={lang === "ar" ? "تسجيل الخروج" : "Log out"}
                  className="rounded-xl px-3 py-2 text-start text-xs font-semibold text-destructive transition hover:bg-destructive/10 hover:text-destructive"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>{lang === "ar" ? "تسجيل الخروج" : "Log out"}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>

          <SidebarRail />
        </Sidebar>

        {/* Mobile Drawer */}
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent
            side={lang === "ar" ? "right" : "left"}
            className="flex h-dvh w-72 flex-col bg-sidebar p-0 text-sidebar-foreground"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>
                {lang === "ar" ? "تنقل المشرف" : "Admin Navigation"}
              </SheetTitle>
              <SheetDescription>{roleSubtitle}</SheetDescription>
            </SheetHeader>

            <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border px-4">
              <Link
                to={brandTo}
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center gap-2.5"
              >
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent shadow-sm">
                  <Genie className="h-7 w-7" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-base font-bold leading-none text-gradient-magic">
                      StudyGenie
                    </span>
                    <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                      {verifiedUser.role}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{roleSubtitle}</p>
                </div>
              </Link>
            </div>

            <nav
              aria-label={lang === "ar" ? "تنقل المشرف" : "Admin Navigation"}
              className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-3"
            >
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.to);
                const label = lang === "ar" ? item.ar : item.label;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    preload="intent"
                    onClick={() => setMobileNavOpen(false)}
                    className={cn(
                      "flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all",
                      active
                        ? "bg-primary bg-gradient-magic text-white shadow-glow"
                        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="flex shrink-0 flex-col gap-2 border-t border-sidebar-border p-3">
              {adminIdentityCard}
              <Link
                to="/dashboard"
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4 shrink-0 rtl:rotate-180" />
                <span>{lang === "ar" ? "العودة لتطبيق الطالب" : "Back to Student App"}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-start text-xs font-semibold text-destructive transition hover:bg-destructive/10"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>{lang === "ar" ? "تسجيل الخروج" : "Log out"}</span>
              </button>
            </div>
          </SheetContent>
        </Sheet>

        {/* Main Scrollable Content Area */}
        <SidebarInset
          ref={mainScrollRef}
          className="min-w-0 max-w-full flex-1 overflow-y-auto overflow-x-hidden bg-background"
        >
          <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur md:px-8">
            <div className="flex items-center gap-2">
              <SidebarTrigger className="-ms-1 hidden md:flex" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileNavOpen(true)}
                aria-label={lang === "ar" ? "فتح قائمة المشرف" : "Open admin navigation"}
                className="-ms-1 h-8 w-8 md:hidden"
              >
                <Menu className="h-5 w-5" />
              </Button>
              <Separator orientation="vertical" className="me-1 h-5" />
              <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
              <span className="truncate text-sm font-bold">
                {lang === "ar" ? "مركز إدارة StudyGenie" : "StudyGenie Admin Console"}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLang(lang === "en" ? "ar" : "en")}
                className="gap-1.5 rounded-xl text-xs font-bold"
              >
                <Globe className="h-3.5 w-3.5" />
                {lang === "en" ? "العربية" : "English"}
              </Button>
              <ThemeToggle />
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold hover:bg-accent md:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                {lang === "ar" ? "الطالب" : "App"}
              </Link>
            </div>
          </header>

          <div className="flex-1 p-4 md:p-8">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
