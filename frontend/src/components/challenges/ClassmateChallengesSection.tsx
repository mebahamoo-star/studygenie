import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  BookOpen,
  Calculator,
  Clock,
  Code2,
  Cpu,
  Eye,
  Flag,
  Flame,
  FlaskConical,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import { Card } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/UserAvatar";
import { UserHoverLink } from "@/components/UserHoverLink";
import { cn } from "@/lib/utils";
import type { CommunityChallenge } from "@/lib/api/services";
import type { Course } from "@/lib/api/types";
import { formatDaysLeftLabel } from "@/lib/challenge-date";
import { ChallengePreviewDrawer } from "./ChallengePreviewDrawer";
import { ChallengeJoinDialog, type ChallengeJoinSubmit } from "./ChallengeJoinDialog";

export type ChallengeSortFilter = "nearest" | "most_joined" | "new";
export type ExamTypeFilter = "ALL" | "First" | "Second" | "Mid" | "Final";
export type ChallengeViewMode = "discover" | "all";

const COURSE_PALETTES = [
  { bg: "bg-indigo-500/10", text: "text-indigo-600 dark:text-indigo-400", border: "border-indigo-500/25" },
  { bg: "bg-violet-500/10", text: "text-violet-600 dark:text-violet-400", border: "border-violet-500/25" },
  { bg: "bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-400", border: "border-emerald-500/25" },
  { bg: "bg-amber-500/10", text: "text-amber-600 dark:text-amber-400", border: "border-amber-500/25" },
  { bg: "bg-rose-500/10", text: "text-rose-600 dark:text-rose-400", border: "border-rose-500/25" },
];

function hashCourseName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

function getCourseVisual(name: string) {
  const hash = hashCourseName(name || "Course");
  const palette = COURSE_PALETTES[hash % COURSE_PALETTES.length];
  const lower = (name || "").toLowerCase();
  const Icon =
    lower.includes("data") || lower.includes("algo") || lower.includes("prog") || lower.includes("software")
      ? Code2
      : lower.includes("math") || lower.includes("calc") || lower.includes("stat")
        ? Calculator
        : lower.includes("chem") || lower.includes("bio") || lower.includes("phys")
          ? FlaskConical
          : lower.includes("arch") || lower.includes("comp") || lower.includes("sys")
            ? Cpu
            : BookOpen;
  return { palette, Icon };
}

export interface ClassmateChallengesSectionProps {
  challenges: CommunityChallenge[];
  myJoinedCourses: { id: string | number; name: string; examDate?: string; progressPercent?: number }[];
  universityName?: string | null;
  collegeName?: string | null;
  userId?: string | number | null;
  loading: boolean;
  error: string | null;
  isProfileIncomplete?: boolean;
  timezone?: string | null;
  highlightExamId?: number | null;
  highlightCourseId?: number | null;
  onRetry: () => void;
  onJoinSubmit: (challenge: CommunityChallenge, params: ChallengeJoinSubmit) => Promise<void>;
  onReportCourse: (course: { name: string; id?: number | null }) => void;
}

