import { useEffect, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  CalendarClock,
  Flame,
  Layers,
  Loader2,
  Sparkles,
  Star,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { CoursePicker } from "@/components/CoursePicker";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import type { Course } from "@/lib/api/types";
import { SoundToggle } from "@/routes/-quiz/SoundToggle";
import { getCourseTheme } from "@/routes/-quiz/courseTheme";
import { cn } from "@/lib/utils";

export interface FlashcardIntroProps {
  userName: string;
  courseName: string;
  chapterLabel?: string;
  courses: Course[];
  selectedCourseId: string;
  onChangeCourse: (courseId: string) => void;
  cardCount: number;
  dueCount?: number;
  estimatedMinutes: number;
  streak: number;
  xp: number;
  muted: boolean;
  isLoading?: boolean;
  courseHasContent?: boolean;
  onOpenGenerateModal: () => void;
  onToggleMute: () => void;
  onPlayClick: () => void;
  onStart: () => void;
}

const ACTIVE_RECALL_TIPS = [
  "Active recall forces your brain to retrieve memories — making every flip 3x stronger than re-reading!",
  "Say the answer out loud or in your head before flipping to maximize active recall.",
  "Rate cards honestly! Marking tough cards 'Again' or 'Hard' trains your memory right before you forget.",
  "Short, focused flashcard sessions with active recall beat hours of passive highlighting.",
];

export function FlashcardIntro({
  userName,
  courseName,
  chapterLabel = "All chapters",
  courses,
  selectedCourseId,
  onChangeCourse,
  cardCount,
  dueCount = 0,
  estimatedMinutes,
  streak,
  xp,
  muted,
  isLoading = false,
  courseHasContent = true,
  onOpenGenerateModal,
  onToggleMute,
  onPlayClick,
  onStart,
}: FlashcardIntroProps) {
  const prefersReduced = useReducedMotion();
  const theme = useMemo(() => getCourseTheme(courseName), [courseName]);
  const CourseIcon = theme.Icon;

  const headline = useMemo(() => {
    const firstName = userName.trim().split(/\s+/)[0] || "Scholar";
    const options = [
      "Ready for active recall? 🧠",
      "Let's lock these concepts in! ✨",
      `Time to sharpen your memory, ${firstName}! 🚀`,
      "Your Genie believes in you! 🧞",
    ];
    return options[Math.floor(Math.random() * options.length)];
  }, [userName]);

  const genieCourseSpeech = useMemo(() => {
    const lines = [
      `Let's master ${courseName} together! ✨`,
      `${courseName} cards are ready for you! 💥`,
      `Build lasting ${courseName} recall 🧠`,
    ];
    return lines[Math.floor(Math.random() * lines.length)]!;
  }, [courseName]);

  const tip = useMemo(
    () => ACTIVE_RECALL_TIPS[Math.floor(Math.random() * ACTIVE_RECALL_TIPS.length)],
    []
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLoading || cardCount === 0) return;
      if (e.key !== "Enter") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA" || tag === "A" || tag === "BUTTON") {
        return;
      }
      e.preventDefault();
      onStart();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLoading, cardCount, onStart]);

  const courseLetters = useMemo(() => Array.from(courseName), [courseName]);

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto max-w-2xl space-y-4"
    >
      <Card className="relative rounded-2xl border border-border/70 p-0 shadow-soft">
        {/* Course Hero Banner */}
        <div className={cn("relative border-b px-6 pb-6 pt-6 sm:px-8 sm:pt-7", theme.border)}>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-t-2xl"
          >
            <div
              className={cn(
                "pointer-events-none absolute -top-12 -right-12 h-44 w-44 rounded-full blur-3xl",
                theme.glowBg,
                !prefersReduced && "animate-pulse"
              )}
            />
            <div
              className={cn(
                "pointer-events-none absolute -bottom-14 -left-10 h-40 w-40 rounded-full blur-3xl opacity-70",
                theme.glowBg
              )}
            />
          </div>

          {/* Top utility row: TODAY'S FLASHCARDS + Change course + Sound */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground backdrop-blur-xs">
              <Sparkles className="h-3 w-3 text-indigo-500" aria-hidden="true" />
              Today&apos;s flashcards
            </span>

            <div className="flex items-center gap-2">
              <CoursePicker
                courses={courses}
                selectedCourseId={selectedCourseId}
                onSelectCourse={onChangeCourse}
              />
              <SoundToggle muted={muted} onToggle={onToggleMute} />
            </div>
          </div>

          {/* Course Icon Badge + Big Bold Gradient Course Name */}
          <div className="relative z-10 mt-5 flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-start sm:gap-4">
            <div
              className={cn(
                "flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md",
                theme.gradientBg
              )}
            >
              <CourseIcon className="h-6 w-6" aria-hidden="true" />
              <span className="mt-0.5 text-[10px] font-extrabold tracking-wider opacity-90">
                {theme.initials}
              </span>
            </div>

            <div className="mt-3 sm:mt-0 min-w-0 flex-1">
              <h1
                className={cn(
                  "font-display text-2xl font-extrabold tracking-tight sm:text-4xl bg-gradient-to-r bg-clip-text text-transparent",
                  theme.gradientText
                )}
              >
                <bdi>
                  {prefersReduced
                    ? courseName
                    : courseLetters.map((char, idx) => (
                        <motion.span
                          key={`${courseName}-${idx}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.25,
                            delay: Math.min(idx * 0.025, 0.45),
                          }}
                          className="inline-block whitespace-pre"
                        >
                          {char}
                        </motion.span>
                      ))}
                </bdi>
              </h1>
              <p className="mt-1 text-xs font-semibold text-muted-foreground sm:text-sm">
                {isLoading && cardCount === 0 ? (
                  "Loading flashcards..."
                ) : cardCount === 0 ? (
                  courseHasContent ? (
                    <>
                      <bdi>{chapterLabel}</bdi> · No flashcards generated yet
                    </>
                  ) : (
                    "No course content yet"
                  )
                ) : (
                  <>
                    <bdi>{chapterLabel}</bdi> · {cardCount}{" "}
                    {cardCount === 1 ? "card" : "cards"}
                    {dueCount > 0 ? ` · ${dueCount} due today` : ""}
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8">
          {isLoading && cardCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="mb-4 h-8 w-8 animate-spin text-primary" />
              <h2 className="font-display text-lg font-bold text-foreground">Loading Flashcards...</h2>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Preparing your active-recall deck.
              </p>
            </div>
          ) : cardCount === 0 ? (
            <div className="flex flex-col items-center text-center">
              <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-center sm:gap-4">
                <motion.div
                  animate={prefersReduced ? {} : { y: [0, -7, 0] }}
                  transition={
                    prefersReduced
                      ? { duration: 0 }
                      : { duration: 3.4, repeat: Infinity, ease: "easeInOut" }
                  }
                >
                  <Genie
                    pose={courseHasContent ? "mid" : "low"}
                    className="h-24 w-24 sm:h-28 sm:w-28"
                  />
                </motion.div>

                <div className="max-w-sm space-y-2 text-center sm:text-start">
                  <div
                    className={cn(
                      "inline-block rounded-2xl border px-3.5 py-2 text-xs font-bold shadow-2xs",
                      theme.border,
                      theme.badgeBg
                    )}
                  >
                    <bdi>
                      {courseHasContent
                        ? genieCourseSpeech
                        : `Add materials to ${courseName} to unlock flashcards!`}
                    </bdi>
                  </div>
                  <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">
                    {courseHasContent ? "No flashcards generated yet" : "No content in this course yet"}
                  </h2>
                </div>
              </div>

              <div className="mt-3 inline-flex max-w-md items-center gap-2 rounded-2xl border border-indigo-500/25 bg-indigo-500/10 px-4 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                <span>
                  <strong>Genie tip:</strong> {tip}
                </span>
              </div>

              {/* Motivational Stats */}
              <div className="mt-6 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Layers className="mx-auto mb-1 h-4 w-4 text-purple-500" />
                  <div className="text-xs font-bold text-foreground">0 Cards</div>
                  <div className="text-[11px] text-muted-foreground">
                    {courseHasContent ? "Ready to generate" : "Needs content"}
                  </div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Flame className="mx-auto mb-1 h-4 w-4 text-amber-500" />
                  <div className="text-xs font-bold text-foreground">
                    {streak} {streak === 1 ? "day" : "days"} 🔥
                  </div>
                  <div className="text-[11px] text-muted-foreground">Day Streak</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Star className="mx-auto mb-1 h-4 w-4 text-yellow-500" />
                  <div className="text-xs font-bold text-foreground">{xp} XP ⭐</div>
                  <div className="text-[11px] text-muted-foreground">Total XP</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <CalendarClock className="mx-auto mb-1 h-4 w-4 text-indigo-500" />
                  <div className="text-xs font-bold text-foreground">~{estimatedMinutes} min</div>
                  <div className="text-[11px] text-muted-foreground">Est. Time</div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
                {courseHasContent ? (
                  <>
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => {
                        onPlayClick();
                        onOpenGenerateModal();
                      }}
                      className={cn(
                        "w-full sm:w-auto min-w-[210px] rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] px-7 py-6 text-base font-bold text-white shadow-lg transition-all",
                        !prefersReduced &&
                          "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]"
                      )}
                    >
                      <Sparkles className="mr-2 h-4 w-4" />
                      Generate Cards
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      asChild
                      onClick={onPlayClick}
                      className="w-full sm:w-auto rounded-xl px-5 py-6 text-sm font-semibold"
                    >
                      <Link to="/quiz">Take a quiz instead</Link>
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="lg"
                    asChild
                    onClick={onPlayClick}
                    className={cn(
                      "w-full sm:w-auto min-w-[210px] rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] px-7 py-6 text-base font-bold text-white shadow-lg transition-all",
                      !prefersReduced &&
                        "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]"
                    )}
                  >
                    <Link to="/courses">
                      <BookOpen className="mr-2 h-4 w-4" />
                      Add content in My Courses
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Genie + Speech Bubble + Motivational Headline */}
              <div className="flex flex-col items-center text-center">
                <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-center sm:gap-4">
                  <motion.div
                    animate={prefersReduced ? {} : { y: [0, -7, 0] }}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { duration: 3.4, repeat: Infinity, ease: "easeInOut" }
                    }
                  >
                    <Genie pose="mid" className="h-24 w-24 sm:h-28 sm:w-28" />
                  </motion.div>

                  <div className="max-w-sm space-y-2 text-center sm:text-start">
                    <div
                      className={cn(
                        "inline-block rounded-2xl border px-3.5 py-2 text-xs font-bold shadow-2xs",
                        theme.border,
                        theme.badgeBg
                      )}
                    >
                      <bdi>{genieCourseSpeech}</bdi>
                    </div>
                    <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">
                      {headline}
                    </h2>
                  </div>
                </div>

                {/* Genie Tip Speech Bubble */}
                <div className="mt-3 inline-flex max-w-md items-center gap-2 rounded-2xl border border-indigo-500/25 bg-indigo-500/10 px-4 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span>
                    <strong>Genie tip:</strong> {tip}
                  </span>
                </div>
              </div>

              {/* Four Stat Boxes */}
              <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Layers className="mx-auto mb-1 h-4 w-4 text-purple-500" />
                  <div className="text-xs font-bold text-foreground">
                    {cardCount} {cardCount === 1 ? "Card" : "Cards"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Active Recall</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Flame className="mx-auto mb-1 h-4 w-4 text-amber-500" />
                  <div className="text-xs font-bold text-foreground">
                    {streak} {streak === 1 ? "day" : "days"} 🔥
                  </div>
                  <div className="text-[11px] text-muted-foreground">Day Streak</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Star className="mx-auto mb-1 h-4 w-4 text-yellow-500" />
                  <div className="text-xs font-bold text-foreground">{xp} XP ⭐</div>
                  <div className="text-[11px] text-muted-foreground">Total XP</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <CalendarClock className="mx-auto mb-1 h-4 w-4 text-indigo-500" />
                  <div className="text-xs font-bold text-foreground">~{estimatedMinutes} min</div>
                  <div className="text-[11px] text-muted-foreground">Est. Time</div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
                <Button
                  type="button"
                  size="lg"
                  onClick={onStart}
                  className={cn(
                    "w-full sm:w-auto min-w-[210px] rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] px-7 py-6 text-base font-bold text-white shadow-lg transition-all",
                    !prefersReduced &&
                      "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]"
                  )}
                >
                  Start Flashcards 🚀
                </Button>

                {courseHasContent && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      onPlayClick();
                      onOpenGenerateModal();
                    }}
                    className="w-full sm:w-auto rounded-xl px-5 py-6 text-sm font-semibold"
                  >
                    <Sparkles className="mr-1.5 h-4 w-4" />
                    Generate More
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </Card>
    </motion.div>
  );
}
