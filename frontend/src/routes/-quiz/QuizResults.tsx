import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  RotateCcw,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { ProgressRing } from "@/components/ProgressRing";
import { Button } from "@/components/ui/button";
import type { QuizQuestionResult } from "@/lib/api/types";
import type { SavedQuizScore } from "@/lib/courses-util";
import type { QuizMode } from "./ModeSelector";
import { SoundToggle } from "./SoundToggle";
import { getCourseTheme } from "./courseTheme";
import { cn } from "@/lib/utils";

export interface ResultQuestionItem {
  id: string;
  q: string;
  options?: string[];
}

export interface ResultAnswerSubmission {
  questionId: string;
  selectedOptionIndex?: number | null;
  answerText?: string | null;
}

export interface QuizResultsProps {
  courseName: string;
  score: number;
  total: number;
  xpAwarded: number;
  bestStreak: number;
  averageTimeSeconds: number | null;
  mode: QuizMode;
  isRetryWrongMode: boolean;
  questions: ResultQuestionItem[];
  questionResults: Record<string, QuizQuestionResult>;
  answers: ResultAnswerSubmission[];
  pastScores: SavedQuizScore[];
  kitLang?: string;
  muted: boolean;
  onToggleMute: () => void;
  courseSwitcher?: ReactNode;
  onRetryWrong: (wrongQuestions: ResultQuestionItem[]) => void;
  onTryAgain: () => void;
  onPlayClick: () => void;
}

function getGenieMessage(pct: number): string {
  if (pct >= 90) return "Absolutely legendary! 🏆";
  if (pct >= 70) return "Great job! Almost perfect 🌟";
  if (pct >= 50) return "Good effort! A bit more practice 💪";
  return "Don't give up! Let's review together 📚";
}

