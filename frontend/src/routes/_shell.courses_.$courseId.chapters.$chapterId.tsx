import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Flag,
  HelpCircle,
  List,
  Loader2,
  RotateCcw,
  Sparkles,
  Table2,
} from "lucide-react";
import { toast } from "sonner";
import { getFileOpenErrorFeedback } from "@/lib/chapter-file-error";
import { ReportCourseDialog } from "@/components/ReportCourseDialog";
import { Card } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useApp } from "@/lib/app-state";
import { pageHead } from "@/lib/head";
import { browseService } from "@/lib/api/services";
import { getStoredAccessToken } from "@/lib/api/client";
import type { Course, Topic } from "@/lib/api/types";
import {
  getActiveCourse,
  getUserCourses,
  getUserStoragePrefix,
  saveActiveCourse,
} from "@/lib/courses-util";
import {
  extractTopicReviewData,
  getTopicMinutes,
  groupTopicsIntoChapters,
  type ChapterFileGroup,
} from "@/lib/chapter-utils";
import { cacheLocalSyllabusFile, getLocalSyllabusFile } from "@/lib/file-cache";
import { cn } from "@/lib/utils";

type SelfRating = "GOT_IT" | "REVIEW_AGAIN" | "HARD";

export const Route = createFileRoute("/_shell/courses_/$courseId/chapters/$chapterId")({
  validateSearch: (search: Record<string, unknown>) => ({
    topicId: typeof search.topicId === "string" || typeof search.topicId === "number"
      ? String(search.topicId)
      : undefined,
  }),
  head: pageHead("Review Mode", "Rapidly review key points, key terms, and quick checks."),
  component: ChapterReviewMode,
});

