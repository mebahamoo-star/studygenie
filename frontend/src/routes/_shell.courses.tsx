import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { useEffect, useMemo, useRef, useState } from "react";

import { Archive, CalendarIcon, Clock, Flame, LogOut, Plus, RotateCcw, Shield, Trash2, Upload, UserCheck, Wand2, BookOpen, ChevronDown, ChevronRight, FileText, Sparkles, Loader2, Flag, User, Brain, HelpCircle, Check, Pencil, MoreHorizontal } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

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

import { ReportCourseDialog } from "@/components/ReportCourseDialog";

import { toast } from "sonner";

import { Card, PageTitle } from "@/components/AppShell";

import { Genie } from "@/components/Genie";

import { MagicLoader, type UploadFileStatusItem } from "@/components/MagicLoader";
import { PracticeFilesTab } from "@/components/PracticeFilesTab";
import { CheatSheetsTab } from "@/components/CheatSheetsTab";
import { CourseChatTab } from "@/components/CourseChatTab";
import { COURSE_TYPE_OPTIONS, getCourseTypeMeta, normalizeCourseType } from "@/lib/course-type";
import type { CourseType } from "@/lib/api/types";
import {
  MakePlanDialog,
  type MakePlanSubmitParams,
  formatExamTypeLabel,
  normalizeExamTypeValue,
} from "@/components/MakePlanDialog";

