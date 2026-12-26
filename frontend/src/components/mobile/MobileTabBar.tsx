import type React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { BookOpen, Brain, Home, Trophy, User } from "lucide-react";
import { useApp } from "@/lib/app-state";
import { cn } from "@/lib/utils";

interface TabItem {
  to: string;
  label: string;
  ar: string;
  icon: React.ComponentType<{ className?: string }>;
  match: readonly string[];
}

const TABS: readonly TabItem[] = [
  { to: "/dashboard", label: "Home", ar: "الرئيسية", icon: Home, match: ["/dashboard"] },
  { to: "/courses", label: "Courses", ar: "موادي", icon: BookOpen, match: ["/courses"] },
  { to: "/plan", label: "Study", ar: "الدراسة", icon: Brain, match: ["/plan", "/pomodoro", "/flashcards", "/quiz"] },
  { to: "/leaderboard", label: "Ranks", ar: "الترتيب", icon: Trophy, match: ["/leaderboard"] },
  { to: "/profile", label: "Profile", ar: "الملف", icon: User, match: ["/profile", "/settings", "/admin"] },
];

/**
 * Full-width, docked native bottom tab bar.
 * Always shows the 5 standard tabs for every role (Admin & Settings live in Profile).
 * Respects physical safe-area left/right/bottom insets and RTL direction.
 */
export function MobileTabBar() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { lang } = useApp();

  return (
    <nav
      aria-label={lang === "ar" ? "التنقل الرئيسي" : "Main navigation"}
      className="fixed inset-x-0 bottom-0 z-50 w-full border-t border-border/80 bg-background/95 backdrop-blur-xl shadow-[0_-4px_20px_-8px_rgba(0,0,0,0.12)] dark:shadow-[0_-4px_20px_-8px_rgba(0,0,0,0.45)]"
      style={{
        paddingBottom: "var(--safe-area-bottom)",
        paddingLeft: "var(--safe-area-left)",
        paddingRight: "var(--safe-area-right)",
      }}
    >
      <ul className="flex h-[var(--mobile-tabbar-height)] w-full items-stretch justify-around px-1">
        {TABS.map((tab) => {
          const isActive = tab.match.some((m) => path.startsWith(m));
          const Icon = tab.icon;
          const label = lang === "ar" ? tab.ar : tab.label;

          return (
            <li key={tab.to} className="relative flex flex-1 min-w-0">
              <Link
                to={tab.to}
                preload="intent"
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[48px] w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 outline-none transition-colors duration-150",
                  isActive
                    ? "text-primary"
                    : "text-muted-foreground active:text-foreground"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="native-tabbar-indicator"
                    className="absolute top-0 h-[3px] w-8 rounded-b-full bg-gradient-magic"
                    transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  />
                )}
                <Icon
                  className={cn(
                    "h-[22px] w-[22px] shrink-0 transition-transform duration-150",
                    isActive && "scale-105"
                  )}
                />
                <span
                  className={cn(
                    "max-w-full truncate text-[10px] leading-tight tracking-tight",
                    isActive ? "font-bold" : "font-medium"
                  )}
                >
                  {label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
