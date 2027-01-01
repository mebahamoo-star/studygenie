import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Check,
  Clock,
  ExternalLink,
  Flame,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
  Siren,
  Sparkles,
  Timer,
  AlertTriangle,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Card, PageTitle } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { formatExamTypeLabel, normalizeExamTypeValue } from "@/components/MakePlanDialog";
import { getCourseTypeMeta, normalizeCourseType } from "@/lib/course-type";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pageHead } from "@/lib/head";
import { getStoredAccessToken } from "@/lib/api/client";
import { browseService } from "@/lib/api/services";
import {
  getActiveCourse,
  getActivePlan,
  getUserCourses,
  getUserStoragePrefix,
  isCourseMaterialUploaded,
  saveActiveCourse,
  saveUserCourses,
  toLocalDateStr,
} from "@/lib/courses-util";
import { groupTopicsIntoChapters } from "@/lib/chapter-utils";
import { daysUntil, loadExams, saveExam } from "@/lib/exam";
import type { Course, PlanResponseData } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { useApp } from "@/lib/app-state";

const PRACTICE_TASK_LABELS: Record<string, string> = {
  FORMULAS: "Formulas",
  WORKED_EXAMPLE: "Worked example",
  PRACTICE_SET: "Practice set",
  REDO_MISTAKES: "Redo mistakes",
  TIMED_MOCK_EXAM: "Timed mock exam",
};

function isPracticeTaskTag(tag?: string): boolean {
  return Boolean(tag && PRACTICE_TASK_LABELS[tag.toUpperCase()]);
}

function formatTaskTagLabel(tag: string): string {
  const upper = tag.toUpperCase();
  if (upper === "CHEAT_SHEET_REVIEW") return "Cheat sheets";
  return PRACTICE_TASK_LABELS[upper] || tag;
}

export const Route = createFileRoute("/_shell/plan")({
  head: pageHead("Study plan", "Your day-by-day study and review timeline."),
  component: Plan,
});

interface DayTask {
  id?: number | undefined;
  ref: string;
  title: string;
  tag: string;
  min: number;
  desc?: string | undefined;
  practiceFileId?: number | undefined;
  practiceFileName?: string | undefined;
  questionStart?: number | undefined;
  questionEnd?: number | undefined;
  isCompleted?: boolean;
  completedAt?: string | null;
  xpAwarded?: boolean;
}

interface DayPlan {
  date: string;
  tasks: DayTask[];
}

function getMondayOfWeek(dateStr: string): Date {
  const d = new Date(dateStr + "T00:00:00");
  const day = d.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + mondayOffset);
}

