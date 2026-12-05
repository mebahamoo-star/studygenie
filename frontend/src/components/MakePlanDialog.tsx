import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarIcon,
  Check,
  Clock,
  Flame,
  Info,
  Loader2,
  Minus,
  Plus,
  Shield,
  Sparkles,
  Wand2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { browseService } from "@/lib/api/services";
import { getCourseTypeMeta } from "@/lib/course-type";
import type { AutoDailyTimeEstimate, Course, PlanExamType, PlanResponseData, Topic } from "@/lib/api/types";
import type { ChapterFileGroup } from "@/lib/chapter-utils";
import type { Exam } from "@/lib/exam";

export type MakePlanChapterGroup = ChapterFileGroup;

export interface MakePlanSubmitParams {
  examType: PlanExamType;
  examDateStr: string;
  selectedTopicIds: number[];
  selectedChapterIds: Set<string>;
  restWeekdays: number[];
  dailyHours: number;
  customWeekdayHoursEnabled: boolean;
  weekdayHoursMap: Record<number, number>;
  mode: "normal" | "survival";
  autoDailyTime: boolean;
}

export const EXAM_TYPE_OPTIONS: { value: PlanExamType; label: string; shortLabel: string }[] = [
  { value: "FIRST", label: "First Exam", shortLabel: "First" },
  { value: "SECOND", label: "Second Exam", shortLabel: "Second" },
  { value: "MID", label: "Midterm Exam", shortLabel: "Mid" },
  { value: "FINAL", label: "Final Exam", shortLabel: "Final" },
];

export const DEFAULT_WEEKDAY_HOURS: Record<number, number> = {
  0: 2.5,
  1: 2.5,
  2: 2.5,
  3: 2.5,
  4: 0,
  5: 2.5,
  6: 2.5,
};

