import { useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Clock,
  Flame,
  Lock,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UserHoverLink } from "@/components/UserHoverLink";
import { browseService, type CommunityChallenge, type CoursePreview } from "@/lib/api/services";

export interface ChallengePreviewDrawerProps {
  challenge: CommunityChallenge | null;
  selectedExamType?: string;
  selectedExamDate?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJoinClick: (challenge: CommunityChallenge) => void;
}

export function formatDaysLeftLabel(dateStr?: string | null): { text: string; days: number } {
  if (!dateStr) return { text: "Upcoming", days: 999 };
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (days === 0) return { text: "Today", days: 0 };
  if (days === 1) return { text: "Tomorrow", days: 1 };
  if (days < 0) return { text: `${Math.abs(days)}d ago`, days };
  return { text: `${days}d left`, days };
}

export function ChallengePreviewDrawer({
  challenge,
  selectedExamType,
  selectedExamDate,
  open,
  onOpenChange,
  onJoinClick,
}: ChallengePreviewDrawerProps) {
  const [preview, setPreview] = useState<CoursePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadPreview = async () => {
    if (!challenge?.courseId) return;
    setLoading(true);
    setErrorStatus(null);
    setErrorMessage(null);
    try {
      const data = await browseService.getCoursePreview(challenge.courseId);
      setPreview(data);
    } catch (err: any) {
      const status = err?.status ?? null;
      setErrorStatus(status);
      setErrorMessage(
        status === 403
          ? "Access denied: you can only preview challenges from your own university and college."
          : err?.message || "Could not load course preview."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && challenge?.courseId) {
      loadPreview();
    } else if (!open) {
      setPreview(null);
      setErrorStatus(null);
      setErrorMessage(null);
    }
  }, [open, challenge?.courseId]);

  const examDate = selectedExamDate || challenge?.examDate;
  const examType = selectedExamType || challenge?.examType || "Exam";
  const countdown = formatDaysLeftLabel(examDate);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border/60 px-6 py-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <span>{examType}</span>
            <span>·</span>
            <span>{countdown.text}</span>
          </div>
          <SheetTitle className="font-display text-xl">
            {preview?.name || challenge?.courseName || "Course Preview"}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span>
              Uploaded by{" "}
              <UserHoverLink
                userId={preview?.uploaderId ?? challenge?.uploaderId}
                name={preview?.uploaderName || challenge?.uploaderName || "Classmate"}
              />
            </span>
            {(preview?.collegeName || challenge?.collegeName) && (
              <>
                <span>·</span>
                <span>{preview?.collegeName || challenge?.collegeName}</span>
              </>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {loading ? (
            <div className="space-y-3" data-testid="preview-loading">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-40 w-full rounded-xl" />
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    {errorStatus === 403 ? "Preview Restricted (403)" : "Could not load preview"}
                  </p>
                  <p className="text-xs opacity-90 mt-1">{errorMessage}</p>
                </div>
              </div>
              {errorStatus !== 403 && (
                <Button size="sm" variant="outline" onClick={loadPreview} className="gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </Button>
              )}
            </div>
          ) : preview ? (
            <>
              {/* Metrics */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border bg-muted/30 p-3 text-center">
                  <div className="text-lg font-bold text-foreground">{preview.chapterCount}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {preview.chapterCount === 1 ? "chapter" : "chapters"}
                  </div>
                </div>
                <div className="rounded-xl border bg-muted/30 p-3 text-center">
                  <div className="text-lg font-bold text-foreground">
                    {preview.estimatedReviewHours}h
                  </div>
                  <div className="text-[11px] text-muted-foreground">est. review</div>
                </div>
                <div className="rounded-xl border bg-muted/30 p-3 text-center">
                  <div className="text-lg font-bold text-foreground flex items-center justify-center gap-1">
                    <Users className="h-4 w-4 text-primary" />
                    {preview.joinedCount}
                  </div>
                  <div className="text-[11px] text-muted-foreground">classmates</div>
                </div>
              </div>

              {/* Open Sample Topic */}
              {preview.sampleTopic && preview.sampleTopic.keyPoints?.length > 0 && (
                <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                    <Sparkles className="h-3.5 w-3.5" />
                    Sample Topic Preview: {preview.sampleTopic.title}
                  </div>
                  <ul className="space-y-1.5 text-xs text-foreground list-disc pl-4">
                    {preview.sampleTopic.keyPoints.map((kp, idx) => (
                      <li key={idx}>{kp}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Locked Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Full explanations, review questions, original uploaded files, course chat, and cheat sheets unlock as soon as you join.
                </span>
              </div>

              {/* Chapter & Topic Titles Only */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <BookOpen className="h-3.5 w-3.5" />
                  Chapters &amp; Topics ({preview.topicTitles.length})
                </div>
                {preview.topicTitles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No chapters listed yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {preview.topicTitles.map((title, idx) => (
                      <li
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card px-3 py-2 text-xs font-medium"
                      >
                        <span className="truncate">{title}</span>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Locked until joining" />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>

        <div className="sticky bottom-0 border-t border-border/60 bg-background/95 px-6 py-4 backdrop-blur">
          <Button
            variant="magic"
            className="w-full gap-2 font-bold"
            disabled={!challenge || errorStatus === 403}
            onClick={() => {
              if (challenge) {
                onOpenChange(false);
                onJoinClick(challenge);
              }
            }}
          >
            <Flame className="h-4 w-4" />
            Join and make my plan
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
