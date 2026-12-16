import { motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type QuizQuestionType = "MIXED" | "MCQ" | "TRUE_FALSE" | "SHORT_ANSWER";

export interface QuizTypeOption {
  value: QuizQuestionType;
  emoji: string;
  emojiBg: string;
  title: string;
  shortLabel: string;
  description: string;
  subtitle: string;
}

export const QUIZ_TYPE_OPTIONS: QuizTypeOption[] = [
  {
    value: "MIXED",
    emoji: "🎯",
    emojiBg: "bg-amber-500/10",
    title: "Mixed Practice (Recommended)",
    shortLabel: "Mixed",
    description: "Comprehensive review combining Multiple Choice, True/False, and Short Answer questions.",
    subtitle: "MCQ, T/F & Short",
  },
  {
    value: "MCQ",
    emoji: "🔘",
    emojiBg: "bg-blue-500/10",
    title: "Multiple Choice Only",
    shortLabel: "Multiple Choice",
    description: "Classic 4-option questions testing conceptual distinctions and definitions.",
    subtitle: "4-option questions",
  },
  {
    value: "TRUE_FALSE",
    emoji: "⚖️",
    emojiBg: "bg-emerald-500/10",
    title: "True / False Only",
    shortLabel: "True / False",
    description: "Rapid-fire validity questions testing common misconceptions and key rules.",
    subtitle: "Rapid-fire rules",
  },
  {
    value: "SHORT_ANSWER",
    emoji: "✍️",
    emojiBg: "bg-purple-500/10",
    title: "Short Answer Only",
    shortLabel: "Short Answer",
    description: "Active recall practice where you type the exact concept, formula, or term.",
    subtitle: "Type the answer",
  },
];

export function formatQuizTypeLabel(quizType: QuizQuestionType): string {
  return QUIZ_TYPE_OPTIONS.find((o) => o.value === quizType)?.shortLabel || "Mixed";
}

export interface QuizTypeSelectorProps {
  selectedType: QuizQuestionType;
  onSelectType: (type: QuizQuestionType) => void;
  onPlayClick?: () => void;
}

export function QuizTypeSelector({
  selectedType,
  onSelectType,
  onPlayClick,
}: QuizTypeSelectorProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {QUIZ_TYPE_OPTIONS.map((opt) => {
        const active = selectedType === opt.value;
        return (
          <motion.div
            key={opt.value}
            role="button"
            tabIndex={0}
            aria-pressed={active}
            onClick={() => {
              onPlayClick?.();
              onSelectType(opt.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPlayClick?.();
                onSelectType(opt.value);
              }
            }}
            whileHover={prefersReduced ? {} : { y: -2 }}
            whileTap={prefersReduced ? {} : { scale: 0.99 }}
            className={cn(
              "relative cursor-pointer rounded-2xl border-2 p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "border-primary bg-primary/10 shadow-[0_0_24px_rgba(99,102,241,0.22)] dark:bg-primary/15"
                : "border-border/70 bg-card/70 hover:border-primary/50 hover:bg-primary/5"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg", opt.emojiBg)}>
                  {opt.emoji}
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-foreground text-sm leading-snug">{opt.title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                    {opt.description}
                  </div>
                </div>
              </div>

              {active && (
                <motion.span
                  initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
                  animate={{ scale: 1, rotate: 0 }}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm"
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </motion.span>
              )}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
