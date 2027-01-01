import type { CourseType } from "@/lib/api/types";

export const COURSE_TYPE_OPTIONS: {
  value: CourseType;
  label: string;
  splitLabel: string;
  reviewPct: number;
  practicePct: number;
  description: string;
}[] = [
  {
    value: "THEORY",
    label: "Theory",
    splitLabel: "80% review / 20% practice",
    reviewPct: 80,
    practicePct: 20,
    description: "Concepts, reading, flashcards & recall.",
  },
  {
    value: "PROBLEM_SOLVING",
    label: "Problem-solving",
    splitLabel: "30% review / 70% practice",
    reviewPct: 30,
    practicePct: 70,
    description: "Formulas, worked examples, problem sets & mock exams.",
  },
  {
    value: "MIXED",
    label: "Mixed",
    splitLabel: "50% review / 50% practice",
    reviewPct: 50,
    practicePct: 50,
    description: "Balanced conceptual review and problem practice.",
  },
];

export function normalizeCourseType(raw?: string | null): CourseType {
  const upper = (raw || "").trim().toUpperCase().replace(/-/g, "_").replace(/\s+/g, "_");
  if (upper === "PROBLEM_SOLVING" || upper === "PROBLEMSOLVING") return "PROBLEM_SOLVING";
  if (upper === "MIXED") return "MIXED";
  return "THEORY";
}

export function getCourseTypeMeta(raw?: string | null) {
  const norm = normalizeCourseType(raw);
  return COURSE_TYPE_OPTIONS.find((o) => o.value === norm) || COURSE_TYPE_OPTIONS[0];
}
