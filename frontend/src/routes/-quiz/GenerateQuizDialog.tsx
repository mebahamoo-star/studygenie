import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  HelpCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Genie } from "@/components/Genie";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { groupTopicsIntoChapters, type ChapterFileGroup } from "@/lib/chapter-utils";
import type { Course, Topic } from "@/lib/api/types";

import {
  QuizTypeSelector,
  QUIZ_TYPE_OPTIONS,
  type QuizQuestionType,
} from "./QuizTypeSelector";

export type { QuizQuestionType };

export type QuizDifficulty = "EASY" | "MEDIUM" | "HARD";

export interface QuizDifficultyOption {
  value: QuizDifficulty;
  emoji: string;
  label: string;
  description: string;
  emojiBg: string;
  activeClass: string;
  inactiveClass: string;
  focusRing: string;
  checkBg: string;
}

export const QUIZ_DIFFICULTY_OPTIONS: QuizDifficultyOption[] = [
  {
    value: "EASY",
    emoji: "😎",
    label: "Easy",
    description: "Basic recall",
    emojiBg: "bg-green-500/15 text-green-600 dark:text-green-400",
    activeClass:
      "border-green-500 bg-green-500/10 shadow-[0_0_24px_rgba(34,197,94,0.22)] dark:bg-green-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-green-500/50 hover:bg-green-500/5",
    focusRing: "focus-visible:ring-green-500",
    checkBg: "bg-green-500",
  },
  {
    value: "MEDIUM",
    emoji: "🤓",
    label: "Medium",
    description: "Understand and apply",
    emojiBg: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
    activeClass:
      "border-orange-500 bg-orange-500/10 shadow-[0_0_24px_rgba(249,115,22,0.22)] dark:bg-orange-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-orange-500/50 hover:bg-orange-500/5",
    focusRing: "focus-visible:ring-orange-500",
    checkBg: "bg-orange-500",
  },
  {
    value: "HARD",
    emoji: "🔥",
    label: "Hard",
    description: "Deep thinking",
    emojiBg: "bg-red-500/15 text-red-600 dark:text-red-400",
    activeClass:
      "border-red-500 bg-red-500/10 shadow-[0_0_24px_rgba(239,68,68,0.22)] dark:bg-red-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-red-500/50 hover:bg-red-500/5",
    focusRing: "focus-visible:ring-red-500",
    checkBg: "bg-red-500",
  },
];

export function formatQuizDifficultyLabel(difficulty?: QuizDifficulty | string | null): string {
  const normalized = String(difficulty || "MEDIUM").trim().toUpperCase();
  const match = QUIZ_DIFFICULTY_OPTIONS.find((o) => o.value === normalized);
  return match ? `${match.emoji} ${match.label}` : "🤓 Medium";
}

function getQuestionCountMood(count: number): { label: string; badgeClass: string } {
  if (count <= 10) {
    return {
      label: "Quick warm-up ☕",
      badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    };
  }
  if (count <= 20) {
    return {
      label: "Solid practice 💪",
      badgeClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
    };
  }
  return {
    label: "Boss level 🏆",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  };
}

const CHAPTER_CARD_PALETTE = [
  {
    badge: "from-indigo-500 to-violet-600",
    active: "border-indigo-500 bg-indigo-500/10 shadow-[0_0_20px_rgba(99,102,241,0.22)] dark:bg-indigo-500/15",
    inactive: "border-border/70 bg-card/70 hover:border-indigo-500/50 hover:bg-indigo-500/5",
    checkBg: "bg-indigo-500",
    ring: "focus-visible:ring-indigo-500",
  },
  {
    badge: "from-sky-500 to-blue-600",
    active: "border-sky-500 bg-sky-500/10 shadow-[0_0_20px_rgba(14,165,233,0.22)] dark:bg-sky-500/15",
    inactive: "border-border/70 bg-card/70 hover:border-sky-500/50 hover:bg-sky-500/5",
    checkBg: "bg-sky-500",
    ring: "focus-visible:ring-sky-500",
  },
  {
    badge: "from-emerald-500 to-teal-600",
    active: "border-emerald-500 bg-emerald-500/10 shadow-[0_0_20px_rgba(16,185,129,0.22)] dark:bg-emerald-500/15",
    inactive: "border-border/70 bg-card/70 hover:border-emerald-500/50 hover:bg-emerald-500/5",
    checkBg: "bg-emerald-500",
    ring: "focus-visible:ring-emerald-500",
  },
  {
    badge: "from-amber-500 to-orange-600",
    active: "border-amber-500 bg-amber-500/10 shadow-[0_0_20px_rgba(245,158,11,0.22)] dark:bg-amber-500/15",
    inactive: "border-border/70 bg-card/70 hover:border-amber-500/50 hover:bg-amber-500/5",
    checkBg: "bg-amber-500",
    ring: "focus-visible:ring-amber-500",
  },
  {
    badge: "from-pink-500 to-rose-600",
    active: "border-pink-500 bg-pink-500/10 shadow-[0_0_20px_rgba(236,72,153,0.22)] dark:bg-pink-500/15",
    inactive: "border-border/70 bg-card/70 hover:border-pink-500/50 hover:bg-pink-500/5",
    checkBg: "bg-pink-500",
    ring: "focus-visible:ring-pink-500",
  },
];