function isRtlText(text?: string, langHint?: string): boolean {
  if (langHint === "ar") return true;
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

export function QuizResults({
  courseName,
  score,
  total,
  xpAwarded,
  bestStreak,
  averageTimeSeconds,
  mode,
  isRetryWrongMode,
  questions,
  questionResults,
  answers,
  pastScores,
  kitLang,
  muted,
  onToggleMute,
  courseSwitcher,
  onRetryWrong,
  onTryAgain,
  onPlayClick,
}: QuizResultsProps) {
  const prefersReduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const theme = useMemo(() => getCourseTheme(courseName), [courseName]);
  const CourseIcon = theme.Icon;
  const pct = total > 0 ? Math.round((score / total) * 100) : 0;
  const wrongQuestions = questions.filter((q) => !questionResults[q.id]?.correct);

  // Animated score counter
  const [displayScore, setDisplayScore] = useState(prefersReduced ? score : 0);

  useEffect(() => {
    if (prefersReduced || score <= 0) {
      setDisplayScore(score);
      return;
    }
    let frame = 0;
    const totalFrames = 24;
    const id = window.setInterval(() => {
      frame += 1;
      const next = Math.round((score * frame) / totalFrames);
      setDisplayScore(next);
      if (frame >= totalFrames) {
        window.clearInterval(id);
      }
    }, 28);
    return () => window.clearInterval(id);
  }, [score, prefersReduced]);

  // Lightweight canvas confetti when pct >= 70
  useEffect(() => {
    if (pct < 70 || prefersReduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = canvas.offsetWidth || 640;
    canvas.height = canvas.offsetHeight || 420;

    const colors = ["#4F46E5", "#7C3AED", "#10B981", "#F59E0B", "#FBBF24", "#06B6D4"];
    const pieces = Array.from({ length: 70 }, () => ({
      x: Math.random() * canvas.width,
      y: -Math.random() * canvas.height * 0.5,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.2 + Math.random() * 3.2,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.18,
      color: colors[Math.floor(Math.random() * colors.length)]!,
    }));

    let rafId = 0;
    let tick = 0;
    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (tick < 130) {
        rafId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [pct, prefersReduced]);

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto max-w-2xl"
      dir={isRtlText(questions[0]?.q, kitLang) ? "rtl" : "ltr"}
    >
      {courseSwitcher}

      <Card className="relative flex flex-col items-center overflow-hidden rounded-2xl py-10 text-center shadow-soft">
        <SoundToggle
          muted={muted}
          onToggle={onToggleMute}
          className="absolute end-4 top-4 z-20"
        />
        {pct >= 70 && !prefersReduced && (
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
        )}

        <div
          className={cn(
            "mb-4 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold",
            theme.border,
            theme.badgeBg
          )}
        >
          <CourseIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <bdi>{courseName}</bdi>
          <span>· {isRetryWrongMode ? "Retry complete" : "Quiz complete 🎉"}</span>
        </div>

        <Genie
          pose={pct >= 70 ? "high" : pct >= 40 ? "mid" : "low"}
          className="h-32 w-32"
        />

        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" /> Server Graded &amp; Saved
        </div>

        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
          {isRetryWrongMode ? "Retry wrong complete!" : getGenieMessage(pct)}
        </h1>

        <div className="my-6">
          <ProgressRing value={pct}>
            <div className="font-display text-4xl font-semibold tabular-nums">
              {displayScore}/{total}
            </div>
          </ProgressRing>
        </div>

        <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-[#10B981]/15 p-3 text-emerald-700 dark:text-emerald-300">
            <div className="font-display text-2xl font-semibold">{score}</div>
            <div className="text-xs font-bold">Correct</div>
          </div>
          <div className="rounded-xl bg-[#F43F5E]/15 p-3 text-rose-700 dark:text-rose-300">
            <div className="font-display text-2xl font-semibold">
              {Math.max(0, total - score)}
            </div>
            <div className="text-xs font-bold">Wrong</div>
          </div>
          <div className="rounded-xl bg-amber-500/15 p-3 text-amber-700 dark:text-amber-300">
            <div className="inline-flex items-center gap-1 font-display text-2xl font-semibold">
              <Flame className="h-5 w-5" />
              {bestStreak}
            </div>
            <div className="text-xs font-bold">Best Streak</div>
          </div>
          <div className="rounded-xl bg-[#FBBF24]/20 p-3 text-amber-800 dark:text-amber-300">
            <div className="font-display text-2xl font-semibold">+{xpAwarded}</div>
            <div className="text-xs font-bold">XP Earned</div>
          </div>
        </div>

        {mode === "timed" && averageTimeSeconds !== null && (
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <Clock className="h-3.5 w-3.5" />
            <span>Average time per question: {averageTimeSeconds.toFixed(1)}s</span>
          </div>
        )}

        {/* Share-style summary card */}
        <div
          className={cn(
            "mt-5 flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-start",
            theme.border,
            theme.badgeBg
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-xs",
                theme.gradientBg
              )}
            >
              <CourseIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-foreground">
                <bdi>{courseName}</bdi>
              </div>
              <div className="text-xs text-muted-foreground">
                Score {score}/{total} ({pct}%) · Best streak {bestStreak}
                {mode === "timed" && averageTimeSeconds !== null
                  ? ` · Avg ${averageTimeSeconds.toFixed(1)}s`
                  : ""}
              </div>
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const summary = `${courseName} Quiz — ${score}/${total} (${pct}%) | Best streak: ${bestStreak}${
                mode === "timed" && averageTimeSeconds !== null
                  ? ` | Avg time: ${averageTimeSeconds.toFixed(1)}s`
                  : ""
              }`;
              navigator.clipboard?.writeText(summary).catch(() => {});
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }}
            className="gap-1.5 bg-background/80 text-xs font-semibold"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy summary</span>
              </>
            )}
          </Button>
        </div>

        {wrongQuestions.length > 0 && (
          <div
            className="mt-6 w-full rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-left"
            data-testid="wrong-answers-review"
          >
            <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              <span>Review Wrong Answers ({wrongQuestions.length})</span>
            </div>
            <div className="space-y-3">
              {wrongQuestions.map((wq) => {
                const res = questionResults[wq.id];
                const userAns = answers.find((a) => a.questionId === wq.id);
                const userAnswerDisplay =
                  userAns?.answerText ||
                  (userAns?.selectedOptionIndex != null && wq.options
                    ? wq.options[userAns.selectedOptionIndex]
                    : "Unanswered / Time ran out");
                const correctAnswerDisplay =
                  res?.correctAnswerText ||
                  (res?.correctOptionIndex != null && wq.options
                    ? wq.options[res.correctOptionIndex]
                    : "N/A");
                return (
                  <div
                    key={wq.id}
                    className="space-y-1.5 rounded-lg border border-border/60 bg-background p-3 text-xs"
                    dir={isRtlText(wq.q, kitLang) ? "rtl" : "ltr"}
                  >
                    <div className="font-bold text-foreground">{wq.q}</div>
                    <div className="text-rose-600 dark:text-rose-400">
                      Your answer: <span className="font-semibold">{userAnswerDisplay}</span>
                    </div>
                    <div className="text-emerald-600 dark:text-emerald-400">
                      Correct answer:{" "}
                      <span className="font-semibold">{correctAnswerDisplay}</span>
                    </div>
                    {res?.explanation && (
                      <div className="leading-relaxed text-muted-foreground">
                        {res.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {pastScores.length > 1 && (
          <div className="mt-6 w-full rounded-xl border border-border bg-card/60 p-4 text-left">
            <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <span>Recent Saved Quizzes</span>
              <span>{pastScores.length} Recorded</span>
            </div>
            <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
              {pastScores.slice(0, 4).map((ps, idx) => (
                <div
                  key={ps.id || idx}
                  className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      {ps.courseName || "Practice Quiz"}
                    </span>
                    <span className="ml-2 text-[10px] text-muted-foreground">
                      {new Date(ps.date).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-primary">
                      {ps.score}/{ps.total} ({ps.percentage}%)
                    </span>
                    <span className="text-[10px] font-bold text-amber-500">
                      +{ps.xpAwarded} XP
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {wrongQuestions.length > 0 && (
            <Button
              variant="destructive"
              data-testid="retry-wrong-only"
              onClick={() => {
                onPlayClick();
                onRetryWrong(wrongQuestions);
              }}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" /> Retry Wrong Only (
              {wrongQuestions.length})
            </Button>
          )}
          <Button
            variant="magic"
            onClick={() => {
              onPlayClick();
              onTryAgain();
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" /> Try again
          </Button>
          <Button variant="outline" asChild onClick={onPlayClick}>
            <Link to="/flashcards">
              <BookOpen className="mr-1.5 h-4 w-4" /> Review flashcards
            </Link>
          </Button>
          <Button variant="ghost" asChild onClick={onPlayClick}>
            <Link to="/dashboard">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Back to Study
            </Link>
          </Button>
        </div>
      </Card>
    </motion.div>
  );
}