function formatChapterHours(minutes: number): string {
  if (!minutes || minutes <= 0) return "0h";
  const hours = minutes / 60;
  const rounded = Math.round(hours * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}h`;
}

function formatUploadFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function detectChaptersLanguage(topics: Topic[], fallbackText?: string): "ar" | "en" {
  const sample =
    topics
      .map((t) => {
        const subText = Array.isArray(t.subtopics)
          ? t.subtopics
              .map((s: any) => (typeof s === "string" ? s : s?.title || s?.summary || ""))
              .join(" ")
          : "";
        return `${t.name || ""} ${t.contentExcerpt || ""} ${subText}`;
      })
      .join(" ")
      .trim() || fallbackText || "";
  return /[\u0600-\u06FF]/.test(sample) ? "ar" : "en";
}

function isSupportedSyllabusFile(f: File): boolean {
  return Boolean(
    f.name.match(/\.(pdf|pptx|ppt|ppsx|pps|potx|pptm|doc|docx|txt|md|csv)$/i) ||
      f.type === "application/pdf" ||
      f.type.includes("presentation") ||
      f.type.includes("powerpoint") ||
      f.type.includes("word") ||
      f.type.includes("text")
  );
}

import { StatusBadge } from "@/components/StatusBadge";

import { Button } from "@/components/ui/button";

import { Calendar } from "@/components/ui/calendar";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

import { Input } from "@/components/ui/input";

import { Label } from "@/components/ui/label";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { pageHead } from "@/lib/head";

import { browseService, syllabusService, examService, chatService } from "@/lib/api/services";

import { fetchApi, getStoredAccessToken, getStoredUser } from "@/lib/api/client";
import { useApp } from "@/lib/app-state";

import { deduplicateTopics, getUserCourses, saveUserCourses, getUserTaskKits, saveUserTaskKits, getUserStoragePrefix, toLocalDateStr, getActiveCourse, saveActiveCourse, getActivePlan, saveActivePlan, getUserAcademicProfile, saveUserAcademicProfile, isCourseMaterialUploaded } from "@/lib/courses-util";
import { postExamApi } from "@/features/post-exam/api/postExamApi";

import { clearExam, deleteExam, isCourseEnrolled, loadExam, loadExams, saveExam, daysUntil } from "@/lib/exam";

import { HoldToConfirmButton } from "@/components/ui/hold-to-confirm-button";

import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";

import { extractTopicSubtopics, getTopicMinutes, groupTopicsIntoChapters, type ChapterFileGroup } from "@/lib/chapter-utils";
import { cacheLocalSyllabusFile } from "@/lib/file-cache";
import type { Course, CourseMemberDto, CourseStatus, Topic } from "@/lib/api/types";

import { cn } from "@/lib/utils";



async function resolveNumericCollegeId(): Promise<number | null> {
  const academic = getUserAcademicProfile();
  const cachedId = Number(academic.col?.id);
  if (academic.col?.id && Number.isFinite(cachedId) && cachedId > 0) {
    return cachedId;
  }
  const storedUser = getStoredUser();
  const uniName = (storedUser?.universityName || academic.uni?.name || "").trim().toLowerCase();
  const colName = (storedUser?.college || academic.col?.name || "").trim().toLowerCase();
  if (!uniName && !academic.uni?.id) return null;

  try {
    let uniId = Number(academic.uni?.id);
    if (!Number.isFinite(uniId) || uniId <= 0) {
      const unis = await browseService.getUniversities();
      const matchedUni = unis.find((u) => u.name.trim().toLowerCase() === uniName);
      if (matchedUni) uniId = matchedUni.id;
    }
    if (!Number.isFinite(uniId) || uniId <= 0) return null;

    const colleges = await browseService.getColleges(uniId);
    const matchedCol = colName
      ? colleges.find((c) => c.name.trim().toLowerCase() === colName)
      : undefined;
    if (matchedCol) {
      saveUserAcademicProfile({
        uni: academic.uni ?? (uniName ? { id: uniId, name: storedUser?.universityName || academic.uni?.name || "" } : undefined),
        col: { id: matchedCol.id, name: matchedCol.name },
        major: academic.major,
      });
      return matchedCol.id;
    }
  } catch {
    // ignore lookup failures; caller handles null cleanly
  }
  return null;
}

export const Route = createFileRoute("/_shell/courses")({

  head: pageHead("My Courses", "Upload syllabi and join study challenges for your courses."),

  component: CoursesPage,

});



const catalogSuggestions = [

  { name: "Artificial Intelligence", code: "CS 461" },

  { name: "Database Systems", code: "CS 330" },

  { name: "Linear Algebra", code: "MATH 211" },

  { name: "Computer Networks", code: "CS 370" },

  { name: "Physics I", code: "PHYS 101" },

  { name: "Academic Writing", code: "ENG 102" },

  { name: "Discrete Mathematics", code: "MATH 140" },

  { name: "Software Engineering", code: "CS 380" },

];



function CoursesPage() {

  const [courseList, setCourseList] = useState<Course[]>([]);

  const [collegeCatalog, setCollegeCatalog] = useState<Course[]>([]);

  const [sel, setSel] = useState<string>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const urlCourseId = sp.get("courseId");
      if (urlCourseId) return urlCourseId;
      const raw = sessionStorage.getItem("sg-open-course-tab");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.courseId) return String(parsed.courseId);
      }
      const active = getActiveCourse();
      if (active?.id) return String(active.id);
    } catch {}
    return "";
  });

  const [open, setOpen] = useState(false);

  const [name, setName] = useState("");

  const [code, setCode] = useState("");

  const [newCourseType, setNewCourseType] = useState<CourseType>("THEORY");

  const [loadingSelectedTopics, setLoadingSelectedTopics] = useState(false);



  const refreshCourses = async () => {

    const { col } = getUserAcademicProfile();

    let colId: any = undefined;

    if (col?.id && !isNaN(Number(col.id))) colId = Number(col.id);



    // Parallel fetch: user enrolled courses + college catalog simultaneously

    const [enrolledRes, catalogRes] = await Promise.allSettled([

      browseService.getEnrolledCourses(),

      colId !== undefined ? browseService.getAllCourses(colId) : Promise.resolve([]),

    ]);



    let enrolled: Course[] = [];

    let isRemoteOnline = false;

    if (enrolledRes.status === "fulfilled" && Array.isArray(enrolledRes.value)) {

      enrolled = enrolledRes.value;

      isRemoteOnline = true;

    }



    if (catalogRes.status === "fulfilled" && Array.isArray(catalogRes.value)) {

      setCollegeCatalog(catalogRes.value);

      try {

        localStorage.setItem("sg-catalog-cache", JSON.stringify(catalogRes.value));

      } catch {}

    }



    const saved = getUserCourses();

    const savedMap = new Map<string, Course>();

    saved.forEach((c) => savedMap.set(c.name.trim().toLowerCase(), c));



    let myCourses: Course[] = [];

    if (isRemoteOnline) {

      myCourses = enrolled.map((c) => {

        const local = savedMap.get(c.name.trim().toLowerCase());

        const hasLocalTopics = local?.topics && local.topics.length > 0;

        return {

          ...c,

          topics: hasLocalTopics ? local.topics : c.topics || [],

          status: hasLocalTopics || c.status === "ready" ? "ready" : c.status,

        };

      });

    } else {

      myCourses = saved;

    }



    setCourseList(myCourses);

    saveUserCourses(myCourses);

    if (myCourses.length > 0) {
      let requestedCourseId = "";
      try {
        const sp = new URLSearchParams(window.location.search);
        requestedCourseId = sp.get("courseId") || "";
        if (!requestedCourseId) {
          const raw = sessionStorage.getItem("sg-open-course-tab");
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.courseId) requestedCourseId = String(parsed.courseId);
          }
        }
      } catch {}

      setSel((prev) => {
        if (requestedCourseId && myCourses.some((c) => String(c.id) === requestedCourseId)) {
          return requestedCourseId;
        }
        if (prev && myCourses.some((c) => String(c.id) === String(prev))) {
          return prev;
        }
        const active = getActiveCourse();
        if (active?.id && myCourses.some((c) => String(c.id) === String(active.id))) {
          return String(active.id);
        }
        return String(myCourses[0].id);
      });
    }



    // Prefetch missing topics concurrently

    const coursesNeedingTopics = enrolled.filter((c) => {

      const local = savedMap.get(c.name.trim().toLowerCase());

      return (!local?.topics || local.topics.length === 0) && c.id && !String(c.id).startsWith("course-") && !String(c.id).startsWith("c-");

    });



    if (coursesNeedingTopics.length > 0) {

      Promise.allSettled(

        coursesNeedingTopics.map(async (c) => {

          try {

            const remoteTopics = await browseService.getCourseTopics(c.id);

            if (remoteTopics && remoteTopics.length > 0) {

              setCourseList((prev) =>

                prev.map((pc) =>

                  String(pc.id) === String(c.id) || pc.name.toLowerCase() === c.name.toLowerCase()

                    ? { ...pc, topics: remoteTopics, status: "ready" }

                    : pc

                )

              );

              const currentSaved = getUserCourses();

              const updatedSaved = currentSaved.map((sc) =>

                String(sc.id) === String(c.id) || sc.name.toLowerCase() === c.name.toLowerCase()

                  ? { ...sc, topics: remoteTopics, status: "ready" }

                  : sc

              );

              saveUserCourses(updatedSaved);

            }

          } catch {}

        })

      );

    }

  };



  useEffect(() => {

    refreshCourses();

  }, []);



    const handleEnrollFromCatalog = async (catalogCourse: Course) => {

    const existing = courseList.find((c) => c.name.toLowerCase() === catalogCourse.name.toLowerCase());

    if (existing) {

      setSel(String(existing.id));

      setOpen(false);

      return;

    }



    let catalogTopics = catalogCourse.topics || [];

    if (catalogCourse.id && (!catalogTopics || catalogTopics.length === 0) && !String(catalogCourse.id).startsWith("course-") && !String(catalogCourse.id).startsWith("c-")) {

      try {

        const remote = await browseService.getCourseTopics(catalogCourse.id);

        if (remote && remote.length > 0) {

          catalogTopics = remote;

        }

      } catch {}

    }



    const courseWithTopics: Course = {

      ...catalogCourse,

      topics: catalogTopics,

      status: catalogTopics.length > 0 ? "ready" : catalogCourse.status,

    };



    const nextList = [courseWithTopics, ...courseList];

    setCourseList(nextList);

    saveUserCourses(nextList);

    setSel(String(courseWithTopics.id));

    setOpen(false);

    toast.success(`Enrolled in "${catalogCourse.name}"! ✨`);



    // Persist to Neon PostgreSQL cloud database for this user!

    try {

      if (catalogCourse.id && !String(catalogCourse.id).startsWith("c-") && !String(catalogCourse.id).startsWith("course-")) {

        await browseService.enrollCourse(catalogCourse.id);

      } else {

        await browseService.syncEnrolledCourses([catalogCourse.name]);

      }

    } catch {}

  };



  const handleAddCourse = async (courseName: string, courseCode?: string) => {

    const trimmed = courseName.trim();

    if (!trimmed) return;

    const existing = courseList.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());

    if (existing) {

      setSel(String(existing.id));

      setOpen(false);

      setName("");

      setCode("");

      return;

    }



    let newCourse: Course = {

      id: `course-${Date.now()}`,

      code: courseCode?.trim() && courseCode.trim().toUpperCase() !== "CUSTOM" ? courseCode.trim() : "",

      name: trimmed,

      status: "none" as CourseStatus,

      courseType: newCourseType,

    };



    try {
      const colId = await resolveNumericCollegeId();
      if (!colId) {
        throw new Error("Could not determine your college. Please select your university and college in Settings first.");
      }

      const created = await browseService.createCourse(colId, trimmed, newCourseType);

      if (created) {

        newCourse = {

          ...created,

          code: courseCode?.trim() && courseCode.trim().toUpperCase() !== "CUSTOM"

            ? courseCode.trim()

            : (created.code && created.code.toUpperCase() !== "CUSTOM" ? created.code : ""),

        };

        // Enroll in newly created course on Neon cloud database

        await browseService.enrollCourse(created.id).catch(() => {});

      }

    } catch (err) {

      console.warn("Could not create course in backend:", err);

    }



    const nextList = [newCourse, ...courseList.filter((c) => c.name.toLowerCase() !== trimmed.toLowerCase())];

    setCourseList(nextList);

    saveUserCourses(nextList);

    setSel(String(newCourse.id));

    setOpen(false);

    setName("");

    setCode("");

    toast.success(`Course "${trimmed}" added to My Courses! ✨`);

  };



  const handleLeaveCourse = async (courseId: string | number, keepPlansAndProgress: boolean) => {
    const isReal = courseId && !String(courseId).startsWith("course-") && !String(courseId).startsWith("c-");
    if (isReal) {
      await browseService.leaveCourse(courseId, keepPlansAndProgress);
    }
    const leftCourse = courseList.find((c) => String(c.id) === String(courseId));
    if (leftCourse && !keepPlansAndProgress) {
      deleteExam(leftCourse.name);
    }
    const nextList = courseList.filter((c) => String(c.id) !== String(courseId));
    setCourseList(nextList);
    saveUserCourses(nextList);
    if (String(sel) === String(courseId)) {
      setSel(nextList.length > 0 ? String(nextList[0].id) : "");
    }
    toast.success(
      keepPlansAndProgress
        ? "Left course. Your plans and progress were kept."
        : "Left course and removed your plans and progress."
    );
  };

  const handleDeleteCourse = async (

    courseId: string | number,

    e?: React.MouseEvent,

    skipPrompt: boolean = false

  ) => {

    e?.stopPropagation();

    if (!skipPrompt && !window.confirm("Remove this course from your My Courses list? Other classmates and shared syllabi will not be affected.")) return;



    try {

      if (courseId && !String(courseId).startsWith("course-") && !String(courseId).startsWith("c-")) {

        await browseService.unenrollCourse(courseId).catch(() => {});

      }

      const deletedCourse = courseList.find((c) => String(c.id) === String(courseId));

      if (deletedCourse) {

        deleteExam(deletedCourse.name);

      }



      const nextList = courseList.filter((c) => String(c.id) !== String(courseId));

      setCourseList(nextList);

      saveUserCourses(nextList);

      if (String(sel) === String(courseId)) {

        setSel(nextList.length > 0 ? String(nextList[0].id) : "");

      }

      toast.success("Course removed from My Courses.");

    } catch (err: any) {

      console.error("Delete course error:", err);

      toast.error(err?.message || "Failed to delete course.");

    }

  };



  const course = courseList.find((c) => String(c.id) === String(sel)) ?? courseList[0];



  useEffect(() => {

    if (!course) return;

    const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");

    if (isRealId && (!course.topics || course.topics.length === 0)) {

      setLoadingSelectedTopics(true);

      browseService

        .getCourseTopics(course.id)

        .then((ts) => {

          if (ts && ts.length > 0) {

            handleCourseStatusUpdate("ready", ts, course.id);

          }

        })

        .catch(() => {})

        .finally(() => {

          setLoadingSelectedTopics(false);

        });

    }

  }, [course?.id]);



  const handleResetChapters = async (courseId?: number | string) => {

    const targetId = courseId || course?.id;

    if (!targetId) return;

    try {

      const isRealId = targetId && !String(targetId).startsWith("course-") && !String(targetId).startsWith("c-");

      if (isRealId) {

        await browseService.resetCourseSyllabus(targetId).catch(() => {});

      }

    } catch (err) {

      console.warn("Could not reset syllabus on backend:", err);

    }

    handleCourseStatusUpdate("none", []);

    toast.success("Syllabus materials reset. You can now upload fresh documents.");

  };



  const handleCourseStatusUpdate = (updatedStatus: CourseStatus, newTopics?: Topic[], updatedId?: number | string) => {

    if (!course) return;

    const finalId = updatedId || course.id;

    const updated = courseList.map((c) =>

      String(c.id) === String(course.id)

        ? {

            ...c,

            id: finalId,

            status: updatedStatus,

            topics: newTopics !== undefined ? newTopics : c.topics || [],

          }

        : c

    );

    setCourseList(updated);

    saveUserCourses(updated);

    if (finalId !== course.id) {

      setSel(String(finalId));

    }

    const current = updated.find((c) => String(c.id) === String(finalId));

    if (current) saveActiveCourse(current);

  };



  const MAX_VISIBLE_TABS = 5;

  const { visibleCourses, overflowCourses } = useMemo(() => {
    if (courseList.length <= MAX_VISIBLE_TABS) {
      return { visibleCourses: courseList, overflowCourses: [] };
    }
    const selIdx = courseList.findIndex((c) => String(c.id) === String(sel));
    if (selIdx >= MAX_VISIBLE_TABS) {
      const visible = [
        ...courseList.slice(0, MAX_VISIBLE_TABS - 1),
        courseList[selIdx],
      ];
      const overflow = courseList.filter(
        (c) => !visible.some((vc) => String(vc.id) === String(c.id))
      );
      return { visibleCourses: visible, overflowCourses: overflow };
    }
    return {
      visibleCourses: courseList.slice(0, MAX_VISIBLE_TABS),
      overflowCourses: courseList.slice(MAX_VISIBLE_TABS),
    };
  }, [courseList, sel]);

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle title="My Courses" sub="Manage your courses and study materials" />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" className="h-9 gap-1.5 rounded-xl text-xs font-semibold">
              <Plus className="h-4 w-4" /> Add Course
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Add Course</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddCourse(name, code);
              }}
              className="mt-2 flex flex-col gap-4"
            >
              <div className="grid gap-2">
                <Label htmlFor="c-name">Course name</Label>
                <Input
                  id="c-name"
                  placeholder="e.g. Software Engineering"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-10 rounded-xl"
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="c-code">Course code (optional)</Label>
                <Input
                  id="c-code"
                  placeholder="e.g. CS 380"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="h-10 rounded-xl"
                />
              </div>

              <div className="grid gap-2">
                <Label>Course Type</Label>
                <div className="grid grid-cols-3 gap-2">
                  {COURSE_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setNewCourseType(opt.value)}
                      className={cn(
                        "flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition",
                        newCourseType === opt.value
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background hover:bg-muted text-foreground"
                      )}
                    >
                      <span className="text-xs font-bold">{opt.label}</span>
                      <span className="text-[10px] text-muted-foreground leading-tight">{opt.splitLabel}</span>
                    </button>
                  ))}
                </div>
              </div>

              {collegeCatalog.filter((cc) => !courseList.some((my) => my.name.toLowerCase() === cc.name.toLowerCase())).length > 0 && (
                <div className="grid gap-1.5 rounded-xl border border-primary/20 bg-primary/5 p-3">
                  <Label className="text-xs font-bold text-primary flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5" />
                    Available in your College (1-Click Enroll):
                  </Label>
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-auto pt-1">
                    {collegeCatalog
                      .filter((cc) => !courseList.some((my) => my.name.toLowerCase() === cc.name.toLowerCase()))
                      .map((cc) => (
                        <button
                          key={cc.id || cc.name}
                          type="button"
                          onClick={() => handleEnrollFromCatalog(cc)}
                          className="rounded-lg border border-primary/30 bg-background px-2.5 py-1 text-xs font-semibold text-foreground transition hover:border-primary hover:bg-primary/10 flex items-center gap-1"
                        >
                          <Plus className="h-3 w-3 text-primary" />
                          {cc.code && cc.code.toUpperCase() !== "CUSTOM" ? `${cc.code} · ` : ""}{cc.name}
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div className="grid gap-1.5">
                <Label className="text-xs text-muted-foreground">Suggestions:</Label>
                <div className="flex max-h-36 flex-wrap gap-1.5 overflow-auto pt-1">
                  {catalogSuggestions.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        setName(s.name);
                        setCode(s.code);
                      }}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:bg-accent",
                        name === s.name && "border-primary bg-primary text-primary-foreground hover:bg-primary"
                      )}
                    >
                      {s.code} · {s.name}
                    </button>
                  ))}
                </div>
              </div>

              <Button type="submit" variant="magic" className="mt-2" disabled={!name.trim()}>
                Add to My Courses
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Horizontal Course Tabs Bar */}
      {courseList.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border/70 pb-3 overflow-x-auto no-scrollbar">
          {courseList.map((c) => {
            const isSelected = String(sel) === String(c.id);
            return (
              <div key={c.id} className="relative group shrink-0">
                <button
                  type="button"
                  onClick={() => setSel(String(c.id))}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition border pr-8",
                    isSelected
                      ? "border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary/30 font-bold"
                      : "border-border/60 bg-card hover:border-primary/40 hover:bg-accent/40 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full shrink-0",
                      c.status === "ready"
                        ? "bg-emerald-500 shadow-xs shadow-emerald-500/50"
                        : c.status === "processing"
                          ? "bg-amber-500 animate-pulse"
                          : "bg-muted-foreground/40"
                    )}
                    title={c.status === "ready" ? "Syllabus ready" : c.status === "processing" ? "Processing" : "No syllabus uploaded"}
                  />
                  <span className="truncate max-w-[140px] sm:max-w-[200px]">{c.name}</span>
                </button>

                {/* Tab More Menu (Delete Course) */}
                <div className="absolute right-1 top-1/2 -translate-y-1/2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        onClick={(e) => e.stopPropagation()}
                        className="h-6 w-6 rounded-md hover:bg-background/80 flex items-center justify-center text-muted-foreground/60 hover:text-foreground opacity-60 group-hover:opacity-100 transition"
                        title="Course actions"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCourse(c.id);
                        }}
                        className="text-destructive focus:text-destructive cursor-pointer gap-2 text-xs font-semibold"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete Course
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Content Area (Full width) */}
      {courseList.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
          <Genie pose="low" className="mb-4 h-24 w-24" />
          <h2 className="text-xl font-semibold text-foreground">Welcome to College Courses</h2>
          <p className="mt-1 max-w-sm text-sm">
            Add a course you are taking this semester to upload its syllabus and create tailored study plans.
          </p>
          <Button onClick={() => setOpen(true)} variant="magic" className="mt-6">
            <Plus className="mr-1 h-4 w-4" /> Add Your First Course
          </Button>
        </Card>
      ) : loadingSelectedTopics ? (
        <Card className="flex flex-col items-center justify-center py-20 text-center text-muted-foreground">
          <Loader2 className="mb-4 h-8 w-8 animate-spin text-primary" />
          <h3 className="text-lg font-semibold text-foreground">Loading Course Syllabus...</h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Retrieving chapters and topics from your college library.
          </p>
        </Card>
      ) : course && ((course.status === "ready" && course.topics && course.topics.length > 0) || (course.topics && course.topics.length > 0)) ? (
        <JoinChallenge
          key={String(course.id) || course.name}
          course={course}
          onTopicsUpdated={(newTopics) => handleCourseStatusUpdate("ready", newTopics)}
          onCourseTypeUpdated={async (nextType) => {
            const isReal = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
            if (isReal) {
              try {
                await browseService.updateCourseType(course.id, nextType);
              } catch {}
            }
            const nextList = courseList.map((item) =>
              String(item.id) === String(course.id) ? { ...item, courseType: nextType } : item
            );
            setCourseList(nextList);
            saveUserCourses(nextList);
            toast.success(`Course type set to ${getCourseTypeMeta(nextType).label}`);
          }}
          onResetChapters={() => handleResetChapters(course.id)}
          onLeaveCourse={(keepPlans) => handleLeaveCourse(course.id, keepPlans)}
          onCourseUpdated={(updated) => {
            const nextList = courseList.map((item) =>
              String(item.id) === String(updated.id) ? { ...item, ...updated } : item
            );
            setCourseList(nextList);
            saveUserCourses(nextList);
          }}
          onDeleteCourse={async () => {
            const isReal = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
            if (isReal) {
              await browseService.deleteCourse(course.id);
            }
            const nextList = courseList.filter((c) => String(c.id) !== String(course.id));
            setCourseList(nextList);
            saveUserCourses(nextList);
            if (String(sel) === String(course.id)) {
              setSel(nextList.length > 0 ? String(nextList[0].id) : "");
            }
            toast.success("Course soft-deleted (restorable for 30 days).");
          }}
        />
      ) : (
        <EmptyUpload
          key={String(course?.id) || course?.name || "empty"}
          processing={course?.status === "processing"}
          course={course}
          onReady={(extractedTopics, realId) => handleCourseStatusUpdate("ready", extractedTopics, realId)}
          onDeleteCourse={() => handleDeleteCourse(course?.id || "")}
        />
      )}
    </div>
  );
}



function EmptyUpload({

  processing,

  course,

  onReady,

  onDeleteCourse,

}: {

  processing: boolean;

  course?: Course | undefined;

  onReady: (newTopics?: Topic[], updatedId?: number | string) => void;

  onDeleteCourse?: () => void;

}) {

  const [drag, setDrag] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);

  const [isApiFinished, setIsApiFinished] = useState(false);

  const [fileCount, setFileCount] = useState(0);

  const [uploadFileStatuses, setUploadFileStatuses] = useState<UploadFileStatusItem[]>([]);

  const [uploadStatusText, setUploadStatusText] = useState("");

  const [currentUploadFileIdx, setCurrentUploadFileIdx] = useState(1);

  const [reportDialogOpen, setReportDialogOpen] = useState(false);

  const handleFileUpload = async (fileList?: FileList | File[] | null) => {

    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList).filter(isSupportedSyllabusFile);



    if (files.length === 0) {

      toast.error("Please select a PDF, PowerPoint presentation, or document.");

      return;

    }



    setFileCount(files.length);

    setUploadFileStatuses(
      files.map((f) => ({
        name: f.name,
        sizeLabel: formatUploadFileSize(f.size),
        status: "queued",
      }))
    );

    setCurrentUploadFileIdx(1);

    setUploadStatusText(
      `Uploading "${files[0]?.name || "document"}" (1 of ${files.length})...`
    );

    setAnalyzing(true);

    setIsApiFinished(false);



    try {

      // 1. Ensure course has a real numeric ID in Neon PostgreSQL so chapters are saved to cloud DB

      let targetCourseId = course?.id;

      if (!targetCourseId || String(targetCourseId).startsWith("course-") || String(targetCourseId).startsWith("c-")) {

        try {
          const colId = await resolveNumericCollegeId();
          if (!colId) {
            throw new Error("Could not determine your college. Please select your university and college in Settings first.");
          }

          const created = await browseService.createCourse(colId, course?.name || "My Course");

          if (created?.id) {

            targetCourseId = created.id;

            await browseService.enrollCourse(created.id).catch(() => {});

          }

        } catch (err) {

          console.warn("Could not ensure course in cloud DB:", err);

        }

      }



      const allExtractedTopics: Topic[] = [];

      const seenTitles = new Set<string>();



      for (let i = 0; i < files.length; i++) {

        const file = files[i];
        if (!file) continue;

        setCurrentUploadFileIdx(i + 1);
        setUploadStatusText(`Uploading "${file.name}" (${i + 1} of ${files.length})...`);
        setUploadFileStatuses((prev) =>
          prev.map((item, idx) =>
            idx === i ? { ...item, status: "uploading", detail: "Uploading document..." } : item
          )
        );

        const extractTimer = setTimeout(() => {
          setUploadStatusText(
            `Extracting chapters from "${file.name}" (${i + 1} of ${files.length})...`
          );
          setUploadFileStatuses((prev) =>
            prev.map((item, idx) =>
              idx === i && item.status === "uploading"
                ? { ...item, status: "extracting", detail: "Extracting chapters & topics..." }
                : item
            )
          );
        }, 200);

        let parsed: any;
        try {
          parsed = await syllabusService.parseSyllabus(file, course?.name, targetCourseId);
          await cacheLocalSyllabusFile(targetCourseId || course?.name || "course", file.name, file);
        } finally {
          clearTimeout(extractTimer);
        }

        const topicsList = parsed?.topics || parsed?.data?.topics || [];
        const rawSuggested = parsed?.suggestedCourseType || parsed?.suggested_course_type || parsed?.data?.suggestedCourseType || parsed?.data?.suggested_course_type;
        if (rawSuggested) {
          try {
            const pfx = getUserStoragePrefix();
            localStorage.setItem(
              `sg-${pfx}-suggested-type-${targetCourseId || course?.name}`,
              normalizeCourseType(rawSuggested)
            );
          } catch {}
        }

        setUploadFileStatuses((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "done",
                  detail: `${topicsList.length} topic(s) extracted`,
                }
              : item
          )
        );

        if (topicsList.length > 0) {

          for (const t of topicsList) {

            let title = (t.categoryTitle || t.category_title || t.chapter_title || t.chapterTitle || t.name || "").trim().replace(/\s*\(Part\s*\d+\)$/i, "").trim();

            if (!title) continue;

            const normKey = title.replace(/^chapter\s*\d+[:\s.-]*/i, "").trim().toLowerCase();

            if (seenTitles.has(normKey)) continue; // Strictly prevent duplicate syllabus chapters

            seenTitles.add(normKey);



            const subtopicsList = (t.subtopics || []).map((s: any) =>

              typeof s === "object" && s !== null ? (s.title ? `${s.title}: ${s.summary || ""}`.trim() : JSON.stringify(s)) : String(s)

            );

            const excerpt = t.content_excerpt || t.contentExcerpt || (

              Array.isArray(t.subtopics)

                ? t.subtopics.map((s: any) => typeof s === "object" && s?.summary ? `${s.title}: ${s.summary}` : "").filter(Boolean).join("\n\n")

                : ""

            );



            allExtractedTopics.push({

              id: t.order_index || t.orderIndex || (allExtractedTopics.length + 1),

              name: title,

              fileName: file.name,

              fileIndex: i + 1,

              slideCount: Number(parsed?.pages ?? parsed?.data?.pages) > 0 ? Number(parsed?.pages ?? parsed?.data?.pages) : undefined,

              durationMinutes: Math.round((t.estimated_hours || t.estimatedHours || 2) * 60),

              importance: t.importance || 4,

              subtopics: subtopicsList,

              contentExcerpt: excerpt,

            });

          }

        }



        const flashcardsList = (parsed?.flashcards || parsed?.data?.flashcards || []).slice(0, 10);

        if (flashcardsList.length > 0) {

          try {

            const allKits = getUserTaskKits();

            const kitKey = (course?.name || "course").toLowerCase().trim();

            const currentKit = allKits[kitKey] || { flashcards: [], quiz: [] };

            const existing = currentKit.flashcards || [];

            const mappedNew = flashcardsList.map((fc: any, fIdx: number) => ({

              id: `fc-${Date.now()}-${fIdx}`,

              front: fc.question || fc.q || fc.front || "Question",

              back: fc.answer || fc.a || fc.back || "Answer",

              q: fc.question || fc.q || fc.front || "Question",

              a: fc.answer || fc.a || fc.back || "Answer",

              chapter: fc.topicTag || course?.name || "Key Concepts",

            }));

            allKits[kitKey] = {

              ...currentKit,

              flashcards: [...mappedNew, ...existing].slice(0, 10),

            };

            saveUserTaskKits(allKits);

            toast.success(`Generated ${flashcardsList.length} high-yield study flashcards! ✨`);

          } catch (e) {

            console.warn("Could not save flashcards locally:", e);

          }

        }

      }



      // Check remote DB topics if real ID
      let finalTopics = allExtractedTopics;
      if (targetCourseId && !String(targetCourseId).startsWith("course-") && !String(targetCourseId).startsWith("c-")) {
        try {
          const remoteTopics = await browseService.getCourseTopics(targetCourseId);
          if (remoteTopics && remoteTopics.length > 0) {
            const remoteMap = new Map<string, number | string>();
            remoteTopics.forEach((rt) => remoteMap.set(rt.name.trim().toLowerCase(), rt.id));
            finalTopics = allExtractedTopics.map((at) => {
              const dbId = remoteMap.get(at.name.trim().toLowerCase());
              return {
                ...at,
                id: dbId ?? at.id,
              };
            });
          }
        } catch {}
      }



      if (finalTopics.length === 0) {

        throw new Error("No topics could be extracted from this document. Please ensure it has readable text.");

      }



      // Signal completion to MagicLoader and smoothly transition

      setUploadStatusText("Upload complete! Chapters ready ✨");

      setIsApiFinished(true);

      setTimeout(() => {

        setAnalyzing(false);

        toast.success(`Successfully analyzed chapter materials! ${finalTopics.length} chapters ready ✨`);

        onReady(finalTopics, targetCourseId);

      }, 600);

    } catch (err: any) {

      console.error("Document parse error:", err);

      setUploadFileStatuses((prev) =>
        prev.map((item) =>
          item.status === "uploading" || item.status === "extracting"
            ? { ...item, status: "error", detail: err?.message || "Upload failed" }
            : item
        )
      );

      toast.error(err?.message || "Could not parse document. Please check the file and try again.");

      setAnalyzing(false);

      setIsApiFinished(false);

    }

  };



  if (processing || analyzing) {

    return (

      <Card className="py-6">

        <div data-testid="initial-upload-screen">

          <MagicLoader

            duration={Math.max(22000, fileCount * 15000)}

            courseTitle={course?.name || "Uploaded Chapter & Materials"}

            isComplete={isApiFinished}

            statusText={uploadStatusText}

            currentFileIndex={currentUploadFileIdx}

            totalFiles={uploadFileStatuses.length}

            fileStatuses={uploadFileStatuses}

          />

        </div>

      </Card>

    );

  }



  return (

    <Card className="relative flex flex-col items-center py-12 text-center">

      {course && (

        <div className="mb-4 flex w-full items-center justify-between border-b pb-4">

          <div className="text-left">

            {course.code && course.code.toUpperCase() !== "CUSTOM" && (

              <span className="text-xs font-bold uppercase text-muted-foreground">{course.code}</span>

            )}

            <h3 className="text-lg font-semibold">{course.name}</h3>

          </div>

          <div className="flex items-center gap-2">

            <Button

              size="sm"

              variant="outline"

              className="gap-1.5 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10 h-8 text-xs font-semibold"

              onClick={() => setReportDialogOpen(true)}

              title="Report this course if syllabus or details are incorrect"

            >

              <Flag className="h-3.5 w-3.5 text-amber-500" /> Report Course

            </Button>

            {onDeleteCourse && (

              <HoldToConfirmButton

                duration={1500}

                onConfirm={() => onDeleteCourse()}

                className="h-8 gap-1.5"

              >

                <Trash2 className="h-3.5 w-3.5" /> Hold to Delete

              </HoldToConfirmButton>

            )}

          </div>

        </div>

      )}

      <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-magic text-primary-foreground shadow-glow">

        <Upload className="h-8 w-8" />

      </div>

      <h2 className="mt-4 text-2xl font-semibold">Upload Syllabus or Chapters</h2>

      <p className="mt-1 max-w-md text-sm text-muted-foreground">

        Upload your syllabus or lecture slide decks (PDF, PPT, PPTX) to extract all topics and build your schedule.

      </p>



      <div

        onDragOver={(e) => {

          e.preventDefault();

          setDrag(true);

        }}

        onDragLeave={() => setDrag(false)}

        onDrop={(e) => {

          e.preventDefault();

          setDrag(false);

          handleFileUpload(e.dataTransfer.files);

        }}

        className={cn(

          "mt-6 flex w-full max-w-lg cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 transition",

          drag ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"

        )}

      >

        <input

          type="file"

          id="course-file-upload"

          className="hidden"

          multiple

          accept=".pdf,.ppt,.pptx,.doc,.docx,.txt,.md,.csv,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"

          onChange={(e) => handleFileUpload(e.target.files)}

        />

        <label htmlFor="course-file-upload" className="cursor-pointer">

          <span className="font-semibold text-primary">Click to upload</span> or drag and drop

          <span className="block text-xs text-muted-foreground">PDF (.pdf) or PowerPoint (.ppt, .pptx) files up to 50MB</span>

        </label>

      </div>

      {course && (

        <ReportCourseDialog

          open={reportDialogOpen}

          onOpenChange={setReportDialogOpen}

          courseName={course.name}

          courseId={course.id}

        />

      )}

    </Card>

  );

}



const DEFAULT_WEEKDAY_HOURS: Record<number, number> = {
  0: 2.5,
  1: 2.5,
  2: 2.5,
  3: 2.5,
  4: 0,
  5: 2.5,
  6: 2.5,
};

function JoinChallenge({

  course,

  onTopicsUpdated,

  onCourseTypeUpdated,

  onResetChapters,
  onLeaveCourse,
  onCourseUpdated,
  onDeleteCourse,

}: {

  course: Course;

  onTopicsUpdated?: (newTopics: Topic[]) => void;

  onCourseTypeUpdated?: (nextType: CourseType) => Promise<void> | void;

  onResetChapters?: () => void;

  onLeaveCourse?: (keepPlansAndProgress: boolean) => Promise<void> | void;

  onCourseUpdated?: (updated: Course) => void;

  onDeleteCourse?: () => Promise<void> | void;

}) {

  const nav = useNavigate();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const allExams = loadExams();
  const matchingExams = allExams.filter(
    (e) =>
      (course.id && e.courseId && String(e.courseId) === String(course.id)) ||
      e.course.toLowerCase().trim() === course.name.toLowerCase().trim()
  );
  const nearestUpcomingExam = matchingExams
    .filter((e) => daysUntil(e.date) >= 0)
    .sort((a, b) => daysUntil(a.date) - daysUntil(b.date))[0];
  const courseExam = nearestUpcomingExam || matchingExams[0];

  const [date, setDate] = useState<Date | undefined>(() => {
    if (nearestUpcomingExam?.date) {
      const parsed = new Date(nearestUpcomingExam.date + "T00:00:00");
      if (!isNaN(parsed.getTime())) return parsed;
    }
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return d;
  });

  const [mode, setMode] = useState<"normal" | "survival">("normal");
  const [dailyHours, setDailyHours] = useState<number>(2.5);
  const [restWeekdays, setRestWeekdays] = useState<number[]>(() => {
    try {
      const prefix = getUserStoragePrefix();
      const saved = localStorage.getItem(`sg-${prefix}-rest-days-${course.id || course.name}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((d) => typeof d === "number" && d >= 0 && d <= 6);
        }
      }
    } catch {}
    return [4]; // Default: Friday (Python weekday 4)
  });
  const [customWeekdayHoursEnabled, setCustomWeekdayHoursEnabled] = useState(false);
  const [weekdayHoursMap, setWeekdayHoursMap] = useState<Record<number, number>>({ ...DEFAULT_WEEKDAY_HOURS });
  const [existingPlans, setExistingPlans] = useState<PlanResponseData[]>([]);

  useEffect(() => {
    let active = true;
    const prefix = getUserStoragePrefix();

    const applySavedPlanSettings = (savedPlan: any, fromServer: boolean) => {
      if (!active || !savedPlan) return;
      const savedExamDate = savedPlan.exam_date ?? savedPlan.examDate;
      if (savedExamDate && typeof savedExamDate === "string") {
        const parsed = new Date(savedExamDate + "T00:00:00");
        if (!isNaN(parsed.getTime())) {
          setDate(parsed);
        }
      }
      const savedDailyHours = savedPlan.daily_hours ?? savedPlan.dailyHours;
      if (typeof savedDailyHours === "number" && savedDailyHours > 0) {
        setDailyHours(savedDailyHours);
      }
      const savedMode = savedPlan.summary?.mode;
      if (savedMode && typeof savedMode === "string") {
        setMode(savedMode.toLowerCase() === "survival" ? "survival" : "normal");
      }
      const savedRest = savedPlan.rest_weekdays ?? savedPlan.restWeekdays;
      if (Array.isArray(savedRest)) {
        setRestWeekdays(savedRest.filter((d: any) => typeof d === "number" && d >= 0 && d <= 6));
      }
      const savedWh = savedPlan.weekday_hours ?? savedPlan.weekdayHours;
      if (savedWh && typeof savedWh === "object" && Object.keys(savedWh).length > 0) {
        const normalized: Record<number, number> = { ...DEFAULT_WEEKDAY_HOURS };
        Object.entries(savedWh).forEach(([k, v]) => {
          const dayNum = Number(k);
          const hrsVal = Number(v);
          if (!isNaN(dayNum) && dayNum >= 0 && dayNum <= 6 && !isNaN(hrsVal)) {
            normalized[dayNum] = hrsVal;
          }
        });
        setWeekdayHoursMap(normalized);
        setCustomWeekdayHoursEnabled(true);
      } else if (fromServer) {
        setCustomWeekdayHoursEnabled(false);
        setWeekdayHoursMap({ ...DEFAULT_WEEKDAY_HOURS });
        try {
          localStorage.removeItem(`sg-${prefix}-weekday-hours-${course.id || course.name}`);
        } catch {}
      }
    };

    try {
      const rawPlans = localStorage.getItem(`sg-${prefix}-plans-${course.id || course.name}`);
      if (rawPlans) {
        const parsedPlans = JSON.parse(rawPlans);
        if (Array.isArray(parsedPlans) && parsedPlans.length > 0) {
          setExistingPlans(parsedPlans);
        }
      }
      const rawPlan =
        localStorage.getItem(`sg-${prefix}-plan-${course.id}`) ||
        localStorage.getItem(`sg-${prefix}-plan-${course.name}`);
      if (rawPlan) {
        const parsedSingle = JSON.parse(rawPlan);
        applySavedPlanSettings(parsedSingle, false);
        setExistingPlans((prev) => (prev.length > 0 ? prev : [parsedSingle]));
      }
      const rawWh = localStorage.getItem(`sg-${prefix}-weekday-hours-${course.id || course.name}`);
      if (rawWh) {
        const parsedWh = JSON.parse(rawWh);
        if (parsedWh && typeof parsedWh === "object" && Object.keys(parsedWh).length > 0) {
          setWeekdayHoursMap((prev) => ({ ...prev, ...parsedWh }));
          setCustomWeekdayHoursEnabled(true);
        }
      }
    } catch {}

    const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
    if (isRealId) {
      browseService
        .getCoursePlans(course.id)
        .then((remoteList) => {
          if (!active || !Array.isArray(remoteList) || remoteList.length === 0) return;
          setExistingPlans(remoteList);
          try {
            localStorage.setItem(`sg-${prefix}-plans-${course.id}`, JSON.stringify(remoteList));
            localStorage.setItem(`sg-${prefix}-plans-${course.name}`, JSON.stringify(remoteList));
          } catch {}
          applySavedPlanSettings(remoteList[0], true);
        })
        .catch(() => {
          browseService
            .getCoursePlan(course.id)
            .then((remote) => {
              if (active && remote) {
                setExistingPlans([remote]);
                applySavedPlanSettings(remote, true);
              }
            })
            .catch(() => {});
        });
    }

    return () => {
      active = false;
    };
  }, [course.id, course.name]);
  const [planDateError, setPlanDateError] = useState<string | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [isExamExpanded, setIsExamExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploadingMore, setUploadingMore] = useState(false);
  const [uploadMoreFinished, setUploadMoreFinished] = useState(false);
  const [uploadFileStatuses, setUploadFileStatuses] = useState<UploadFileStatusItem[]>([]);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [currentUploadFileIdx, setCurrentUploadFileIdx] = useState(1);
  // Topics state declared before any usage
  const [topics, setTopics] = useState<Topic[]>(() => course.topics || []);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [deleteCourseDialogOpen, setDeleteCourseDialogOpen] = useState(false);
  const [leaveCourseDialogOpen, setLeaveCourseDialogOpen] = useState(false);
  const [keepPlansOnLeave, setKeepPlansOnLeave] = useState(true);
  const [leavingCourse, setLeavingCourse] = useState(false);
  const [courseMembers, setCourseMembers] = useState<CourseMemberDto[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [selectedTransferOwnerId, setSelectedTransferOwnerId] = useState<string>("");
  const [transferringOwner, setTransferringOwner] = useState(false);
  const [archivingCourse, setArchivingCourse] = useState(false);

  const currentUser = getStoredUser();
  const isOwner = Boolean(currentUser?.id && course.ownerId && Number(currentUser.id) === Number(course.ownerId));
  const isAdmin = currentUser?.role === "ADMIN" || currentUser?.role === "MODERATOR";
  const canManageCourse = isOwner || isAdmin;
  const isArchived = Boolean(course.archivedAt || course.readOnly);
  const otherMembers = courseMembers.filter(
    (m) => !currentUser?.id || Number(m.studentId) !== Number(currentUser.id)
  );
  const [chapterToDelete, setChapterToDelete] = useState<ChapterFileGroup | null>(null);
  const [editingTimeChapter, setEditingTimeChapter] = useState<ChapterFileGroup | null>(null);
  const [editedMinutesMap, setEditedMinutesMap] = useState<Record<string, number>>({});
  const [savingTimeEdits, setSavingTimeEdits] = useState(false);
  const [activeTab, setActiveTab] = useState<"chapters" | "practice" | "cheatsheets" | "chat">(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("tab") === "cheatsheets") return "cheatsheets";
      if (sp.get("tab") === "chat") return "chat";
      const raw = sessionStorage.getItem("sg-open-course-tab");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.tab === "cheatsheets" && (!parsed.courseId || String(parsed.courseId) === String(course.id))) {
          return "cheatsheets";
        }
      }
    } catch {}
    return "chapters";
  });
  const [initialCheatSheetChapter, setInitialCheatSheetChapter] = useState<number | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const chParam = Number(sp.get("chapter"));
      if (Number.isFinite(chParam) && chParam > 0) return chParam;
      const raw = sessionStorage.getItem("sg-open-course-tab");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.chapterNumber === "number" && parsed.chapterNumber > 0) {
          return parsed.chapterNumber;
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("sg-open-course-tab");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.tab === "cheatsheets" && (!parsed.courseId || String(parsed.courseId) === String(course.id))) {
          setActiveTab("cheatsheets");
          if (typeof parsed.chapterNumber === "number" && parsed.chapterNumber > 0) {
            setInitialCheatSheetChapter(parsed.chapterNumber);
          }
          sessionStorage.removeItem("sg-open-course-tab");
        }
      }
    } catch {}
  }, [course.id]);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);

  useEffect(() => {
    const cid = Number(course.id);
    if (!Number.isFinite(cid) || cid <= 0 || !getStoredAccessToken()) {
      setChatUnreadCount(0);
      return;
    }
    if (activeTab === "chat") {
      setChatUnreadCount(0);
      return;
    }
    let cancelled = false;
    chatService
      .getUnread(cid)
      .then((res) => {
        if (!cancelled) setChatUnreadCount(res?.unreadCount ?? 0);
      })
      .catch(() => {
        if (!cancelled) setChatUnreadCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [course.id, activeTab]);
  const [suggestedCourseType, setSuggestedCourseType] = useState<CourseType | null>(() => {
    try {
      const pfx = getUserStoragePrefix();
      const raw = localStorage.getItem(`sg-${pfx}-suggested-type-${course.id || course.name}`);
      return raw ? normalizeCourseType(raw) : null;
    } catch {
      return null;
    }
  });

  // Group topics into chapters (where each chapter is an uploaded material file)
  const chapters = useMemo(() => groupTopicsIntoChapters(topics, course.name), [topics, course.name]);

  // Chapter selection state: unselected by default
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(() => new Set());

  // Reading progress per topic (shared with Stage 2 Reading Mode)
  const [completedTopicKeys, setCompletedTopicKeys] = useState<Set<string>>(() => {
    try {
      const prefix = getUserStoragePrefix();
      const raw = localStorage.getItem(`sg-${prefix}-reading-done-${course.id || course.name}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.map(String));
      }
    } catch {}
    return new Set();
  });

  const toggleChapterKey = (chapterId: string) => {
    setSelectedChapterIds((prev) => {
      const next = new Set(prev);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const toggleSelectAllChapters = () => {
    if (selectedChapterIds.size === chapters.length) {
      setSelectedChapterIds(new Set());
    } else {
      setSelectedChapterIds(new Set(chapters.map((c) => c.id)));
    }
  };

  // Helper to extract all topics from the currently selected chapter files
  const getSelectedTopics = () => {
    const selectedChaps = chapters.filter((c) => selectedChapterIds.has(c.id));
    const list: Topic[] = [];
    selectedChaps.forEach((c) => {
      list.push(...c.topics);
    });
    return list;
  };

  const handleDeleteChapterFile = async (chap: ChapterFileGroup) => {
    try {
      const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
      if (isRealId) {
        for (const t of chap.topics) {
          if (t.id) {
            await browseService.deleteCourseTopic(course.id, t.id).catch(() => {});
          }
        }
      }
      const remainingTopics = topics.filter((t) => !chap.topics.some((ct) => ct.id === t.id && ct.name === t.name));
      setTopics(remainingTopics);
      onTopicsUpdated?.(remainingTopics);
      toast.success(`Removed chapter material "${chap.fileName}"`);
    } catch (err: any) {
      console.error("Error deleting chapter file:", err);
      const remainingTopics = topics.filter((t) => !chap.topics.some((ct) => ct.id === t.id && ct.name === t.name));
      setTopics(remainingTopics);
      onTopicsUpdated?.(remainingTopics);
      toast.success(`Removed chapter material "${chap.fileName}"`);
    }
  };

  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [loadingCards, setLoadingCards] = useState(false);
  const [quizFormatDialogOpen, setQuizFormatDialogOpen] = useState(false);

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [examFormType, setExamFormType] = useState<string>(() => courseExam?.type || "Final Exam");
  const [examFormDate, setExamFormDate] = useState<string>(() => courseExam?.date || "");
  const [examFormProf, setExamFormProf] = useState<string>(() => courseExam?.professor || "");

  const handleUpdateTargetExamDate = (newDate: Date) => {
    setDate(newDate);
    const dateStr = toLocalDateStr(newDate);
    try {
      saveExam({
        id: courseExam?.id,
        course: course.name,
        courseId: course.id,
        type: courseExam?.type || "Final Exam",
        date: dateStr,
        professor: courseExam?.professor || "",
        uploaderName: (courseExam?.uploaderName && courseExam.uploaderName !== "You") ? courseExam.uploaderName : undefined,
      });

      const curCourses = getUserCourses();
      const cIdx = curCourses.findIndex(
        (c) => String(c.id) === String(course.id) || c.name.toLowerCase().trim() === course.name.toLowerCase().trim()
      );
      if (cIdx !== -1) {
        curCourses[cIdx] = { ...curCourses[cIdx], ...course };
      } else {
        curCourses.push(course);
      }
      saveUserCourses(curCourses);

      toast.success(`Target exam date for ${course.name} set to ${dateStr}`);
    } catch (e) {
      console.warn("Could not auto-save exam date:", e);
    }
  };

  const toggleTopicKey = toggleChapterKey;
  const toggleSelectAll = toggleSelectAllChapters;

  const handleSaveCourseExam = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!examFormDate) {
      toast.warning("Please choose an exam date.");
      return;
    }
    try {
      if (getStoredAccessToken()) {
        const created = await examService.createExam({
          course: course.name,
          courseId: typeof course.id === "number" ? course.id : undefined,
          type: examFormType || "Final Exam",
          date: examFormDate,
          professor: examFormProf || "",
        });
        if (created) {
          saveExam({
            id: String(created.id),
            course: created.course,
            courseId: created.courseId || course.id,
            type: created.type,
            date: created.date,
            professor: created.professor || "",
          });
        }
      } else {
        saveExam({
          id: courseExam?.id,
          course: course.name,
          courseId: course.id,
          type: examFormType || "Final Exam",
          date: examFormDate,
          professor: examFormProf || "",
        });
      }

      const parsedDate = new Date(examFormDate + "T00:00:00");
      if (!isNaN(parsedDate.getTime())) {
        setDate(parsedDate);
      }
      setExamModalOpen(false);
      toast.success(`Exam for "${course.name}" saved and connected! ✨`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save exam.");
    }
  };

  const handleRemoveCourseExam = () => {
    if (courseExam) {
      if (courseExam.id) {
        deleteExam(courseExam.id);
      } else {
        deleteExam(courseExam.course);
      }
      toast.success(`Exam reminder for "${course.name}" removed.`);
    }
  };

  const handlePracticeQuiz = async (quizType: "MIXED" | "MCQ" | "TRUE_FALSE" | "SHORT_ANSWER" = "MIXED") => {
    const selectedTopics = getSelectedTopics();
    if (selectedTopics.length === 0) {
      toast.warning("Please select at least one chapter file to practice a quiz.");
      return;
    }
    setLoadingQuiz(true);
    try {
      let courseFeedback = { dominantDifficulty: "MEDIUM", heavilyTestedTopicIds: [] as number[], hardTopicIds: [] as number[] };
      try {
        courseFeedback = await postExamApi.getCourseFeedbackSummary(course.id || course.name);
      } catch {}

      const chapterLang = detectChaptersLanguage(selectedTopics, course.name);
      const testedSet = new Set((courseFeedback?.heavilyTestedTopicIds || []).map(Number));
      const hardSet = new Set((courseFeedback?.hardTopicIds || []).map(Number));

      const numericCourseId = Number(course.id);
      const payload = {
        course_id: Number.isFinite(numericCourseId) && numericCourseId > 0 ? numericCourseId : undefined,
        course_name: course.name,
        course_difficulty: courseFeedback.dominantDifficulty,
        language: chapterLang,
        quiz_type: quizType,
        topics: selectedTopics.map((t, idx) => {
          const topicId = Number(t.id || idx + 1);
          const extracted = extractTopicSubtopics(t, idx);
          const subLabels =
            t.subtopics && t.subtopics.length > 0
              ? t.subtopics.map((s: any) => (typeof s === "object" && s?.title ? s.title : String(s)))
              : extracted.map((s) => s.title);
          const richExcerpt =
            t.contentExcerpt ||
            extracted.map((s) => `${s.title}: ${s.explanation}`).join("\n\n") ||
            undefined;
          return {
            ref: String(t.id || idx + 1),
            chapter_title: t.name,
            subtopics: subLabels.length > 0 ? subLabels : [t.name],
            source_excerpt: richExcerpt,
            is_heavily_tested: testedSet.has(topicId),
            is_hard: hardSet.has(topicId),
          };
        }),
        flashcards_per_topic: 2,
        questions_per_topic: Math.min(6, Math.max(3, Math.ceil(12 / selectedTopics.length))),
      };

      const res = await fetchApi<any>("/api/v1/study-kits/generate", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const kitId: string | null = res?.data?.id || res?.data?.kitId || null;
      const generatedQuestions: any[] = [];
      if (res?.data?.topics) {
        res.data.topics.forEach((tk: any) => {
          (tk.quiz || []).forEach((q: any, qIdx: number) => {
            const qType = (q.type || "MCQ").toUpperCase();
            const options = qType === "TRUE_FALSE" ? ["True", "False"] : qType === "SHORT_ANSWER" ? [] : (q.options || []);

            generatedQuestions.push({
              id: q.questionId || `q-${Date.now()}-${qIdx}`,
              type: qType,
              q: q.question || q.q,
              options,
              chapter: tk.chapterTitle || tk.ref || course.name,
            });
          });
        });
      }

      if (generatedQuestions.length === 0) {
        toast.error("Could not generate quiz questions from the course syllabus. Please check your syllabus content and try again.");
        return;
      }

      const prefix = getUserStoragePrefix();
      saveActiveCourse(course);
      localStorage.setItem(`sg-${prefix}-selected-quiz-course-id`, String(course.id));
      localStorage.setItem("sg-active-kit-lang", chapterLang);
      localStorage.setItem(`sg-${prefix}-active-kit-lang`, chapterLang);

      const courseQuizEntry = {
        kitId,
        courseId: course.id,
        courseName: course.name,
        chapterTitle: selectedTopics.map((t) => t.name).join(", "),
        language: chapterLang,
        questions: generatedQuestions,
      };
      localStorage.setItem(`sg-${prefix}-course-quiz-${course.id}`, JSON.stringify(courseQuizEntry));
      if (kitId) {
        localStorage.setItem(`sg-${prefix}-course-kit-${course.id}`, kitId);
        localStorage.setItem("sg-active-kit", kitId);
        localStorage.setItem(`sg-${prefix}-active-kit`, kitId);
      }
      const typeLabel =
        quizType === "TRUE_FALSE"
          ? "True/False"
          : quizType === "SHORT_ANSWER"
          ? "Short Answer"
          : quizType === "MCQ"
          ? "Multiple Choice"
          : "Mixed Practice";
      toast.success(`Generated ${generatedQuestions.length} ${typeLabel} questions! ✨`);
      nav({ to: "/quiz" });
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate quiz from syllabus. Please try again.");
    } finally {
      setLoadingQuiz(false);
    }
  };

  const handleReviewFlashcards = async () => {
    const selectedTopics = getSelectedTopics();
    if (selectedTopics.length === 0) {
      toast.warning("Please select at least one chapter file to generate flashcards.");
      return;
    }
    setLoadingCards(true);
    try {
      const chapterLang = detectChaptersLanguage(selectedTopics, course.name);
      const numericCourseId = Number(course.id);
      const payload = {
        course_id: Number.isFinite(numericCourseId) && numericCourseId > 0 ? numericCourseId : undefined,
        course_name: course.name,
        language: chapterLang,
        topics: selectedTopics.map((t, idx) => {
          const extracted = extractTopicSubtopics(t, idx);
          const subLabels =
            t.subtopics && t.subtopics.length > 0
              ? t.subtopics.map((s: any) => (typeof s === "object" && s?.title ? s.title : String(s)))
              : extracted.map((s) => s.title);
          const richExcerpt =
            t.contentExcerpt ||
            extracted.map((s) => `${s.title}: ${s.explanation}`).join("\n\n") ||
            undefined;
          return {
            ref: String(t.id || idx + 1),
            chapter_title: t.name,
            subtopics: subLabels.length > 0 ? subLabels : [t.name],
            source_excerpt: richExcerpt,
            is_heavily_tested: false,
            is_hard: false,
          };
        }),
        flashcards_per_topic: Math.min(5, Math.max(2, Math.ceil(12 / selectedTopics.length))),
        questions_per_topic: 1,
        quiz_type: "MIXED",
      };

      const res = await fetchApi<any>("/api/v1/study-kits/generate", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const serverKitId: string | null = res?.data?.kitId || null;
      const generatedCards: any[] = [];
      if (res?.data?.topics) {
        res.data.topics.forEach((tk: any) => {
          (tk.flashcards || []).forEach((fc: any, fcIdx: number) => {
            generatedCards.push({
              id: fc.cardId || `fc-${Date.now()}-${fcIdx}`,
              q: fc.front || fc.question || fc.q,
              a: fc.back || fc.answer || fc.a,
              chapter: tk.chapterTitle || tk.ref || course.name,
            });
          });
        });
      }

      if (generatedCards.length === 0) {
        toast.error("Could not generate flashcards from the course syllabus. Please check your syllabus content and try again.");
        return;
      }

      const prefix = getUserStoragePrefix();
      saveActiveCourse(course);
      localStorage.setItem("sg-active-kit-lang", chapterLang);
      localStorage.setItem(`sg-${prefix}-active-kit-lang`, chapterLang);
      if (serverKitId) {
        localStorage.setItem(`sg-${prefix}-course-kit-${course.id}`, serverKitId);
        localStorage.setItem(`sg-${prefix}-active-kit`, serverKitId);
        localStorage.setItem("sg-active-kit", serverKitId);
      }

      const allKits = getUserTaskKits();
      const kitKey = `course-${String(course.id)}`;
      allKits[kitKey] = {
        kitId: serverKitId,
        courseId: course.id,
        language: chapterLang,
        flashcards: generatedCards,
        quiz: [],
      };
      saveUserTaskKits(allKits);

      toast.success(`Generated ${generatedCards.length} flashcards from ${selectedTopics.length} chapters! ✨`);
      nav({ to: "/flashcards" });
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate flashcards from syllabus. Please try again.");
    } finally {
      setLoadingCards(false);
    }
  };

  useEffect(() => {
    if (course.topics && course.topics.length > 0) {
      setTopics(course.topics);
    } else if (course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-")) {
      setTopics([]);
      browseService
        .getCourseTopics(course.id)
        .then((ts) => {
          if (ts && ts.length > 0) {
            setTopics(ts);
            onTopicsUpdated?.(ts);
          }
        })
        .catch(() => {});
    }
  }, [course.id, course.topics]);

  useEffect(() => {
    const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
    if (!isRealId || !getStoredAccessToken()) return;
    browseService
      .getCompletedTopics(course.id)
      .then((ids) => {
        if (Array.isArray(ids) && ids.length > 0) {
          setCompletedTopicKeys((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.add(String(id)));
            try {
              const prefix = getUserStoragePrefix();
              localStorage.setItem(`sg-${prefix}-reading-done-${course.id || course.name}`, JSON.stringify(Array.from(next)));
            } catch {}
            return next;
          });
        }
      })
      .catch(() => {});
  }, [course.id, course.name]);

  // Keep selectedChapterIds pruned if chapters are deleted, without auto-selecting new ones
  useEffect(() => {
    const validIds = new Set(chapters.map((c) => c.id));
    setSelectedChapterIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [chapters]);

  const handleUploadMoreChapters = async (fileList?: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList).filter(isSupportedSyllabusFile);

    if (files.length === 0) {
      toast.error("Please select a PDF, PowerPoint (.pptx, .ppt), Word, or text document.");
      return;
    }

    setUploadMoreFinished(false);
    setUploadFileStatuses(
      files.map((f) => ({
        name: f.name,
        sizeLabel: formatUploadFileSize(f.size),
        status: "queued",
      }))
    );
    setCurrentUploadFileIdx(1);
    setUploadStatusText(
      `Uploading "${files[0]?.name || "document"}" (1 of ${files.length})...`
    );
    setUploadingMore(true);

    try {

      // 1. Lock existing topics into their chapter file identity and compute max fileIndex
      const existingTopics: Topic[] = (topics || []).map((t) => {
        let fn = t.fileName?.trim();
        let fi = t.fileIndex;
        if (!fn && (!fi || fi === 1)) {
          fn = `${course.name || "Course"}_Chapter_1.pdf`;
          fi = 1;
        } else if (!fn && fi) {
          fn = `Chapter_${fi}.pdf`;
        } else if (fn && !fi) {
          fi = 1;
        }
        return {
          ...t,
          fileName: fn,
          fileIndex: fi,
        };
      });

      const maxFileIndex = existingTopics.reduce(
        (max, t) => Math.max(max, Number(t.fileIndex) || 1),
        0
      );

      const newExtractedTopics: Topic[] = [];

      for (let i = 0; i < files.length; i++) {
        const currentFile = files[i];
        if (!currentFile) continue;
        const newChapterNumber = maxFileIndex + i + 1;

        setCurrentUploadFileIdx(i + 1);
        setUploadStatusText(`Uploading "${currentFile.name}" (${i + 1} of ${files.length})...`);
        setUploadFileStatuses((prev) =>
          prev.map((item, idx) =>
            idx === i ? { ...item, status: "uploading", detail: "Uploading document..." } : item
          )
        );

        const extractTimer = setTimeout(() => {
          setUploadStatusText(
            `Extracting chapters from "${currentFile.name}" (${i + 1} of ${files.length})...`
          );
          setUploadFileStatuses((prev) =>
            prev.map((item, idx) =>
              idx === i && item.status === "uploading"
                ? { ...item, status: "extracting", detail: "Extracting chapters & topics..." }
                : item
            )
          );
        }, 200);

        let parsed: any;
        try {
          parsed = await syllabusService.parseSyllabus(currentFile, course.name, course.id);
          await cacheLocalSyllabusFile(course.id || course.name, currentFile.name, currentFile);
        } finally {
          clearTimeout(extractTimer);
        }

        const topicsList = parsed?.topics || parsed?.data?.topics || [];
        const rawSuggested = parsed?.suggestedCourseType || parsed?.suggested_course_type || parsed?.data?.suggestedCourseType || parsed?.data?.suggested_course_type;
        if (rawSuggested) {
          try {
            const pfx = getUserStoragePrefix();
            localStorage.setItem(
              `sg-${pfx}-suggested-type-${targetCourseId || course?.name}`,
              normalizeCourseType(rawSuggested)
            );
          } catch {}
        }

        setUploadFileStatuses((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "done",
                  detail: `${topicsList.length} topic(s) extracted`,
                }
              : item
          )
        );

        if (topicsList.length > 0) {
          for (const item of topicsList) {
            let title = (item.categoryTitle || item.category_title || item.chapter_title || item.chapterTitle || item.name || "").trim().replace(/\s*\(Part\s*\d+\)$/i, "").trim();
            if (!title) continue;

            const subtopicsList = (item.subtopics || []).map((s: any) =>
              typeof s === "object" && s !== null ? (s.title ? `${s.title}: ${s.summary || ""}`.trim() : JSON.stringify(s)) : String(s)
            );

            const excerpt = item.content_excerpt || item.contentExcerpt || (
              Array.isArray(item.subtopics)
                ? item.subtopics.map((s: any) => typeof s === "object" && s?.summary ? `${s.title}: ${s.summary}` : "").filter(Boolean).join("\n\n")
                : ""
            );

            newExtractedTopics.push({
              id: item.order_index || item.orderIndex || (existingTopics.length + newExtractedTopics.length + 1),
              name: title,
              fileName: currentFile.name,
              fileIndex: newChapterNumber,
              slideCount: Number(parsed?.pages ?? parsed?.data?.pages) > 0 ? Number(parsed?.pages ?? parsed?.data?.pages) : undefined,
              durationMinutes: Math.round((item.estimated_hours || item.estimatedHours || 2) * 60),
              importance: item.importance || 4,
              subtopics: subtopicsList,
              contentExcerpt: excerpt,
            });
          }
        }

        const flashcardsList = (parsed?.flashcards || parsed?.data?.flashcards || []).slice(0, 10);
        if (flashcardsList.length > 0) {
          try {
            const allKits = getUserTaskKits();
            const kitKey = course.name.toLowerCase().trim();
            const currentKit = allKits[kitKey] || { flashcards: [], quiz: [] };
            const existing = currentKit.flashcards || [];
            const mappedNew = flashcardsList.map((fc: any, fIdx: number) => ({
              id: `fc-${Date.now()}-${fIdx}`,
              front: fc.question || fc.q || fc.front || "Question",
              back: fc.answer || fc.a || fc.back || "Answer",
              q: fc.question || fc.q || fc.front || "Question",
              a: fc.answer || fc.a || fc.back || "Answer",
              chapter: fc.topicTag || currentFile.name.replace(/\.[^/.]+$/, "") || course.name || "Key Concepts",
            }));
            allKits[kitKey] = {
              ...currentKit,
              flashcards: [...mappedNew, ...existing].slice(0, 20),
            };
            saveUserTaskKits(allKits);
          } catch (e) {
            console.warn("Could not save flashcards locally:", e);
          }
        }
      }

      if (newExtractedTopics.length === 0) {
        throw new Error("No topics could be extracted from this document. Please ensure it contains readable text.");
      }

      // 2. Combine existing chapters and newly extracted chapter topics
      let combinedTopics = deduplicateTopics([...existingTopics, ...newExtractedTopics]);

      // 3. If real backend course, fetch latest from DB to link database IDs without destroying client chapter structures
      const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
      if (isRealId) {
        try {
          const fresh = await browseService.getCourseTopics(course.id);
          if (fresh && fresh.length > 0) {
            const freshMap = new Map<string, number | string>();
            fresh.forEach((ft) => freshMap.set(ft.name.trim().toLowerCase(), ft.id));
            combinedTopics = combinedTopics.map((ct) => {
              const dbId = freshMap.get(ct.name.trim().toLowerCase());
              return dbId ? { ...ct, id: dbId } : ct;
            });
          }
        } catch {}
      }

      setTopics(combinedTopics);
      onTopicsUpdated?.(combinedTopics);

      // Persist in localStorage userCourses
      const curCourses = getUserCourses();
      const updatedCourses = curCourses.map((c) =>
        String(c.id) === String(course.id) || c.name.toLowerCase() === course.name.toLowerCase()
          ? { ...c, topics: combinedTopics, status: "ready" as CourseStatus }
          : c
      );
      saveUserCourses(updatedCourses);

      // Refresh chapter list (chapters remain unselected by default)
      groupTopicsIntoChapters(combinedTopics, course.name);

      setUploadStatusText("Upload complete! Chapters added ✨");
      setUploadMoreFinished(true);
      if (fileInputRef.current) fileInputRef.current.value = "";
      const uploadedLabel =
        files.length === 1
          ? `Chapter "${files[0]?.name || "document"}" added as a separate chapter! ✨`
          : `Added ${files.length} chapter documents! ✨`;
      setTimeout(() => {
        setUploadingMore(false);
        setUploadMoreFinished(false);
        toast.success(uploadedLabel);
      }, 500);
    } catch (err: any) {
      console.error("Error adding chapter files:", err);
      setUploadFileStatuses((prev) =>
        prev.map((item) =>
          item.status === "uploading" || item.status === "extracting"
            ? { ...item, status: "error", detail: err?.message || "Upload failed" }
            : item
        )
      );
      toast.error(err?.message || "Failed to parse chapter document.");
      setUploadingMore(false);
      setUploadMoreFinished(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };



  const handleDeleteTopic = async (topicId: number | string, index: number) => {

    try {

      const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");

      if (isRealId && topicId) {

        await browseService.deleteCourseTopic(course.id, topicId).catch((err) => {

          console.warn("Backend topic delete warning:", err);

        });

      }

      const updated = topics.filter((_, idx) => idx !== index);

      setTopics(updated);

      onTopicsUpdated?.(updated);

      toast.success("Chapter removed");

    } catch (err: any) {

      console.error("Error deleting chapter:", err);

      const updated = topics.filter((_, idx) => idx !== index);

      setTopics(updated);

      onTopicsUpdated?.(updated);

      toast.success("Chapter removed");

    }

  };



  const handleGeneratePlan = async (params: MakePlanSubmitParams) => {
    const selectedTopics = topics.filter((t) =>
      typeof t.id === "number" ? params.selectedTopicIds.includes(t.id) : true
    );
    const effectiveTopics = selectedTopics.length > 0
      ? selectedTopics
      : chapters.filter((c) => params.selectedChapterIds.has(c.id)).flatMap((c) => c.topics);

    if (!effectiveTopics || effectiveTopics.length === 0) {
      toast.warning("Cannot generate study plan: Select at least one chapter first.");
      return;
    }

    const startDateStr = toLocalDateStr(new Date());
    const dateStr = params.examDateStr;
    if (!dateStr || dateStr <= startDateStr) {
      toast.error("Exam date must be in the future (after today).");
      return;
    }

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const targetDate = new Date(`${dateStr}T00:00:00`);

    setSelectedChapterIds(new Set(params.selectedChapterIds));
    setRestWeekdays(params.restWeekdays);
    setDailyHours(params.dailyHours);
    setCustomWeekdayHoursEnabled(params.customWeekdayHoursEnabled);
    setWeekdayHoursMap(params.weekdayHoursMap);
    setMode(params.mode);
    setDate(targetDate);
    setPlanDateError(null);
    setPlanModalOpen(false);
    setLoading(true);

    try {
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-rest-days-${course.id || course.name}`, JSON.stringify(params.restWeekdays));
      if (params.customWeekdayHoursEnabled) {
        localStorage.setItem(`sg-${prefix}-weekday-hours-${course.id || course.name}`, JSON.stringify(params.weekdayHoursMap));
      } else {
        localStorage.removeItem(`sg-${prefix}-weekday-hours-${course.id || course.name}`);
      }
    } catch {}

    const examLabel = formatExamTypeLabel(params.examType);
    const matchingTypeExam = matchingExams.find(
      (e) => normalizeExamTypeValue(e.type) === params.examType
    );

    // Sync to Exam store so Dashboard upper panel and exam cards reflect target exam immediately
    try {
      saveExam({
        id: matchingTypeExam?.id,
        course: course.name,
        courseId: course.id,
        type: examLabel,
        date: dateStr,
        professor: matchingTypeExam?.professor || courseExam?.professor || "",
        uploaderName: (matchingTypeExam?.uploaderName && matchingTypeExam.uploaderName !== "You")
          ? matchingTypeExam.uploaderName
          : undefined,
      });
    } catch (examErr) {
      console.warn("Could not sync exam locally:", examErr);
    }

    const daysUntilExam = Math.max(0, Math.round((targetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
    const bufferDays = daysUntilExam <= 3 ? 0 : daysUntilExam <= 7 ? 1 : 2;
    const effDailyHours = Math.min(8, Math.max(0.25, params.dailyHours));

    try {
      let planData: any = null;
      const isRealId = course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");

      if (isRealId) {
        const selectedIds = effectiveTopics.map((t) => t.id).filter((id): id is number => typeof id === "number");
        const whPayload = params.customWeekdayHoursEnabled ? params.weekdayHoursMap : {};
        const clearWh = !params.customWeekdayHoursEnabled;
        try {
          planData = await browseService.generateOrUpdatePlan(course.id, {
            examDate: dateStr,
            dailyHours: effDailyHours,
            mode: params.mode,
            selectedTopicIds: selectedIds.length > 0 ? selectedIds : undefined,
            restWeekdays: params.restWeekdays,
            weekdayHours: whPayload,
            clearWeekdayHours: clearWh,
            clientToday: startDateStr,
            examType: params.examType,
            autoDailyTime: params.autoDailyTime,
          });
        } catch (planErr) {
          console.warn("Could not regenerate via /plan endpoint, trying fallback joinCourse:", planErr);
          try {
            planData = await browseService.joinCourse(course.id, {
              examDate: dateStr,
              dailyHours: effDailyHours,
              mode: params.mode,
              selectedTopicIds: selectedIds.length > 0 ? selectedIds : undefined,
              restWeekdays: params.restWeekdays,
              weekdayHours: whPayload,
              clearWeekdayHours: clearWh,
              clientToday: startDateStr,
              examType: params.examType,
              autoDailyTime: params.autoDailyTime,
            });
          } catch (joinErr) {
            console.warn("Could not join via course ID, attempting direct plan generation", joinErr);
          }
        }
      }

      if (!planData) {
        const activeTopics: Topic[] = effectiveTopics;
        if (!activeTopics || activeTopics.length === 0) {
          throw new Error("No syllabus topics available to generate a study plan. Please upload course material first.");
        }

        let courseFeedback = { dominantDifficulty: "MEDIUM", heavilyTestedTopicIds: [] as number[], hardTopicIds: [] as number[] };
        try {
          courseFeedback = await postExamApi.getCourseFeedbackSummary(course?.id || course?.name);
        } catch {}

        const testedSet = new Set((courseFeedback?.heavilyTestedTopicIds || []).map(Number));
        const hardSet = new Set((courseFeedback?.hardTopicIds || []).map(Number));

        const topicsPayload = activeTopics.map((t: Topic, idx: number) => {
          const topicId = Number(t.id || idx + 1);
          const isTested = testedSet.has(topicId);
          const isHard = hardSet.has(topicId);

          return {
            ref: String(t.id || idx + 1),
            topicRef: String(t.id || idx + 1),
            topic_ref: String(t.id || idx + 1),
            chapterTitle: t.name,
            chapter_title: t.name,
            orderIndex: idx + 1,
            order_index: idx + 1,
            estimatedHours: Math.max(0.5, (t.durationMinutes || 120) / 60),
            estimated_hours: Math.max(0.5, (t.durationMinutes || 120) / 60),
            importance: t.importance || 3,
            subtopics: t.subtopics || [],
            is_heavily_tested: isTested,
            isHeavilyTested: isTested,
            is_hard: isHard,
            isHard: isHard,
          };
        });

        const res = await fetchApi<any>("/api/v1/study-plans/generate", {
          method: "POST",
          body: JSON.stringify({
            courseId: typeof course.id === "number" ? course.id : undefined,
            course_id: typeof course.id === "number" ? course.id : undefined,
            startDate: startDateStr,
            start_date: startDateStr,
            examDate: dateStr,
            exam_date: dateStr,
            topics: topicsPayload,
            dailyHours: effDailyHours,
            daily_hours: effDailyHours,
            restDays: params.restWeekdays,
            rest_weekdays: params.restWeekdays,
            weekday_hours: params.customWeekdayHoursEnabled ? params.weekdayHoursMap : undefined,
            weekdayHours: params.customWeekdayHoursEnabled ? params.weekdayHoursMap : undefined,
            mode: params.mode.toUpperCase(),
            bufferDays: bufferDays,
            buffer_days_before_exam: bufferDays,
            reviewRatio: 0.2,
            review_ratio: 0.2,
            course_difficulty: courseFeedback.dominantDifficulty,
            courseDifficulty: courseFeedback.dominantDifficulty,
          }),
        });

        planData = {
          ...res.data,
          examType: params.examType,
          exam_type: params.examType,
          examDate: dateStr,
          exam_date: dateStr,
          selectedTopicIds: params.selectedTopicIds,
        };
      }

      if (planData) {
        const normalizedPlan: PlanResponseData = {
          ...planData,
          examType: normalizeExamTypeValue(planData.examType ?? planData.exam_type ?? params.examType),
        };
        const prefix = getUserStoragePrefix();
        setExistingPlans((prev) => {
          const filtered = prev.filter(
            (p) => normalizeExamTypeValue(p.examType ?? p.exam_type) !== params.examType
          );
          const next = [...filtered, normalizedPlan];
          try {
            localStorage.setItem(`sg-${prefix}-plans-${course.id || course.name}`, JSON.stringify(next));
            localStorage.setItem(`sg-${prefix}-plans-${course.name}`, JSON.stringify(next));
          } catch {}
          return next;
        });

        try {
          saveActivePlan(normalizedPlan);
          localStorage.setItem(`sg-${prefix}-active-exam-${course.id || course.name}`, params.examType);
          if (course.id) {
            localStorage.setItem(`sg-${prefix}-plan-${course.id}-${params.examType}`, JSON.stringify(normalizedPlan));
            localStorage.setItem(`sg-${prefix}-plan-${course.id}`, JSON.stringify(normalizedPlan));
            if (prefix === "guest") localStorage.setItem(`sg-plan-${course.id}`, JSON.stringify(normalizedPlan));
          }
          localStorage.setItem(`sg-${prefix}-plan-${course.name}-${params.examType}`, JSON.stringify(normalizedPlan));
          localStorage.setItem(`sg-${prefix}-plan-${course.name}`, JSON.stringify(normalizedPlan));
          if (prefix === "guest") localStorage.setItem(`sg-plan-${course.name}`, JSON.stringify(normalizedPlan));
        } catch {}
      }

      const updatedCourse = {

        ...course,

        topics: topics.length > 0 ? topics : course.topics,

      };

      saveActiveCourse(updatedCourse);

      

      const userCourses = getUserCourses();

      const cIdx = userCourses.findIndex((c) => String(c.id) === String(course.id) || c.name.toLowerCase().trim() === course.name.toLowerCase().trim());

      if (cIdx !== -1) {

        userCourses[cIdx] = updatedCourse;

      } else {

        userCourses.push(updatedCourse);

      }

      saveUserCourses(userCourses);



      toast.success("Study plan successfully generated! ✨");

      nav({ to: "/plan" });

    } catch (err: any) {

      console.error("Plan generation error:", err);

      toast.error(err?.message || "Failed to generate study plan");

    } finally {

      setLoading(false);

    }

  };



  if (uploadingMore) {

    return (

      <Card className="py-6">

        <div data-testid="chapter-upload-screen">

          <MagicLoader

            duration={Math.max(18000, uploadFileStatuses.length * 15000)}

            courseTitle={course.name}

            isComplete={uploadMoreFinished}

            statusText={uploadStatusText}

            currentFileIndex={currentUploadFileIdx}

            totalFiles={uploadFileStatuses.length}

            fileStatuses={uploadFileStatuses}

          />

        </div>

      </Card>

    );

  }



  if (loading) {

    return (

      <Card className="py-6">

        <MagicLoader courseTitle={course.name} onDone={() => nav({ to: "/plan" })} />

      </Card>

    );

  }



  return (

    <Card>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold">{course.name}</h2>
            <span className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
              {getCourseTypeMeta(course.courseType).label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <p className="text-sm text-muted-foreground">
              {chapters.length > 0
                ? `${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} · ${topics.length} ${topics.length === 1 ? "topic" : "topics"}`
                : "No chapters added yet"}
            </p>
            {courseExam?.uploaderName && courseExam.uploaderName !== "You" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <User className="h-3 w-3" /> Uploaded by: {courseExam.uploaderName}
              </span>
            )}
          </div>
          {suggestedCourseType && suggestedCourseType !== normalizeCourseType(course.courseType) && (
            <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
              <span>
                AI suggests <strong>{getCourseTypeMeta(suggestedCourseType).label}</strong> ({getCourseTypeMeta(suggestedCourseType).splitLabel})
              </span>
              <button
                type="button"
                onClick={async () => {
                  await onCourseTypeUpdated?.(suggestedCourseType);
                  setSuggestedCourseType(null);
                  try {
                    const pfx = getUserStoragePrefix();
                    localStorage.removeItem(`sg-${pfx}-suggested-type-${course.id || course.name}`);
                  } catch {}
                }}
                className="font-bold underline hover:opacity-80"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => {
                  setSuggestedCourseType(null);
                  try {
                    const pfx = getUserStoragePrefix();
                    localStorage.removeItem(`sg-${pfx}-suggested-type-${course.id || course.name}`);
                  } catch {}
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.ppt,.pptx,.doc,.docx,.txt,.md,.csv,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            className="hidden"
            onChange={(e) => handleUploadMoreChapters(e.target.files)}
          />

          <Button
            size="sm"
            variant="magic"
            className="gap-1.5 rounded-xl font-semibold"
            disabled={uploadingMore || isArchived}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            {isArchived ? "Archived (Read-only)" : uploadingMore ? "Parsing..." : "Upload Chapter / Slides"}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-xl"
                aria-label="Course options"
                title="Course options"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Course Type
              </DropdownMenuLabel>
              {COURSE_TYPE_OPTIONS.map((opt) => {
                const isCur = normalizeCourseType(course.courseType) === opt.value;
                return (
                  <DropdownMenuItem
                    key={opt.value}
                    onClick={() => onCourseTypeUpdated?.(opt.value)}
                    className="cursor-pointer justify-between text-xs font-semibold"
                  >
                    <span>{opt.label}</span>
                    {isCur && <Check className="h-3.5 w-3.5 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setReportDialogOpen(true)}
                className="cursor-pointer gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400 focus:text-amber-600"
              >
                <Flag className="h-3.5 w-3.5" /> Report Course
              </DropdownMenuItem>
              {onResetChapters && (
                <DropdownMenuItem
                  onClick={() => setResetConfirmOpen(true)}
                  className="cursor-pointer gap-2 text-xs font-semibold"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset Materials
                </DropdownMenuItem>
              )}
              {onLeaveCourse && (
                <DropdownMenuItem
                  onClick={() => {
                    setKeepPlansOnLeave(true);
                    setLeaveCourseDialogOpen(true);
                  }}
                  className="cursor-pointer gap-2 text-xs font-semibold"
                >
                  <LogOut className="h-3.5 w-3.5" /> Leave Course
                </DropdownMenuItem>
              )}
              {canManageCourse && (
                <>
                  <DropdownMenuItem
                    disabled={archivingCourse}
                    onClick={async () => {
                      setArchivingCourse(true);
                      try {
                        const updated = isArchived
                          ? await browseService.unarchiveCourse(course.id)
                          : await browseService.archiveCourse(course.id);
                        onCourseUpdated?.(updated);
                        toast.success(isArchived ? "Course unarchived." : "Course archived (read-only).");
                      } catch (err: any) {
                        toast.error(err?.message || "Failed to update archive status");
                      } finally {
                        setArchivingCourse(false);
                      }
                    }}
                    className="cursor-pointer gap-2 text-xs font-semibold"
                  >
                    <Archive className="h-3.5 w-3.5" /> {isArchived ? "Unarchive Course" : "Archive Course"}
                  </DropdownMenuItem>
                  {onDeleteCourse && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={async () => {
                          setDeleteCourseDialogOpen(true);
                          setLoadingMembers(true);
                          try {
                            const members = await browseService.getCourseMembers(course.id);
                            setCourseMembers(members);
                            const others = members.filter(
                              (m) => !currentUser?.id || Number(m.studentId) !== Number(currentUser.id)
                            );
                            if (others.length > 0) {
                              setSelectedTransferOwnerId(String(others[0].studentId));
                            }
                          } catch {
                            setCourseMembers([]);
                          } finally {
                            setLoadingMembers(false);
                          }
                        }}
                        className="cursor-pointer gap-2 text-xs font-semibold text-destructive focus:bg-destructive/10 focus:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete Course
                      </DropdownMenuItem>
                    </>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

      </div>



      {/* Associated Exam Banner - Compact 1-line by default, Expandable */}
      <div className="mb-4 rounded-xl border bg-card/90 shadow-xs transition hover:border-primary/40">
        {courseExam ? (
          <div>
            {/* 1-Line Collapsed Header */}
            <div
              onClick={() => setIsExamExpanded((prev) => !prev)}
              className="flex cursor-pointer items-center justify-between gap-3 p-3 text-xs transition hover:bg-accent/30 rounded-xl"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <CalendarIcon className="h-4 w-4" />
                </div>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-bold text-foreground truncate">{courseExam.type || "Final Exam"}</span>
                  <span className="text-muted-foreground">•</span>
                  <span className="font-semibold text-primary">{courseExam.date}</span>
                  {(() => {
                    const rawDays = daysUntil(courseExam.date);
                    const isPast = rawDays < 0;
                    const isToday = rawDays === 0;
                    const days = Math.abs(rawDays);
                    const badgeCls = isPast
                      ? "border border-slate-500/30 bg-slate-500/15 text-slate-600 dark:text-slate-400"
                      : rawDays < 15
                        ? "border border-red-500/30 bg-red-500/15 text-red-600 dark:text-red-400"
                        : rawDays <= 30
                          ? "border border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "border border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
                    return (
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0", badgeCls)}>
                        {isPast ? `${days}d ago (Ended)` : isToday ? "Today" : `${days}d left`}
                      </span>
                    );
                  })()}
                  {courseExam.professor && (
                    <span className="text-muted-foreground hidden md:inline">• Prof. {courseExam.professor}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-medium text-muted-foreground hidden sm:inline">
                  {isExamExpanded ? "Hide details" : "Exam details"}
                </span>
                <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform duration-200", isExamExpanded && "rotate-180")} />
              </div>
            </div>

            {/* Expandable Details Area */}
            {isExamExpanded && (
              <div className="border-t border-border/50 px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 bg-muted/20 rounded-b-xl">
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <div>Exam Type: <strong className="text-foreground">{courseExam.type || "Final Exam"}</strong></div>
                  <div>Scheduled Date: <strong className="text-foreground">{courseExam.date}</strong></div>
                  {courseExam.professor && (
                    <div>Professor: <strong className="text-foreground">{courseExam.professor}</strong></div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 text-xs font-semibold"
                    onClick={() => {
                      setExamFormType(courseExam.type || "Final Exam");
                      setExamFormDate(courseExam.date || "");
                      setExamFormProf(courseExam.professor || "");
                      setExamModalOpen(true);
                    }}
                  >
                    <Pencil className="h-3 w-3" /> Edit Exam
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => nav({ to: "/exam-checkin" })}
                  >
                    View in Exam Hub
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={handleRemoveCourseExam}
                    title="Unlink exam reminder"
                  >
                    <Trash2 className="h-3 w-3" /> Unlink
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <CalendarIcon className="h-4 w-4 text-muted-foreground/80" />
              <span>No Exam Scheduled for this Course</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 text-xs font-semibold text-primary hover:bg-primary/10 hover:text-primary"
              onClick={() => {
                setExamFormType("Final Exam");
                setExamFormDate(date ? toLocalDateStr(date) : "");
                setExamFormProf("");
                setExamModalOpen(true);
              }}
            >
              <Plus className="h-3 w-3" /> + Schedule Exam
            </Button>
          </div>
        )}
      </div>

      {/* Tabs: Chapters | Practice Files | Cheat Sheets | Chat */}
      <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border/60 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("chapters")}
          className={cn(
            "rounded-xl px-3.5 py-1.5 text-xs font-bold transition",
            activeTab === "chapters"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Chapters ({chapters.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("practice")}
          className={cn(
            "rounded-xl px-3.5 py-1.5 text-xs font-bold transition",
            activeTab === "practice"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Practice Files
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("cheatsheets")}
          className={cn(
            "rounded-xl px-3.5 py-1.5 text-xs font-bold transition",
            activeTab === "cheatsheets"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Cheat Sheets
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("chat")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition",
            activeTab === "chat"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Chat
          {chatUnreadCount > 0 && activeTab !== "chat" && (
            <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold leading-none text-destructive-foreground">
              {chatUnreadCount > 99 ? "99+" : chatUnreadCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === "practice" ? (
        <PracticeFilesTab course={course} topics={topics} />
      ) : activeTab === "cheatsheets" ? (
        <CheatSheetsTab
          course={course}
          topics={topics}
          chapters={chapters}
          initialChapterNumber={initialCheatSheetChapter}
        />
      ) : activeTab === "chat" ? (
        <CourseChatTab
          course={course}
          topics={topics}
          chapters={chapters}
          courseExam={courseExam}
          onMarkRead={() => setChatUnreadCount(0)}
        />
      ) : chapters.length > 0 ? (
        <div className="grid gap-3 pb-4">
          {chapters.map((chap) => {
            const isSelected = selectedChapterIds.has(chap.id);
            const completedCount = chap.topics.filter((t, idx) =>
              completedTopicKeys.has(String(t.id || `${chap.id}-topic-${idx}`))
            ).length;
            const progressPct =
              chap.topics.length > 0 ? Math.round((completedCount / chap.topics.length) * 100) : 0;

            const openChapterReview = () => {
              const courseWithTopics = { ...course, topics };
              saveActiveCourse(courseWithTopics);
              try {
                const pfx = getUserStoragePrefix();
                localStorage.setItem(
                  `sg-${pfx}-active-chapter-${course.id || course.name}-${chap.chapterNumber}`,
                  JSON.stringify(chap)
                );
              } catch {}
              nav({
                to: "/courses/$courseId/chapters/$chapterId",
                params: {
                  courseId: String(course.id || course.name),
                  chapterId: String(chap.chapterNumber),
                },
              } as any);
            };

            return (
              <div
                key={chap.id}
                role="button"
                tabIndex={0}
                onClick={openChapterReview}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openChapterReview();
                  }
                }}
                className={cn(
                  "group flex flex-col gap-3 rounded-2xl border p-4 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isSelected
                    ? "border-primary/60 bg-primary/5 shadow-soft ring-1 ring-primary/20"
                    : "border-border/60 bg-card hover:border-primary/40 hover:shadow-soft"
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  {/* Left: Checkbox, Number, Title & Meta */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div
                      className="shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleChapterKey(chap.id)}
                        aria-label={`Select Chapter ${chap.chapterNumber}: ${chap.chapterTitle}`}
                        className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer accent-primary"
                      />
                    </div>

                    <span
                      className={cn(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-xl font-display font-bold text-sm transition-colors",
                        isSelected
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {chap.chapterNumber}
                    </span>

                    <div className="flex-1 min-w-0">
                      <h4 className="font-semibold text-foreground text-sm sm:text-base leading-snug truncate group-hover:text-primary transition-colors">
                        {chap.chapterTitle}
                      </h4>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-medium text-primary">
                          <BookOpen className="h-3.5 w-3.5" />
                          {chap.topics.length} {chap.topics.length === 1 ? "topic" : "topics"}
                        </span>
                        {(() => {
                          const chapMins = chap.topics.reduce(
                            (sum, t) => sum + getTopicMinutes(t, mode),
                            0
                          );
                          return chapMins > 0 ? (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                              {formatChapterHours(chapMins)}
                            </span>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Right: Reading chevron & ⋯ menu */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 transition-all hidden sm:block" />

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Chapter ${chap.chapterNumber} options`}
                          className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuLabel className="flex items-center gap-2 text-xs font-medium text-muted-foreground truncate">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span className="truncate" title={chap.fileName}>{chap.fileName}</span>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => {
                            const initMap: Record<string, number> = {};
                            chap.topics.forEach((t, idx) => {
                              initMap[String(t.id || idx)] = getTopicMinutes(t, mode);
                            });
                            setEditedMinutesMap(initMap);
                            setEditingTimeChapter(chap);
                          }}
                          className="cursor-pointer gap-2 text-xs font-semibold"
                        >
                          <Clock className="h-3.5 w-3.5" /> Edit Time Estimates
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setChapterToDelete(chap)}
                          className="cursor-pointer gap-2 text-xs font-semibold text-destructive focus:bg-destructive/10 focus:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete Chapter
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Chapter Progress Bar */}
                <div className="flex items-center gap-2.5 pl-7 sm:pl-11">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-300",
                        progressPct === 100 ? "bg-emerald-500" : "bg-gradient-magic"
                      )}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground tabular-nums shrink-0">
                    {progressPct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleUploadMoreChapters(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/30 bg-primary/5 py-12 px-6 text-center cursor-pointer transition hover:border-primary hover:bg-primary/10"
        >
          <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-primary/15 text-primary">
            <Upload className="h-6 w-6" />
          </div>
          <h3 className="font-display text-base font-bold text-foreground">
            Drag & drop PDF or slides here
          </h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Upload your course syllabus, lecture slides, or notes to unlock chapters, Reading Mode, and study tools.
          </p>
          <Button type="button" variant="outline" size="sm" className="mt-4 rounded-xl text-xs font-semibold">
            Browse Files
          </Button>
        </div>
      )}

      {/* Bottom Selection Action Bar (appears only when >= 1 chapter is selected) */}
      {selectedChapterIds.size > 0 && (
        <div className="sticky bottom-20 md:bottom-4 z-30 mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/30 bg-background/95 p-3 shadow-lg backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary tabular-nums">
              {selectedChapterIds.size} selected
            </span>
            <button
              type="button"
              onClick={toggleSelectAllChapters}
              className="text-xs font-semibold text-muted-foreground hover:text-primary transition underline-offset-2 hover:underline"
            >
              {selectedChapterIds.size === chapters.length ? "Deselect all" : "Select all"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-1.5 rounded-xl text-xs font-semibold"
              disabled={loadingQuiz}
              onClick={() => setQuizFormatDialogOpen(true)}
            >
              {loadingQuiz ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <HelpCircle className="h-3.5 w-3.5" />}
              Quiz
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-1.5 rounded-xl text-xs font-semibold"
              disabled={loadingCards}
              onClick={handleReviewFlashcards}
            >
              {loadingCards ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5" />}
              Flashcards
            </Button>

            <Button
              size="sm"
              variant="magic"
              className="h-9 gap-1.5 rounded-xl text-xs font-semibold shadow-soft"
              onClick={() => setPlanModalOpen(true)}
            >
              <Wand2 className="h-3.5 w-3.5" />
              Make Plan
            </Button>
          </div>
        </div>
      )}

      {/* Reset Materials Confirmation Dialog */}
      <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset Course Materials?</AlertDialogTitle>
            <AlertDialogDescription>
              This will clear the current syllabus and chapters for{" "}
              <span className="font-semibold text-foreground">{course.name}</span> so you can upload fresh materials.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setResetConfirmOpen(false);
                await onResetChapters?.();
              }}
            >
              Reset Materials
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Leave Course Dialog */}
      <Dialog open={leaveCourseDialogOpen} onOpenChange={setLeaveCourseDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LogOut className="h-5 w-5" /> Leave Course
            </DialogTitle>
            <DialogDescription>
              You will leave <span className="font-semibold text-foreground">{course.name}</span>. Your shared chat messages will remain visible as &ldquo;Former member&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={keepPlansOnLeave}
              onChange={(e) => setKeepPlansOnLeave(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border"
            />
            <span>
              <span className="font-semibold text-foreground block">Keep my study plans and progress</span>
              <span className="text-muted-foreground">Uncheck to delete your personal plans and topic completions for this course.</span>
            </span>
          </label>
          <DialogFooter className="gap-2 sm:justify-between pt-2">
            <Button variant="outline" onClick={() => setLeaveCourseDialogOpen(false)} disabled={leavingCourse}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={leavingCourse}
              onClick={async () => {
                setLeavingCourse(true);
                try {
                  await onLeaveCourse?.(keepPlansOnLeave);
                  setLeaveCourseDialogOpen(false);
                } catch (err: any) {
                  toast.error(err?.message || "Could not leave course");
                } finally {
                  setLeavingCourse(false);
                }
              }}
            >
              {leavingCourse ? "Leaving..." : "Leave Course"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Course Confirmation Dialog (blocked if other members exist; hold-to-delete when sole member) */}
      <Dialog open={deleteCourseDialogOpen} onOpenChange={setDeleteCourseDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="h-5 w-5" /> Delete Course
            </DialogTitle>
            <DialogDescription>
              {loadingMembers
                ? "Checking course members..."
                : otherMembers.length > 0
                  ? `Cannot delete "${course.name}" because ${otherMembers.length} other member(s) are still enrolled. Transfer ownership or archive the course instead.`
                  : `Hold the button below to soft-delete "${course.name}" (restorable for 30 days).`}
            </DialogDescription>
          </DialogHeader>
          {!loadingMembers && otherMembers.length > 0 && (
            <div className="space-y-3 py-1">
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-2">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-primary" /> Transfer Ownership
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedTransferOwnerId}
                    onChange={(e) => setSelectedTransferOwnerId(e.target.value)}
                    className="h-9 flex-1 rounded-lg border border-border bg-background px-2.5 text-xs"
                  >
                    {otherMembers.map((m) => (
                      <option key={m.studentId} value={m.studentId}>
                        {m.fullName}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    disabled={!selectedTransferOwnerId || transferringOwner}
                    onClick={async () => {
                      setTransferringOwner(true);
                      try {
                        const updated = await browseService.transferOwnership(
                          course.id,
                          Number(selectedTransferOwnerId)
                        );
                        onCourseUpdated?.(updated);
                        setDeleteCourseDialogOpen(false);
                        toast.success("Ownership transferred.");
                      } catch (err: any) {
                        toast.error(err?.message || "Failed to transfer ownership");
                      } finally {
                        setTransferringOwner(false);
                      }
                    }}
                  >
                    {transferringOwner ? "Transferring..." : "Transfer"}
                  </Button>
                </div>
              </div>
              <Button
                variant="outline"
                className="w-full gap-2"
                disabled={archivingCourse}
                onClick={async () => {
                  setArchivingCourse(true);
                  try {
                    const updated = await browseService.archiveCourse(course.id);
                    onCourseUpdated?.(updated);
                    setDeleteCourseDialogOpen(false);
                    toast.success("Course archived (read-only).");
                  } catch (err: any) {
                    toast.error(err?.message || "Failed to archive course");
                  } finally {
                    setArchivingCourse(false);
                  }
                }}
              >
                <Archive className="h-4 w-4" /> Archive Course Instead
              </Button>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between pt-2">
            <Button variant="outline" onClick={() => setDeleteCourseDialogOpen(false)}>
              Cancel
            </Button>
            {!loadingMembers && otherMembers.length === 0 && onDeleteCourse && (
              <HoldToConfirmButton
                duration={1500}
                onConfirm={async () => {
                  setDeleteCourseDialogOpen(false);
                  try {
                    await onDeleteCourse();
                  } catch (err: any) {
                    toast.error(err?.message || "Could not delete course");
                  }
                }}
                className="h-9 gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" /> Hold to Delete
              </HoldToConfirmButton>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Chapter Confirmation Dialog */}
      <AlertDialog open={!!chapterToDelete} onOpenChange={(open) => !open && setChapterToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Chapter?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-semibold text-foreground">
                {chapterToDelete ? `Chapter ${chapterToDelete.chapterNumber}: ${chapterToDelete.chapterTitle}` : "this chapter"}
              </span>{" "}
              ({chapterToDelete?.fileName})?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (chapterToDelete) {
                  await handleDeleteChapterFile(chapterToDelete);
                  setChapterToDelete(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Topic Time Estimates Dialog */}
      <Dialog open={!!editingTimeChapter} onOpenChange={(open) => !open && setEditingTimeChapter(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-primary" />
              Edit Time Estimates
            </DialogTitle>
            <DialogDescription>
              Adjust revision minutes for topics in{" "}
              <span className="font-semibold text-foreground">{editingTimeChapter?.chapterTitle}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {(editingTimeChapter?.topics || []).map((t, idx) => {
              const key = String(t.id || idx);
              const val = editedMinutesMap[key] ?? getTopicMinutes(t, mode);
              return (
                <div key={key} className="flex items-center justify-between gap-3 rounded-xl border p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">{t.name}</p>
                    <p className="text-[11px] text-muted-foreground capitalize">
                      {t.complexity || "medium"} • {t.isCore === false ? "Optional" : "Core"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Input
                      type="number"
                      min={1}
                      max={240}
                      value={val}
                      onChange={(e) => {
                        const nextVal = Math.max(1, Math.min(240, parseInt(e.target.value, 10) || 1));
                        setEditedMinutesMap((prev) => ({ ...prev, [key]: nextVal }));
                      }}
                      className="h-8 w-20 text-center text-xs font-mono"
                    />
                    <span className="text-xs text-muted-foreground">min</span>
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditingTimeChapter(null)}>
              Cancel
            </Button>
            <Button
              variant="magic"
              disabled={savingTimeEdits}
              onClick={async () => {
                if (!editingTimeChapter) return;
                setSavingTimeEdits(true);
                try {
                  const isRealCourse =
                    course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-");
                  const updatedTopics = await Promise.all(
                    topics.map(async (t, idx) => {
                      const inChap = editingTimeChapter.topics.some(
                        (ct) => (ct.id && t.id && ct.id === t.id) || ct.name === t.name
                      );
                      if (!inChap) return t;
                      const key = String(t.id || idx);
                      const newMins = editedMinutesMap[key];
                      if (!newMins || newMins === getTopicMinutes(t, mode)) return t;
                      if (isRealCourse && t.id && /^\d+$/.test(String(t.id)) && getStoredAccessToken()) {
                        await browseService.updateTopicDuration(course.id, t.id, newMins).catch(() => {});
                      }
                      return { ...t, customMinutes: newMins, durationMinutes: newMins };
                    })
                  );
                  setTopics(updatedTopics);
                  onTopicsUpdated?.(updatedTopics);
                  const curCourses = getUserCourses();
                  saveUserCourses(
                    curCourses.map((c) =>
                      String(c.id) === String(course.id) || c.name.toLowerCase() === course.name.toLowerCase()
                        ? { ...c, topics: updatedTopics }
                        : c
                    )
                  );
                  toast.success("Time estimates updated!");
                  setEditingTimeChapter(null);
                } finally {
                  setSavingTimeEdits(false);
                }
              }}
            >
              {savingTimeEdits ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Save Minutes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>



      {/* Make Study Plan 2-Step Modal Dialog */}
      <MakePlanDialog
        open={planModalOpen}
        onOpenChange={setPlanModalOpen}
        course={course}
        chapters={chapters}
        topics={topics}
        existingPlans={existingPlans}
        matchingExams={matchingExams}
        initialSelectedChapterIds={selectedChapterIds}
        initialRestWeekdays={restWeekdays}
        loading={loading}
        onGenerate={handleGeneratePlan}
      />

      {/* Schedule / Edit Exam Modal Dialog */}
      <Dialog open={examModalOpen} onOpenChange={setExamModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarIcon className="h-5 w-5 text-primary" />
              {courseExam ? "Edit Associated Exam" : "Schedule Exam for Course"}
            </DialogTitle>
            <DialogDescription>
              Link this exam to <strong className="text-foreground">{course.name}</strong> to sync with Exam Hub and target your study goals.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveCourseExam} className="mt-2 flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="exam-type">Exam Type</Label>
              <select
                id="exam-type"
                className="h-10 rounded-xl border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                value={examFormType}
                onChange={(e) => setExamFormType(e.target.value)}
              >
                <option value="Final Exam">Final Exam</option>
                <option value="Midterm">Midterm</option>
                <option value="First Exam">First Exam</option>
                <option value="Second Exam">Second Exam</option>
                <option value="Quiz">Quiz</option>
              </select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="exam-date">Exam Date</Label>
              <Input
                id="exam-date"
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={examFormDate}
                onChange={(e) => setExamFormDate(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="exam-prof">Professor / Instructor (Optional)</Label>
              <Input
                id="exam-prof"
                placeholder="e.g. Dr. Emily Carter"
                value={examFormProf}
                onChange={(e) => setExamFormProf(e.target.value)}
              />
            </div>

            <DialogFooter className="mt-2 flex gap-2 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setExamModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="magic" className="font-semibold">
                Save & Link Exam
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Choose Quiz Format Dialog */}
      <Dialog open={quizFormatDialogOpen} onOpenChange={setQuizFormatDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-500" /> Choose Quiz Format
            </DialogTitle>
            <DialogDescription>
              Select the question format to practice for {selectedChapterIds.size} selected chapter{selectedChapterIds.size > 1 ? "s" : ""}. Quizzes are generated in your chapters&apos; language.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2.5 py-2">
            <button
              onClick={() => {
                setQuizFormatDialogOpen(false);
                handlePracticeQuiz("MIXED");
              }}
              className="flex items-start gap-3.5 p-3.5 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition text-left group"
            >
              <span className="text-2xl p-2 rounded-lg bg-amber-500/10 group-hover:bg-amber-500/20">🎯</span>
              <div>
                <div className="font-bold text-foreground">Mixed Practice (Recommended)</div>
                <div className="text-xs text-muted-foreground">Comprehensive review combining Multiple Choice, True/False, and Short Answer questions.</div>
              </div>
            </button>

            <button
              onClick={() => {
                setQuizFormatDialogOpen(false);
                handlePracticeQuiz("MCQ");
              }}
              className="flex items-start gap-3.5 p-3.5 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition text-left group"
            >
              <span className="text-2xl p-2 rounded-lg bg-blue-500/10 group-hover:bg-blue-500/20">🔘</span>
              <div>
                <div className="font-bold text-foreground">Multiple Choice Only</div>
                <div className="text-xs text-muted-foreground">Classic 4-option questions testing conceptual distinctions and definitions.</div>
              </div>
            </button>

            <button
              onClick={() => {
                setQuizFormatDialogOpen(false);
                handlePracticeQuiz("TRUE_FALSE");
              }}
              className="flex items-start gap-3.5 p-3.5 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition text-left group"
            >
              <span className="text-2xl p-2 rounded-lg bg-emerald-500/10 group-hover:bg-emerald-500/20">⚖️</span>
              <div>
                <div className="font-bold text-foreground">True / False Only</div>
                <div className="text-xs text-muted-foreground">Rapid-fire validity questions testing common misconceptions and key rules.</div>
              </div>
            </button>

            <button
              onClick={() => {
                setQuizFormatDialogOpen(false);
                handlePracticeQuiz("SHORT_ANSWER");
              }}
              className="flex items-start gap-3.5 p-3.5 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition text-left group"
            >
              <span className="text-2xl p-2 rounded-lg bg-purple-500/10 group-hover:bg-purple-500/20">✍️</span>
              <div>
                <div className="font-bold text-foreground">Short Answer Only</div>
                <div className="text-xs text-muted-foreground">Active recall practice where you type the exact concept, formula, or term.</div>
              </div>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <ReportCourseDialog

        open={reportDialogOpen}

        onOpenChange={setReportDialogOpen}

        courseName={course.name}

        courseId={course.id}

      />

    </Card>

  );

}