function formatDuration(mins: number): string {
  if (mins <= 0) return "0m";
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function Plan() {
  const nav = useNavigate();
  const { addPoints, refreshGamification } = useApp();
  const todayStr = toLocalDateStr(new Date());

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [doneMap, setDoneMap] = useState<Record<string, string[]>>({});
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [coursePlans, setCoursePlans] = useState<any[]>([]);
  const [selectedExamType, setSelectedExamType] = useState<string>("FINAL");
  const [survival, setSurvival] = useState(false);
  const [planDays, setPlanDays] = useState<DayPlan[]>([]);
  const [fullPlanDays, setFullPlanDays] = useState<DayPlan[]>([]);
  const [skippedTopics, setSkippedTopics] = useState<{ ref: string; title: string; reason: string }[]>([]);
  const [planWarnings, setPlanWarnings] = useState<string[]>([]);
  const [planExamDate, setPlanExamDate] = useState<string | null>(null);
  const [planDailyHours, setPlanDailyHours] = useState<number>(2);
  const [isArchived, setIsArchived] = useState<boolean>(false);
  const [isFeasible, setIsFeasible] = useState<boolean>(true);

  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);
  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(todayStr));

  // Passed-exam action dialog ("new_exam" | "postponed" | null)
  const [examDateDialogMode, setExamDateDialogMode] = useState<"new_exam" | "postponed" | null>(null);
  const [newExamDateInput, setNewExamDateInput] = useState<string>("");
  const [submittingExamAction, setSubmittingExamAction] = useState(false);

  // Practice result logging modal state
  const [practiceLogTarget, setPracticeLogTarget] = useState<{ dateStr: string; task: DayTask } | null>(null);
  const [practiceCorrect, setPracticeCorrect] = useState<number>(5);
  const [practiceWrong, setPracticeWrong] = useState<number>(1);
  const [practiceSkipped, setPracticeSkipped] = useState<number>(0);
  const [submittingPracticeLog, setSubmittingPracticeLog] = useState(false);
  const [practiceStats, setPracticeStats] = useState<{
    totalAttempts: number;
    accuracyPct: number | null;
    masteredCount: number;
  }>({ totalAttempts: 0, accuracyPct: null, masteredCount: 0 });

  useEffect(() => {
    const loadSubjects = async () => {
      let enrolled: Course[] = [];
      try {
        const remote = await browseService.getEnrolledCourses();
        const local = getUserCourses();
        enrolled = (remote || []).map((rc) => {
          const match = local.find(
            (lc) => String(lc.id) === String(rc.id) || lc.name.toLowerCase() === rc.name.toLowerCase()
          );
          return {
            ...rc,
            topics: rc.topics && rc.topics.length > 0 ? rc.topics : match?.topics || [],
          };
        });
        saveUserCourses(enrolled);
      } catch {
        enrolled = getUserCourses();
      }
      setCourses(enrolled);

      const act = getActiveCourse();
      if (act) {
        try {
          const matched = enrolled.find((e) => String(e.id) === String(act.id)) || act;
          handleSelectSubject(matched);
          return;
        } catch {}
      }
      if (enrolled.length > 0) {
        handleSelectSubject(enrolled[0]);
      }
    };
    loadSubjects();
  }, []);

  useEffect(() => {
    const prefix = getUserStoragePrefix();
    const loadDoneState = () => {
      const map: Record<string, string[]> = {};
      planDays.forEach((d) => {
        const raw = localStorage.getItem(`sg-${prefix}-checklist-done-${d.date}`);
        if (raw) {
          try {
            map[d.date] = JSON.parse(raw);
          } catch {}
        }
      });
      setDoneMap(map);
    };
    loadDoneState();

    const handleSync = (e: any) => {
      if (e?.detail?.date) {
        setDoneMap((prev) => ({ ...prev, [e.detail.date]: e.detail.list }));
      } else {
        loadDoneState();
      }
    };
    window.addEventListener("sg-checklist-updated", handleSync);
    return () => window.removeEventListener("sg-checklist-updated", handleSync);
  }, [planDays]);

  const isTaskDone = (dateStr: string, t: DayTask) => {
    if (typeof t.isCompleted === "boolean" && t.id) {
      return t.isCompleted;
    }
    const taskId = `${selectedCourse?.name || "course"}-${dateStr}-${t.ref || t.title}`;
    const list = doneMap[dateStr] || [];
    return list.includes(taskId) || list.includes(t.ref) || list.includes(t.title);
  };

  const togglePlanTaskDone = async (dateStr: string, t: DayTask) => {
    if (isArchived) {
      toast.info("This archived plan is read-only.");
      return;
    }
    const isCurrentlyDone = isTaskDone(dateStr, t);
    if (!isCurrentlyDone && isPracticeTaskTag(t.tag) && t.id && selectedCourse) {
      setPracticeCorrect(5);
      setPracticeWrong(1);
      setPracticeSkipped(0);
      setPracticeLogTarget({ dateStr, task: t });
      return;
    }
    const prefix = getUserStoragePrefix();
    const taskKey = `${selectedCourse?.name || "course"}-${dateStr}-${t.ref || t.title}`;
    const nextCompleted = !isCurrentlyDone;

    const patchDays = (days: DayPlan[]) =>
      days.map((d) =>
        d.date !== dateStr
          ? d
          : {
              ...d,
              tasks: d.tasks.map((item) =>
                (t.id && item.id === t.id) || (!t.id && item.ref === t.ref && item.tag === t.tag && item.title === t.title)
                  ? { ...item, isCompleted: nextCompleted, xpAwarded: item.xpAwarded || nextCompleted }
                  : item
              ),
            }
      );
    setPlanDays((prev) => patchDays(prev));
    setFullPlanDays((prev) => patchDays(prev));

    const currentList = doneMap[dateStr] || [];
    const taskIdStr = t.id ? String(t.id) : null;
    const nextList = nextCompleted
      ? Array.from(new Set([...currentList, taskKey, ...(taskIdStr ? [taskIdStr] : [])]))
      : currentList.filter((id) => id !== taskKey && id !== taskIdStr && id !== t.ref && id !== t.title);
    setDoneMap((prev) => ({ ...prev, [dateStr]: nextList }));
    try {
      localStorage.setItem(`sg-${prefix}-checklist-done-${dateStr}`, JSON.stringify(nextList));
      if (dateStr === todayStr) {
        localStorage.setItem(`sg-${prefix}-checklist-done`, JSON.stringify(nextList));
      }
      if (selectedCourse) {
        const planKey = `sg-${prefix}-plan-${selectedCourse.id}`;
        const rawPlan = localStorage.getItem(planKey);
        if (rawPlan) {
          try {
            const parsedPlan = JSON.parse(rawPlan);
            if (Array.isArray(parsedPlan?.tasks)) {
              parsedPlan.tasks = parsedPlan.tasks.map((item: any) =>
                (t.id && item.id === t.id) ||
                (!t.id && item.date === dateStr && (item.topic_ref === t.ref || item.topicRef === t.ref) && (item.task_type || item.taskType || "STUDY").toUpperCase() === t.tag)
                  ? { ...item, is_completed: nextCompleted, isCompleted: nextCompleted }
                  : item
              );
              localStorage.setItem(planKey, JSON.stringify(parsedPlan));
              localStorage.setItem(`sg-${prefix}-plan-${selectedCourse.name}`, JSON.stringify(parsedPlan));
            }
          } catch {}
        }
        if (nextCompleted && t.ref) {
          const readingKey = `sg-${prefix}-reading-done-${selectedCourse.id}`;
          let doneTopics: string[] = [];
          try {
            doneTopics = JSON.parse(localStorage.getItem(readingKey) || "[]");
          } catch {}
          if (!doneTopics.includes(t.ref)) {
            localStorage.setItem(readingKey, JSON.stringify([...doneTopics, t.ref]));
          }
        }
      }
      window.dispatchEvent(new CustomEvent("sg-checklist-updated", { detail: { date: dateStr, list: nextList } }));
    } catch {}

    const isRealCourse =
      selectedCourse?.id &&
      !String(selectedCourse.id).startsWith("course-") &&
      !String(selectedCourse.id).startsWith("c-");

    if (t.id && isRealCourse && selectedCourse) {
      try {
        const res = await browseService.togglePlanTaskCompletion(selectedCourse.id, t.id, nextCompleted);
        if (res.xpGranted) {
          await refreshGamification();
          toast.success("+15 XP! Topic completed 🎉");
        }
        return;
      } catch (err: any) {
        setPlanDays((prev) =>
          patchDays(prev).map((d) =>
            d.date !== dateStr
              ? d
              : { ...d, tasks: d.tasks.map((item) => (item.id === t.id ? { ...item, isCompleted: isCurrentlyDone } : item)) }
          )
        );
        toast.error(err?.message || "Could not update task completion on server.");
        return;
      }
    }

    if (nextCompleted) {
      const xpKey = `sg-${prefix}-xp-awarded`;
      let awardedIds: string[] = [];
      try {
        awardedIds = JSON.parse(localStorage.getItem(xpKey) || "[]");
      } catch {}
      if (!t.xpAwarded && !awardedIds.includes(taskKey)) {
        try {
          localStorage.setItem(xpKey, JSON.stringify([...awardedIds, taskKey]));
        } catch {}
        addPoints(15);
        toast.success("+15 XP! Topic completed 🎉");
      }
    }
  };

  const applyPlanResponse = (planData: any, currentCourse: Course) => {
    const resolvedType = normalizeExamTypeValue(planData?.examType ?? planData?.exam_type ?? selectedExamType);
    setSelectedExamType(resolvedType);
    if (planData?.tasks) {
      formatAndSetTasks(planData.tasks, currentCourse);
    }
    extractAndSetPlanMeta(planData, currentCourse);
    setCoursePlans((prev) => {
      if (!planData) return prev;
      const filtered = prev.filter(
        (p) => normalizeExamTypeValue(p.examType ?? p.exam_type) !== resolvedType
      );
      const next = [...filtered, { ...planData, examType: resolvedType }].sort((a, b) =>
        String(a.examDate ?? a.exam_date ?? "").localeCompare(String(b.examDate ?? b.exam_date ?? ""))
      );
      const prefix = getUserStoragePrefix();
      try {
        localStorage.setItem(`sg-${prefix}-active-exam-${currentCourse.id || currentCourse.name}`, resolvedType);
        localStorage.setItem(`sg-${prefix}-plans-${currentCourse.id || currentCourse.name}`, JSON.stringify(next));
        localStorage.setItem(`sg-${prefix}-plan-${currentCourse.id}-${resolvedType}`, JSON.stringify(planData));
        localStorage.setItem(`sg-${prefix}-plan-${currentCourse.id}`, JSON.stringify(planData));
        localStorage.setItem(`sg-${prefix}-plan-${currentCourse.name}`, JSON.stringify(planData));
      } catch {}
      return next;
    });
  };

  const handleSelectExamPlan = (planItem: any) => {
    if (!selectedCourse || !planItem) return;
    const nextType = normalizeExamTypeValue(planItem.examType ?? planItem.exam_type);
    setSelectedExamType(nextType);
    setPlanDays([]);
    setFullPlanDays([]);
    setSkippedTopics([]);
    setPlanWarnings([]);
    setRescheduleError(null);
    setSurvival(false);
    setIsArchived(false);
    setIsFeasible(true);
    const exDate = planItem.examDate ?? planItem.exam_date ?? null;
    setPlanExamDate(exDate ? String(exDate) : null);
    if (planItem.tasks && planItem.tasks.length > 0) {
      formatAndSetTasks(planItem.tasks, selectedCourse);
    }
    extractAndSetPlanMeta(planItem, selectedCourse);
    try {
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-active-exam-${selectedCourse.id || selectedCourse.name}`, nextType);
    } catch {}
  };

  const handleRescheduleBehind = async () => {
    if (!selectedCourse) return;
    const isRealCourse =
      selectedCourse.id &&
      !String(selectedCourse.id).startsWith("course-") &&
      !String(selectedCourse.id).startsWith("c-");
    if (!isRealCourse) {
      toast.info("Open My Courses to regenerate your local schedule.");
      return;
    }
    setIsRescheduling(true);
    setRescheduleError(null);
    try {
      const updated = await browseService.rescheduleCoursePlan(selectedCourse.id, {
        clientToday: todayStr,
        examType: selectedExamType,
      });
      applyPlanResponse(updated, selectedCourse);
      toast.success("Unfinished tasks redistributed from today!");
    } catch (err: any) {
      const msg = err?.message || "Could not reschedule remaining plan. Ensure your exam date is in the future.";
      setRescheduleError(msg);
      toast.error(msg);
    } finally {
      setIsRescheduling(false);
    }
  };

  const handleRefreshFromServer = async () => {
    if (!selectedCourse) return;
    setIsRefreshing(true);
    try {
      if (selectedCourse.id && !String(selectedCourse.id).startsWith("course-") && !String(selectedCourse.id).startsWith("c-")) {
        const remote = await browseService.getCoursePlan(selectedCourse.id, selectedExamType);
        if (remote?.tasks && remote.tasks.length > 0) {
          applyPlanResponse(remote, selectedCourse);
          toast.success("Plan refreshed from server!");
          return;
        }
      }
      toast.info("Plan is already up to date.");
    } catch (err: any) {
      toast.error(err?.message || "Could not refresh plan from server.");
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleArchivePlan = async () => {
    if (!selectedCourse) return;
    setIsArchiving(true);
    try {
      const isRealCourse =
        selectedCourse.id &&
        !String(selectedCourse.id).startsWith("course-") &&
        !String(selectedCourse.id).startsWith("c-");
      if (isRealCourse) {
        const updated = await browseService.archiveCoursePlan(selectedCourse.id, selectedExamType);
        applyPlanResponse(updated, selectedCourse);
      } else {
        setIsArchived(true);
      }
      toast.success("Plan archived as read-only. Progress and points preserved!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to archive plan.");
    } finally {
      setIsArchiving(false);
    }
  };

  const handleSubmitExamDateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || !examDateDialogMode) return;
    if (!newExamDateInput || newExamDateInput <= todayStr) {
      toast.error("Please pick a future exam date (after today).");
      return;
    }

    setSubmittingExamAction(true);
    try {
      const isRealCourse =
        selectedCourse.id &&
        !String(selectedCourse.id).startsWith("course-") &&
        !String(selectedCourse.id).startsWith("c-");

      let updated: PlanResponseData | null = null;
      if (isRealCourse) {
        if (examDateDialogMode === "postponed") {
          updated = await browseService.rescheduleCoursePlan(selectedCourse.id, {
            examDate: newExamDateInput,
            clientToday: todayStr,
            examType: selectedExamType,
          });
        } else {
          updated = await browseService.generateOrUpdatePlan(selectedCourse.id, {
            examDate: newExamDateInput,
            dailyHours: planDailyHours || 2,
            mode: survival ? "survival" : "normal",
            prioritizeHardTopics: true,
            clientToday: todayStr,
            examType: selectedExamType,
          });
        }
      }

      // Also update local exam reminder
      saveExam({
        course: selectedCourse.name,
        courseId: selectedCourse.id,
        type: formatExamTypeLabel(selectedExamType),
        date: newExamDateInput,
        professor: "",
      });

      if (updated) {
        applyPlanResponse(updated, selectedCourse);
      } else {
        setPlanExamDate(newExamDateInput);
      }

      toast.success(
        examDateDialogMode === "postponed"
          ? `Exam postponed to ${newExamDateInput} and tasks redistributed!`
          : `New plan generated for ${newExamDateInput} (hard topics first)!`
      );
      setExamDateDialogMode(null);
    } catch (err: any) {
      toast.error(err?.message || "Could not update exam date.");
    } finally {
      setSubmittingExamAction(false);
    }
  };

  const handleSelectSubject = async (c: Course) => {
    let currentCourse = c;

    if (
      (!currentCourse.topics || currentCourse.topics.length === 0) &&
      currentCourse.id &&
      !String(currentCourse.id).startsWith("course-") &&
      !String(currentCourse.id).startsWith("c-")
    ) {
      try {
        const remoteTopics = await browseService.getCourseTopics(currentCourse.id);
        if (remoteTopics && remoteTopics.length > 0) {
          currentCourse = { ...currentCourse, topics: remoteTopics, status: "ready" };
          setSelectedCourse(currentCourse);
          setCourses((prev) =>
            prev.map((item) => (String(item.id) === String(currentCourse.id) ? currentCourse : item))
          );
        }
      } catch {}
    }

    setSelectedCourse(currentCourse);
    saveActiveCourse(currentCourse);
    setCoursePlans([]);
    setPlanDays([]);
    setFullPlanDays([]);
    setSkippedTopics([]);
    setPlanWarnings([]);
    setRescheduleError(null);
    setSurvival(false);
    setIsArchived(false);
    setIsFeasible(true);

    // Check matching exam date from local exams first
    const localExams = loadExams();
    const matchingExam = localExams
      .filter(
        (ex) =>
          (currentCourse.id && ex.courseId && String(ex.courseId) === String(currentCourse.id)) ||
          ex.course.toLowerCase().trim() === currentCourse.name.toLowerCase().trim()
      )
      .sort((a, b) => daysUntil(a.date) - daysUntil(b.date))[0];
    setPlanExamDate(matchingExam?.date || null);

    const prefix = getUserStoragePrefix();
    let preferredExamType = "";
    try {
      preferredExamType = localStorage.getItem(`sg-${prefix}-active-exam-${currentCourse.id || currentCourse.name}`) || "";
    } catch {}

    let allPlans: any[] = [];
    let planData: any = null;
    if (currentCourse.id && !String(currentCourse.id).startsWith("course-") && !String(currentCourse.id).startsWith("c-")) {
      try {
        const remoteList = await browseService.getCoursePlans(currentCourse.id);
        if (Array.isArray(remoteList) && remoteList.length > 0) {
          allPlans = remoteList;
        }
      } catch {}

      if (allPlans.length === 0) {
        try {
          let res = await browseService.getCoursePlan(currentCourse.id);
          const migratedFlagKey = `sg-${prefix}-migrated-plan-${currentCourse.id}`;
          if (res?.tasks && res.tasks.length > 0 && !localStorage.getItem(migratedFlagKey)) {
            const legacyKeys: string[] = [];
            res.tasks.forEach((task: any) => {
              if (!task.is_completed && !task.isCompleted && task.date) {
                const rawDone = localStorage.getItem(`sg-${prefix}-checklist-done-${task.date}`);
                if (rawDone) {
                  try {
                    const arr = JSON.parse(rawDone);
                    if (Array.isArray(arr)) legacyKeys.push(...arr);
                  } catch {}
                }
              }
            });
            if (legacyKeys.length > 0) {
              try {
                res = await browseService.migratePlanCompletions(currentCourse.id, Array.from(new Set(legacyKeys)));
              } catch {}
            }
            try {
              localStorage.setItem(migratedFlagKey, "1");
            } catch {}
          }
          if (res?.tasks && res.tasks.length > 0) {
            allPlans = [res];
          }
        } catch {}
      }
    }

    if (allPlans.length === 0) {
      try {
        const rawPlans = localStorage.getItem(`sg-${prefix}-plans-${currentCourse.id || currentCourse.name}`);
        if (rawPlans) {
          const parsedPlans = JSON.parse(rawPlans);
          if (Array.isArray(parsedPlans) && parsedPlans.length > 0) {
            allPlans = parsedPlans;
          }
        }
        if (allPlans.length === 0) {
          const localPlan =
            localStorage.getItem(`sg-${prefix}-plan-${currentCourse.id}`) ||
            (prefix === "guest" ? localStorage.getItem(`sg-plan-${currentCourse.id}`) : null);
          if (localPlan) {
            allPlans = [JSON.parse(localPlan)];
          } else {
            const activeP = getActivePlan();
            if (activeP) allPlans = [activeP];
          }
        }
      } catch {}
    }

    if (allPlans.length > 0) {
      setCoursePlans(allPlans);
      planData =
        (preferredExamType &&
          allPlans.find((p) => normalizeExamTypeValue(p.examType ?? p.exam_type) === normalizeExamTypeValue(preferredExamType))) ||
        allPlans[0];
      const chosenType = normalizeExamTypeValue(planData?.examType ?? planData?.exam_type);
      setSelectedExamType(chosenType);
      try {
        localStorage.setItem(`sg-${prefix}-plans-${currentCourse.id}`, JSON.stringify(allPlans));
        if (currentCourse.name) {
          localStorage.setItem(`sg-${prefix}-plans-${currentCourse.name}`, JSON.stringify(allPlans));
        }
      } catch {}
    }

    if (planData?.tasks && planData.tasks.length > 0) {
      formatAndSetTasks(planData.tasks, currentCourse);
    }
    if (planData) {
      extractAndSetPlanMeta(planData, currentCourse);
    }
  };

  const extractAndSetPlanMeta = (planData: any, courseParam?: Course) => {
    const curCourse = courseParam || selectedCourse;
    const topicTitleByRef: Record<string, string> = {};
    if (curCourse?.topics && Array.isArray(curCourse.topics)) {
      curCourse.topics.forEach((t: any, idx: number) => {
        const key = String(t.id || idx + 1);
        topicTitleByRef[key] = t.name || t.chapter_title || t.chapterTitle || `Topic ${key}`;
      });
    }

    const rawSkipped = planData?.skipped_topics || planData?.skippedTopics || [];
    const mappedSkipped = Array.isArray(rawSkipped)
      ? rawSkipped.map((s: any) => {
          const ref = String(s.ref ?? s.topicRef ?? "");
          return {
            ref,
            title: topicTitleByRef[ref] || `Topic ${ref}`,
            reason: String(s.reason || "NO_CAPACITY"),
          };
        })
      : [];
    setSkippedTopics(mappedSkipped);

    const rawWarnings = planData?.summary?.warnings || [];
    setPlanWarnings(Array.isArray(rawWarnings) ? rawWarnings.filter(Boolean) : []);
    setIsArchived(Boolean(planData?.summary?.archived));
    setIsFeasible(planData?.summary?.feasible !== false && mappedSkipped.length === 0);

    const exDate = planData?.exam_date || planData?.examDate;
    if (exDate) setPlanExamDate(String(exDate));

    const dh = planData?.daily_hours ?? planData?.dailyHours;
    if (typeof dh === "number" && dh > 0) setPlanDailyHours(dh);

    const modeStr = String(planData?.summary?.mode || "").toUpperCase();
    if (modeStr === "SURVIVAL") setSurvival(true);
    else if (modeStr === "NORMAL") setSurvival(false);

    setPracticeStats({
      totalAttempts: Number(planData?.summary?.practiceTotalAttempts ?? planData?.summary?.practice_total_attempts ?? 0),
      accuracyPct:
        planData?.summary?.practiceAccuracyPct ?? planData?.summary?.practice_accuracy_pct ?? null,
      masteredCount: Number(planData?.summary?.masteredTopicsCount ?? planData?.summary?.mastered_topics_count ?? 0),
    });
  };

  const handleOpenPracticeFile = async (fileId: number) => {
    if (!selectedCourse) return;
    try {
      const url = browseService.getPracticeFileDownloadUrl(selectedCourse.id, fileId);
      const token = getStoredAccessToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Could not open practice file.");
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err?.message || "Could not open practice file.");
    }
  };

  const handleSubmitPracticeLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!practiceLogTarget || !selectedCourse || !practiceLogTarget.task.id) return;
    const total = practiceCorrect + practiceWrong + practiceSkipped;
    if (total <= 0) {
      toast.warning("Enter at least 1 question (correct, wrong, or skipped).");
      return;
    }
    setSubmittingPracticeLog(true);
    try {
      const res = await browseService.logPracticeAttempt(selectedCourse.id, practiceLogTarget.task.id, {
        correctCount: practiceCorrect,
        wrongCount: practiceWrong,
        skippedCount: practiceSkipped,
        clientToday: todayStr,
      });
      if (res.xpGranted) {
        await refreshGamification();
      }
      const refreshed = await browseService.getCoursePlan(selectedCourse.id, selectedExamType);
      applyPlanResponse(refreshed, selectedCourse);
      if (res.outcome === "MASTERED") {
        toast.success(`Logged ${res.scorePct}% — Topic mastered! 🎉`);
      } else if (res.outcome === "EXTRA_PRACTICE_SOON") {
        toast.info(
          res.scheduledFollowUpDate
            ? `Logged ${res.scorePct}% (<60%) — Extra practice scheduled for ${res.scheduledFollowUpDate}.`
            : `Logged ${res.scorePct}% (<60%) — Extra practice recommended.`
        );
      } else {
        toast.success(
          res.scheduledFollowUpDate
            ? `Logged ${res.scorePct}% — Review scheduled for ${res.scheduledFollowUpDate}.`
            : `Logged ${res.scorePct}%!`
        );
      }
      setPracticeLogTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Could not log practice result.");
    } finally {
      setSubmittingPracticeLog(false);
    }
  };

  const formatAndSetTasks = (tasks: any[], courseParam?: Course) => {
    const topicMap: Record<string, { title: string }> = {};
    const curCourse = courseParam || selectedCourse;
    if (curCourse?.topics && Array.isArray(curCourse.topics)) {
      curCourse.topics.forEach((t: any, idx: number) => {
        const key = String(t.id || idx + 1);
        topicMap[key] = {
          title: t.name || t.chapter_title || t.chapterTitle || `Chapter ${idx + 1}`,
        };
      });
    }

    const grouped: Record<string, DayTask[]> = {};
    tasks.forEach((item) => {
      const d = item.date || todayStr;
      if (!grouped[d]) grouped[d] = [];

      const ref = String(item.topic_ref || item.topicRef || "");
      const mapped = topicMap[ref];
      const rawTitle =
        item.topic_title ||
        item.topicTitle ||
        item.chapter_title ||
        item.chapterTitle ||
        mapped?.title;

      const title =
        rawTitle && !/^\d+$/.test(rawTitle.trim())
          ? rawTitle
          : mapped?.title || (ref && !/^\d+$/.test(ref) ? ref : `Topic ${ref || 1}`);

      const tag = (item.task_type || item.taskType || item.tag || "STUDY").toUpperCase();
      const min = item.minutes || item.min || 10;

      const rawPracticeFileId = item.practice_file_id ?? item.practiceFileId;
      const rawPracticeFileName = item.practice_file_name ?? item.practiceFileName;
      const rawQuestionStart = item.question_start ?? item.questionStart;
      const rawQuestionEnd = item.question_end ?? item.questionEnd;

      grouped[d].push({
        id: typeof item.id === "number" ? item.id : undefined,
        ref,
        title,
        tag,
        min,
        desc: typeof item.description === "string" && item.description.trim() ? item.description.trim() : undefined,
        practiceFileId: typeof rawPracticeFileId === "number" ? rawPracticeFileId : undefined,
        practiceFileName: typeof rawPracticeFileName === "string" && rawPracticeFileName.trim() ? rawPracticeFileName.trim() : undefined,
        questionStart: typeof rawQuestionStart === "number" ? rawQuestionStart : undefined,
        questionEnd: typeof rawQuestionEnd === "number" ? rawQuestionEnd : undefined,
        isCompleted: Boolean(item.is_completed ?? item.isCompleted),
        completedAt: item.completed_at ?? item.completedAt ?? null,
        xpAwarded: Boolean(item.xp_awarded ?? item.xpAwarded),
      });
    });

    const formatted: DayPlan[] = Object.entries(grouped)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dayTasks]) => ({ date, tasks: dayTasks }));

    setFullPlanDays(formatted);
    setPlanDays(formatted);
    // Focus today if today has tasks, otherwise first available date
    if (formatted.some((d) => d.date === todayStr)) {
      setSelectedDateStr(todayStr);
      setWeekStart(getMondayOfWeek(todayStr));
    } else if (formatted.length > 0) {
      setSelectedDateStr(formatted[0].date);
      setWeekStart(getMondayOfWeek(formatted[0].date));
    }
  };

  const computeSurvivalPlan = (days: DayPlan[]): DayPlan[] => {
    const sliceCount = Math.max(1, Math.ceil(days.length * 0.7));
    return days
      .slice(0, sliceCount)
      .map((d) => ({
        ...d,
        tasks: d.tasks.filter((t, idx) => {
          if (d.tasks.length <= 1) return true;
          return t.tag === "STUDY" || idx % 2 === 0;
        }),
      }))
      .filter((d) => d.tasks.length > 0);
  };

  const handleToggleSurvival = async () => {
    if (isArchived) {
      toast.info("Unarchive or set a new exam date to edit this plan.");
      return;
    }
    const nextSurvival = !survival;
    setSurvival(nextSurvival);

    if (
      selectedCourse?.id &&
      !String(selectedCourse.id).startsWith("course-") &&
      !String(selectedCourse.id).startsWith("c-") &&
      planExamDate &&
      planExamDate > todayStr
    ) {
      try {
        const updated = await browseService.generateOrUpdatePlan(selectedCourse.id, {
          examDate: planExamDate,
          dailyHours: planDailyHours || 2,
          mode: nextSurvival ? "survival" : "normal",
          clientToday: todayStr,
          examType: selectedExamType,
        });
        applyPlanResponse(updated, selectedCourse);
        toast.success(
          nextSurvival
            ? "Survival Mode ON ⚡ — compressed to core topics (3/5/10m)."
            : "Normal Mode restored ✨."
        );
        return;
      } catch {}
    }

    if (nextSurvival) {
      const base = fullPlanDays.length > 0 ? fullPlanDays : planDays;
      setPlanDays(computeSurvivalPlan(base));
      toast.success("Survival Mode ON ⚡ — high-yield topics prioritized.");
    } else {
      setPlanDays(fullPlanDays.length > 0 ? fullPlanDays : planDays);
      toast.success("Normal Mode restored ✨.");
    }
  };

  const openTopicInReviewMode = (t: DayTask) => {
    if (!selectedCourse) return;
    saveActiveCourse(selectedCourse);
    if (t.tag === "CHEAT_SHEET_REVIEW") {
      try {
        sessionStorage.setItem(
          "sg-open-course-tab",
          JSON.stringify({ courseId: String(selectedCourse.id), tab: "cheatsheets" })
        );
      } catch {}
      nav({ to: "/courses" });
      return;
    }
    const chaps = selectedCourse.topics
      ? groupTopicsIntoChapters(selectedCourse.topics, selectedCourse.name)
      : [];
    const targetChap = chaps.find((ch) =>
      ch.topics.some(
        (tp) =>
          (t.ref && String(tp.id) === String(t.ref)) ||
          tp.name.toLowerCase().trim() === t.title.toLowerCase().trim()
      )
    );
    const chapterNum = targetChap?.chapterNumber || 1;
    nav({
      to: "/courses/$courseId/chapters/$chapterId",
      params: { courseId: String(selectedCourse.id), chapterId: String(chapterNum) },
      search: { topicId: t.ref || t.title },
    } as any);
  };

  // SCREEN 1: Subject Picker
  if (!selectedCourse) {
    return (
      <div className="w-full space-y-6 pb-24">
        <PageTitle
          title="Study Plan"
          sub="Select a subject to view your day-by-day revision schedule."
          right={
            <div className="flex items-center gap-2">
              <Button variant="magic" asChild className="hidden native:inline-flex gap-1.5 rounded-xl min-h-[44px]">
                <Link to="/pomodoro">
                  <Timer className="h-4 w-4" />
                  <span>Pomodoro</span>
                </Link>
              </Button>
              <Button variant="outline" asChild className="rounded-xl">
                <Link to="/courses">Manage Courses</Link>
              </Button>
            </div>
          }
        />

        {courses.length === 0 ? (
          <Card className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
            <Genie pose="low" className="mb-4 h-24 w-24" />
            <h2 className="text-xl font-semibold text-foreground">No subjects found</h2>
            <p className="mt-1 max-w-sm text-sm">
              Add a course from your college catalog or upload a syllabus to start your tailored study plan.
            </p>
            <Button variant="magic" className="mt-6 rounded-xl" asChild>
              <Link to="/courses">Go to Courses</Link>
            </Button>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => {
              const isReady = c.status === "ready";
              const topicsCount = c.topics?.length || 0;
              return (
                <Card
                  key={c.id}
                  className={cn(
                    "flex flex-col justify-between p-5 transition hover:border-primary/50 shadow-sm",
                    isReady ? "border-border/80" : "opacity-90"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-end gap-2">
                      <StatusBadge status={c.status} />
                    </div>
                    <h3 className="mt-2 text-lg font-bold text-foreground">{c.name}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {topicsCount > 0
                        ? `${topicsCount} topics prepared`
                        : isReady
                          ? "Syllabus ready"
                          : "Awaiting materials"}
                    </p>
                  </div>

                  <div className="mt-6 border-t border-border/50 pt-4">
                    {isReady ? (
                      <Button
                        variant="magic"
                        className="w-full justify-between rounded-xl"
                        onClick={() => handleSelectSubject(c)}
                      >
                        <span>View Study Plan</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button variant="outline" className="w-full justify-between rounded-xl" asChild>
                        <Link to="/courses">
                          <span>Upload Syllabus</span>
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Computed plan stats & exam state
  const rawExamDays = planExamDate ? daysUntil(planExamDate) : null;
  const isExamPassed = rawExamDays !== null && rawExamDays < 0;
  const isExamUpcoming = rawExamDays !== null && rawExamDays >= 0;

  const allTasks = planDays.flatMap((d) => d.tasks.map((t) => ({ ...t, date: d.date })));
  const totalTasksCount = allTasks.length;
  const completedTasksCount = allTasks.filter((t) => isTaskDone(t.date, t)).length;
  const totalPlannedMinutes = allTasks.reduce((sum, t) => sum + (t.min || 10), 0);
  const completedMinutes = allTasks
    .filter((t) => isTaskDone(t.date, t))
    .reduce((sum, t) => sum + (t.min || 10), 0);
  const isProblemSolvingCourse = normalizeCourseType(selectedCourse?.courseType) === "PROBLEM_SOLVING";
  const practiceTasksAll = allTasks.filter((t) => isPracticeTaskTag(t.tag));
  const practiceDoneCount = practiceTasksAll.filter((t) => isTaskDone(t.date, t)).length;
  const taskCompletionPct = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;
  const progressPct = isProblemSolvingCourse
    ? practiceStats.accuracyPct !== null
      ? Math.round(practiceStats.accuracyPct)
      : practiceTasksAll.length > 0
        ? Math.round((practiceDoneCount / practiceTasksAll.length) * 100)
        : taskCompletionPct
    : taskCompletionPct;

  const overdueTasks = isExamPassed
    ? []
    : planDays
        .filter((d) => d.date < todayStr)
        .flatMap((d) => d.tasks.filter((t) => !isTaskDone(d.date, t)));

  const reviewTopics = allTasks.filter((t) => t.tag === "REVIEW" && !isTaskDone(t.date, t));

  const dayMap = new Map<string, DayTask[]>();
  planDays.forEach((d) => dayMap.set(d.date, d.tasks));

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    const dateStr = toLocalDateStr(d);
    const tasks = dayMap.get(dateStr) || [];
    const doneCount = tasks.filter((t) => isTaskDone(dateStr, t)).length;
    return {
      dateStr,
      dayShort: d.toLocaleDateString(undefined, { weekday: "short" }),
      dayNum: d.getDate(),
      isToday: dateStr === todayStr,
      isExamDay: planExamDate === dateStr,
      tasks,
      doneCount,
    };
  });

  const selectedDayTasks = dayMap.get(selectedDateStr) || [];
  const examCalendarDate = planExamDate ? new Date(planExamDate + "T00:00:00") : undefined;

  const countdownBadgeCls =
    rawExamDays === null
      ? "bg-muted text-muted-foreground"
      : isExamPassed
        ? "bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30"
        : rawExamDays < 7
          ? "bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30"
          : rawExamDays <= 13
            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30"
            : "bg-primary/15 text-primary border border-primary/30";

  // SCREEN 2: Full-width Study Plan (70% Main / 30% Sticky Side Panel)
  return (
    <div className="w-full space-y-5 pb-24">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground rounded-xl shrink-0"
            onClick={() => setSelectedCourse(null)}
          >
            <ArrowLeft className="h-4 w-4" /> Subjects
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight truncate">
                {selectedCourse.name}
              </h1>
              {rawExamDays !== null && (
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums", countdownBadgeCls)}>
                  {isExamPassed
                    ? `Passed ${Math.abs(rawExamDays)}d ago`
                    : rawExamDays === 0
                      ? "Exam Today"
                      : `${rawExamDays}d left`}
                </span>
              )}
              {isArchived && (
                <span className="rounded-full bg-slate-500/15 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Archived (Read-only)
                </span>
              )}
            </div>
            {coursePlans.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {coursePlans.map((p) => {
                  const pType = normalizeExamTypeValue(p.examType ?? p.exam_type);
                  const isActive = pType === normalizeExamTypeValue(selectedExamType);
                  const pDate = p.examDate ?? p.exam_date;
                  return (
                    <button
                      key={pType}
                      type="button"
                      onClick={() => handleSelectExamPlan(p)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition",
                        isActive
                          ? "border-primary bg-primary text-primary-foreground shadow-xs"
                          : "border-border/70 bg-background hover:bg-muted text-muted-foreground"
                      )}
                    >
                      <span>{formatExamTypeLabel(pType)}</span>
                      {pDate && (
                        <span className={cn("text-[10px]", isActive ? "text-primary-foreground/80" : "text-muted-foreground/75")}>
                          · {pDate}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Header Actions: Pomodoro (native) + Survival Toggle + Single Reschedule + "⋯" Refresh */}
        {(planDays.length > 0 || fullPlanDays.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              asChild
              className="hidden native:inline-flex h-9 gap-1.5 rounded-xl border-primary/40 text-xs font-bold text-primary hover:bg-primary/10"
            >
              <Link to="/pomodoro">
                <Timer className="h-3.5 w-3.5" />
                <span>Pomodoro</span>
              </Link>
            </Button>
            <Button
              variant={survival ? "survival" : "outline"}
              size="sm"
              disabled={isArchived}
              onClick={handleToggleSurvival}
              className={cn(
                "h-9 gap-1.5 rounded-xl text-xs font-bold",
                survival
                  ? "bg-destructive text-destructive-foreground"
                  : "border-destructive/40 text-destructive hover:bg-destructive/10"
              )}
            >
              {survival ? <Siren className="h-3.5 w-3.5" /> : <Flame className="h-3.5 w-3.5" />}
              <span>Survival: {survival ? "ON" : "OFF"}</span>
            </Button>

            {isExamUpcoming && !isArchived && (
              <Button
                variant="magic"
                size="sm"
                onClick={handleRescheduleBehind}
                disabled={isRescheduling}
                className="h-9 gap-1.5 rounded-xl text-xs font-semibold"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", isRescheduling && "animate-spin")} />
                {isRescheduling ? "Rescheduling..." : "Reschedule"}
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl" aria-label="Plan options">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleRefreshFromServer} disabled={isRefreshing} className="cursor-pointer gap-2 text-xs font-semibold">
                  <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
                  {isRefreshing ? "Refreshing..." : "Refresh Plan"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {/* Main 70% / Sticky Side Panel 30% Grid */}
      {!isCourseMaterialUploaded(selectedCourse) ? (
        <Card className="flex flex-col items-center justify-center py-16 px-6 text-center border-amber-500/40 bg-amber-500/5">
          <AlertTriangle className="h-8 w-8 text-amber-500 mb-3" />
          <h2 className="text-xl font-bold text-foreground">Course Syllabus Not Uploaded</h2>
          <p className="mt-2 max-w-md text-xs text-muted-foreground">
            Upload your syllabus or slides for <strong>{selectedCourse.name}</strong> in My Courses to build your study plan.
          </p>
          <Button variant="magic" size="sm" asChild className="mt-5 rounded-xl">
            <Link to="/courses">
              <Upload className="mr-1.5 h-4 w-4" /> Upload Material
            </Link>
          </Button>
        </Card>
      ) : planDays.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
          <Genie pose="low" className="mb-4 h-24 w-24" />
          <h2 className="text-xl font-semibold text-foreground">No study plan generated yet</h2>
          <p className="mt-1 max-w-sm text-sm">
            Generate a personalized study schedule from your course chapters and exam date.
          </p>
          <Button variant="magic" className="mt-6 rounded-xl" asChild>
            <Link to="/courses">Generate plan</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(280px,3fr)] items-start">
          {/* MAIN COLUMN (~70%) */}
          <div className="space-y-4 min-w-0">
            {/* Passed Exam Banner (no overdue banners, reminders, or rescheduling) */}
            {isExamPassed && !isArchived && (
              <Card className="border-primary/30 bg-primary/5 p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      This exam date has passed
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Choose how you would like to handle this study plan. Completed progress and XP are always kept.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isArchiving}
                      onClick={handleArchivePlan}
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setNewExamDateInput("");
                        setExamDateDialogMode("postponed");
                      }}
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Postponed
                    </Button>
                    <Button
                      variant="magic"
                      size="sm"
                      onClick={() => {
                        setNewExamDateInput("");
                        setExamDateDialogMode("new_exam");
                      }}
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> New exam date
                    </Button>
                  </div>
                </div>
              </Card>
            )}

            {/* Insufficient Time -> Suggest Survival */}
            {isExamUpcoming && !isArchived && (!isFeasible || skippedTopics.length > 0) && !survival && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      Time is tight before your exam ({skippedTopics.length} topic(s) couldn&apos;t fit)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Switch to Survival Mode to focus on core topics only (3/5/10m).
                    </p>
                  </div>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleToggleSurvival}
                  className="rounded-xl text-xs font-semibold gap-1.5"
                >
                  <Flame className="h-3.5 w-3.5" /> Switch to Survival
                </Button>
              </div>
            )}

            {/* Overdue Banner (Upcoming only) */}
            {isExamUpcoming && !isArchived && overdueTasks.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
                  <div className="flex items-start gap-2.5">
                    <Clock className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        {overdueTasks.length} overdue {overdueTasks.length === 1 ? "task" : "tasks"}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Redistribute unfinished work over your remaining available days before the exam.
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="magic"
                    size="sm"
                    onClick={handleRescheduleBehind}
                    disabled={isRescheduling}
                    className="rounded-xl gap-1.5 text-xs font-semibold"
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", isRescheduling && "animate-spin")} />
                    {isRescheduling ? "Rescheduling..." : "Reschedule"}
                  </Button>
                </div>
                {rescheduleError && (
                  <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-destructive">
                    {rescheduleError}
                  </div>
                )}
              </div>
            )}

            {/* Week Strip with Navigation */}
            <Card className="p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-xl"
                    onClick={() =>
                      setWeekStart((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7))
                    }
                    aria-label="Previous week"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-xs sm:text-sm font-semibold text-foreground">
                    {weekStart.toLocaleDateString(undefined, { month: "short", day: "numeric" })} –{" "}
                    {new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6).toLocaleDateString(
                      undefined,
                      { month: "short", day: "numeric" }
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-xl"
                    onClick={() =>
                      setWeekStart((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7))
                    }
                    aria-label="Next week"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>

                {selectedDateStr !== todayStr && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelectedDateStr(todayStr);
                      setWeekStart(getMondayOfWeek(todayStr));
                    }}
                    className="h-8 rounded-xl text-xs font-semibold text-primary"
                  >
                    Today ↩
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {weekDays.map((w) => {
                  const isSelected = w.dateStr === selectedDateStr;
                  return (
                    <button
                      key={w.dateStr}
                      type="button"
                      onClick={() => setSelectedDateStr(w.dateStr)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-xl border py-2 px-1 text-center transition",
                        isSelected
                          ? "border-primary bg-primary/15 text-primary ring-2 ring-primary/30 font-bold"
                          : w.isToday
                            ? "border-primary/40 bg-primary/5 text-foreground font-semibold"
                            : "border-border/50 bg-muted/40 text-muted-foreground hover:bg-accent"
                      )}
                    >
                      <span className="text-[10px] font-bold uppercase">{w.dayShort}</span>
                      <span className="font-display text-sm font-bold tabular-nums">{w.dayNum}</span>
                      <span className="text-[10px] tabular-nums">
                        {w.isExamDay ? "🎯" : w.tasks.length > 0 ? `${w.doneCount}/${w.tasks.length}` : "—"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Compact Task Rows for Selected Day */}
            <Card className="p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-foreground">
                    {new Date(selectedDateStr + "T00:00:00").toLocaleDateString(undefined, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    })}
                  </h2>
                  {selectedDateStr === todayStr && (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                      Today
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {selectedDayTasks.length} {selectedDayTasks.length === 1 ? "task" : "tasks"}
                </span>
              </div>

              {selectedDayTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed py-10 text-center text-xs text-muted-foreground">
                  No tasks scheduled for this day.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDayTasks.map((t, idx) => {
                    const done = isTaskDone(selectedDateStr, t);
                    return (
                      <div
                        key={t.id || `${t.title}-${t.tag}-${idx}`}
                        onClick={() => openTopicInReviewMode(t)}
                        className={cn(
                          "group flex items-center justify-between gap-3 rounded-xl border p-3 transition cursor-pointer",
                          done
                            ? "border-transparent bg-muted/40 text-muted-foreground opacity-65"
                            : "border-border/60 bg-card hover:border-primary/50 hover:shadow-soft"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            aria-label="Toggle completed"
                            disabled={isArchived}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePlanTaskDone(selectedDateStr, t);
                            }}
                            className={cn(
                              "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition",
                              done
                                ? "border-emerald-500 bg-emerald-500 text-white"
                                : "border-muted-foreground/30 hover:border-primary"
                            )}
                          >
                            {done && <Check className="h-3.5 w-3.5" />}
                          </button>

                          <div className="min-w-0 flex-1">
                            <span className={cn("block text-sm font-semibold truncate", done && "line-through")}>
                              {t.title}
                            </span>
                            {(t.desc || t.practiceFileName) && (
                              <span className="block text-xs text-muted-foreground truncate">
                                {t.desc ||
                                  `${t.practiceFileName}${
                                    t.questionStart && t.questionEnd
                                      ? ` · Q${t.questionStart}-Q${t.questionEnd}`
                                      : ""
                                  }`}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {t.practiceFileId && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 px-2 text-[11px] font-semibold"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenPracticeFile(t.practiceFileId!);
                              }}
                            >
                              <ExternalLink className="h-3 w-3" />
                              Open file
                            </Button>
                          )}
                          <span
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[10px] font-bold uppercase",
                              t.tag === "REDO_MISTAKES"
                                ? "bg-destructive/15 text-destructive"
                                : t.tag === "CHEAT_SHEET_REVIEW"
                                  ? "bg-teal-500/15 text-teal-600 dark:text-teal-400"
                                  : isPracticeTaskTag(t.tag)
                                    ? "bg-violet-500/15 text-violet-600 dark:text-violet-400"
                                    : t.tag === "REVIEW"
                                      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                      : "bg-primary/10 text-primary"
                            )}
                          >
                            {formatTaskTagLabel(t.tag)}
                          </span>

                          <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground tabular-nums">
                            <Clock className="h-3 w-3" />
                            {formatDuration(t.min)}
                          </span>

                          {!isArchived && (
                            <Button
                              variant="ghost"
                              size="sm"
                              asChild
                              className="h-7 w-7 p-0 opacity-70 group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Link to="/pomodoro" title="Start focus session">
                                <Play className="h-3.5 w-3.5 text-primary" />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* STICKY SIDE PANEL (~30%) */}
          <aside className="space-y-4 lg:sticky lg:top-20">
            {/* Progress, Study Time, Daily Target */}
            <Card className="p-4 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-bold uppercase tracking-wider text-muted-foreground">Progress</span>
                  <span className="font-bold text-primary tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-gradient-magic transition-all duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                  {isProblemSolvingCourse && practiceStats.accuracyPct !== null
                    ? `Practice score: ${practiceStats.accuracyPct}% · ${practiceStats.masteredCount} mastered`
                    : `${completedTasksCount} of ${totalTasksCount} tasks completed`}
                </p>
                {!isProblemSolvingCourse && practiceStats.totalAttempts > 0 && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                    Practice accuracy: {practiceStats.accuracyPct ?? 0}% · {practiceStats.masteredCount} mastered
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs">
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-muted-foreground">Study Time</div>
                  <div className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                    {formatDuration(completedMinutes)} / {formatDuration(totalPlannedMinutes)}
                  </div>
                </div>
                <div className="rounded-xl bg-muted/40 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-muted-foreground">Daily Target</div>
                  <div className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                    {planDailyHours}h / day
                  </div>
                </div>
              </div>
            </Card>

            {/* Mini Calendar with Exam Date */}
            <Card className="p-3">
              <div className="flex items-center justify-between px-1 pb-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <CalendarIcon className="h-3.5 w-3.5 text-primary" /> Calendar
                </span>
                {planExamDate && (
                  <span className="text-[11px] font-semibold text-primary">
                    Exam: {planExamDate}
                  </span>
                )}
              </div>
              <Calendar
                mode="single"
                selected={new Date(selectedDateStr + "T00:00:00")}
                onSelect={(d) => {
                  if (d) {
                    const ds = toLocalDateStr(d);
                    setSelectedDateStr(ds);
                    setWeekStart(getMondayOfWeek(ds));
                  }
                }}
                modifiers={examCalendarDate ? { exam: examCalendarDate } : undefined}
                modifiersClassNames={{
                  exam: "ring-2 ring-destructive font-bold text-destructive",
                }}
                className="w-full p-0"
              />
            </Card>

            {/* Topics Marked for Review */}
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Topics for Review
                </span>
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {reviewTopics.length}
                </span>
              </div>
              {reviewTopics.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Topics you rate &ldquo;Review again&rdquo; or &ldquo;Hard&rdquo; will appear here.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {reviewTopics.map((rt, i) => (
                    <button
                      key={`${rt.ref}-${rt.date}-${i}`}
                      type="button"
                      onClick={() => openTopicInReviewMode(rt)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-border/50 px-3 py-2 text-left text-xs transition hover:border-primary/40 hover:bg-accent/50"
                    >
                      <span className="font-medium text-foreground truncate">{rt.title}</span>
                      <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">{rt.date}</span>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          </aside>
        </div>
      )}

      {/* Practice Result Logging Dialog */}
      <Dialog
        open={Boolean(practiceLogTarget)}
        onOpenChange={(open) => {
          if (!open) setPracticeLogTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log Practice Results</DialogTitle>
            <DialogDescription>
              {practiceLogTarget?.task.title} ({formatTaskTagLabel(practiceLogTarget?.task.tag || "PRACTICE_SET")})
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitPracticeLog} className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="p-correct" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Correct
                </Label>
                <Input
                  id="p-correct"
                  type="number"
                  min={0}
                  value={practiceCorrect}
                  onChange={(e) => setPracticeCorrect(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="h-9 rounded-lg text-center font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-wrong" className="text-xs font-semibold text-destructive">
                  Wrong
                </Label>
                <Input
                  id="p-wrong"
                  type="number"
                  min={0}
                  value={practiceWrong}
                  onChange={(e) => setPracticeWrong(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="h-9 rounded-lg text-center font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-skipped" className="text-xs font-semibold text-muted-foreground">
                  Skipped
                </Label>
                <Input
                  id="p-skipped"
                  type="number"
                  min={0}
                  value={practiceSkipped}
                  onChange={(e) => setPracticeSkipped(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="h-9 rounded-lg text-center font-mono"
                />
              </div>
            </div>
            {(() => {
              const tot = practiceCorrect + practiceWrong + practiceSkipped;
              const pct = tot > 0 ? Math.round((practiceCorrect / tot) * 100) : 0;
              return (
                <div className="rounded-xl border border-border/70 bg-muted/40 p-3 text-xs text-muted-foreground">
                  Score: <strong className="text-foreground">{pct}%</strong> —{" "}
                  {pct < 60
                    ? "Extra practice will be scheduled soon."
                    : pct <= 85
                      ? "Follow-up review will be scheduled in a few days."
                      : "Topic will be marked mastered!"}
                </div>
              );
            })()}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPracticeLogTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="magic" disabled={submittingPracticeLog}>
                {submittingPracticeLog ? "Saving..." : "Save & Complete"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog for Passed Exam -> New exam date OR Postponed */}
      <Dialog open={!!examDateDialogMode} onOpenChange={(o) => !o && setExamDateDialogMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {examDateDialogMode === "postponed" ? "Exam Postponed" : "Set New Exam Date"}
            </DialogTitle>
            <DialogDescription>
              {examDateDialogMode === "postponed"
                ? "Pick the new exam date. Unfinished tasks will be redistributed within your availability."
                : "Pick your new exam date. A fresh plan will be generated with hard topics scheduled first."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitExamDateAction} className="space-y-4 pt-2">
            <div className="grid gap-2">
              <Label htmlFor="new-exam-date">New Exam Date</Label>
              <Input
                id="new-exam-date"
                type="date"
                min={toLocalDateStr(new Date(Date.now() + 86400000))}
                value={newExamDateInput}
                onChange={(e) => setNewExamDateInput(e.target.value)}
                required
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setExamDateDialogMode(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="magic" disabled={submittingExamAction}>
                {submittingExamAction ? "Updating..." : examDateDialogMode === "postponed" ? "Redistribute Plan" : "Generate New Plan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
