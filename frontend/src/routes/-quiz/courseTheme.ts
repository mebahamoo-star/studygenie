import {
  BookOpen,
  Calculator,
  CircuitBoard,
  Code,
  FlaskConical,
  type LucideIcon,
} from "lucide-react";

export interface CourseTheme {
  gradientBg: string;
  gradientText: string;
  glowBg: string;
  border: string;
  badgeBg: string;
  initials: string;
  Icon: LucideIcon;
}

const PALETTES: Array<Omit<CourseTheme, "initials" | "Icon">> = [
  {
    gradientBg: "from-[#4F46E5] to-[#7C3AED]",
    gradientText:
      "from-indigo-600 via-purple-600 to-fuchsia-600 dark:from-indigo-400 dark:via-purple-400 dark:to-fuchsia-400",
    glowBg: "bg-indigo-500/20",
    border: "border-indigo-500/30",
    badgeBg: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  },
  {
    gradientBg: "from-blue-600 to-cyan-500",
    gradientText:
      "from-blue-600 via-sky-500 to-cyan-500 dark:from-blue-400 dark:via-sky-400 dark:to-cyan-300",
    glowBg: "bg-sky-500/20",
    border: "border-sky-500/30",
    badgeBg: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  {
    gradientBg: "from-emerald-600 to-teal-500",
    gradientText:
      "from-emerald-600 via-teal-600 to-cyan-600 dark:from-emerald-400 dark:via-teal-400 dark:to-cyan-400",
    glowBg: "bg-emerald-500/20",
    border: "border-emerald-500/30",
    badgeBg: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    gradientBg: "from-amber-500 to-orange-600",
    gradientText:
      "from-amber-600 via-orange-600 to-rose-500 dark:from-amber-400 dark:via-orange-400 dark:to-rose-400",
    glowBg: "bg-amber-500/20",
    border: "border-amber-500/30",
    badgeBg: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  {
    gradientBg: "from-rose-500 to-pink-600",
    gradientText:
      "from-rose-600 via-pink-600 to-purple-600 dark:from-rose-400 dark:via-pink-400 dark:to-purple-400",
    glowBg: "bg-rose-500/20",
    border: "border-rose-500/30",
    badgeBg: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  {
    gradientBg: "from-violet-600 to-fuchsia-600",
    gradientText:
      "from-violet-600 via-fuchsia-600 to-pink-500 dark:from-violet-400 dark:via-fuchsia-400 dark:to-pink-400",
    glowBg: "bg-violet-500/20",
    border: "border-violet-500/30",
    badgeBg: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  },
  {
    gradientBg: "from-sky-600 to-indigo-600",
    gradientText:
      "from-sky-600 via-blue-600 to-indigo-600 dark:from-sky-400 dark:via-blue-400 dark:to-indigo-400",
    glowBg: "bg-blue-500/20",
    border: "border-blue-500/30",
    badgeBg: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  },
  {
    gradientBg: "from-teal-500 to-emerald-600",
    gradientText:
      "from-teal-600 via-emerald-600 to-green-600 dark:from-teal-400 dark:via-emerald-400 dark:to-green-400",
    glowBg: "bg-teal-500/20",
    border: "border-teal-500/30",
    badgeBg: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  },
];

function hashCourseName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function pickCourseIcon(name: string): LucideIcon {
  const lower = name.toLowerCase();
  if (/circuit|logic|digital|hardware|elec|micro/.test(lower)) {
    return CircuitBoard;
  }
  if (/code|algo|data|soft|web|prog|comp|java|python|db|sql/.test(lower)) {
    return Code;
  }
  if (/math|calc|algebra|stat|prob|linear|discrete/.test(lower)) {
    return Calculator;
  }
  if (/chem|bio|phys|lab|science|med|anat/.test(lower)) {
    return FlaskConical;
  }
  return BookOpen;
}

function getCourseInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "QZ";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

export function getCourseTheme(courseName: string): CourseTheme {
  const normalized = courseName.trim() || "Practice Quiz";
  const palette = PALETTES[hashCourseName(normalized) % PALETTES.length]!;
  return {
    ...palette,
    initials: getCourseInitials(normalized),
    Icon: pickCourseIcon(normalized),
  };
}
