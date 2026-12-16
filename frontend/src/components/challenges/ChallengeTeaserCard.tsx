import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, Clock, Eye, Flame, RefreshCw, Sparkles, Upload, Users } from "lucide-react";
import { Card } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CommunityChallenge } from "@/lib/api/services";
import { formatDaysLeftLabel, getDaysLeftInTimezone } from "@/lib/challenge-date";
import { ChallengePreviewDrawer } from "./ChallengePreviewDrawer";
import { ChallengeJoinDialog, type ChallengeJoinSubmit } from "./ChallengeJoinDialog";

export interface ChallengeTeaserCardProps {
  challenges: CommunityChallenge[];
  loading: boolean;
  error: string | null;
  isProfileIncomplete?: boolean;
  timezone?: string | null;
  highlightExamId?: number | null;
  highlightCourseId?: number | null;
  onRetry: () => void;
  onJoinSubmit: (challenge: CommunityChallenge, params: ChallengeJoinSubmit) => Promise<void>;
}

export function ChallengeTeaserCard({
  challenges,
  loading,
  error,
  isProfileIncomplete = false,
  timezone,
  highlightExamId,
  highlightCourseId,
  onRetry,
  onJoinSubmit,
}: ChallengeTeaserCardProps) {
  const [previewChallenge, setPreviewChallenge] = useState<CommunityChallenge | null>(null);
  const [joinChallenge, setJoinChallenge] = useState<CommunityChallenge | null>(null);
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [highlightedCourseId, setHighlightedCourseId] = useState<number | null>(null);
  const handledHighlightRef = useRef<string | null>(null);

  // Discover teaser: exclude joined & past exams ("ago"), cap at 3 cards
  const teaserItems = challenges
    .filter((ch) => {
      if (ch.isJoined) return false;
      if (!ch.examDate) return true;
      return getDaysLeftInTimezone(ch.examDate, timezone) >= 0;
    })
    .slice(0, 3);

  useEffect(() => {
    if (loading || (!highlightExamId && !highlightCourseId)) return;
    const key = `${highlightExamId ?? ""}-${highlightCourseId ?? ""}`;
    if (handledHighlightRef.current === key) return;

    const matchInAll = challenges.find((ch) => {
      if (highlightExamId && ch.exams?.some((ex) => Number(ex.examId) === Number(highlightExamId))) {
        return true;
      }
      if (highlightCourseId && Number(ch.courseId) === Number(highlightCourseId)) {
        return true;
      }
      return false;
    });
    if (!matchInAll) return;

    handledHighlightRef.current = key;
    const matchedCourseId = matchInAll.courseId ? Number(matchInAll.courseId) : null;
    const inTeaser = teaserItems.some((t) => Number(t.courseId) === matchedCourseId);

    if (inTeaser && matchedCourseId) {
      setHighlightedCourseId(matchedCourseId);
      const el = document.querySelector(`[data-challenge-course-id="${matchedCourseId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      const timer = setTimeout(() => setHighlightedCourseId(null), 2500);
      return () => clearTimeout(timer);
    } else {
      setPreviewChallenge(matchInAll);
    }
  }, [challenges, teaserItems, loading, highlightExamId, highlightCourseId]);

  return (
    <>
      <Card className="min-w-0 max-w-full p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Flame className="h-4 w-4 text-primary shrink-0" />
            <h2 className="font-display text-base font-bold truncate">Classmate Challenges</h2>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary shrink-0">
              Discover
            </span>
          </div>
          <Button variant="ghost" size="sm" asChild className="h-7 px-2.5 text-xs font-semibold text-primary shrink-0">
            <Link to="/challenges">See all</Link>
          </Button>
        </div>

        {loading ? (
          <div className="space-y-2.5" data-testid="teaser-loading">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 rounded-xl border border-dashed bg-muted/20 animate-pulse" />
            ))}
          </div>
        ) : isProfileIncomplete ? (
          <div className="rounded-xl border border-dashed py-5 px-3 text-center space-y-2" data-testid="teaser-profile-incomplete">
            <p className="text-xs font-medium text-foreground">
              Choose your college to see challenges
            </p>
            <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs font-semibold">
              <Link to="/profile">Choose college</Link>
            </Button>
          </div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Could not load challenges</span>
            </div>
            <Button size="sm" variant="outline" onClick={onRetry} className="h-7 gap-1 text-xs">
              <RefreshCw className="h-3 w-3" /> Retry
            </Button>
          </div>
        ) : teaserItems.length === 0 ? (
          <div className="rounded-xl border border-dashed py-5 px-3 text-center space-y-2" data-testid="teaser-empty">
            <p className="text-xs text-muted-foreground">
              You've joined all available challenges in your college, or none are posted yet.
            </p>
            <div className="flex items-center justify-center gap-2">
              <Button asChild size="sm" variant="ghost" className="h-7 text-xs font-semibold text-primary">
                <Link to="/challenges">View all</Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs font-semibold">
                <Link to="/courses">
                  <Upload className="h-3 w-3" /> Upload a course
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="teaser-list">
            {teaserItems.map((ch) => {
              const countdown = formatDaysLeftLabel(ch.examDate, timezone);
              const urgencyClass =
                countdown.days < 3
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : countdown.days < 7
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    : "border-primary/30 bg-primary/10 text-primary";
              const joinedCount = ch.activity?.joinedCount ?? ch.peerCount ?? 1;

              return (
                <div
                  key={String(ch.courseId || ch.id || ch.courseName)}
                  data-testid="challenge-teaser-item"
                  data-challenge-course-id={ch.courseId ?? undefined}
                  className={cn(
                    "rounded-xl border bg-card p-3 space-y-2 transition duration-300",
                    highlightedCourseId && Number(ch.courseId) === highlightedCourseId
                      ? "border-primary bg-primary/10 ring-2 ring-primary/50"
                      : "border-border/60 hover:border-primary/40"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{ch.courseName}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-primary">{ch.examType}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {joinedCount}
                        </span>
                      </div>
                    </div>
                    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold", urgencyClass)}>
                      <Clock className="h-2.5 w-2.5" />
                      {countdown.text}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-[11px] font-semibold"
                      onClick={() => setPreviewChallenge(ch)}
                    >
                      <Eye className="h-3 w-3" /> Preview
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="magic"
                      className="h-7 gap-1 text-[11px] font-bold"
                      onClick={() => setJoinChallenge(ch)}
                    >
                      <Sparkles className="h-3 w-3" /> Join
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <ChallengePreviewDrawer
        challenge={previewChallenge}
        selectedExamType={previewChallenge?.examType}
        selectedExamDate={previewChallenge?.examDate}
        open={Boolean(previewChallenge)}
        onOpenChange={(open) => !open && setPreviewChallenge(null)}
        onJoinClick={(ch) => setJoinChallenge(ch)}
      />

      <ChallengeJoinDialog
        challenge={joinChallenge}
        initialExamType={joinChallenge?.examType}
        initialExamDate={joinChallenge?.examDate}
        open={Boolean(joinChallenge)}
        submitting={submittingJoin}
        onOpenChange={(open) => !open && setJoinChallenge(null)}
        onSubmit={async (params) => {
          if (!joinChallenge) return;
          setSubmittingJoin(true);
          try {
            await onJoinSubmit(joinChallenge, params);
            setJoinChallenge(null);
          } finally {
            setSubmittingJoin(false);
          }
        }}
      />
    </>
  );
}