const WEEKDAY_ITEMS = [
  { label: "Mon", val: 0 },
  { label: "Tue", val: 1 },
  { label: "Wed", val: 2 },
  { label: "Thu", val: 3 },
  { label: "Fri", val: 4 },
  { label: "Sat", val: 5 },
  { label: "Sun", val: 6 },
];

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(dateStr?: string | null): Date | undefined {
  if (!dateStr) return undefined;
  const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function normalizeExamTypeValue(raw?: string | null): PlanExamType {
  const upper = (raw || "").trim().toUpperCase();
  if (upper.startsWith("FIRST")) return "FIRST";
  if (upper.startsWith("SECOND")) return "SECOND";
  if (upper.startsWith("MID")) return "MID";
  return "FINAL";
}

export function formatExamTypeLabel(examType?: string | null): string {
  const norm = normalizeExamTypeValue(examType);
  return EXAM_TYPE_OPTIONS.find((o) => o.value === norm)?.shortLabel || "Final";
}

export function daysBetweenLocal(fromStr: string, toStr: string): number {
  const a = parseLocalDate(fromStr);
  const b = parseLocalDate(toStr);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

function toPythonWeekday(d: Date): number {
  const jsDay = d.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1; // 0=Mon..6=Sun
}

function estimateTopicMinutes(t: Topic, mode: "normal" | "survival"): number {
  if (t.customMinutes && t.customMinutes > 0) {
    return t.customMinutes;
  }
  const comp = (t.complexity || "medium").toLowerCase().trim();
  if (mode === "survival") {
    if (comp === "light") return 3;
    if (comp === "heavy") return 10;
    return 5;
  }
  if (comp === "light") return 5;
  if (comp === "heavy") return 15;
  return 10;
}

function clampDailyMinutes(mins: number): number {
  const rounded = Math.round(mins / 5) * 5;
  return Math.min(480, Math.max(15, rounded));
}

function formatDurationHm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function MakePlanDialog({
  open,
  onOpenChange,
  course,
  chapters,
  topics,
  existingPlans,
  matchingExams,
  initialSelectedChapterIds,
  initialRestWeekdays,
  loading,
  onGenerate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  course: Course;
  chapters: MakePlanChapterGroup[];
  topics: Topic[];
  existingPlans: PlanResponseData[];
  matchingExams: Exam[];
  initialSelectedChapterIds: Set<string>;
  initialRestWeekdays: number[];
  loading: boolean;
  onGenerate: (params: MakePlanSubmitParams) => Promise<void>;
}) {
  const todayStr = toLocalDateStr(new Date());
  const [step, setStep] = useState<1 | 2>(1);
  const [examType, setExamType] = useState<PlanExamType>("FINAL");
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [dateError, setDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(() => new Set());
  const [restWeekdays, setRestWeekdays] = useState<number[]>(initialRestWeekdays);
  const [dailyTimeMode, setDailyTimeMode] = useState<"manual" | "auto">("manual");
  const [dailyMinutes, setDailyMinutes] = useState<number>(150);
  const [autoEstimate, setAutoEstimate] = useState<AutoDailyTimeEstimate | null>(null);
  const [estimatingAuto, setEstimatingAuto] = useState(false);
  const [customWeekdayHoursEnabled, setCustomWeekdayHoursEnabled] = useState(false);
  const [weekdayHoursMap, setWeekdayHoursMap] = useState<Record<number, number>>({ ...DEFAULT_WEEKDAY_HOURS });
  const [mode, setMode] = useState<"normal" | "survival">("normal");
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const dailyHours = Math.round((dailyMinutes / 60) * 100) / 100;

  const plansByExamType = useMemo(() => {
    const map = new Map<PlanExamType, PlanResponseData>();
    existingPlans.forEach((p) => {
      const norm = normalizeExamTypeValue(p.examType ?? p.exam_type);
      map.set(norm, p);
    });
    return map;
  }, [existingPlans]);

  const applyExamSelection = (targetType: PlanExamType, useCardSelectionIfNew: boolean) => {
    setExamType(targetType);
    setDateError(null);
    setSubmitError(null);
    const existing = plansByExamType.get(targetType);
    if (existing) {
      const savedDateStr = existing.exam_date ?? existing.examDate;
      const parsed = parseLocalDate(savedDateStr);
      setDate(parsed && toLocalDateStr(parsed) >= todayStr ? parsed : undefined);

      const savedDaily = existing.daily_hours ?? existing.dailyHours;
      if (typeof savedDaily === "number" && savedDaily > 0) {
        setDailyMinutes(clampDailyMinutes(Math.round(savedDaily * 60)));
      }
      setDailyTimeMode("manual");
      const savedMode = existing.summary?.mode;
      setMode(savedMode && savedMode.toLowerCase() === "survival" ? "survival" : "normal");

      const savedRest = existing.rest_weekdays ?? existing.restWeekdays;
      if (Array.isArray(savedRest)) {
        setRestWeekdays(savedRest.filter((d) => typeof d === "number" && d >= 0 && d <= 6));
      }

      const savedWh = existing.weekday_hours ?? existing.weekdayHours;
      if (savedWh && typeof savedWh === "object" && Object.keys(savedWh).length > 0) {
        const nextWh: Record<number, number> = { ...DEFAULT_WEEKDAY_HOURS };
        Object.entries(savedWh).forEach(([k, v]) => {
          const dayNum = Number(k);
          const hrsVal = Number(v);
          if (!Number.isNaN(dayNum) && dayNum >= 0 && dayNum <= 6 && !Number.isNaN(hrsVal)) {
            nextWh[dayNum] = hrsVal;
          }
        });
        setWeekdayHoursMap(nextWh);
        setCustomWeekdayHoursEnabled(true);
      } else {
        setCustomWeekdayHoursEnabled(false);
        setWeekdayHoursMap({ ...DEFAULT_WEEKDAY_HOURS });
      }

      const savedTopicIds = new Set(
        (existing.selectedTopicIds ?? existing.selected_topic_ids ?? []).map(Number)
      );
      if (savedTopicIds.size > 0) {
        const matchedChapterIds = new Set<string>();
        chapters.forEach((ch) => {
          if (ch.topics.some((t) => typeof t.id === "number" && savedTopicIds.has(Number(t.id)))) {
            matchedChapterIds.add(ch.id);
          }
        });
        setSelectedChapterIds(
          matchedChapterIds.size > 0 ? matchedChapterIds : new Set(chapters.map((c) => c.id))
        );
      } else if (chapters.length > 0) {
        setSelectedChapterIds(new Set(chapters.map((c) => c.id)));
      }
      return;
    }

    // No existing plan for this exam type: check saved Exam record date
    const matchingExam = matchingExams.find(
      (e) => normalizeExamTypeValue(e.type) === targetType && e.date >= todayStr
    );
    setDate(matchingExam ? parseLocalDate(matchingExam.date) : undefined);
    setMode("normal");
    setDailyTimeMode("manual");
    setDailyMinutes(150);
    setRestWeekdays(initialRestWeekdays.length > 0 ? initialRestWeekdays : [4]);
    setCustomWeekdayHoursEnabled(false);
    setWeekdayHoursMap({ ...DEFAULT_WEEKDAY_HOURS });
    if (useCardSelectionIfNew && initialSelectedChapterIds.size > 0) {
      setSelectedChapterIds(new Set(initialSelectedChapterIds));
    } else if (chapters.length === 1) {
      setSelectedChapterIds(new Set([chapters[0].id]));
    } else if (useCardSelectionIfNew) {
      setSelectedChapterIds(new Set());
    }
  };

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setReplaceConfirmOpen(false);
    const defaultType: PlanExamType =
      existingPlans.length > 0
        ? normalizeExamTypeValue(existingPlans[0].examType ?? existingPlans[0].exam_type)
        : "FINAL";
    applyExamSelection(defaultType, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const existingPlanForSelectedExam = plansByExamType.get(examType);
  const dateStr = date ? toLocalDateStr(date) : "";
  const daysRemaining = dateStr && dateStr >= todayStr ? daysBetweenLocal(todayStr, dateStr) : 0;

  const selectedChapters = useMemo(
    () => chapters.filter((c) => selectedChapterIds.has(c.id)),
    [chapters, selectedChapterIds]
  );

  const selectedTopics = useMemo(() => {
    const list: Topic[] = [];
    selectedChapters.forEach((c) => list.push(...c.topics));
    return list;
  }, [selectedChapters]);

  const selectedTopicIds = useMemo(
    () => selectedTopics.map((t) => t.id).filter((id): id is number => typeof id === "number"),
    [selectedTopics]
  );

  useEffect(() => {
    if (!open || !dateStr || dateStr < todayStr || selectedChapters.length === 0) {
      setAutoEstimate(null);
      return;
    }
    let active = true;
    const isRealId =
      course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");

    const computeLocalFallback = (): AutoDailyTimeEstimate => {
      const relevant = selectedTopics.filter((t) =>
        mode === "survival" ? (t.isCore !== false && (t.importance == null || t.importance >= 3)) : true
      );
      const rawMins = relevant.reduce((sum, t) => sum + estimateTopicMinutes(t, mode), 0);
      const reviewShare = getCourseTypeMeta(course.courseType).reviewPct / 100;
      const totalMinutes = Math.ceil(rawMins / reviewShare);
      const daysDiff = daysBetweenLocal(todayStr, dateStr);
      let studyDays = 0;
      if (daysDiff === 0) {
        studyDays = 1;
      } else if (daysDiff <= 3) {
        studyDays = daysDiff;
      } else {
        const start = parseLocalDate(todayStr)!;
        const end = parseLocalDate(dateStr)!;
        const cursor = new Date(start);
        while (cursor.getTime() < end.getTime()) {
          if (!restWeekdays.includes(toPythonWeekday(cursor))) {
            studyDays += 1;
          }
          cursor.setDate(cursor.getDate() + 1);
        }
      }
      if (studyDays <= 0) {
        return {
          totalMinutes,
          studyDays: 0,
          dailyMinutes: 0,
          exceedsMax: true,
          zeroStudyDays: true,
          unfinishedTopicCount: relevant.length,
          reviewMinutes: rawMins,
          reviewShare,
          otherPlansDailyMinutes: 0,
        };
      }
      const rawDaily = Math.ceil(totalMinutes / studyDays);
      const calcDaily = Math.max(15, Math.ceil(rawDaily / 5) * 5);
      return {
        totalMinutes,
        studyDays,
        dailyMinutes: calcDaily,
        exceedsMax: calcDaily > 480,
        zeroStudyDays: false,
        unfinishedTopicCount: relevant.length,
        reviewMinutes: rawMins,
        reviewShare,
        otherPlansDailyMinutes: 0,
      };
    };

    if (isRealId) {
      setEstimatingAuto(true);
      browseService
        .estimateAutoDailyTime(course.id, {
          examDate: dateStr,
          clientToday: todayStr,
          selectedTopicIds: selectedTopicIds.length > 0 ? selectedTopicIds : undefined,
          restWeekdays,
          mode,
        })
        .then((res) => {
          if (!active) return;
          setAutoEstimate(res);
          if (dailyTimeMode === "auto" && !res.exceedsMax && !res.zeroStudyDays) {
            setDailyMinutes(clampDailyMinutes(res.dailyMinutes));
          }
        })
        .catch(() => {
          if (!active) return;
          const fb = computeLocalFallback();
          setAutoEstimate(fb);
          if (dailyTimeMode === "auto" && !fb.exceedsMax && !fb.zeroStudyDays) {
            setDailyMinutes(clampDailyMinutes(fb.dailyMinutes));
          }
        })
        .finally(() => {
          if (active) setEstimatingAuto(false);
        });
    } else {
      const fb = computeLocalFallback();
      setAutoEstimate(fb);
      if (dailyTimeMode === "auto" && !fb.exceedsMax && !fb.zeroStudyDays) {
        setDailyMinutes(clampDailyMinutes(fb.dailyMinutes));
      }
    }

    return () => {
      active = false;
    };
  }, [open, course.id, dateStr, todayStr, selectedChapters.length, selectedTopicIds, selectedTopics, restWeekdays, mode, dailyTimeMode]);

  const scheduleStats = useMemo(() => {
    const rawTopicMins = selectedTopics
      .filter((t) => (mode === "survival" ? (t.isCore !== false && (t.importance == null || t.importance >= 3)) : true))
      .reduce((sum, t) => sum + estimateTopicMinutes(t, mode), 0);
    const reviewShare = getCourseTypeMeta(course.courseType).reviewPct / 100;
    const totalStudyMinutes = autoEstimate ? autoEstimate.totalMinutes : Math.ceil(rawTopicMins / reviewShare);

    let availableStudyDays = 0;
    let availableCapacityMinutes = 0;

    if (dateStr && dateStr >= todayStr) {
      const daysDiff = daysBetweenLocal(todayStr, dateStr);
      if (daysDiff === 0) {
        const pyDay = toPythonWeekday(parseLocalDate(todayStr)!);
        const dayHrs = customWeekdayHoursEnabled ? (weekdayHoursMap[pyDay] ?? dailyHours) : dailyHours;
        availableStudyDays = 1;
        availableCapacityMinutes = Math.round(Math.max(0.25, dayHrs) * 60);
      } else if (daysDiff <= 3) {
        const start = parseLocalDate(todayStr)!;
        const end = parseLocalDate(dateStr)!;
        const cursor = new Date(start);
        while (cursor.getTime() < end.getTime()) {
          const pyDay = toPythonWeekday(cursor);
          const dayHrs = customWeekdayHoursEnabled ? (weekdayHoursMap[pyDay] ?? dailyHours) : dailyHours;
          availableStudyDays += 1;
          availableCapacityMinutes += Math.round(Math.max(0.25, dayHrs) * 60);
          cursor.setDate(cursor.getDate() + 1);
        }
      } else {
        const start = parseLocalDate(todayStr)!;
        const end = parseLocalDate(dateStr)!;
        const cursor = new Date(start);
        while (cursor.getTime() < end.getTime()) {
          const pyDay = toPythonWeekday(cursor);
          const isRest = restWeekdays.includes(pyDay);
          const dayHrs = customWeekdayHoursEnabled
            ? (weekdayHoursMap[pyDay] ?? dailyHours)
            : dailyHours;
          if (!isRest && dayHrs > 0) {
            availableStudyDays += 1;
            availableCapacityMinutes += Math.round(dayHrs * 60);
          }
          cursor.setDate(cursor.getDate() + 1);
        }
      }
    }

    const avgNeededMinutesPerDay =
      availableStudyDays > 0 ? Math.ceil(totalStudyMinutes / availableStudyDays) : totalStudyMinutes;
    const isInsufficient =
      selectedTopics.length > 0 &&
      dateStr >= todayStr &&
      (availableStudyDays === 0 || totalStudyMinutes > availableCapacityMinutes);

    return {
      topicCount: selectedTopics.length,
      totalStudyMinutes,
      availableStudyDays,
      availableCapacityMinutes,
      avgNeededMinutesPerDay,
      isInsufficient,
      effDailyHours: dailyHours,
    };
  }, [
    selectedTopics,
    mode,
    dailyHours,
    autoEstimate,
    course.courseType,
    dateStr,
    todayStr,
    restWeekdays,
    customWeekdayHoursEnabled,
    weekdayHoursMap,
  ]);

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

  const canProceedStep1 = Boolean(dateStr && dateStr >= todayStr && selectedChapterIds.size > 0);

  const handleSubmit = async (confirmedReplace = false) => {
    setSubmitError(null);
    if (!dateStr || dateStr < todayStr) {
      setDateError("Exam date cannot be in the past.");
      setStep(1);
      return;
    }
    if (selectedChapterIds.size === 0 || selectedTopics.length === 0) {
      setStep(1);
      return;
    }
    if (existingPlanForSelectedExam && !confirmedReplace) {
      setReplaceConfirmOpen(true);
      return;
    }

    try {
      await onGenerate({
        examType,
        examDateStr: dateStr,
        selectedTopicIds,
        selectedChapterIds,
        restWeekdays,
        dailyHours,
        customWeekdayHoursEnabled,
        weekdayHoursMap,
        mode,
        autoDailyTime: dailyTimeMode === "auto",
      });
    } catch (err: any) {
      const msg = err?.message || "Could not generate study plan. Please try again.";
      setSubmitError(msg);
    }
  };

  const currentExamLabel = formatExamTypeLabel(examType);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex flex-col p-0 overflow-hidden w-screen h-[100dvh] max-w-none max-h-[100dvh] rounded-none sm:w-[min(640px,94vw)] sm:max-w-[min(640px,94vw)] sm:h-auto sm:max-h-[90vh] sm:rounded-2xl gap-0">
          {/* Fixed Header */}
          <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-4 text-left">
            <div className="flex items-center justify-between gap-3 pr-6">
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                <Wand2 className="h-5 w-5 text-primary shrink-0" />
                Make Study Plan
              </DialogTitle>
              <div className="flex items-center gap-2 shrink-0">
                <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  {getCourseTypeMeta(course.courseType).label} · {getCourseTypeMeta(course.courseType).reviewPct}/{getCourseTypeMeta(course.courseType).practicePct}
                </span>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                  Step {step} of 2
                </span>
              </div>
            </div>
            <DialogDescription className="text-xs sm:text-sm text-muted-foreground">
              {step === 1 ? (
                <>
                  Choose exam, date, and chapters for{" "}
                  <span className="font-semibold text-foreground">{course.name}</span>.
                </>
              ) : (
                <>
                  Configure rest days, daily hours, and pacing for{" "}
                  <span className="font-semibold text-foreground">
                    {course.name} · {currentExamLabel} Exam
                  </span>
                  .
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            {step === 1 ? (
              <>
                {/* Exam Type */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2.5">
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Exam Type
                  </Label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {EXAM_TYPE_OPTIONS.map((opt) => {
                      const active = examType === opt.value;
                      const saved = plansByExamType.get(opt.value);
                      const savedDate = saved?.exam_date ?? saved?.examDate;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => applyExamSelection(opt.value, false)}
                          className={cn(
                            "flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition",
                            active
                              ? "border-primary bg-primary/10 text-primary shadow-xs"
                              : "border-border/60 bg-background hover:bg-muted text-foreground"
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="text-xs font-bold">{opt.shortLabel}</span>
                            {saved && (
                              <span
                                className={cn(
                                  "rounded-full px-1.5 py-0.2 text-[10px] font-semibold",
                                  active
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted text-muted-foreground"
                                )}
                              >
                                Saved
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground truncate w-full">
                            {savedDate ? savedDate : "No plan yet"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {existingPlanForSelectedExam && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <Info className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        A plan for <strong>{currentExamLabel} Exam</strong> already exists and has been prefilled below. Generating will ask before replacing it; other exams won&apos;t be affected.
                      </span>
                    </div>
                  )}
                </div>

                {/* Exam Date */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                      <CalendarIcon className="h-3.5 w-3.5 text-primary" /> Exam Date
                    </Label>
                    {daysRemaining > 0 && (
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                        {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining
                      </span>
                    )}
                  </div>

                  <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "w-full justify-start text-sm font-medium bg-background",
                          !date && "text-muted-foreground"
                        )}
                      >
                        <CalendarIcon className="h-4 w-4 mr-2 text-primary" />
                        {date ? date.toDateString() : "Select exam date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={(newDate) => {
                          if (!newDate) return;
                          const pickedStr = toLocalDateStr(newDate);
                          if (pickedStr < todayStr) {
                            setDateError("Exam date cannot be in the past.");
                            return;
                          }
                          setDateError(null);
                          setDate(newDate);
                          setCalendarOpen(false);
                        }}
                        disabled={(d) => toLocalDateStr(d) < todayStr}
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>

                  {dateError && (
                    <p className="text-xs font-medium text-destructive">{dateError}</p>
                  )}

                  {dateStr && dateStr >= todayStr && daysRemaining <= 3 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <span>
                        {daysRemaining === 0
                          ? "Exam is today — we'll create a short same-day review plan."
                          : `Exam is in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"} — Survival mode is recommended (mandatory rest & buffer days are skipped).`}
                      </span>
                      {mode === "normal" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[11px] border-amber-500/50 bg-background"
                          onClick={() => setMode("survival")}
                        >
                          <Flame className="h-3 w-3 mr-1 text-amber-500" /> Switch to Survival
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Chapters Included */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2.5">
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
                      No chapters found yet. Upload course materials first.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {chapters.map((chap) => {
                        const checked = selectedChapterIds.has(chap.id);
                        return (
                          <button
                            key={chap.id}
                            type="button"
                            onClick={() => toggleChapter(chap.id)}
                            className={cn(
                              "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition",
                              checked
                                ? "border-primary/60 bg-primary/5 text-foreground"
                                : "border-border/60 bg-background hover:bg-muted/60 text-muted-foreground"
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={cn(
                                  "flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px]",
                                  checked
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-muted-foreground/40 bg-background"
                                )}
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-foreground truncate">
                                  {/^(chapter|lecture|unit|module|week)\s*\d+/i.test(chap.chapterTitle || "")
                                    ? chap.chapterTitle
                                    : `Chapter ${chap.chapterNumber}: ${chap.chapterTitle || chap.fileName}`}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  {chap.slideCount && chap.slideCount > 0
                                    ? `${chap.slideCount} ${chap.slideCount === 1 ? "slide" : "slides"}`
                                    : "Slides count N/A"}
                                  {chap.durationMinutes > 0 ? ` · ~${chap.durationMinutes}m` : ""}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedChapterIds.size === 0 && (
                    <p className="text-xs font-medium text-destructive">
                      Select at least one chapter to continue.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* Rest Days */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                      Rest Days (No Study Scheduled)
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {restWeekdays.length === 0 ? "None" : `${restWeekdays.length} day(s)`}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {WEEKDAY_ITEMS.map((day) => {
                      const selected = restWeekdays.includes(day.val);
                      return (
                        <button
                          key={day.val}
                          type="button"
                          onClick={() =>
                            setRestWeekdays((prev) =>
                              prev.includes(day.val)
                                ? prev.filter((d) => d !== day.val)
                                : [...prev, day.val].sort((a, b) => a - b)
                            )
                          }
                          className={cn(
                            "rounded-lg py-1.5 text-xs font-bold transition border",
                            selected
                              ? "bg-primary text-primary-foreground border-primary shadow-xs"
                              : "bg-background border-border/60 hover:bg-muted text-muted-foreground"
                          )}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-border/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setCustomWeekdayHoursEnabled((v) => !v)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {customWeekdayHoursEnabled
                          ? "Hide per-weekday hours"
                          : "Customize hours per weekday (optional)"}
                      </button>
                      {customWeekdayHoursEnabled && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomWeekdayHoursEnabled(false);
                            setWeekdayHoursMap({ ...DEFAULT_WEEKDAY_HOURS });
                          }}
                          className="text-xs font-semibold text-destructive hover:underline"
                        >
                          Reset weekday hours
                        </button>
                      )}
                    </div>
                    {customWeekdayHoursEnabled && (
                      <div className="mt-2 grid grid-cols-7 gap-1.5">
                        {WEEKDAY_ITEMS.map((day) => (
                          <div key={day.val} className="flex flex-col items-center gap-1">
                            <span className="text-[10px] font-semibold text-muted-foreground">
                              {day.label}
                            </span>
                            <input
                              type="number"
                              min={0.25}
                              max={8}
                              step={0.25}
                              disabled={restWeekdays.includes(day.val)}
                              value={
                                restWeekdays.includes(day.val)
                                  ? 0
                                  : (weekdayHoursMap[day.val] ?? dailyHours)
                              }
                              onChange={(e) => {
                                const raw = parseFloat(e.target.value);
                                const clamped = Number.isNaN(raw)
                                  ? 0.25
                                  : Math.min(8, Math.max(0.25, Math.round(raw * 12) / 12));
                                setWeekdayHoursMap((prev) => ({ ...prev, [day.val]: clamped }));
                              }}
                              className="w-full rounded-md border border-border/70 bg-background px-1 py-1 text-center text-xs font-mono disabled:opacity-50"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Daily Study Time (Manual / Auto) */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-primary" /> Daily Study Time
                    </Label>
                    <div className="inline-flex rounded-lg border border-border/70 bg-background p-0.5">
                      <button
                        type="button"
                        onClick={() => setDailyTimeMode("manual")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-bold transition",
                          dailyTimeMode === "manual"
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Manual
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDailyTimeMode("auto");
                          if (autoEstimate && !autoEstimate.exceedsMax && !autoEstimate.zeroStudyDays) {
                            setDailyMinutes(clampDailyMinutes(autoEstimate.dailyMinutes));
                          }
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition",
                          dailyTimeMode === "auto"
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Sparkles className="h-3 w-3" />
                        Auto
                      </button>
                    </div>
                  </div>

                  {/* Hours + Minutes (step 5) Steppers — editing switches to Manual */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background px-3 py-2">
                      <span className="text-xs font-semibold text-muted-foreground">Hours</span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 rounded-md"
                          disabled={dailyMinutes <= 15}
                          onClick={() => {
                            setDailyTimeMode("manual");
                            setDailyMinutes((prev) => clampDailyMinutes(prev - 60));
                          }}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="w-8 text-center font-mono text-sm font-bold">
                          {Math.floor(dailyMinutes / 60)}h
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 rounded-md"
                          disabled={dailyMinutes >= 480}
                          onClick={() => {
                            setDailyTimeMode("manual");
                            setDailyMinutes((prev) => clampDailyMinutes(prev + 60));
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background px-3 py-2">
                      <span className="text-xs font-semibold text-muted-foreground">Minutes</span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 rounded-md"
                          disabled={dailyMinutes <= 15}
                          onClick={() => {
                            setDailyTimeMode("manual");
                            setDailyMinutes((prev) => clampDailyMinutes(prev - 5));
                          }}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="w-8 text-center font-mono text-sm font-bold">
                          {String(dailyMinutes % 60).padStart(2, "0")}m
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 rounded-md"
                          disabled={dailyMinutes >= 480}
                          onClick={() => {
                            setDailyTimeMode("manual");
                            setDailyMinutes((prev) => clampDailyMinutes(prev + 5));
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Range: 15m – 8h / day (5m steps)</span>
                    <span className="font-bold text-primary font-mono">
                      {formatDurationHm(dailyMinutes)} / day
                    </span>
                  </div>

                  {/* Auto Calculation Explanation / Overflow Action */}
                  {dailyTimeMode === "auto" && (
                    <div className="rounded-lg border border-border/60 bg-background px-3 py-2.5 text-xs space-y-2">
                      {estimatingAuto ? (
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Calculating required daily time...
                        </div>
                      ) : autoEstimate ? (
                        autoEstimate.zeroStudyDays || autoEstimate.exceedsMax ? (
                          <div className="space-y-2 text-destructive">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                              <span>
                                {autoEstimate.zeroStudyDays
                                  ? `0 study days available before your exam (${formatDurationHm(autoEstimate.totalMinutes)} total needed).`
                                  : `Auto calculation needs ${formatDurationHm(autoEstimate.dailyMinutes)}/day (${formatDurationHm(autoEstimate.totalMinutes)} across ${autoEstimate.studyDays} study days), which exceeds the 8h/day maximum.`}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {mode === "normal" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 text-xs"
                                  onClick={() => setMode("survival")}
                                >
                                  <Flame className="h-3 w-3 mr-1" /> Survival mode
                                </Button>
                              )}
                              {restWeekdays.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs"
                                  onClick={() => setRestWeekdays((prev) => prev.slice(1))}
                                >
                                  Fewer rest days
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => setStep(1)}
                              >
                                Fewer chapters
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-muted-foreground">
                            <strong className="text-foreground">Auto:</strong>{" "}
                            {formatDurationHm(autoEstimate.reviewMinutes ?? Math.round(autoEstimate.totalMinutes * (autoEstimate.reviewShare ?? 0.8)))} review ÷{" "}
                            {autoEstimate.reviewShare ?? getCourseTypeMeta(course.courseType).reviewPct / 100} ({getCourseTypeMeta(course.courseType).label}) ={" "}
                            {formatDurationHm(autoEstimate.totalMinutes)} total ÷{" "}
                            {autoEstimate.studyDays} study {autoEstimate.studyDays === 1 ? "day" : "days"} ={" "}
                            <strong className="text-primary">
                              {formatDurationHm(autoEstimate.dailyMinutes)}/day
                            </strong>
                            {autoEstimate.otherPlansDailyMinutes && autoEstimate.otherPlansDailyMinutes > 0
                              ? ` (plus ${formatDurationHm(autoEstimate.otherPlansDailyMinutes)}/day from other active plans within 8h/day limit)`
                              : ""}
                            . Adjust the steppers above to switch to Manual.
                          </p>
                        )
                      ) : null}
                    </div>
                  )}

                  {/* Gentle warning above 6 hours */}
                  {dailyMinutes > 360 && !(dailyTimeMode === "auto" && (autoEstimate?.exceedsMax || autoEstimate?.zeroStudyDays)) && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <Info className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        Studying over 6 hours a day can be tiring—remember to schedule short breaks.
                      </span>
                    </div>
                  )}
                </div>

                {/* Mode */}
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2">
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Study Mode
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("normal")}
                      className={cn(
                        "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition",
                        mode === "normal"
                          ? "border-primary bg-primary/10 text-primary shadow-xs"
                          : "border-border/60 bg-background hover:bg-muted/60 text-muted-foreground"
                      )}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Shield className="h-4 w-4" /> Normal Mode
                      </div>
                      <span className="text-[11px] leading-tight text-muted-foreground">
                        Balanced pace with structured review days.
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode("survival")}
                      className={cn(
                        "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition",
                        mode === "survival"
                          ? "border-destructive bg-destructive/10 text-destructive shadow-xs"
                          : "border-border/60 bg-background hover:bg-muted/60 text-muted-foreground"
                      )}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Flame className="h-4 w-4" /> Survival Mode
                      </div>
                      <span className="text-[11px] leading-tight text-muted-foreground">
                        Compressed core-first sprint for tight deadlines.
                      </span>
                    </button>
                  </div>
                </div>

                {/* Summary & Insufficient Time Warning */}
                <div className="rounded-xl border border-border/70 bg-background p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs uppercase tracking-wider font-semibold text-muted-foreground">
                      Plan Summary
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {scheduleStats.availableStudyDays} study day(s) before exam
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-muted/40 px-2 py-2">
                      <div className="text-base font-black text-foreground">
                        {scheduleStats.topicCount}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Topics</div>
                    </div>
                    <div className="rounded-lg bg-muted/40 px-2 py-2">
                      <div className="text-base font-black text-foreground">
                        {scheduleStats.totalStudyMinutes >= 60
                          ? `${(scheduleStats.totalStudyMinutes / 60).toFixed(1)}h`
                          : `${scheduleStats.totalStudyMinutes}m`}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Total Time</div>
                    </div>
                    <div className="rounded-lg bg-muted/40 px-2 py-2">
                      <div className="text-base font-black text-primary">
                        {scheduleStats.avgNeededMinutesPerDay}m
                      </div>
                      <div className="text-[11px] text-muted-foreground">Avg / Day</div>
                    </div>
                  </div>

                  {scheduleStats.isInsufficient && (
                    <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>
                          Available time ({Math.round(scheduleStats.availableCapacityMinutes)}m across{" "}
                          {scheduleStats.availableStudyDays} study days) is less than the estimated{" "}
                          {scheduleStats.totalStudyMinutes}m needed ({getCourseTypeMeta(course.courseType).label} {getCourseTypeMeta(course.courseType).reviewPct}/{getCourseTypeMeta(course.courseType).practicePct}).
                          {dailyTimeMode === "manual"
                            ? " Your Manual setting is kept as chosen—you can switch to Auto, use Survival mode, or adjust days/chapters."
                            : ""}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {dailyTimeMode === "manual" && autoEstimate && !autoEstimate.exceedsMax && !autoEstimate.zeroStudyDays && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs bg-background"
                            onClick={() => {
                              setDailyTimeMode("auto");
                              setDailyMinutes(clampDailyMinutes(autoEstimate.dailyMinutes));
                            }}
                          >
                            <Sparkles className="h-3 w-3 mr-1" /> Use Auto ({formatDurationHm(autoEstimate.dailyMinutes)}/day)
                          </Button>
                        )}
                        {mode === "normal" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="h-7 text-xs"
                            onClick={() => setMode("survival")}
                          >
                            <Flame className="h-3 w-3 mr-1" /> Use Survival
                          </Button>
                        )}
                        {restWeekdays.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs bg-background"
                            onClick={() => setRestWeekdays((prev) => prev.slice(1))}
                          >
                            Fewer rest days
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs bg-background"
                          onClick={() => setStep(1)}
                        >
                          Fewer chapters
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {submitError && (
            <div className="mx-5 mb-2 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Fixed Footer */}
          <DialogFooter className="shrink-0 border-t border-border/60 px-5 py-3.5 bg-background flex-row items-center justify-between gap-2 sm:justify-between">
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
                <Button type="button" variant="outline" onClick={() => setStep(1)} className="gap-1.5">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="magic"
                    disabled={
                      loading ||
                      (dailyTimeMode === "auto" &&
                        Boolean(autoEstimate?.exceedsMax || autoEstimate?.zeroStudyDays))
                    }
                    onClick={() => handleSubmit(false)}
                    className="gap-2"
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wand2 className="h-4 w-4" />
                    )}
                    {existingPlanForSelectedExam ? "Replace Plan" : "Generate Plan"}
                  </Button>
                </div>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Replace Existing Exam Plan */}
      <AlertDialog open={replaceConfirmOpen} onOpenChange={setReplaceConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace {currentExamLabel} Exam Plan?</AlertDialogTitle>
            <AlertDialogDescription>
              You already have a study plan for <strong>{course.name}</strong> ({currentExamLabel} Exam). Replacing it will rebuild its remaining schedule while keeping other exams&apos; plans and your course topic progress intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setReplaceConfirmOpen(false);
                await handleSubmit(true);
              }}
            >
              Replace Plan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