export function ClassmateChallengesSection({
  challenges,
  myJoinedCourses,
  universityName,
  collegeName,
  userId,
  loading,
  error,
  isProfileIncomplete = false,
  timezone,
  highlightExamId,
  highlightCourseId,
  onRetry,
  onJoinSubmit,
  onReportCourse,
}: ClassmateChallengesSectionProps) {
  const filterKey = `sg-challenge-filter-${userId || "anon"}`;
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<ChallengeSortFilter>(() => {
    try {
      const saved = localStorage.getItem(filterKey);
      if (saved === "nearest" || saved === "most_joined" || saved === "new") return saved;
    } catch {}
    return "nearest";
  });
  const [examFilter, setExamFilter] = useState<ExamTypeFilter>("ALL");
  const [viewMode, setViewMode] = useState<ChallengeViewMode>("discover");
  const [selectedExamIndexByCourse, setSelectedExamIndexByCourse] = useState<Record<string, number>>({});

  const [previewChallenge, setPreviewChallenge] = useState<CommunityChallenge | null>(null);
  const [joinChallenge, setJoinChallenge] = useState<CommunityChallenge | null>(null);
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const handledHighlightRef = useRef<string | null>(null);

  useEffect(() => {
    if (loading || (!highlightExamId && !highlightCourseId) || challenges.length === 0) return;
    const reqKey = `${highlightExamId ?? ""}-${highlightCourseId ?? ""}`;
    if (handledHighlightRef.current === reqKey) return;

    const match = challenges.find((ch) => {
      if (
        highlightExamId &&
        (Number(ch.id) === Number(highlightExamId) ||
          ch.exams?.some((ex) => Number(ex.id) === Number(highlightExamId)))
      ) {
        return true;
      }
      if (highlightCourseId && Number(ch.courseId) === Number(highlightCourseId)) {
        return true;
      }
      return false;
    });
    if (!match) return;

    handledHighlightRef.current = reqKey;
    const matchKey = String(match.courseId || match.id || match.courseName);

    if (match.isJoined && viewMode === "discover") {
      setViewMode("all");
    }
    if (search) setSearch("");
    if (examFilter !== "ALL") setExamFilter("ALL");

    if (highlightExamId && match.exams?.length) {
      const idx = match.exams.findIndex((ex) => Number(ex.id) === Number(highlightExamId));
      if (idx >= 0) {
        setSelectedExamIndexByCourse((prev) => ({
          ...prev,
          [String(match.courseId || match.courseName)]: idx,
        }));
      }
    }

    setHighlightedKey(matchKey);
    const scrollTimer = setTimeout(() => {
      const escaped =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(matchKey)
          : matchKey.replace(/"/g, '\\"');
      const el = document.querySelector(`[data-challenge-course-id="${escaped}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);

    const clearTimer = setTimeout(() => setHighlightedKey(null), 3200);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [challenges, loading, highlightExamId, highlightCourseId, viewMode, search, examFilter]);

  const handleSortChange = (next: ChallengeSortFilter) => {
    setSortBy(next);
    try {
      localStorage.setItem(filterKey, next);
    } catch {}
  };

  const discoverList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = challenges.filter((ch) => {
      if (viewMode === "discover" && ch.isJoined) return false;
      if (q && !ch.courseName.toLowerCase().includes(q) && !(ch.uploaderName || "").toLowerCase().includes(q)) {
        return false;
      }
      if (examFilter !== "ALL") {
        const exams = ch.exams && ch.exams.length > 0 ? ch.exams : [{ examType: ch.examType }];
        const hasMatch = exams.some((e) => e.examType.toLowerCase().includes(examFilter.toLowerCase()));
        if (!hasMatch) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === "most_joined") {
        return (b.peerCount || 1) - (a.peerCount || 1);
      }
      if (sortBy === "new") {
        return Number(b.courseId || b.id || 0) - Number(a.courseId || a.id || 0);
      }
      const da = a.examDate ? new Date(a.examDate).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.examDate ? new Date(b.examDate).getTime() : Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return (b.peerCount || 1) - (a.peerCount || 1);
    });
    return sorted;
  }, [challenges, viewMode, search, examFilter, sortBy]);

  const getActiveExam = (ch: CommunityChallenge) => {
    const exams = ch.exams && ch.exams.length > 0
      ? ch.exams
      : [{ id: Number(ch.id || 0), examType: ch.examType, examDate: ch.examDate, professor: ch.professor }];
    const idx = selectedExamIndexByCourse[String(ch.courseId || ch.courseName)] || 0;
    return { exams, active: exams[Math.min(idx, exams.length - 1)], activeIdx: Math.min(idx, exams.length - 1) };
  };

  return (
    <section className="space-y-4 pb-24 sm:pb-16" aria-label="Classmate Exam Challenges">
      {/* Section Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            <Flame className="h-3.5 w-3.5" />
            CAMPUS STUDY CHALLENGES
          </div>
          <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-foreground">
            Classmate Exam Challenges
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Courses and syllabi shared by peers in{" "}
            <span className="font-semibold text-foreground">
              {[universityName, collegeName].filter(Boolean).join(" · ") || "your university and college"}
            </span>
            .
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search courses..."
            aria-label="Search classmate challenges"
            className="h-9 rounded-xl pl-9 text-xs"
          />
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {([
          { id: "discover", label: "Discover" },
          { id: "all", label: "All" },
        ] as const).map((vm) => (
          <button
            key={vm.id}
            type="button"
            onClick={() => setViewMode(vm.id)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              viewMode === vm.id
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {vm.label}
          </button>
        ))}

        <span className="h-4 w-px bg-border shrink-0 mx-1" aria-hidden="true" />

        {([
          { id: "nearest", label: "Nearest exam" },
          { id: "most_joined", label: "Most joined" },
          { id: "new", label: "New" },
        ] as const).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => handleSortChange(f.id)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              sortBy === f.id
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {f.label}
          </button>
        ))}

        <span className="h-4 w-px bg-border shrink-0 mx-1" aria-hidden="true" />

        {(["ALL", "First", "Second", "Mid", "Final"] as const).map((et) => (
          <button
            key={et}
            type="button"
            onClick={() => setExamFilter(et)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              examFilter === et
                ? "border-primary/40 bg-primary/15 text-primary"
                : "bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {et === "ALL" ? "All exams" : et}
          </button>
        ))}
      </div>

      {/* My Challenges Row (hidden when empty) */}
      {myJoinedCourses.length > 0 && (
        <div className="space-y-2" data-testid="my-challenges-row">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            My challenges ({myJoinedCourses.length})
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
            {myJoinedCourses.map((mc) => {
              const countdown = formatDaysLeftLabel(mc.examDate);
              const pct = Math.max(0, Math.min(100, Math.round(mc.progressPercent ?? 0)));
              return (
                <Link
                  key={String(mc.id)}
                  to="/plan"
                  className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-border/70 bg-card px-3.5 py-2 text-xs shadow-2xs transition hover:border-primary/50"
                >
                  <div className="relative grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">
                    {pct}%
                  </div>
                  <div className="min-w-0">
                    <div className="max-w-[160px] truncate font-bold text-foreground">{mc.name}</div>
                    <div className="text-[11px] text-muted-foreground">{countdown.text}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Discover Grid / Carousel */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="challenges-loading">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 rounded-2xl border border-dashed bg-muted/20 animate-pulse" />
          ))}
        </div>
      ) : isProfileIncomplete ? (
        <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
          <div data-testid="challenges-profile-incomplete" className="flex flex-col items-center gap-3">
            <AlertCircle className="h-8 w-8 text-amber-500" />
            <div>
              <p className="font-semibold text-foreground">Choose your college to see challenges</p>
              <p className="text-xs text-muted-foreground mt-1">
                Set your university and college in your profile to discover classmate challenges.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/profile">Choose college</Link>
            </Button>
          </div>
        </Card>
      ) : error ? (
        <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
          <div role="alert" className="flex flex-col items-center gap-3">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <div>
              <p className="font-semibold text-foreground">Could not load classmate challenges</p>
              <p className="text-xs text-muted-foreground mt-1">{error}</p>
            </div>
            <Button size="sm" variant="outline" onClick={onRetry} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </div>
        </Card>
      ) : discoverList.length === 0 ? (
        challenges.some((c) => !c.isJoined) && (search.trim().length > 0 || examFilter !== "ALL") ? (
          <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
            <div data-testid="challenges-no-filter-results" className="flex flex-col items-center gap-3">
              <Search className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-semibold text-foreground">No results for these filters</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Try clearing your search or exam type filter.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setExamFilter("ALL");
                }}
              >
                Clear filters
              </Button>
            </div>
          </Card>
        ) : (
        <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
          <div data-testid="challenges-empty" className="flex flex-col items-center gap-3">
            <Sparkles className="h-8 w-8 text-primary" />
            <div>
              <p className="font-semibold text-foreground">
                No new challenges in your college. Upload a course
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Share your syllabus so classmates in your college can study together.
              </p>
            </div>
            <Button asChild size="sm" variant="magic" className="gap-1.5">
              <Link to="/courses">
                <Upload className="h-3.5 w-3.5" /> Upload a course
              </Link>
            </Button>
          </div>
        </Card>
        )
      ) : (
        <div className="flex gap-4 overflow-x-auto snap-x snap-mandatory pb-2 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:overflow-visible">
          {discoverList.map((ch) => {
            const { palette, Icon } = getCourseVisual(ch.courseName);
            const { exams, active, activeIdx } = getActiveExam(ch);
            const countdown = formatDaysLeftLabel(active?.examDate);
            const urgencyClass =
              countdown.days < 7
                ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : countdown.days <= 13
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-primary/30 bg-primary/10 text-primary";

            const chapters = ch.chaptersCount ?? 0;
            const topics = ch.topicsCount ?? chapters;
            const joiners = ch.activity?.recentJoiners || [];
            const joinedCount = ch.activity?.joinedCount ?? ch.peerCount ?? 1;
            const activeToday = ch.activity?.activeLast24hCount ?? 0;
            const avgProgress = ch.activity?.averageProgressPercent;

            const cardKey = String(ch.courseId || ch.id || ch.courseName);
            const isHighlighted = highlightedKey === cardKey;

            return (
              <div
                key={cardKey}
                data-challenge-course-id={cardKey}
                className="min-w-[290px] snap-start sm:min-w-0"
              >
                <Card
                  className={cn(
                    "group relative flex h-full flex-col justify-between rounded-2xl border p-4 transition-all duration-500 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    isHighlighted &&
                      "border-primary/70 ring-2 ring-primary/40 shadow-[0_0_28px_-2px_rgba(124,58,237,0.45)] dark:shadow-[0_0_28px_-2px_rgba(167,139,250,0.4)]"
                  )}
                >
                <div className="space-y-3">
                  {/* Top Row: Icon + Urgency + Report */}
                  <div className="flex items-start justify-between gap-2">
                    <div className={cn("grid h-10 w-10 place-items-center rounded-xl border", palette.bg, palette.border, palette.text)}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold", urgencyClass)}>
                        <Clock className="h-3 w-3" />
                        <span>{countdown.text}</span>
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Report ${ch.courseName}`}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-amber-500"
                        onClick={() => onReportCourse({ name: ch.courseName, id: ch.courseId })}
                      >
                        <Flag className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Course Name & College */}
                  <div>
                    <h3 className="font-display text-lg font-bold text-foreground line-clamp-1">
                      {ch.courseName}
                    </h3>
                    {ch.collegeName && (
                      <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                        {ch.collegeName}
                      </p>
                    )}
                  </div>

                  {/* Multi-Exam Segmented Tabs */}
                  {exams.length > 1 ? (
                    <div className="flex flex-wrap gap-1 rounded-xl bg-muted/50 p-1" role="tablist" aria-label="Exam types">
                      {exams.map((ex, idx) => (
                        <button
                          key={`${ex.examType}-${idx}`}
                          type="button"
                          role="tab"
                          aria-selected={idx === activeIdx}
                          onClick={() =>
                            setSelectedExamIndexByCourse((prev) => ({
                              ...prev,
                              [String(ch.courseId || ch.courseName)]: idx,
                            }))
                          }
                          className={cn(
                            "flex-1 rounded-lg px-2 py-1 text-[11px] font-bold transition",
                            idx === activeIdx
                              ? "bg-background text-primary shadow-2xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {ex.examType}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-primary">
                      {active?.examType}
                    </div>
                  )}

                  {/* Facts */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {chapters} {chapters === 1 ? "chapter" : "chapters"}
                    </span>
                    <span>·</span>
                    <span>
                      {topics} {topics === 1 ? "topic" : "topics"}
                    </span>
                    {(ch.estimatedReviewHours ?? 0) > 0 && (
                      <>
                        <span>·</span>
                        <span>~{ch.estimatedReviewHours}h review</span>
                      </>
                    )}
                  </div>

                  {/* Social Proof & Activity */}
                  <div className="space-y-2 rounded-xl border border-border/60 bg-muted/25 p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {joiners.length > 0 && (
                          <div className="flex -space-x-2 shrink-0">
                            {joiners.slice(0, 3).map((j) => (
                              <UserAvatar
                                key={j.id}
                                avatarUrl={j.avatarUrl}
                                name={j.displayName}
                                className="h-6 w-6 ring-2 ring-background text-[10px]"
                              />
                            ))}
                          </div>
                        )}
                        <span className="truncate text-muted-foreground">
                          {joiners.length > 0 && joinedCount > 1
                            ? `${joiners[0].displayName} and ${joinedCount - 1} ${joinedCount - 1 === 1 ? "other" : "others"}`
                            : `${joinedCount} ${joinedCount === 1 ? "student" : "students"}`}
                        </span>
                      </div>
                      {activeToday > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          {activeToday} active today
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-muted-foreground">
                      Uploaded by{" "}
                      <UserHoverLink
                        userId={ch.uploaderId}
                        name={ch.uploaderName || "Classmate"}
                      />
                    </div>

                    {avgProgress !== null && avgProgress !== undefined && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>Cohort avg progress</span>
                          <span className="font-bold text-foreground">{avgProgress}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, avgProgress))}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border/50 pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5 font-semibold"
                    onClick={() => setPreviewChallenge(ch)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="magic"
                    className="gap-1.5 font-bold"
                    onClick={() => setJoinChallenge(ch)}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    Join
                  </Button>
                </div>
              </Card>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Drawer */}
      <ChallengePreviewDrawer
        challenge={previewChallenge}
        selectedExamType={previewChallenge ? getActiveExam(previewChallenge).active?.examType : undefined}
        selectedExamDate={previewChallenge ? getActiveExam(previewChallenge).active?.examDate : undefined}
        open={Boolean(previewChallenge)}
        onOpenChange={(open) => !open && setPreviewChallenge(null)}
        onJoinClick={(ch) => setJoinChallenge(ch)}
      />

      {/* Join Dialog */}
      <ChallengeJoinDialog
        challenge={joinChallenge}
        initialExamType={joinChallenge ? getActiveExam(joinChallenge).active?.examType : undefined}
        initialExamDate={joinChallenge ? getActiveExam(joinChallenge).active?.examDate : undefined}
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
    </section>
  );
}