export const MIN_QUIZ_QUESTIONS = 1;
export const MAX_QUIZ_QUESTIONS = 30;

export function clampQuizQuestionCount(count: number): number {
  if (!Number.isFinite(count)) return 10;
  return Math.max(MIN_QUIZ_QUESTIONS, Math.min(MAX_QUIZ_QUESTIONS, Math.round(count)));
}

export function formatChapterLabel(chap: ChapterFileGroup): string {
  return /^(chapter|lecture|unit|module|week)\s*\d+/i.test(chap.chapterTitle || "")
    ? chap.chapterTitle
    : `Chapter ${chap.chapterNumber}: ${chap.chapterTitle || chap.fileName}`;
}

export interface GenerateQuizSubmitParams {
  selectedChapters: ChapterFileGroup[];
  selectedTopics: Topic[];
  questionCount: number;
  quizType: QuizQuestionType;
  difficulty: QuizDifficulty;
}

const QUESTION_TYPE_CARD_STYLES: Record<
  QuizQuestionType,
  {
    emojiBg: string;
    activeClass: string;
    inactiveClass: string;
    focusRing: string;
    checkBg: string;
  }
> = {
  MIXED: {
    emojiBg: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    activeClass:
      "border-amber-500 bg-amber-500/10 shadow-[0_0_24px_rgba(245,158,11,0.22)] dark:bg-amber-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-amber-500/50 hover:bg-amber-500/5",
    focusRing: "focus-visible:ring-amber-500",
    checkBg: "bg-amber-500",
  },
  MCQ: {
    emojiBg: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
    activeClass:
      "border-blue-500 bg-blue-500/10 shadow-[0_0_24px_rgba(59,130,246,0.22)] dark:bg-blue-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-blue-500/50 hover:bg-blue-500/5",
    focusRing: "focus-visible:ring-blue-500",
    checkBg: "bg-blue-500",
  },
  TRUE_FALSE: {
    emojiBg: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    activeClass:
      "border-emerald-500 bg-emerald-500/10 shadow-[0_0_24px_rgba(16,185,129,0.22)] dark:bg-emerald-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-emerald-500/50 hover:bg-emerald-500/5",
    focusRing: "focus-visible:ring-emerald-500",
    checkBg: "bg-emerald-500",
  },
  SHORT_ANSWER: {
    emojiBg: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
    activeClass:
      "border-purple-500 bg-purple-500/10 shadow-[0_0_24px_rgba(168,85,247,0.22)] dark:bg-purple-500/15",
    inactiveClass:
      "border-border/70 bg-card/70 hover:border-purple-500/50 hover:bg-purple-500/5",
    focusRing: "focus-visible:ring-purple-500",
    checkBg: "bg-purple-500",
  },
};

export interface GenerateQuizDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  course: Course | null;
  topics: Topic[];
  isGenerating: boolean;
  onGenerate: (params: GenerateQuizSubmitParams) => Promise<void>;
}