function ChapterReviewMode() {
  const { courseId, chapterId } = Route.useParams();
  const { topicId: requestedTopicId } = Route.useSearch();
  const nav = useNavigate();
  const { addPoints, refreshGamification } = useApp();

  const [course, setCourse] = useState<Course | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [openingPdf, setOpeningPdf] = useState(false);
  const [justCompletedTopicId, setJustCompletedTopicId] = useState<string | null>(null);
  const [selectedRating, setSelectedRating] = useState<SelfRating>("GOT_IT");
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [reportCopyrightOpen, setReportCopyrightOpen] = useState(false);

  const prefix = getUserStoragePrefix();
  const storageDoneKey = `sg-${prefix}-reading-done-${courseId}`;
  const storagePosKey = `sg-${prefix}-reading-pos-${courseId}-${chapterId}`;

  const [completedTopicKeys, setCompletedTopicKeys] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(storageDoneKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.map(String));
      }
    } catch {}
    return new Set();
  });

  const [currentTopicIdx, setCurrentTopicIdx] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storagePosKey);
      if (raw !== null) {
        const idx = parseInt(raw, 10);
        if (!isNaN(idx) && idx >= 0) return idx;
      }
    } catch {}
    return 0;
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const localCourses = getUserCourses();
        const activeCourse = getActiveCourse();
        let matched =
          (activeCourse && (String(activeCourse.id) === String(courseId) || activeCourse.name === courseId)
            ? activeCourse
            : undefined) ||
          localCourses.find((c) => String(c.id) === String(courseId) || c.name === courseId);

        const isNumericId = /^\d+$/.test(String(courseId));
        if (!matched && isNumericId && getStoredAccessToken()) {
          const enrolled = await browseService.getEnrolledCourses().catch(() => []);
          matched = enrolled.find((c) => String(c.id) === String(courseId));
        }

        if (!active) return;
        if (!matched) {
          setError("Course not found.");
          setLoading(false);
          return;
        }
        setCourse(matched);

        let loadedTopics: Topic[] = matched.topics || [];
        if (isNumericId) {
          let remoteTopics: Topic[] = [];
          try {
            remoteTopics = await browseService.getCourseTopics(courseId);
          } catch (topicErr: any) {
            const status = topicErr?.status;
            if (status === 401 || status === 403) {
              const fb = getFileOpenErrorFeedback(status);
              if (active) {
                setError(fb.message);
                setLoading(false);
              }
              return;
            }
          }
          if (remoteTopics && remoteTopics.length > 0) {
            const localById = new Map<string, Topic>();
            const localByName = new Map<string, Topic>();
            loadedTopics.forEach((lt) => {
              if (lt.id) localById.set(String(lt.id), lt);
              if (lt.name) localByName.set(lt.name.toLowerCase().trim(), lt);
            });
            loadedTopics = remoteTopics.map((rt) => {
              const loc =
                (rt.id ? localById.get(String(rt.id)) : undefined) ||
                localByName.get(rt.name.toLowerCase().trim());
              return loc
                ? {
                    ...rt,
                    fileName: rt.fileName || loc.fileName,
                    fileIndex: rt.fileIndex ?? loc.fileIndex,
                    subtopics: rt.subtopics || loc.subtopics,
                  }
                : rt;
            });
          }
          if (getStoredAccessToken()) {
            const remoteDone = await browseService.getCompletedTopics(courseId).catch(() => []);
            if (active && Array.isArray(remoteDone) && remoteDone.length > 0) {
              setCompletedTopicKeys((prev) => {
                const next = new Set(prev);
                remoteDone.forEach((id) => next.add(String(id)));
                try {
                  localStorage.setItem(storageDoneKey, JSON.stringify(Array.from(next)));
                } catch {}
                return next;
              });
            }
          }
        }

        if (!active) return;
        setTopics(loadedTopics);
      } catch (err: any) {
        if (active) setError(err?.message || "Failed to load chapter content.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [courseId, storageDoneKey]);

  const chapters = useMemo(
    () => groupTopicsIntoChapters(topics, course?.name),
    [topics, course?.name]
  );

  const chapter: ChapterFileGroup | undefined = useMemo(() => {
    try {
      const cachedRaw = localStorage.getItem(`sg-${prefix}-active-chapter-${courseId}-${chapterId}`);
      if (cachedRaw) {
        const cachedChap = JSON.parse(cachedRaw) as ChapterFileGroup;
        if (cachedChap && Array.isArray(cachedChap.topics) && cachedChap.topics.length > 0) {
          // Enrich cached chapter topics with any fresh remote topic data (e.g. reviewDataJson, customMinutes)
          const byId = new Map<string, Topic>();
          const byName = new Map<string, Topic>();
          topics.forEach((t) => {
            if (t.id) byId.set(String(t.id), t);
            if (t.name) byName.set(t.name.toLowerCase().trim(), t);
          });
          return {
            ...cachedChap,
            topics: cachedChap.topics.map((ct) => {
              const fresh = (ct.id ? byId.get(String(ct.id)) : undefined) || byName.get(ct.name.toLowerCase().trim());
              return fresh ? { ...ct, ...fresh, fileName: ct.fileName, fileIndex: ct.fileIndex } : ct;
            }),
          };
        }
      }
    } catch {}
    return (
      chapters.find((c) => String(c.chapterNumber) === String(chapterId) || c.id === chapterId) ||
      chapters[0]
    );
  }, [chapters, chapterId, courseId, prefix, topics]);

  const chapterTopics = chapter?.topics || [];

  // Jump directly to requestedTopicId if navigated from Dashboard checklist
  useEffect(() => {
    if (!requestedTopicId || chapterTopics.length === 0) return;
    const matchIdx = chapterTopics.findIndex(
      (t) =>
        String(t.id) === String(requestedTopicId) ||
        t.name.toLowerCase().trim() === String(requestedTopicId).toLowerCase().trim()
    );
    if (matchIdx >= 0) {
      setCurrentTopicIdx(matchIdx);
    }
  }, [requestedTopicId, chapterTopics]);

  const safeTopicIdx = Math.min(currentTopicIdx, Math.max(0, chapterTopics.length - 1));
  const currentTopic = chapterTopics[safeTopicIdx];

  useEffect(() => {
    setSelectedOption(null);
    setSelectedRating("GOT_IT");
    if (chapterTopics.length > 0) {
      try {
        localStorage.setItem(storagePosKey, String(safeTopicIdx));
      } catch {}
    }
  }, [safeTopicIdx, storagePosKey, chapterTopics.length]);

  const getTopicKey = (topic: Topic, idx: number): string =>
    String(topic.id || `${chapter?.id || chapterId}-topic-${idx}`);

  const completedInChapter = chapterTopics.filter((t, idx) =>
    completedTopicKeys.has(getTopicKey(t, idx))
  ).length;
  const chapterProgressPct =
    chapterTopics.length > 0 ? Math.round((completedInChapter / chapterTopics.length) * 100) : 0;

  const reviewData = useMemo(
    () => (currentTopic ? extractTopicReviewData(currentTopic, safeTopicIdx) : null),
    [currentTopic, safeTopicIdx]
  );

  const isPdfFile = chapter ? /\.pdf$/i.test(chapter.fileName) : true;

  const handleOpenInPdf = async () => {
    if (!course || !chapter) return;
    setOpeningPdf(true);
    try {
      let blob = await getLocalSyllabusFile(course.id, chapter.fileName);
      if (!blob) {
        const url = browseService.getSyllabusFileUrl(course.id, chapter.fileName);
        const token = getStoredAccessToken();
        const resp = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!resp.ok) {
          const feedback = getFileOpenErrorFeedback(resp.status);
          if (feedback.actionType === "reupload") {
            toast.error(feedback.message, {
              action: {
                label: "Re-upload",
                onClick: () => nav({ to: "/courses" }),
              },
            });
          } else if (feedback.actionType === "join") {
            toast.error(feedback.message, {
              action: {
                label: "Join to view",
                onClick: () => nav({ to: "/courses" }),
              },
            });
          } else if (feedback.actionType === "signin") {
            toast.error(feedback.message, {
              action: {
                label: "Sign in",
                onClick: () => nav({ to: "/login" }),
              },
            });
          } else if (feedback.actionType === "retry") {
            toast.error(feedback.message, {
              action: {
                label: "Retry",
                onClick: () => {
                  void handleOpenInPdf();
                },
              },
            });
          } else {
            toast.error(feedback.message);
          }
          return;
        }
        blob = await resp.blob();
        await cacheLocalSyllabusFile(course.id, chapter.fileName, blob);
      }
      const blobUrl = URL.createObjectURL(blob);
      if (isPdfFile) {
        window.open(blobUrl, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = chapter.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      }
    } catch {
      toast.info("Could not open file for this chapter.");
    } finally {
      setOpeningPdf(false);
    }
  };

  const handleCompleteWithRating = async (ratingToUse: SelfRating = selectedRating) => {
    if (!currentTopic || !course) return;
    const topicKey = getTopicKey(currentTopic, safeTopicIdx);
    const alreadyDone = completedTopicKeys.has(topicKey);

    setCompleting(true);
    try {
      const isNumericCourse = /^\d+$/.test(String(course.id));
      const isNumericTopic = /^\d+$/.test(String(currentTopic.id));

      if (isNumericCourse && isNumericTopic && getStoredAccessToken()) {
        const res = await browseService.completeReadingTopic(course.id, currentTopic.id!, ratingToUse);
        if (res.xpGranted) {
          await refreshGamification();
          toast.success("+15 XP! Topic reviewed 🎉");
        }
        if (res.scheduledReviewDate) {
          toast.info(`Follow-up review scheduled for ${res.scheduledReviewDate}`);
        }
      } else if (!alreadyDone) {
        const xpKey = `sg-${prefix}-reading-xp-awarded`;
        let awarded: string[] = [];
        try {
          awarded = JSON.parse(localStorage.getItem(xpKey) || "[]");
        } catch {}
        if (!awarded.includes(topicKey)) {
          try {
            localStorage.setItem(xpKey, JSON.stringify([...awarded, topicKey]));
          } catch {}
          addPoints(15);
          toast.success("+15 XP! Topic reviewed 🎉");
        }
      }

      setCompletedTopicKeys((prev) => {
        const next = new Set(prev);
        next.add(topicKey);
        try {
          localStorage.setItem(storageDoneKey, JSON.stringify(Array.from(next)));
        } catch {}
        return next;
      });

      setJustCompletedTopicId(topicKey);
      setTimeout(() => setJustCompletedTopicId(null), 2200);

      if (safeTopicIdx < chapterTopics.length - 1) {
        setCurrentTopicIdx(safeTopicIdx + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        toast.success(`Chapter ${chapter?.chapterNumber ?? ""} review complete! 🌟`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not record topic review.");
    } finally {
      setCompleting(false);
    }
  };

  const handleTestYourself = () => {
    if (course) {
      saveActiveCourse(course);
    }
    nav({ to: "/quiz" });
  };

  if (loading) {
    return (
      <Card className="flex flex-col items-center justify-center py-20 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-3" />
        <h2 className="font-display text-lg font-semibold">Loading Review Mode...</h2>
        <p className="text-xs text-muted-foreground mt-1">Preparing key points, key terms, and quick check.</p>
      </Card>
    );
  }

  if (error || !course || !chapter || chapterTopics.length === 0 || !reviewData) {
    return (
      <Card className="flex flex-col items-center justify-center py-16 text-center">
        <AlertCircle className="h-9 w-9 text-destructive mb-3" />
        <h2 className="font-display text-lg font-semibold">
          {error || "Chapter topics not found"}
        </h2>
        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
          Return to My Courses to upload or select a chapter.
        </p>
        <Button asChild variant="magic" size="sm" className="mt-5 rounded-xl">
          <Link to="/courses">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back to My Courses
          </Link>
        </Button>
      </Card>
    );
  }

  const TopicSidebarList = ({ onSelect }: { onSelect?: () => void }) => (
    <div className="space-y-1.5">
      {chapterTopics.map((t, idx) => {
        const key = getTopicKey(t, idx);
        const isDone = completedTopicKeys.has(key);
        const isCurrent = idx === safeTopicIdx;
        const mins = getTopicMinutes(t, "normal");

        return (
          <button
            key={key}
            type="button"
            onClick={() => {
              setCurrentTopicIdx(idx);
              onSelect?.();
            }}
            className={cn(
              "flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition",
              isCurrent
                ? "bg-primary/10 text-primary font-semibold ring-1 ring-primary/30"
                : "hover:bg-accent/60 text-foreground/85"
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-bold",
                isDone
                  ? "bg-emerald-500 text-white"
                  : isCurrent
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
              )}
            >
              {isDone ? <Check className="h-3 w-3" /> : idx + 1}
            </span>
            <div className="min-w-0 flex-1">
              <span className="line-clamp-2 leading-snug block">{t.name}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums">{mins}m</span>
            </div>
          </button>
        );
      })}
    </div>
  );

  const currentTopicKey = getTopicKey(currentTopic, safeTopicIdx);
  const isCurrentDone = completedTopicKeys.has(currentTopicKey);
  const topicMinutes = getTopicMinutes(currentTopic, "normal");

  return (
    <div className="space-y-4 pb-24">
      {/* Header: Back link, Breadcrumb, Open in PDF, Chapter Progress */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="sm" asChild className="h-8 px-2.5 rounded-xl shrink-0">
              <Link to="/courses">
                <ArrowLeft className="mr-1 h-4 w-4" /> My Courses
              </Link>
            </Button>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 hidden sm:block" />
            <span className="text-xs font-medium text-muted-foreground truncate hidden sm:inline">
              {course.name}
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 hidden md:block" />
            <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
              {chapter.chapterTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                saveActiveCourse(course);
                try {
                  sessionStorage.setItem(
                    "sg-open-course-tab",
                    JSON.stringify({
                      courseId: String(course.id),
                      tab: "cheatsheets",
                      chapterNumber: chapter.chapterNumber,
                    })
                  );
                } catch {}
                nav({ to: "/courses" });
              }}
              className="h-8 gap-1.5 rounded-xl text-xs font-semibold"
            >
              <Table2 className="h-3.5 w-3.5 text-primary" />
              <span>Table</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={openingPdf}
              onClick={handleOpenInPdf}
              className="h-8 gap-1.5 rounded-xl text-xs font-semibold"
            >
              {openingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5 text-primary" />}
              <span className="hidden sm:inline">{isPdfFile ? "Open in PDF" : "Download Slides"}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="Report copyrighted content"
              onClick={() => setReportCopyrightOpen(true)}
              className="h-8 gap-1 rounded-xl text-xs font-medium text-muted-foreground hover:text-destructive"
            >
              <Flag className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Report copyrighted content</span>
            </Button>

            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary border border-primary/20 tabular-nums">
              {completedInChapter}/{chapterTopics.length} topics
            </span>

            {/* Mobile/Tablet Topics Drawer Trigger */}
            <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm" className="lg:hidden h-8 gap-1.5 rounded-xl text-xs font-semibold">
                  <List className="h-4 w-4" /> Topics
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-80 overflow-y-auto">
                <SheetHeader className="mb-4">
                  <SheetTitle className="text-base">{chapter.chapterTitle}</SheetTitle>
                  <SheetDescription className="text-xs">
                    {completedInChapter} of {chapterTopics.length} topics reviewed
                  </SheetDescription>
                </SheetHeader>
                <TopicSidebarList onSelect={() => setMobileDrawerOpen(false)} />
              </SheetContent>
            </Sheet>
          </div>
        </div>

        {/* Chapter progress bar */}
        <div className="mt-3 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                chapterProgressPct === 100 ? "bg-emerald-500" : "bg-gradient-magic"
              )}
              style={{ width: `${chapterProgressPct}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {chapterProgressPct}%
          </span>
        </div>
      </Card>

      {/* Main Review Layout: Side list (desktop) + Review Pane */}
      <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] items-start">
        <Card className="hidden lg:block sticky top-20 max-h-[calc(100vh-7rem)] overflow-y-auto p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <BookOpen className="h-3.5 w-3.5 text-primary" />
            <span>Review Topics</span>
          </div>
          <TopicSidebarList />
        </Card>

        <Card className="p-5 sm:p-8">
          <div className="mx-auto max-w-[70ch]">
            {/* Topic Meta + Genie completion animation */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
                  Topic {safeTopicIdx + 1} of {chapterTopics.length}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  {topicMinutes}m
                </span>
                {isCurrentDone && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Reviewed
                  </span>
                )}
              </div>

              {justCompletedTopicId === currentTopicKey && (
                <div className="flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary animate-bounce">
                  <Genie pose="high" className="h-6 w-6" />
                  <span>Nice! +15 XP</span>
                </div>
              )}
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {currentTopic.name}
            </h1>

            {/* 1. 3–5 Key Points */}
            <section className="mt-6 pb-5 border-b border-border/70">
              <h2 className="text-xs font-bold uppercase tracking-wider text-primary mb-3">
                Key Points
              </h2>
              <ul className="space-y-2.5">
                {reviewData.keyPoints.map((kp, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm sm:text-base leading-relaxed text-foreground/90">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    <span>{kp}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* 2. Key Terms */}
            {reviewData.keyTerms.length > 0 && (
              <section className="py-5 border-b border-border/70">
                <h2 className="text-xs font-bold uppercase tracking-wider text-primary mb-3">
                  Key Terms
                </h2>
                <dl className="divide-y divide-border/50">
                  {reviewData.keyTerms.map((kt, i) => (
                    <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                      <dt className="text-sm font-semibold text-foreground">{kt.term}</dt>
                      <dd className="mt-0.5 text-sm text-muted-foreground leading-relaxed">{kt.definition}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {/* 3. Quick Check Question */}
            {reviewData.quickCheckQuestion && (
              <section className="py-5 border-b border-border/70">
                <h2 className="text-xs font-bold uppercase tracking-wider text-primary mb-2">
                  Quick Check
                </h2>
                <p className="text-sm sm:text-base font-semibold text-foreground mb-3">
                  {reviewData.quickCheckQuestion.question}
                </p>
                <div className="grid gap-2">
                  {reviewData.quickCheckQuestion.options.map((opt, idx) => {
                    const answered = selectedOption !== null;
                    const isPicked = selectedOption === idx;
                    const isCorrect = idx === reviewData.quickCheckQuestion!.correctOptionIndex;

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={answered}
                        onClick={() => setSelectedOption(idx)}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition",
                          !answered && "border-border/70 hover:border-primary/50 hover:bg-accent/50",
                          answered && isCorrect && "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold",
                          answered && isPicked && !isCorrect && "border-destructive bg-destructive/10 text-destructive"
                        )}
                      >
                        <span>{opt}</span>
                        {answered && isCorrect && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                {selectedOption !== null && reviewData.quickCheckQuestion.explanation && (
                  <p className="mt-3 text-xs text-muted-foreground rounded-xl bg-muted/50 p-3">
                    {reviewData.quickCheckQuestion.explanation}
                  </p>
                )}
              </section>
            )}

            {/* 4. Self-Rating */}
            <section className="py-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                How well do you know this topic?
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "GOT_IT", label: "Got it", sub: "Done", icon: CheckCircle2, activeCls: "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
                    { id: "REVIEW_AGAIN", label: "Review again", sub: "+2d review", icon: RotateCcw, activeCls: "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400" },
                    { id: "HARD", label: "Hard", sub: "Tomorrow", icon: Sparkles, activeCls: "border-destructive bg-destructive/10 text-destructive" },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = selectedRating === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedRating(item.id)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center transition",
                        active ? item.activeCls : "border-border/70 bg-card hover:bg-accent/50 text-muted-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="text-xs font-bold">{item.label}</span>
                      <span className="text-[10px] opacity-80">{item.sub}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* End-of-topic Test Yourself CTA */}
            <div className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 p-4">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">Ready to check your understanding?</p>
                  <p className="text-xs text-muted-foreground">Practice questions on this topic in Quiz mode.</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleTestYourself}
                className="rounded-xl font-semibold gap-1.5 shrink-0"
              >
                <HelpCircle className="h-4 w-4 text-primary" /> Test yourself
              </Button>
            </div>

            {/* Previous / Done, Next navigation */}
            <div className="mt-6 flex items-center justify-between gap-3 border-t pt-5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safeTopicIdx === 0}
                onClick={() => {
                  setCurrentTopicIdx((prev) => Math.max(0, prev - 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="rounded-xl gap-1.5 font-semibold"
              >
                <ArrowLeft className="h-4 w-4" /> Previous
              </Button>

              <Button
                type="button"
                variant="magic"
                size="sm"
                disabled={completing}
                onClick={() => handleCompleteWithRating(selectedRating)}
                className="rounded-xl gap-1.5 font-semibold shadow-soft"
              >
                {completing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {safeTopicIdx < chapterTopics.length - 1 ? "Done, Next" : "Done"}
                {safeTopicIdx < chapterTopics.length - 1 && <ArrowRight className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <ReportCourseDialog
        open={reportCopyrightOpen}
        onOpenChange={setReportCopyrightOpen}
        courseName={course.name}
        courseId={course.id}
        defaultReason="Report copyrighted content"
      />
    </div>
  );
}
