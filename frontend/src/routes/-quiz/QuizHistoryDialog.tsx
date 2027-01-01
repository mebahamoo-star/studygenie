import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SavedQuizReviewItem } from "@/lib/courses-util";
import { formatQuizTypeLabel, type QuizQuestionType } from "./QuizTypeSelector";
import { formatQuizDifficultyLabel } from "./GenerateQuizDialog";

export interface QuizHistoryScoreSummary {
  score: number;
  total: number;
  percentage: number;
}

export interface QuizHistoryEntry {
  id: string;
  quizId?: string;
  title?: string;
  courseName?: string;
  date?: string;
  kitId?: string | null;
  chapters?: string[];
  questionCount: number;
  quizType?: string;
  difficulty?: string;
  score?: number;
  total?: number;
  percentage?: number;
  latestScore?: QuizHistoryScoreSummary;
  bestScore?: QuizHistoryScoreSummary;
  attemptCount?: number;
  questions?: Array<{
    id: string;
    type?: string;
    q: string;
    options?: string[];
    correctOptionIndex?: number;
    correctAnswerText?: string | null;
    explanation?: string;
    chapter?: string;
  }>;
  reviewItems?: SavedQuizReviewItem[];
}

export interface QuizHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courseName: string;
  entries: QuizHistoryEntry[];
  isLoading?: boolean;
  retakingId?: string | null;
  onRetake: (entry: QuizHistoryEntry) => Promise<void> | void;
}

function formatHistoryTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d
    .toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