export function GenerateQuizDialog({
  open,
  onOpenChange,
  course,
  topics,
  isGenerating,
  onGenerate,
}: GenerateQuizDialogProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(() => new Set());
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [quizType, setQuizType] = useState<QuizQuestionType>("MIXED");
  const [difficulty, setDifficulty] = useState<QuizDifficulty>("MEDIUM");
  const prefersReduced = useReducedMotion();

  const courseName = course?.name || "Course";
  const chapters = useMemo(
    () => groupTopicsIntoChapters(topics, courseName),
    [topics, courseName]
  );

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setSelectedChapterIds(new Set(chapters.map((c) => c.id)));
  }, [open, chapters]);

  const selectedChapters = useMemo(
    () => chapters.filter((c) => selectedChapterIds.has(c.id)),
    [chapters, selectedChapterIds]
  );

  const selectedTopics = useMemo(
    () => selectedChapters.flatMap((c) => c.topics),
    [selectedChapters]
  );

  const toggleChapter = (chapterId: string) => {
    setSelectedChapterIds((prev) => {
      const next = new Set(prev);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const toggleAllChapters = () => {
    if (selectedChapterIds.size === chapters.length) {
      setSelectedChapterIds(new Set());
    } else {
      setSelectedChapterIds(new Set(chapters.map((c) => c.id)));
    }
  };

  const canProceedStep1 = chapters.length > 0 && selectedChapterIds.size > 0;

  const handleSubmit = async () => {
    if (!canProceedStep1 || isGenerating) return;
    await onGenerate({
      selectedChapters,
      selectedTopics,
      questionCount: clampQuizQuestionCount(questionCount),
      quizType,
      difficulty,
    });
  };

  const countMood = getQuestionCountMood(questionCount);
  const sliderPercent = Math.round(
    ((questionCount - MIN_QUIZ_QUESTIONS) / (MAX_QUIZ_QUESTIONS - MIN_QUIZ_QUESTIONS)) * 100
  );
  const isCompactChapters = chapters.length > 3;
  const isDenseChapters = chapters.length > 8;
  const dialogWidthClass =
    step === 1 && isDenseChapters
      ? "sm:w-[min(1040px,95vw)] sm:max-w-[min(1040px,95vw)]"
      : step === 1 && isCompactChapters
        ? "sm:w-[min(860px,94vw)] sm:max-w-[min(860px,94vw)]"
        : "sm:w-[min(780px,94vw)] sm:max-w-[min(780px,94vw)]";
  const chapterGridClass = isDenseChapters
    ? "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
    : isCompactChapters
      ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
      : "grid grid-cols-1 gap-2";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex flex-col p-0 overflow-hidden w-screen h-[100dvh] max-w-none max-h-[100dvh] rounded-none sm:h-auto sm:max-h-[92vh] sm:rounded-2xl gap-0 transition-[max-width,width] duration-200",
          dialogWidthClass
        )}
      >
        {/* Fixed Header */}
        <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-3 text-left">
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary shrink-0" />
              Generate Quiz
            </DialogTitle>
            <div className="flex items-center gap-2 shrink-0">
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                Step {step} of 2
              </span>
            </div>
          </div>
          <DialogDescription className="text-xs sm:text-sm text-muted-foreground">
            {step === 1 ? (
              <>
                Choose chapters for{" "}
                <span className="font-semibold text-foreground">{courseName}</span>.
              </>
            ) : (
              <>
                Customize your quiz for{" "}
                <span className="font-semibold text-foreground">{courseName}</span>{" "}
                <span className="text-muted-foreground">
                  ({selectedChapters.length} {selectedChapters.length === 1 ? "chapter" : "chapters"} selected)
                </span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3">
          <AnimatePresence mode="wait" initial={false}>
            {step === 1 ? (
              <motion.div
                key="step-1"
                initial={prefersReduced ? false : { opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? {} : { opacity: 0, x: -16 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="space-y-3"
              >
                {/* Genie Mascot + Speech Bubble (shrunk for 4-8 chapters, hidden for 9+ to save height) */}
                {!isDenseChapters && (
                  <div
                    className={cn(
                      "flex items-center gap-3 rounded-2xl border border-indigo-500/20 bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-pink-500/10 dark:from-indigo-500/15 dark:via-purple-500/15 dark:to-pink-500/15",
                      isCompactChapters ? "px-3 py-1.5" : "px-3.5 py-2.5"
                    )}
                  >
                    <motion.div
                      animate={prefersReduced ? {} : { y: [0, -4, 0] }}
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { duration: 3.2, repeat: Infinity, ease: "easeInOut" }
                      }
                      className="shrink-0"
                    >
                      <Genie
                        pose="mid"
                        className={isCompactChapters ? "h-10 w-10" : "h-14 w-14 sm:h-16 sm:w-16"}
                      />
                    </motion.div>
                    <div
                      className={cn(
                        "relative rounded-2xl border border-indigo-500/25 bg-background/85 font-bold text-foreground shadow-2xs backdrop-blur-xs",
                        isCompactChapters ? "px-3 py-1.5 text-xs" : "px-3.5 py-2 text-xs sm:text-sm"
                      )}
                    >
                      Which chapters should I quiz you on? ✨
                    </div>
                  </div>
                )}

                {/* Chapter Cards */}
                <div
                  className={cn(
                    "rounded-xl border border-border/70 bg-muted/35 space-y-2",
                    isCompactChapters ? "p-2.5" : "p-3"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-primary" /> Chapters Included ({selectedChapterIds.size}/{chapters.length})
                    </Label>
                    {chapters.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleAllChapters}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {selectedChapterIds.size === chapters.length ? "Clear all" : "Select all"}
                      </button>
                    )}
                  </div>

                  {chapters.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">
                      No chapters found yet. Upload course materials in My Courses first.
                    </p>
                  ) : (
                    <div data-testid="chapter-cards-grid" className={chapterGridClass}>
                      {chapters.map((chap, idx) => {
                        const checked = selectedChapterIds.has(chap.id);
                        const palette = CHAPTER_CARD_PALETTE[idx % CHAPTER_CARD_PALETTE.length]!;
                        const fullLabel = formatChapterLabel(chap);
                        const metaParts: string[] = [];
                        if (chap.slideCount && chap.slideCount > 0) {
                          metaParts.push(`${chap.slideCount} ${chap.slideCount === 1 ? "slide" : "slides"}`);
                        } else if (chap.topics.length > 0) {
                          metaParts.push(`${chap.topics.length} ${chap.topics.length === 1 ? "topic" : "topics"}`);
                        }
                        if (chap.durationMinutes > 0) {
                          metaParts.push(`~${chap.durationMinutes}m`);
                        }

                        return (
                          <motion.div
                            key={chap.id}
                            role="button"
                            tabIndex={0}
                            aria-pressed={checked}
                            title={fullLabel}
                            onClick={() => toggleChapter(chap.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleChapter(chap.id);
                              }
                            }}
                            whileHover={prefersReduced ? {} : { y: -2 }}
                            whileTap={prefersReduced ? {} : { scale: 0.99 }}
                            className={cn(
                              "flex w-full min-w-0 cursor-pointer items-center justify-between text-left transition-all outline-none focus-visible:ring-2",
                              isCompactChapters
                                ? "gap-2 rounded-xl border-2 p-2"
                                : "gap-3 rounded-2xl border-2 p-3",
                              palette.ring,
                              checked ? palette.active : palette.inactive
                            )}
                          >
                            <div className={cn("flex items-center min-w-0", isCompactChapters ? "gap-2" : "gap-3")}>
                              <span
                                className={cn(
                                  "grid shrink-0 place-items-center bg-gradient-to-br font-extrabold text-white shadow-sm",
                                  isCompactChapters
                                    ? "h-7 w-7 rounded-lg text-xs"
                                    : "h-10 w-10 rounded-xl text-sm",
                                  palette.badge
                                )}
                              >
                                {chap.chapterNumber || idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p
                                  title={fullLabel}
                                  className={cn(
                                    "font-bold text-foreground truncate",
                                    isCompactChapters ? "text-xs leading-snug" : "text-sm"
                                  )}
                                >
                                  {fullLabel}
                                </p>
                                {metaParts.length > 0 && (
                                  <p className={cn("text-muted-foreground truncate", isCompactChapters ? "text-[11px]" : "text-xs")}>
                                    {metaParts.join(" · ")}
                                  </p>
                                )}
                              </div>
                            </div>

                            <AnimatePresence initial={false}>
                              {checked && (
                                <motion.span
                                  initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
                                  animate={{ scale: 1, rotate: 0 }}
                                  exit={prefersReduced ? {} : { scale: 0, rotate: 20 }}
                                  className={cn(
                                    "grid shrink-0 place-items-center rounded-full text-white shadow-sm",
                                    isCompactChapters ? "h-5 w-5" : "h-6 w-6",
                                    palette.checkBg
                                  )}
                                >
                                  <Check className={isCompactChapters ? "h-3 w-3 stroke-[3]" : "h-3.5 w-3.5 stroke-[3]"} />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </motion.div>
                        );
                      })}
                    </div>
                  )}

                  {chapters.length > 0 && selectedChapterIds.size === 0 && (
                    <p className="text-xs font-medium text-destructive">
                      Select at least one chapter to continue.
                    </p>
                  )}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="step-2"
                initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? {} : { opacity: 0, x: 16 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="space-y-2.5"
              >
                {/* Number of Questions (1-30) — TOP */}
                <div className="rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor="modal-quiz-question-count"
                      className="text-xs uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5"
                    >
                      <HelpCircle className="h-3.5 w-3.5 text-primary" /> Number of Questions
                    </Label>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                          countMood.badgeClass
                        )}
                      >
                        {countMood.label}
                      </span>
                      <span className="text-2xl font-extrabold tabular-nums leading-none bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 bg-clip-text text-transparent">
                        {questionCount}
                      </span>
                    </div>
                  </div>
                  <input
                    id="modal-quiz-question-count"
                    type="range"
                    min={MIN_QUIZ_QUESTIONS}
                    max={MAX_QUIZ_QUESTIONS}
                    value={questionCount}
                    aria-label="Number of questions"
                    onChange={(e) => setQuestionCount(clampQuizQuestionCount(Number(e.target.value)))}
                    style={{
                      background: `linear-gradient(to right, #6366f1 0%, #a855f7 ${sliderPercent}%, rgba(148,163,184,0.28) ${sliderPercent}%, rgba(148,163,184,0.28) 100%)`,
                    }}
                    className="h-3 w-full cursor-pointer appearance-none rounded-full accent-purple-500"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground leading-none">
                    <span>1</span>
                    <span>15</span>
                    <span>Max 30</span>
                  </div>
                </div>

                {/* Question Type — 4 compact cards in 1 row (2x2 on mobile) */}
                <div className="rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5 space-y-2">
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Question Type
                  </Label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {QUIZ_TYPE_OPTIONS.map((opt) => {
                      const active = quizType === opt.value;
                      const style = QUESTION_TYPE_CARD_STYLES[opt.value];
                      return (
                        <motion.div
                          key={opt.value}
                          role="button"
                          tabIndex={0}
                          aria-pressed={active}
                          onClick={() => setQuizType(opt.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setQuizType(opt.value);
                            }
                          }}
                          whileHover={prefersReduced ? {} : { y: -2 }}
                          whileTap={prefersReduced ? {} : { scale: 0.99 }}
                          className={cn(
                            "relative cursor-pointer rounded-2xl border-2 p-2.5 text-left transition-all outline-none focus-visible:ring-2",
                            style.focusRing,
                            active ? style.activeClass : style.inactiveClass
                          )}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span
                              className={cn(
                                "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-base",
                                style.emojiBg
                              )}
                            >
                              {opt.emoji}
                            </span>
                            {active && (
                              <motion.span
                                initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
                                animate={{ scale: 1, rotate: 0 }}
                                className={cn(
                                  "grid h-5 w-5 shrink-0 place-items-center rounded-full text-white shadow-sm",
                                  style.checkBg
                                )}
                              >
                                <Check className="h-3 w-3 stroke-[3]" />
                              </motion.span>
                            )}
                          </div>
                          <div className="mt-1.5 font-bold text-foreground text-xs leading-snug">
                            {opt.shortLabel}
                          </div>
                          <div className="text-[11px] text-muted-foreground leading-tight truncate">
                            {opt.subtitle}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                {/* Difficulty — 3 compact cards in 1 row */}
                <div className="rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5 space-y-2">
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Difficulty
                  </Label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {QUIZ_DIFFICULTY_OPTIONS.map((opt) => {
                      const active = difficulty === opt.value;
                      return (
                        <motion.div
                          key={opt.value}
                          role="button"
                          tabIndex={0}
                          aria-pressed={active}
                          onClick={() => setDifficulty(opt.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setDifficulty(opt.value);
                            }
                          }}
                          whileHover={prefersReduced ? {} : { y: -2 }}
                          whileTap={prefersReduced ? {} : { scale: 0.99 }}
                          className={cn(
                            "relative cursor-pointer rounded-2xl border-2 p-2.5 text-left transition-all outline-none focus-visible:ring-2",
                            opt.focusRing,
                            active ? opt.activeClass : opt.inactiveClass
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={cn(
                                  "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-base",
                                  opt.emojiBg
                                )}
                              >
                                {opt.emoji}
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-foreground text-xs sm:text-sm leading-snug">
                                  {opt.label}
                                </div>
                                <div className="text-[11px] text-muted-foreground leading-tight">
                                  {opt.description}
                                </div>
                              </div>
                            </div>

                            {active && (
                              <motion.span
                                initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
                                animate={{ scale: 1, rotate: 0 }}
                                className={cn(
                                  "grid h-5 w-5 shrink-0 place-items-center rounded-full text-white shadow-sm",
                                  opt.checkBg
                                )}
                              >
                                <Check className="h-3 w-3 stroke-[3]" />
                              </motion.span>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Fixed Footer */}
        <DialogFooter className="shrink-0 border-t border-border/60 px-5 py-2.5 bg-background flex-row items-center justify-between gap-2 sm:justify-between">
          {step === 1 ? (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="magic"
                disabled={!canProceedStep1}
                onClick={() => setStep(2)}
                className="gap-1.5"
              >
                Next
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isGenerating}
                onClick={() => setStep(1)}
                className="gap-1.5"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                variant="magic"
                disabled={isGenerating || !canProceedStep1}
                onClick={handleSubmit}
                className="gap-1.5"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Quiz...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Quiz
                  </>
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
