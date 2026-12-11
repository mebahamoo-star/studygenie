import {
  Award,
  BookOpen,
  Brain,
  CheckSquare,
  Clock,
  Crown,
  Flame,
  Sparkles,
  Star,
  Target,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { BadgeCategoryProgress, BadgeItem } from "./api/types";

export type BadgeTier = "NONE" | "BRONZE" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND" | "LEGEND";

export interface TierStyle {
  label: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  pillClass: string;
  ringClass: string;
}

export const TIER_STYLES: Record<BadgeTier, TierStyle> = {
  NONE: {
    label: "Locked",
    bgClass: "bg-muted",
    textClass: "text-muted-foreground",
    borderClass: "border-border/60",
    pillClass: "bg-muted text-muted-foreground",
    ringClass: "",
  },
  BRONZE: {
    label: "Bronze",
    bgClass: "bg-gradient-to-br from-amber-700 via-orange-600 to-amber-800",
    textClass: "text-amber-50",
    borderClass: "border-amber-600/50",
    pillClass: "bg-amber-700/15 text-amber-700 dark:text-amber-400 border border-amber-600/30",
    ringClass: "ring-2 ring-amber-600/40",
  },
  SILVER: {
    label: "Silver",
    bgClass: "bg-gradient-to-br from-slate-300 via-slate-400 to-slate-500",
    textClass: "text-slate-950",
    borderClass: "border-slate-400/60",
    pillClass: "bg-slate-400/20 text-slate-700 dark:text-slate-200 border border-slate-400/40",
    ringClass: "ring-2 ring-slate-400/50",
  },
  GOLD: {
    label: "Gold",
    bgClass: "bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600",
    textClass: "text-amber-950",
    borderClass: "border-amber-400/70",
    pillClass: "bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-400/50",
    ringClass: "ring-2 ring-amber-400/60 shadow-soft",
  },
  PLATINUM: {
    label: "Platinum",
    bgClass: "bg-gradient-to-br from-cyan-300 via-teal-400 to-sky-500",
    textClass: "text-slate-950",
    borderClass: "border-cyan-400/70",
    pillClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-400/40",
    ringClass: "ring-2 ring-cyan-400/60 shadow-soft",
  },
  DIAMOND: {
    label: "Diamond",
    bgClass: "bg-gradient-to-br from-indigo-400 via-violet-500 to-fuchsia-500",
    textClass: "text-white",
    borderClass: "border-violet-400/70",
    pillClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-400/40",
    ringClass: "ring-2 ring-violet-400/60 shadow-glow",
  },
  LEGEND: {
    label: "Legend",
    bgClass: "bg-gradient-to-br from-rose-500 via-fuchsia-600 to-amber-500",
    textClass: "text-white",
    borderClass: "border-rose-400/80",
    pillClass: "bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-400/50",
    ringClass: "ring-2 ring-rose-400/70 shadow-glow",
  },
};

export function getTierStyle(tier?: string | null): TierStyle {
  const key = (tier || "NONE").toUpperCase() as BadgeTier;
  return TIER_STYLES[key] ?? TIER_STYLES.BRONZE;
}

export function getCategoryIcon(categoryOrId?: string | null): LucideIcon {
  const key = (categoryOrId || "").toUpperCase();
  if (key.includes("STREAK")) return Flame;
  if (key.startsWith("XP") || key === "FIRST_STEP" || key === "GRAND_GENIE") return Sparkles;
  if (key.includes("QUIZ")) return Target;
  if (key.includes("FLASHCARD") || key.includes("CARD")) return Brain;
  if (key.includes("SYLLABUS") || key.includes("UPLOAD")) return BookOpen;
  if (key.includes("POMODORO") || key.includes("FOCUS")) return Clock;
  if (key.includes("PLAN") || key.includes("TASK")) return CheckSquare;
  if (key.includes("RANK") || key.includes("TOP")) return Trophy;
  if (key.includes("SPEED")) return Zap;
  if (key.includes("CROWN")) return Crown;
  if (key.includes("STAR")) return Star;
  return Award;
}

export function inferBadgeTier(badge: Pick<BadgeItem, "id" | "tier" | "level">): BadgeTier {
  if (badge.tier) {
    const upper = badge.tier.toUpperCase() as BadgeTier;
    if (TIER_STYLES[upper]) return upper;
  }
  const lvl = inferBadgeLevel(badge);
  switch (lvl) {
    case 1:
      return "BRONZE";
    case 2:
      return "SILVER";
    case 3:
      return "GOLD";
    case 4:
      return "PLATINUM";
    case 5:
      return "DIAMOND";
    case 6:
      return "LEGEND";
    default:
      return "BRONZE";
  }
}

export function inferBadgeLevel(badge: Pick<BadgeItem, "id" | "level">): number {
  if (badge.level && badge.level > 0) return badge.level;
  const id = (badge.id || "").toUpperCase();
  if (
    ["STREAK_3", "XP_500", "QUIZ_1", "FLASHCARDS_50", "SYLLABUS_1", "POMODORO_1", "PLAN_TASKS_5", "FIRST_STEP", "STREAK_MASTER"].includes(id)
  ) {
    return 1;
  }
  if (["STREAK_7", "XP_1500", "QUIZ_10", "FLASHCARDS_200", "SYLLABUS_3", "POMODORO_10", "PLAN_TASKS_25"].includes(id)) {
    return 2;
  }
  if (["STREAK_30", "XP_5000", "QUIZ_25", "FLASHCARDS_500", "SYLLABUS_5", "POMODORO_25", "PLAN_TASKS_50"].includes(id)) {
    return 3;
  }
  if (["STREAK_60", "XP_10000", "QUIZ_50", "FLASHCARDS_1000", "SYLLABUS_10", "POMODORO_50", "PLAN_TASKS_100"].includes(id)) {
    return 4;
  }
  if (["STREAK_100", "XP_25000", "QUIZ_100", "FLASHCARDS_2500", "SYLLABUS_20", "POMODORO_100", "PLAN_TASKS_250"].includes(id)) {
    return 5;
  }
  if (id === "STREAK_365") return 6;
  return 1;
}

export function buildFallbackBadgeProgress(
  currentXp: number,
  streak: number
): BadgeCategoryProgress[] {
  const mkLevels = (
    cat: string,
    thresholds: number[],
    names: string[],
    descFn: (t: number) => string,
    val: number
  ) => {
    const tiers: BadgeTier[] = ["BRONZE", "SILVER", "GOLD", "PLATINUM", "DIAMOND", "LEGEND"];
    return thresholds.map((t, i) => ({
      badgeId: `${cat}_${t}`,
      level: i + 1,
      tier: tiers[i] ?? "DIAMOND",
      name: names[i] ?? `${cat} Level ${i + 1}`,
      description: descFn(t),
      threshold: t,
      unlocked: val >= t,
      unlockedAt: null,
    }));
  };

  const toCat = (
    category: string,
    title: string,
    unit: string,
    val: number,
    thresholds: number[],
    names: string[],
    descFn: (t: number) => string
  ): BadgeCategoryProgress => {
    const levels = mkLevels(category, thresholds, names, descFn, val);
    const unlocked = levels.filter((l) => l.unlocked);
    const highest = unlocked[unlocked.length - 1];
    const next = levels.find((l) => !l.unlocked);
    return {
      category,
      title,
      unit,
      currentValue: val,
      currentLevel: highest ? highest.level : 0,
      currentTier: highest ? highest.tier : "NONE",
      nextTarget: next ? next.threshold : null,
      nextLevel: next ? next.level : null,
      nextTier: next ? next.tier : null,
      levels,
    };
  };

  return [
    toCat(
      "STREAK",
      "Study Streak",
      "days",
      streak,
      [3, 7, 30, 60, 100, 365],
      ["3-Day Streak", "7-Day Streak", "30-Day Streak", "60-Day Streak", "100-Day Streak", "365-Day Streak"],
      (t) => `Maintain a ${t}-day study streak`
    ),
    toCat(
      "XP",
      "Total XP",
      "XP",
      currentXp,
      [500, 1500, 5000, 10000, 25000],
      ["XP Apprentice", "XP Scholar", "XP Master", "XP Grandmaster", "Grand Genie"],
      (t) => `Earn ${t.toLocaleString()} total XP`
    ),
    toCat(
      "QUIZ",
      "Completed Quizzes",
      "quizzes",
      0,
      [1, 10, 25, 50, 100],
      ["First Quiz", "Quiz Enthusiast", "Quiz Challenger", "Quiz Expert", "Quiz Legend"],
      (t) => `Complete ${t} quizzes`
    ),
    toCat(
      "FLASHCARDS",
      "Reviewed Flashcards",
      "cards",
      0,
      [50, 200, 500, 1000, 2500],
      ["Card Starter", "Memory Builder", "Recall Pro", "Deck Master", "Flashcard Savant"],
      (t) => `Review ${t.toLocaleString()} flashcards`
    ),
    toCat(
      "SYLLABUS",
      "Course Uploads",
      "uploads",
      0,
      [1, 3, 5, 10, 20],
      ["First Upload", "Course Collector", "Semester Planner", "Curriculum Archivist", "Dean's Scholar"],
      (t) => `Upload ${t} course syllabi`
    ),
    toCat(
      "POMODORO",
      "Focus Sessions",
      "sessions",
      0,
      [1, 10, 25, 50, 100],
      ["Focused Start", "Deep Worker", "Timekeeper", "Flow Master", "Zen Scholar"],
      (t) => `Complete ${t} Pomodoro sessions`
    ),
    toCat(
      "PLAN_TASKS",
      "Study Tasks",
      "tasks",
      0,
      [5, 25, 50, 100, 250],
      ["Task Tackler", "Consistent Planner", "Goal Crusher", "Execution Pro", "Master Strategist"],
      (t) => `Complete ${t} study plan tasks`
    ),
  ];
}