export function QuizHistoryDialog({
  open,
  onOpenChange,
  courseName,
  entries,
  isLoading = false,
  retakingId = null,
  onRetake,
}: QuizHistoryDialogProps) {
  const [reviewEntry, setReviewEntry] = useState<QuizHistoryEntry | null>(null);

  useEffect(() => {
    if (!open) {
      setReviewEntry(null);
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col p-0 overflow-hidden w-screen h-[100dvh] max-w-none max-h-[100dvh] rounded-none sm:w-[min(720px,94vw)] sm:max-w-[min(720px,94vw)] sm:h-auto sm:max-h-[88vh] sm:rounded-2xl gap-0">
        <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-3.5 text-left">
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <History className="h-5 w-5 text-primary shrink-0" />
              {reviewEntry ? "Review Quiz" : "Previous Quizzes"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs sm:text-sm text-muted-foreground">
            {reviewEntry ? (
              <>
                Reviewing answers for{" "}
                <span className="font-semibold text-foreground">{courseName}</span>
                {reviewEntry.date ? ` · ${new Date(reviewEntry.date).toLocaleDateString()}` : ""}
              </>
            ) : (
              <>
                Saved quizzes for{" "}
                <span className="font-semibold text-foreground">{courseName}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
          {reviewEntry ? (
            reviewEntry.reviewItems && reviewEntry.reviewItems.length > 0 ? (
              <div className="space-y-2.5">
                {reviewEntry.reviewItems.map((item, idx) => (
                  <div
                    key={item.questionId || idx}
                    className={cn(
                      "rounded-xl border p-3.5 text-xs space-y-1.5",
                      item.correct
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-rose-500/30 bg-rose-500/5"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm text-foreground leading-snug">
                        {idx + 1}. {item.question}
                      </div>
                      {item.correct ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-500 mt-0.5" />
                      )}
                    </div>
                    <div className="text-muted-foreground">
                      Your answer:{" "}
                      <span className="font-semibold text-foreground">{item.userAnswer}</span>
                    </div>
                    <div className="text-emerald-600 dark:text-emerald-400">
                      Correct answer:{" "}
                      <span className="font-semibold">{item.correctAnswer}</span>
                    </div>
                    {item.explanation && (
                      <div className="text-muted-foreground leading-relaxed pt-0.5">
                        {item.explanation}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : reviewEntry.questions && reviewEntry.questions.length > 0 ? (
              <div className="space-y-2.5">
                {reviewEntry.questions.map((qItem, idx) => (
                  <div
                    key={qItem.id || idx}
                    className="rounded-xl border border-border/70 bg-muted/35 p-3.5 text-xs space-y-1"
                  >
                    <div className="font-bold text-sm text-foreground">
                      {idx + 1}. {qItem.q}
                    </div>
                    {qItem.options && qItem.options.length > 0 && (
                      <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
                        {qItem.options.map((opt, optIdx) => (
                          <li key={optIdx}>{opt}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-border/70 bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                Detailed question breakdown wasn&apos;t recorded for this older quiz.
              </div>
            )
          ) : isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-primary" />
              <p className="text-sm font-medium text-muted-foreground">Loading previous quizzes...</p>
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-muted/25 py-12 px-4 text-center">
              <Sparkles className="mb-3 h-8 w-8 text-primary/70" />
              <p className="text-sm font-bold text-foreground">No previous quizzes yet</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Generate or complete a quiz for <span className="font-semibold">{courseName}</span> and it will appear here for review or retake.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {entries.map((entry) => {
                const canReview =
                  (Array.isArray(entry.reviewItems) && entry.reviewItems.length > 0) ||
                  (Array.isArray(entry.questions) && entry.questions.length > 0);
                const canRetake =
                  (Array.isArray(entry.questions) && entry.questions.length > 0) ||
                  Boolean(entry.kitId && !String(entry.kitId).startsWith("local-"));
                const isRetaking = retakingId === entry.id;
                const displayTitle =
                  entry.title?.trim() ||
                  (entry.chapters && entry.chapters.length > 0 ? entry.chapters[0] : "") ||
                  entry.courseName ||
                  courseName;
                const formattedTime = formatHistoryTimestamp(entry.date);

                return (
                  <div
                    key={entry.id}
                    className="rounded-2xl border border-border/70 bg-card/80 p-3.5 shadow-2xs transition hover:border-primary/40"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div
                          className="truncate text-sm font-bold text-foreground"
                          title={displayTitle}
                        >
                          {displayTitle}
                        </div>
                        {formattedTime && (
                          <div className="text-[11px] text-muted-foreground">
                            {formattedTime}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                          <span className="text-muted-foreground font-semibold">
                            {entry.questionCount}{" "}
                            {entry.questionCount === 1 ? "question" : "questions"}
                          </span>
                          {entry.quizType && (
                            <span className="rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                              {formatQuizTypeLabel(entry.quizType as QuizQuestionType)}
                            </span>
                          )}
                          {entry.difficulty && (
                            <span className="rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                              {formatQuizDifficultyLabel(entry.difficulty)}
                            </span>
                          )}
                          {entry.latestScore && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                              {entry.attemptCount && entry.attemptCount > 1 ? "Latest: " : ""}
                              {entry.latestScore.score}/{entry.latestScore.total} ({entry.latestScore.percentage}%)
                            </span>
                          )}
                          {entry.bestScore && entry.attemptCount && entry.attemptCount > 1 && (
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              Best: {entry.bestScore.score}/{entry.bestScore.total} ({entry.bestScore.percentage}%)
                            </span>
                          )}
                          {!entry.latestScore &&
                            typeof entry.score === "number" &&
                            typeof entry.total === "number" && (
                              <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                                {entry.score}/{entry.total}
                                {typeof entry.percentage === "number" ? ` (${entry.percentage}%)` : ""}
                              </span>
                            )}
                        </div>
                        {!canReview && !canRetake && (
                          <div className="text-[11px] text-muted-foreground/80">
                            Questions weren&apos;t saved for this older quiz.
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canReview}
                          title={
                            canReview
                              ? "Review questions and answers"
                              : "Questions weren't saved for this older quiz"
                          }
                          onClick={() => setReviewEntry(entry)}
                          className="h-8 gap-1.5 rounded-xl text-xs font-semibold"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Review
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="magic"
                          disabled={!canRetake || isRetaking}
                          title={
                            canRetake
                              ? "Load this quiz to retake it"
                              : "Questions weren't saved for this older quiz"
                          }
                          onClick={() => onRetake(entry)}
                          className="h-8 gap-1.5 rounded-xl text-xs font-semibold"
                        >
                          {isRetaking ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                          Retake
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border/60 px-5 py-3 bg-background flex-row items-center justify-between gap-2 sm:justify-between">
          {reviewEntry ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReviewEntry(null)}
                className="gap-1.5"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to History
              </Button>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </>
          ) : (
            <div className="ml-auto">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
