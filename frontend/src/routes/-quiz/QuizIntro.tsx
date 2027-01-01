import { useEffect, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  CalendarClock,
  HelpCircle,
  History,
  Loader2,
  Plus,
  Sparkles,
  Star,
  Trophy,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { CoursePicker } from "@/components/CoursePicker";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import type { Course } from "@/lib/api/types";
import type { SavedQuizScore } from "@/lib/courses-util";
import { ModeSelector, type QuizMode, type TimedDuration } from "./ModeSelector";
import { SoundToggle } from "./SoundToggle";
import { getCourseTheme } from "./courseTheme";
import { cn } from "@/lib/utils";

export interface QuizIntroCourseQuizOption {
  kitId: string;
  label: string;
  questionCount: number;
}

export interface QuizIntroProps {
  userName: string;
  courseName: string;
  chapterLabel?: string;
  chapterNames?: string[];
  courses: Course[];
  selectedCourseId: string;
  onChangeCourse: (courseId: string) => void;
  questionCount: number;
  quizTypeLabel: string;
  difficultyLabel?: string;
  estimatedMinutes: number;
  streak: number;
  xp: number;
  daysLeft: number | null;
  mode: QuizMode | null;
  duration: TimedDuration;
  muted: boolean;
  isLoading?: boolean;
  courseHasContent?: boolean;
  isGeneratingQuiz?: boolean;
  onGenerateQuiz?: () => void;
  courseQuizzes?: QuizIntroCourseQuizOption[];
  selectedKitId?: string | null;
  onSelectQuizKit?: (kitId: string) => void;
  pastScores?: SavedQuizScore[];
  onSelectMode: (mode: QuizMode) => void;
  onSelectDuration: (duration: TimedDuration) => void;
  onToggleMute: () => void;
  onPlayClick: () => void;
  onStart: () => void;
  onNewQuiz?: () => void;
  onOpenHistory?: () => void;
}

const GENIE_TIPS = [
  "Trust your first instinct — your brain remembers more than you think!",
  "Don't stress, every mistake is a lesson that sticks.",
  "Read the whole question carefully before locking in your answer.",
  "Active recall builds stronger memory than re-reading notes.",
];

export function QuizIntro({
  userName,
  courseName,
  chapterLabel = "Chapter review",
  chapterNames,
  courses,
  selectedCourseId,
  onChangeCourse,
  questionCount,
  quizTypeLabel,
  difficultyLabel,
  estimatedMinutes,
  streak,
  xp,
  daysLeft,
  mode,
  duration,
  muted,
  isLoading = false,
  courseHasContent = true,
  isGeneratingQuiz = false,
  onGenerateQuiz,
  courseQuizzes = [],
  selectedKitId,
  onSelectQuizKit,
  pastScores = [],
  onSelectMode,
  onSelectDuration,
  onToggleMute,
  onPlayClick,
  onStart,
  onNewQuiz,
  onOpenHistory,
}: QuizIntroProps) {
  const prefersReduced = useReducedMotion();
  const theme = useMemo(() => getCourseTheme(courseName), [courseName]);
  const CourseIcon = theme.Icon;

  const headline = useMemo(() => {
    const firstName = userName.trim().split(/\s+/)[0] || "Scholar";
    const options = [
      "Ready to test your brain? 🧠",
      "Let's see what you've learned! ✨",
      `Time to level up, ${firstName}! 🚀`,
      "Your Genie believes in you! 🧞",
    ];
    return options[Math.floor(Math.random() * options.length)];
  }, [userName]);

  const genieCourseSpeech = useMemo(() => {
    const lines = [
      `Let's master ${courseName} together! ✨`,
      `${courseName} won't know what hit it! 💥`,
      `Time to prove your ${courseName} skills 🧠`,
    ];
    return lines[Math.floor(Math.random() * lines.length)]!;
  }, [courseName]);

  const tip = useMemo(() => GENIE_TIPS[Math.floor(Math.random() * GENIE_TIPS.length)], []);

  // Enter key starts the quiz unless user is interacting with a select or link
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLoading || questionCount === 0) return;
      if (e.key !== "Enter") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA" || tag === "A") {
        return;
      }
      e.preventDefault();
      onStart();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLoading, questionCount, onStart]);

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
          {/* Dedicated decorative layer so blobs clip cleanly without clipping interactive controls */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-t-2xl"
          >
            {/* Soft animated background blobs */}
            <div
              className={cn(
                "pointer-events-none absolute -top-12 -right-12 h-44 w-44 rounded-full blur-3xl",
                theme.glowBg,
                !prefersReduced && "animate-pulse",
              )}
            />
            <div
              className={cn(
                "pointer-events-none absolute -bottom-14 -left-10 h-40 w-40 rounded-full blur-3xl opacity-70",
                theme.glowBg,
              )}
            />
          </div>

          {/* Top utility row: Today's quiz + Change course + Mute */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground backdrop-blur-xs">
              <Sparkles className="h-3 w-3 text-indigo-500" aria-hidden="true" />
              Today&apos;s quiz
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {onNewQuiz && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onPlayClick();
                    onNewQuiz();
                  }}
                  className="h-8 gap-1 rounded-xl text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New
                </Button>
              )}
              {onOpenHistory && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onPlayClick();
                    onOpenHistory();
                  }}
                  className="h-8 gap-1 rounded-xl text-xs font-semibold"
                >
                  <History className="h-3.5 w-3.5" />
                  History
                </Button>
              )}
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
                theme.gradientBg,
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
                  theme.gradientText,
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
              {isLoading && questionCount === 0 ? (
                <p className="mt-1 text-xs font-semibold text-muted-foreground sm:text-sm">
                  Loading quiz...
                </p>
              ) : questionCount === 0 ? (
                <p className="mt-1 text-xs font-semibold text-muted-foreground sm:text-sm">
                  {courseHasContent ? (
                    <>
                      <bdi>{chapterLabel}</bdi> · No quiz generated yet
                    </>
                  ) : (
                    "No course content yet"
                  )}
                </p>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 sm:justify-start max-w-full">
                    {(chapterNames && chapterNames.length > 0 ? chapterNames : [chapterLabel]).map(
                      (chapName, idx) => (
                        <span
                          key={`${chapName}-${idx}`}
                          title={chapName}
                          className={cn(
                            "inline-flex max-w-full sm:max-w-[220px] items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                            theme.border,
                            theme.badgeBg,
                          )}
                        >
                          <span className="truncate">
                            <bdi>{chapName}</bdi>
                          </span>
                        </span>
                      ),
                    )}
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-muted-foreground sm:text-sm">
                    {questionCount}{" "}
                    {questionCount === 1 ? "question" : "questions"} · {quizTypeLabel}
                    {difficultyLabel ? ` · ${difficultyLabel}` : ""}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8">
          {isLoading && questionCount === 0 ? (
            <div
              data-testid="quiz-loading-screen"
              className="flex flex-col items-center justify-center py-12 text-center"
            >
              <Loader2 className="mb-4 h-8 w-8 animate-spin text-primary" />
              <h2 className="font-display text-lg font-bold text-foreground">Loading Quiz...</h2>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Preparing your latest course questions.
              </p>
            </div>
          ) : questionCount === 0 ? (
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
                      theme.badgeBg,
                    )}
                  >
                    <bdi>
                      {courseHasContent
                        ? genieCourseSpeech
                        : `Add materials to ${courseName} to unlock quizzes!`}
                    </bdi>
                  </div>
                  <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">
                    {courseHasContent ? "No quiz generated yet" : "No content in this course yet"}
                  </h2>
                </div>
              </div>

              <p className="mt-4 max-w-md text-xs text-muted-foreground sm:text-sm">
                {courseHasContent
                  ? `Generate a practice quiz from your ${courseName} chapters and test your recall right here.`
                  : "This course doesn't have any chapters or study materials yet. Add content in My Courses to generate a quiz."}
              </p>

              {/* Motivational Stats */}
              <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <HelpCircle className="mx-auto mb-1 h-4 w-4 text-purple-500" />
                  <div className="text-xs font-bold text-foreground">0 Questions</div>
                  <div className="text-[11px] text-muted-foreground">
                    {courseHasContent ? "Ready to generate" : "Needs content"}
                  </div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Star className="mx-auto mb-1 h-4 w-4 text-yellow-500" />
                  <div className="text-xs font-bold text-foreground">{xp} XP ⭐</div>
                  <div className="text-[11px] text-muted-foreground">Total XP</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <CalendarClock className="mx-auto mb-1 h-4 w-4 text-indigo-500" />
                  <div className="text-xs font-bold text-foreground">
                    ~{estimatedMinutes} min
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Est. Time
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
                {courseHasContent ? (
                  <>
                    <Button
                      type="button"
                      size="lg"
                      disabled={isGeneratingQuiz}
                      onClick={() => {
                        onPlayClick();
                        onGenerateQuiz?.();
                      }}
                      className={cn(
                        "w-full sm:w-auto min-w-[210px] rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] px-7 py-6 text-base font-bold text-white shadow-lg transition-all",
                        !prefersReduced &&
                          !isGeneratingQuiz &&
                          "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]",
                      )}
                    >
                      {isGeneratingQuiz ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Generating Quiz...
                        </>
                      ) : (
                        <>
                          <Sparkles className="mr-2 h-4 w-4" />
                          Generate Quiz
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      asChild
                      onClick={onPlayClick}
                      className="w-full sm:w-auto rounded-xl px-5 py-6 text-sm font-semibold"
                    >
                      <Link to="/flashcards">Not yet, review flashcards</Link>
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
                        "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]",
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
                        theme.badgeBg,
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

              {/* Motivational Stats */}
              <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <HelpCircle className="mx-auto mb-1 h-4 w-4 text-purple-500" />
                  <div className="text-xs font-bold text-foreground">
                    {questionCount} {questionCount === 1 ? "Question" : "Questions"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {quizTypeLabel}
                    {difficultyLabel ? ` · ${difficultyLabel}` : ""}
                  </div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <Star className="mx-auto mb-1 h-4 w-4 text-yellow-500" />
                  <div className="text-xs font-bold text-foreground">{xp} XP ⭐</div>
                  <div className="text-[11px] text-muted-foreground">Total XP</div>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-center">
                  <CalendarClock className="mx-auto mb-1 h-4 w-4 text-indigo-500" />
                  <div className="text-xs font-bold text-foreground">
                    {mode === "timed" ? `${duration} min` : mode === "relax" ? "No limit" : "—"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Time Limit
                  </div>
                </div>
              </div>

              {/* Mode Selection */}
              <div className="mt-6">
                <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Choose your quiz mode
                </div>
                <ModeSelector
                  mode={mode}
                  duration={duration}
                  onSelectMode={onSelectMode}
                  onSelectDuration={onSelectDuration}
                  onPlayClick={onPlayClick}
                />
              </div>

              {/* Action Buttons */}
              <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
                <Button
                  type="button"
                  size="lg"
                  disabled={isGeneratingQuiz || !mode}
                  onClick={onStart}
                  className={cn(
                    "w-full sm:w-auto min-w-[210px] rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] px-7 py-6 text-base font-bold text-white shadow-lg transition-all",
                    !prefersReduced &&
                      !isGeneratingQuiz &&
                      Boolean(mode) &&
                      "hover:scale-[1.03] hover:shadow-[0_0_24px_rgba(99,102,241,0.45)]",
                  )}
                >
                  {isGeneratingQuiz ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Generating Quiz...
                    </>
                  ) : (
                    <>I&apos;m Ready! 🚀</>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  asChild
                  onClick={onPlayClick}
                  className="w-full sm:w-auto rounded-xl px-5 py-6 text-sm font-semibold"
                >
                  <Link to="/flashcards">Not yet, review flashcards</Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </Card>

      {!isLoading && pastScores.length > 0 && (
        <Card className="rounded-2xl border border-border/70 p-5 sm:p-6 shadow-soft">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className={cn("grid h-8 w-8 place-items-center rounded-xl border", theme.border, theme.badgeBg)}>
                <Trophy className="h-4 w-4 text-amber-500" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-foreground">
                  Saved Quiz History
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  <bdi>{courseName}</bdi>
                </p>
              </div>
            </div>
            <span className="inline-flex items-center rounded-full border border-border/70 bg-muted/50 px-2.5 py-0.5 text-[11px] font-bold text-muted-foreground">
              {pastScores.length} Saved
            </span>
          </div>

          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {pastScores.map((ps, idx) => (
              <div
                key={ps.id || idx}
                className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/40 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-foreground">
                    <bdi>{ps.courseName || courseName}</bdi>
                  </span>
                  <span className="ml-2 text-[11px] text-muted-foreground">
                    {new Date(ps.date).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-bold text-primary">
                    {ps.score}/{ps.total} ({ps.percentage}%)
                  </span>
                  <span className="rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    +{ps.xpAwarded} XP
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </motion.div>
  );
}
