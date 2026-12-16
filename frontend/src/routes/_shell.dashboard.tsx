import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { useEffect, useState } from "react";

import {

  AlertCircle,

  AlertTriangle,

  ArrowRight,

  BookOpen,

  Brain,

  Calendar,

  Check,
  ChevronDown,
  ChevronLeft,

  ChevronRight,

  Clock,

  Flag,

  Flame,

  GraduationCap,

  LoaderCircle,

  Play,

  Plus,

  ShieldCheck,

  Sparkles,

  Timer,

  Upload,

  UploadCloud,

  Users,

} from "lucide-react";

import { toast } from "sonner";

import { daysUntil, fetchAndSyncExams, loadExamsForUser, saveExam, type Exam } from "@/lib/exam";
import { postExamApi } from "@/features/post-exam/api/postExamApi";

import { ExamsSection, UpcomingExamsCard } from "@/components/ExamHub";

import { CountingNumber } from "@/components/animate-ui/texts/counting-number";

import { Card } from "@/components/AppShell";

import { Genie, type GeniePose } from "@/components/Genie";

import { ProgressRing } from "@/components/ProgressRing";

import { Button } from "@/components/ui/button";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { useApp } from "@/lib/app-state";

import { useGenie } from "@/lib/genie-context";

import { pageHead } from "@/lib/head";

import { deduplicateTopics, getUserCourses, getUserStoragePrefix, getUserTaskKits, saveUserCourses, saveUserTaskKits, getActiveCourse, saveActiveCourse, getActivePlan, saveActivePlan, getUserAcademicProfile, isCourseMaterialUploaded, hasUserUploadedMaterial } from "@/lib/courses-util";
import { groupTopicsIntoChapters } from "@/lib/chapter-utils";

import { browseService, examService, type CommunityChallenge } from "@/lib/api/services";

import { fetchApi } from "@/lib/api/client";

import type { Course, Topic } from "@/lib/api/types";

import { cn } from "@/lib/utils";

import { ReportCourseDialog } from "@/components/ReportCourseDialog";
import { UserHoverLink } from "@/components/UserHoverLink";
import { ClassmateChallengesSection } from "@/components/challenges/ClassmateChallengesSection";
import { ChallengeTeaserCard } from "@/components/challenges/ChallengeTeaserCard";
import type { ChallengeJoinSubmit } from "@/components/challenges/ChallengeJoinDialog";



export const Route = createFileRoute("/_shell/dashboard")({

  head: pageHead("Dashboard", "Your daily checklist, streak and study progress."),

  component: Dashboard,

});



interface TaskItem {
  id: string;
  label: string;
  course: string;
  min: number;
  tag: string;
  taskType?: string | undefined;
  description?: string;
  date: string;
  courseId?: string | number;
  topicRef?: string;
}

function mapPlanTaskToChecklistItem(
  t: any,
  plan: DiscoveredPlan,
  fallbackDate: string,
  idx: number
): TaskItem {
  const rawType = String(t.task_type || t.taskType || "").toUpperCase();
  const isCheatSheet = rawType === "CHEAT_SHEET_REVIEW";
  const taskId = String(
    t.id || `${plan.courseName}-${fallbackDate}-${t.topic_ref || t.topicRef || t.topic_title || t.title || idx}`
  );
  return {
    id: taskId,
    label: isCheatSheet
      ? "Review cheat sheets"
      : t.title || t.name || t.topic_title || t.topicTitle || t.chapter_title || t.chapterTitle || "Study Task",
    course: plan.courseName,
    min: t.estimated_minutes || t.estimatedMinutes || t.durationMinutes || t.minutes || t.min || (isCheatSheet ? 10 : 45),
    tag: isCheatSheet
      ? "Cheat Sheets"
      : t.is_review || rawType === "REVIEW"
        ? "Review"
        : "Core Topic",
    taskType: rawType || undefined,
    description: t.description || "",
    date: t.date || fallbackDate,
    courseId: plan.courseId,
    topicRef: t.topic_ref || t.topicRef ? String(t.topic_ref || t.topicRef) : undefined,
  };
}



interface WeekDayInfo {

  d: string;

  n: number;

  dateStr: string;

  today: boolean;

  isPast: boolean;

  isFuture: boolean;

  formattedLabel: string;

}



interface DiscoveredPlan {

  courseName: string;

  courseCode?: string;

  courseId?: string | number;

  topics?: any[];

  tasks: any[];

}



function toLocalDateStr(date: Date): string {

  const year = date.getFullYear();

  const month = String(date.getMonth() + 1).padStart(2, "0");

  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;

}



function getWeekDays(): WeekDayInfo[] {

  const now = new Date();

  const todayDateStr = toLocalDateStr(now);

  const currentDay = now.getDay(); // 0 is Sunday

  const mondayOffset = currentDay === 0 ? -6 : 1 - currentDay;



  const days: WeekDayInfo[] = [];

  const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];



  for (let i = 0; i < 7; i++) {

    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset + i);

    const dateStr = toLocalDateStr(d);

    const isToday = dateStr === todayDateStr;

    const isPast = dateStr < todayDateStr;

    const isFuture = dateStr > todayDateStr;



    days.push({

      d: dayLabels[i],

      n: d.getDate(),

      dateStr,

      today: isToday,

      isPast,

      isFuture,

      formattedLabel: d.toLocaleDateString(undefined, {

        weekday: "short",

        month: "short",

        day: "numeric",

      }),

    });

  }

  return days;

}



function Dashboard() {

  const nav = useNavigate();

  const { user, points, streak, lang, addPoints, refreshGamification } = useApp();
  const { triggerCelebration, triggerEncourage } = useGenie();

  const todayStr = toLocalDateStr(new Date());

  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);

  const [discoveredPlans, setDiscoveredPlans] = useState<DiscoveredPlan[]>([]);

  const [fallbackTasks, setFallbackTasks] = useState<TaskItem[]>([]);

  const [doneMap, setDoneMap] = useState<Record<string, string[]>>({});

  const [tasks, setTasks] = useState<TaskItem[]>([]);

  const [done, setDone] = useState<string[]>([]);

  const [progress, setProgress] = useState(0);

  const [courseName, setCourseName] = useState<string>("No active course");

  const [hasPlans, setHasPlans] = useState<boolean | null>(null);

  const [hasMaterials, setHasMaterials] = useState<boolean>(false);

  const [checklistDateLabel, setChecklistDateLabel] = useState<string>("Today");

  const [enrolledCount, setEnrolledCount] = useState<number>(0);

  const [enrolledCourses, setEnrolledCourses] = useState<Course[]>([]);

  const [exams, setExams] = useState<Exam[]>([]);



  // Community challenges state

  const [challenges, setChallenges] = useState<CommunityChallenge[]>([]);

  const [loadingChallenges, setLoadingChallenges] = useState<boolean>(true);

  const [challengesError, setChallengesError] = useState<string | null>(null);

  const [reportDialogOpen, setReportDialogOpen] = useState<boolean>(false);

  const [reportingCourse, setReportingCourse] = useState<{ name: string; id?: number | string | null }>({ name: "" });

  const [joiningCourse, setJoiningCourse] = useState<string | null>(null);

  const [successModalOpen, setSuccessModalOpen] = useState<boolean>(false);

  const [joinedResult, setJoinedResult] = useState<{

    courseName: string;

    examType: string;

    examDate: string;

    chaptersCount: number;

    planDays: number;

    cardsCount: number;

    quizCount: number;

  } | null>(null);



  const [campusInfo, setCampusInfo] = useState<{

    uni: string;

    col: string;

    major: string;

    colId?: number | string;

  }>({

    uni: "",

    col: "",

    major: "",

  });

  useEffect(() => {
    if (user?.universityName) {
      setCampusInfo((prev) =>
        prev.uni === user.universityName ? prev : { ...prev, uni: user.universityName! }
      );
    }
  }, [user?.universityName]);



  const loadChallenges = async (currentEnrolledCourses: Course[], currentExams: Exam[]) => {

    setLoadingChallenges(true);

    setChallengesError(null);

    let uniName = "";

    let colName = "";

    let majorName = "";

    let collegeId: number | string | undefined = undefined;



    try {

      const profile = getUserAcademicProfile();

      if (user?.universityName) {
        uniName = user.universityName;
      } else if (profile.uni?.name) {
        uniName = profile.uni.name;
      }

      if (profile.col?.name) colName = profile.col.name;

      if (profile.col?.id) collegeId = profile.col.id;

      if (profile.major?.name) majorName = profile.major.name;

    } catch {}



    setCampusInfo((prev) => ({

      uni: user?.universityName || prev.uni || uniName || "Your University",

      col: colName || "Your College",

      major: majorName || "Your Major",

      colId: collegeId,

    }));



    const enrolledNames = new Set(currentEnrolledCourses.map((c) => c.name.toLowerCase().trim()));

    currentExams.forEach((e) => enrolledNames.add(e.course.toLowerCase().trim()));



    try {

      // Fetch authentic community challenges from backend

      const remote = await examService.getCommunityChallenges(collegeId);

      const list = (remote || [])
        .filter((item) => !item.examDate || daysUntil(item.examDate) >= 0)
        .map((item) => {

        const key = item.courseName.toLowerCase().trim();

        const isJoined = enrolledNames.has(key);

        return { ...item, isJoined };

      });



      // Sort: unjoined challenges first, then by date

      list.sort((a, b) => {

        if (a.isJoined !== b.isJoined) {

          return a.isJoined ? 1 : -1;

        }

        return new Date(a.examDate).getTime() - new Date(b.examDate).getTime();

      });



      setChallenges(list);

    } catch (err: any) {

      console.error("Could not load community challenges:", {
        status: err?.status,
        body: err?.data ?? err?.message,
      });

      setChallengesError(err?.message || "Failed to load classmate exam challenges.");

      setChallenges([]);

    } finally {

      setLoadingChallenges(false);

    }

  };



  const handleJoinChallengeWithOptions = async (ch: CommunityChallenge, params: ChallengeJoinSubmit) => {
    const courseId = ch.courseId;
    if (!courseId) return;
    const todayStr = new Date().toISOString().slice(0, 10);

    try {
      const planRes = await browseService.joinCourse(courseId, {
        examDate: params.examDate,
        dailyHours: params.dailyHours,
        mode: params.mode,
        examType: params.examType,
        autoDailyTime: params.autoDailyTime,
        clientToday: todayStr,
        joinOnly: params.joinOnly,
      });

      const nextCourse: Course = {
        id: courseId,
        name: ch.courseName,
        code: `C-${courseId}`,
        status: "ready",
        topics: [],
      };
      const updatedCourses = [...enrolledCourses.filter((c) => String(c.id) !== String(courseId)), nextCourse];
      setEnrolledCourses(updatedCourses);
      saveUserCourses(updatedCourses);

      const newExam: Exam = {
        course: ch.courseName,
        courseId: Number(courseId),
        type: params.examType,
        date: params.examDate,
        professor: ch.professor,
        uploaderName: ch.uploaderName,
      };
      saveExam(newExam);
      const nextExams = loadExams();
      setExams(nextExams);

      if (!params.joinOnly && planRes?.tasks?.length) {
        const prefix = getUserStoragePrefix();
        localStorage.setItem(`sg-${prefix}-plan-${courseId}`, JSON.stringify(planRes));
        saveActivePlan(planRes);
      }

      setChallenges((prev) => prev.filter((item) => String(item.courseId) !== String(courseId)));

      toast.success(
        params.joinOnly
          ? `Joined ${ch.courseName}! You can generate a plan anytime.`
          : `Joined ${ch.courseName} and generated your study plan!`,
      );

      if (!params.joinOnly) {
        nav({ to: "/plan" });
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not join challenge. Please try again.");
      throw err;
    }
  };

  const handleJoinChallenge = async (ch: CommunityChallenge) => {

    setJoiningCourse(ch.courseName);

    const prefix = getUserStoragePrefix();

    const todayStr = new Date().toISOString().slice(0, 10);



    try {

      // 1. Get real syllabus topics for this course from database

      let topics: Topic[] = [];

      if (ch.courseId) {

        try {

          const remoteTopics = await browseService.getCourseTopics(ch.courseId);

          if (remoteTopics && remoteTopics.length > 0) {

            topics = remoteTopics;

          }

        } catch {}

      }

      topics = deduplicateTopics(topics);



      // 2. Ensure course in local list and enrolled in backend

      const enrolled = getUserCourses();

      let courseObj = enrolled.find((c) => c.name.toLowerCase() === ch.courseName.toLowerCase());

      if (!courseObj) {

        courseObj = {

          id: ch.courseId || `c-${Date.now()}`,

          name: ch.courseName,

          code: "",

          status: topics.length > 0 ? "ready" : "none",

          topics,

        };

      } else {

        const mergedTopics = deduplicateTopics([...(courseObj.topics || []), ...topics]);

        courseObj = {

          ...courseObj,

          status: mergedTopics.length > 0 ? "ready" : "none",

          topics: mergedTopics,

        };

      }



      const nextEnrolled = [courseObj, ...enrolled.filter((c) => c.name.toLowerCase() !== ch.courseName.toLowerCase())];

      saveUserCourses(nextEnrolled);

      saveActiveCourse(courseObj);



      // Enroll in backend

      if (ch.courseId) {

        await browseService.enrollCourse(ch.courseId).catch(() => {});

      } else {

        await browseService.syncEnrolledCourses([ch.courseName]).catch(() => {});

      }



      // 3. Create upcoming Exam (preserving authentic peer uploader attribution)

      const examDateStr = ch.examDate;

      const cleanUploader = (ch.uploaderName && ch.uploaderName !== "You") ? ch.uploaderName : undefined;

      const newExam: Exam = {

        id: `exam-${Date.now()}`,

        course: ch.courseName,

        type: ch.examType,

        date: examDateStr,

        professor: ch.professor || "",

        uploaderName: cleanUploader,

      };

      saveExam(newExam);

      try {

        await examService.createExam({

          course: ch.courseName,

          type: ch.examType,

          date: examDateStr,

          professor: ch.professor,

          uploaderName: cleanUploader,

        });

      } catch {}



      // Refresh exams on dashboard

      const updatedExams = await fetchAndSyncExams();

      setExams(updatedExams);



      // If course has NO syllabus topics, strictly prevent plan/quiz/card generation and warn user

      if (topics.length === 0) {

        setChallenges((prev) =>

          prev.map((item) =>

            item.courseName.toLowerCase().trim() === ch.courseName.toLowerCase().trim()

              ? { ...item, isJoined: true }

              : item

          )

        );

        toast.warning(

          `Joined ${ch.courseName}! Syllabus material has not been uploaded yet. Please upload course material to generate your study plan, flashcards, and quizzes.`,

          { duration: 7000 }

        );

        navigate({ to: "/courses" });

        return;

      }



      // 4. Generate day-by-day study plan

      const now = new Date();

      now.setHours(0, 0, 0, 0);

      const targetExam = new Date(examDateStr);

      targetExam.setHours(0, 0, 0, 0);

      const daysUntilExam = Math.max(1, Math.ceil((targetExam.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

      const bufferDays = daysUntilExam <= 3 ? 0 : daysUntilExam <= 7 ? 1 : 2;



      let courseFeedback = { dominantDifficulty: "MEDIUM", heavilyTestedTopicIds: [] as number[], hardTopicIds: [] as number[] };
      try {
        courseFeedback = await postExamApi.getCourseFeedbackSummary(courseObj?.id || courseObj?.name);
      } catch {}

      const testedSet = new Set((courseFeedback?.heavilyTestedTopicIds || []).map(Number));
      const hardSet = new Set((courseFeedback?.hardTopicIds || []).map(Number));

      const topicsPayload = topics.map((t, idx) => {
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

      let planData: any = null;

      try {

        const res = await fetchApi<any>("/api/v1/study-plans/generate", {

          method: "POST",

          body: JSON.stringify({

            courseId: courseObj?.id,

            course_id: courseObj?.id,

            startDate: todayStr,

            start_date: todayStr,

            examDate: examDateStr,

            exam_date: examDateStr,

            topics: topicsPayload,

            dailyHours: 2.5,

            daily_hours: 2.5,

            restDays: [4],

            rest_weekdays: [4],

            mode: "NORMAL",

            bufferDays,

            buffer_days_before_exam: bufferDays,

            reviewRatio: 0.2,

            review_ratio: 0.2,

            course_difficulty: courseFeedback.dominantDifficulty,

            courseDifficulty: courseFeedback.dominantDifficulty,

          }),

        });

        planData = res.data;

      } catch (e) {

        console.warn("Could not generate plan via backend, building structured fallback plan:", e);

      }



      if (!planData || !planData.tasks) {

        const tasksGenerated = topics.map((t, idx) => ({

          id: `task-${Date.now()}-${idx}`,

          title: `Master ${t.name}`,

          description: `Study key concepts and review active recall flashcards`,

          estimated_minutes: 60,

          order_index: idx + 1,

          topic_ref: String(t.id || idx + 1),

          date: todayStr,

        }));

        planData = { tasks: tasksGenerated };

      }



      saveActivePlan(planData);



      // 5. Store kit key reference

      const kits = getUserTaskKits();

      if (!kits[ch.courseName.toLowerCase().trim()]) {

        kits[ch.courseName.toLowerCase().trim()] = {

          kitId: `kit-${Date.now()}`,

          flashcards: [],

          quiz: [],

        };

        saveUserTaskKits(kits);

      }



      // 6. Update dashboard state

      setChallenges((prev) =>

        prev.map((item) =>

          item.courseName.toLowerCase().trim() === ch.courseName.toLowerCase().trim()

            ? { ...item, isJoined: true }

            : item

        )

      );



      setCourseName(ch.courseName);

      setHasPlans(true);

      if (planData.tasks && planData.tasks.length > 0) {

        const firstDayTasks: TaskItem[] = planData.tasks.slice(0, 3).map((t: any, idx: number) => ({

          id: String(t.id || `plan-task-${idx}`),

          label: t.title || t.name || `Study Chapter ${idx + 1}`,

          course: ch.courseName,

          min: t.estimated_minutes || t.durationMinutes || 45,

          tag: "Syllabus Core",

          description: t.description || "",

          date: todayStr,

          courseId: courseObj.id,

        }));

        setTasks(firstDayTasks);

      }



      // 7. Show success celebration modal

      setJoinedResult({

        courseName: ch.courseName,

        examType: ch.examType,

        examDate: examDateStr,

        chaptersCount: topics.length,

        planDays: daysUntilExam,

        cardsCount: flashcards.length,

        quizCount: quizQuestions.length,

      });

      setSuccessModalOpen(true);

      toast.success(`Joined "${ch.courseName}" challenge! Syllabus, plan, cards & quizzes ready ✨`);
      triggerCelebration(
        lang === "ar"
          ? `🎓 انضممت لـ "${ch.courseName}"! خطتك الدراسية جاهزة. يلا نبدأ! 🚀`
          : `🎓 Joined "${ch.courseName}"! Your study plan is ready. Let's go! 🚀`
      );

    } catch (err: any) {

      console.error("Error joining challenge:", err);

      toast.error(err?.message || "Failed to join challenge.");

    } finally {

      setJoiningCourse(null);

    }

  };



  useEffect(() => {

    let isMounted = true;



    const loadDashboardData = async () => {

      const prefix = getUserStoragePrefix();

      const todayStr = toLocalDateStr(new Date());

      const doneKey = `sg-${prefix}-checklist-done-${todayStr}`;



      // Load saved done checkboxes for today

      let savedDone: string[] = [];

      try {

        const rawDone = localStorage.getItem(doneKey);

        if (rawDone) savedDone = JSON.parse(rawDone);

      } catch {}

      if (isMounted) setDone(savedDone);



      // 1. Concurrently fetch remote courses and sync exams

      let enrolled: Course[] = getUserCourses();

      const [remoteCoursesRes, validExamsRes] = await Promise.allSettled([

        browseService.getEnrolledCourses(),

        fetchAndSyncExams(enrolled),

      ]);



      if (remoteCoursesRes.status === "fulfilled" && Array.isArray(remoteCoursesRes.value)) {

        const remote = remoteCoursesRes.value;

        const localCourses = getUserCourses();

        const localMap = new Map<string, Course>();

        localCourses.forEach((c) => localMap.set(c.name.toLowerCase().trim(), c));



        enrolled = remote.map((c) => {

          const loc = localMap.get(c.name.toLowerCase().trim());

          const hasLocalTopics = loc?.topics && loc.topics.length > 0;

          return {

            ...c,

            topics: hasLocalTopics ? loc.topics : c.topics || [],

            status: hasLocalTopics || c.status === "ready" ? "ready" : c.status,

          };

        });

        saveUserCourses(enrolled);

      }



      const validExams = validExamsRes.status === "fulfilled" && Array.isArray(validExamsRes.value)

        ? validExamsRes.value

        : loadExamsForUser();



      if (!isMounted) return;

      setEnrolledCount(enrolled.length);

      setEnrolledCourses(enrolled);

      setExams(validExams);



      // Refresh community challenges concurrently in background

      loadChallenges(enrolled, validExams);



      // Ensure any courses from target exams or active course are included

      if (enrolled.length === 0) {

        const act = getActiveCourse();

        if (act && act.name) enrolled.push(act);

      }

      if (validExams.length > 0) {

        validExams.forEach((ex) => {

          if (!enrolled.some((c) => c.name.toLowerCase().trim() === ex.course.toLowerCase().trim())) {

            enrolled.push({

              id: ex.id || `c-${Date.now()}`,

              name: ex.course,

              status: "ready",

              topics: [],

            });

          }

        });

      }



      // 3. If user still has no courses enrolled, set course display and exit tasks setup

      if (enrolled.length === 0) {

        setCourseName(validExams.length > 0 ? validExams[0].course : "No active course");

        setHasPlans(false);

        setTasks([]);

        setProgress(0);

        return;

      }



      // 4. Determine active course

      let activeCourse = getActiveCourse();

      if (activeCourse && !enrolled.some((c) => c.name.toLowerCase() === activeCourse!.name?.toLowerCase())) {

        activeCourse = null;

      }

      if (!activeCourse && enrolled.length > 0) {

        activeCourse = enrolled[0];

      }



      const displayName = activeCourse.name;

      setCourseName(displayName);



      // Verify whether the student has uploaded material (syllabus / slides / notes)

      const userHasUploaded = enrolled.some((c) => isCourseMaterialUploaded(c));

      setHasMaterials(userHasUploaded);



      if (!userHasUploaded) {

        setHasPlans(false);

        setTasks([]);

        setProgress(0);

        setDiscoveredPlans([]);

        return;

      }



      // Pre-fetch any missing plans in parallel

      const missingPlanCourses = enrolled.filter((c) => {

        const raw =

          localStorage.getItem(`sg-${prefix}-plan-${c.name}`) || localStorage.getItem(`sg-${prefix}-plan-${c.id}`) || (prefix === "guest" ? (localStorage.getItem(`sg-plan-${c.name}`) || localStorage.getItem(`sg-plan-${c.id}`)) : null);

        return c.id && !String(c.id).startsWith("c-") && !String(c.id).startsWith("course-");

      });



      if (missingPlanCourses.length > 0) {

        await Promise.allSettled(

          missingPlanCourses.map(async (c) => {

            try {

              let remotePlan = await browseService.getCoursePlan(c.id);

              if (remotePlan?.tasks && remotePlan.tasks.length > 0) {
                const examDateStr = (remotePlan as any).exam_date || (remotePlan as any).examDate;
                const hasPastUnfinished = remotePlan.tasks.some((t: any) => {
                  const d = t.date || t.scheduledDate || t.scheduled_date;
                  const doneFlag = Boolean(t.is_completed ?? t.isCompleted);
                  return d && d < todayStr && !doneFlag;
                });
                if (hasPastUnfinished && examDateStr && examDateStr > todayStr) {
                  try {
                    const rescheduled = await browseService.rescheduleCoursePlan(c.id);
                    if (rescheduled?.tasks?.length) {
                      remotePlan = rescheduled;
                    }
                  } catch {}
                }

                localStorage.setItem(`sg-${prefix}-plan-${c.id}`, JSON.stringify(remotePlan));

            localStorage.setItem(`sg-${prefix}-plan-${c.name}`, JSON.stringify(remotePlan));

            if (prefix === "guest") {

              localStorage.setItem(`sg-plan-${c.id}`, JSON.stringify(remotePlan));

              localStorage.setItem(`sg-plan-${c.name}`, JSON.stringify(remotePlan));

            }

              }

            } catch {}

          })

        );

      }



      // 5. Discover plans across all enrolled courses and local storage

      const allPlans: DiscoveredPlan[] = [];



      for (const c of enrolled) {

        let planData: any = null;

        const raw =

          localStorage.getItem(`sg-${prefix}-plan-${c.name}`) || localStorage.getItem(`sg-${prefix}-plan-${c.id}`) || (prefix === "guest" ? (localStorage.getItem(`sg-plan-${c.name}`) || localStorage.getItem(`sg-plan-${c.id}`)) : null);



        if (raw) {

          try {

            planData = JSON.parse(raw);

          } catch {}

        }



        // If not in localStorage, fetch from backend API

        if ((!planData || !planData.tasks || planData.tasks.length === 0) && c.id && !String(c.id).startsWith("c-") && !String(c.id).startsWith("course-")) {

          try {

            const remotePlan = await browseService.getCoursePlan(c.id);

            if (remotePlan?.tasks && remotePlan.tasks.length > 0) {

              planData = remotePlan;

              try {

                localStorage.setItem(`sg-${prefix}-plan-${c.id}`, JSON.stringify(remotePlan));

            localStorage.setItem(`sg-${prefix}-plan-${c.name}`, JSON.stringify(remotePlan));

            if (prefix === "guest") {

              localStorage.setItem(`sg-plan-${c.id}`, JSON.stringify(remotePlan));

              localStorage.setItem(`sg-plan-${c.name}`, JSON.stringify(remotePlan));

            }

              } catch {}

            }

          } catch {}

        }



        if (planData?.tasks && planData.tasks.length > 0) {

          allPlans.push({

            courseName: c.name,

            courseCode: c.code && c.code.toUpperCase() !== "CUSTOM" ? c.code : undefined,

            courseId: c.id,

            topics: c.topics,

            tasks: planData.tasks,

          });

        }

      }



      // Also check global active plan

      try {

        const parsed = getActivePlan();

        if (parsed?.tasks && parsed.tasks.length > 0) {

          const alreadyIn = allPlans.some((p) => p.tasks.length === parsed.tasks.length);

          if (!alreadyIn) {

            allPlans.push({

              courseName: activeCourse?.name || "General Course",

              courseCode: activeCourse?.code && activeCourse.code.toUpperCase() !== "CUSTOM" ? activeCourse.code : undefined,

              courseId: activeCourse?.id,

              topics: activeCourse?.topics,

              tasks: parsed.tasks,

            });

          }

        }

      } catch {}



      setDiscoveredPlans(allPlans);



      // Load done IDs for all 7 days of this week with server state as source of truth
      const currentWeekDays = getWeekDays();
      const loadedDoneMap: Record<string, string[]> = {};

      currentWeekDays.forEach((w) => {
        const setForDay = new Set<string>();
        const raw = localStorage.getItem(`sg-${prefix}-checklist-done-${w.dateStr}`);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) parsed.forEach((id) => setForDay.add(String(id)));
          } catch {}
        } else if (w.today) {
          const legacy = localStorage.getItem(`sg-${prefix}-checklist-done`);
          if (legacy) {
            try {
              const parsed = JSON.parse(legacy);
              if (Array.isArray(parsed)) parsed.forEach((id) => setForDay.add(String(id)));
            } catch {}
          }
        }

        allPlans.forEach((plan) => {
          plan.tasks.forEach((t: any, idx: number) => {
            const d = t.date || t.scheduledDate || t.scheduled_date;
            if (d !== w.dateStr) return;

            const tid = String(t.id || `${plan.courseName}-${w.dateStr}-${t.topic_ref || t.topicRef || t.topic_title || t.title || idx}`);
            const legacyKey = `${plan.courseName}-${w.dateStr}-${t.topic_ref || t.topicRef || t.topic_title || t.title || ""}`;
            const titleKey = `${plan.courseName}-${w.dateStr}-${t.topic_title || t.title || ""}`;
            const refStr = String(t.topic_ref || t.topicRef || "");
            const rawTitle = String(t.topic_title || t.title || "");

            const hasServerFlag = typeof t.is_completed === "boolean" || typeof t.isCompleted === "boolean";
            if (hasServerFlag) {
              const serverDone = Boolean(t.is_completed ?? t.isCompleted);
              setForDay.delete(tid);
              setForDay.delete(legacyKey);
              setForDay.delete(titleKey);
              if (refStr) setForDay.delete(refStr);
              if (rawTitle) setForDay.delete(rawTitle);
              if (serverDone) {
                setForDay.add(tid);
              }
            }
          });
        });

        const reconciled = Array.from(setForDay);
        loadedDoneMap[w.dateStr] = reconciled;
        try {
          localStorage.setItem(`sg-${prefix}-checklist-done-${w.dateStr}`, JSON.stringify(reconciled));
          if (w.today) {
            localStorage.setItem(`sg-${prefix}-checklist-done`, JSON.stringify(reconciled));
          }
        } catch {}
      });

      setDoneMap(loadedDoneMap);
      setDone(loadedDoneMap[todayStr] || []);



      if (allPlans.length === 0) {

        setHasPlans(false);

        setTasks([]);

        setProgress(0);

        return;

      }



      setHasPlans(true);



      // 6. Aggregate checklist tasks for today

      let aggregatedTasks: TaskItem[] = [];

      let foundDateLabel = "Today";



      allPlans.forEach((plan) => {

        const todayTasks = plan.tasks.filter((t: any) => {

          const d = t.date || t.scheduledDate || t.scheduled_date;

          return d === todayStr;

        });

        todayTasks.forEach((t: any, idx: number) => {
          aggregatedTasks.push(mapPlanTaskToChecklistItem(t, plan, todayStr, idx));
        });

      });



      // If no tasks scheduled for today, look for upcoming tasks

      if (aggregatedTasks.length === 0) {

        let nearestFutureDate: string | null = null;

        allPlans.forEach((plan) => {

          plan.tasks.forEach((t: any) => {

            const d = t.date || t.scheduledDate || t.scheduled_date;

            if (d && d >= todayStr) {

              if (!nearestFutureDate || d < nearestFutureDate) {

                nearestFutureDate = d;

              }

            }

          });

        });



        if (nearestFutureDate) {

          foundDateLabel = nearestFutureDate;

          allPlans.forEach((plan) => {

            const nearTasks = plan.tasks.filter((t: any) => (t.date || t.scheduledDate || t.scheduled_date) === nearestFutureDate);

            nearTasks.forEach((t: any, idx: number) => {
              aggregatedTasks.push(mapPlanTaskToChecklistItem(t, plan, nearestFutureDate!, idx));
            });

          });

        } else {

          // Fallback: pick the first available tasks

          foundDateLabel = "Today";

          allPlans.forEach((plan) => {

            plan.tasks.slice(0, 3).forEach((t: any, idx: number) => {
              aggregatedTasks.push(mapPlanTaskToChecklistItem(t, plan, todayStr, idx));
            });

          });

        }

      }



      setChecklistDateLabel(foundDateLabel);

      setTasks(aggregatedTasks);



      // Compute progress using reconciled server state
      if (aggregatedTasks.length > 0) {
        const targetDayKey = aggregatedTasks[0]?.date || todayStr;
        const reconciledDone = loadedDoneMap[targetDayKey] || loadedDoneMap[todayStr] || [];
        const completedCount = aggregatedTasks.filter((t) => reconciledDone.includes(t.id)).length;
        setProgress(Math.round((completedCount / aggregatedTasks.length) * 100));
      } else {
        setProgress(0);
      }
    };

    loadDashboardData();

    const handleChecklistSync = (e: any) => {
      if (!isMounted || !e?.detail?.date || !Array.isArray(e.detail.list)) return;
      setDoneMap((prev) => ({ ...prev, [e.detail.date]: e.detail.list }));
      if (e.detail.date === todayStr) {
        setDone(e.detail.list);
      }
    };
    window.addEventListener("sg-checklist-updated", handleChecklistSync);

  return () => {
      isMounted = false;
      window.removeEventListener("sg-checklist-updated", handleChecklistSync);
    };

  }, []);



  const getTasksForDate = (targetDateStr: string, plans: DiscoveredPlan[] = discoveredPlans): TaskItem[] => {

    const list: TaskItem[] = [];

    plans.forEach((plan) => {

      const matching = (plan.tasks || []).filter((t: any) => {

        const d = t.date || t.scheduledDate || t.scheduled_date;

        return d === targetDateStr;

      });

      matching.forEach((t: any, idx: number) => {

        const taskId = String(t.id || `${plan.courseName}-${targetDateStr}-${t.topic_ref || t.topicRef || t.topic_title || t.title || idx}`);

        list.push({

          id: taskId,

          label: t.title || t.name || t.topic_title || t.topicTitle || t.chapter_title || t.chapterTitle || "Study Task",

          course: plan.courseName,

          min: t.estimated_minutes || t.estimatedMinutes || t.durationMinutes || t.minutes || t.min || 45,

          tag: t.is_review || t.task_type === "REVIEW" || t.taskType === "REVIEW" ? "Review" : "Core Topic",

          description: t.description || "",

          date: targetDateStr,

          courseId: plan.courseId,

          topicRef: t.topic_ref || t.topicRef ? String(t.topic_ref || t.topicRef) : undefined,

        });

      });

    });



    if (list.length === 0 && targetDateStr === todayStr && tasks.length > 0) {

      return tasks;

    }



    return list;

  };



  const getDayStats = (dateStr: string, isPast: boolean) => {

    const dayTasks = getTasksForDate(dateStr);

    const dayDone = doneMap[dateStr] || (dateStr === todayStr ? done : []);

    const completed = dayTasks.filter((t) => dayDone.includes(t.id)).length;

    const total = dayTasks.length;

    let percent = 0;

    if (total > 0) {

      percent = Math.round((completed / total) * 100);

    } else if (isPast) {

      percent = 100;

    }

    const completedMinutes = dayTasks.filter((t) => dayDone.includes(t.id)).reduce((acc, t) => acc + t.min, 0);

    const totalMinutes = dayTasks.reduce((acc, t) => acc + t.min, 0);



    return {

      tasks: dayTasks,

      done: dayDone,

      completed,

      total,

      percent,

      completedMinutes,

      totalMinutes,

      studiedHours: completedMinutes > 0 ? `${(completedMinutes / 60).toFixed(1)}h` : totalMinutes > 0 ? `${(totalMinutes / 60).toFixed(1)}h` : "0h",

    };

  };



  const toggleTask = async (taskId: string, targetDateStr?: string) => {
    const prefix = getUserStoragePrefix();
    const dateToUse = targetDateStr || selectedDateStr;
    const doneKey = `sg-${prefix}-checklist-done-${dateToUse}`;

    const currentList = doneMap[dateToUse] || (dateToUse === todayStr ? done : []);
    const isDone = currentList.includes(taskId);
    const nextCompleted = !isDone;
    const nextList = isDone ? currentList.filter((id) => id !== taskId) : [...currentList, taskId];

    // Genie reactions on task completion
    if (!isDone) {
      const completedCount = nextList.length;
      const totalCount = tasks.length || 1;
      const firstName = user?.fullName?.split(" ")[0];
      if (completedCount === totalCount && totalCount > 0) {
        triggerCelebration(
          lang === "ar"
            ? `🎉 مبروك! أكملت كل مهام اليوم! أنت نجم حقيقي يا ${firstName || "بطل"}! 🌟`
            : `🎉 Congrats! You completed all of today's tasks! You're a star, ${firstName || "champ"}! 🌟`
        );
      } else if (completedCount === Math.ceil(totalCount / 2)) {
        triggerEncourage(
          lang === "ar"
            ? `💪 نصف الطريق! أكملت ${completedCount} من ${totalCount} مهام — استمر، أنت رائع!`
            : `💪 Halfway there! You've finished ${completedCount} of ${totalCount} tasks — keep it up!`
        );
      } else if (completedCount === 1) {
        triggerEncourage(
          lang === "ar"
            ? `🚀 بداية رائعة! أول مهمة خلصت — المومنتم بيبدأ هيك!`
            : `🚀 Great start! First task done — that's how momentum begins!`
        );
      }
    }

    setDoneMap((prev) => ({
      ...prev,
      [dateToUse]: nextList,
    }));

    if (dateToUse === todayStr) {
      setDone(nextList);
    }

    const matchedTask =
      tasks.find((t) => t.id === taskId) ||
      getTasksForDate(dateToUse).find((t) => t.id === taskId);
    const cid = matchedTask?.courseId;

    // Synchronize discoveredPlans & cached plan in localStorage
    setDiscoveredPlans((prev) =>
      prev.map((plan) => ({
        ...plan,
        tasks: (plan.tasks || []).map((t: any) =>
          String(t.id) === taskId
            ? { ...t, is_completed: nextCompleted, isCompleted: nextCompleted }
            : t
        ),
      }))
    );

    try {
      localStorage.setItem(doneKey, JSON.stringify(nextList));
      if (dateToUse === todayStr) {
        localStorage.setItem(`sg-${prefix}-checklist-done`, JSON.stringify(nextList));
      }
      if (cid) {
        const planKey = `sg-${prefix}-plan-${cid}`;
        const rawPlan = localStorage.getItem(planKey);
        if (rawPlan) {
          try {
            const parsedPlan = JSON.parse(rawPlan);
            if (Array.isArray(parsedPlan?.tasks)) {
              parsedPlan.tasks = parsedPlan.tasks.map((t: any) =>
                String(t.id) === taskId
                  ? { ...t, is_completed: nextCompleted, isCompleted: nextCompleted }
                  : t
              );
              localStorage.setItem(planKey, JSON.stringify(parsedPlan));
            }
          } catch {}
        }
      }
      window.dispatchEvent(new CustomEvent("sg-checklist-updated", { detail: { date: dateToUse, list: nextList } }));

      // Sync topic completion with Review Mode / chapter progress
      if (nextCompleted && cid && matchedTask?.topicRef) {
        const readingKey = `sg-${prefix}-reading-done-${cid}`;
        let doneTopics: string[] = [];
        try {
          doneTopics = JSON.parse(localStorage.getItem(readingKey) || "[]");
        } catch {}
        if (!doneTopics.includes(matchedTask.topicRef)) {
          localStorage.setItem(readingKey, JSON.stringify([...doneTopics, matchedTask.topicRef]));
        }
      }
    } catch {}

    // Persist to server if this task has a numeric database ID and real courseId
    const isRealCourse =
      cid && !String(cid).startsWith("c-") && !String(cid).startsWith("course-");

    if (/^\d+$/.test(taskId) && isRealCourse) {
      try {
        const res = await browseService.togglePlanTaskCompletion(cid, taskId, nextCompleted);
        if (res.xpGranted) {
          await refreshGamification();
          toast.success("+15 XP! Task marked as completed 🎉");
        }
      } catch (err: any) {
        // Revert optimistic update on failure
        setDoneMap((prev) => ({ ...prev, [dateToUse]: currentList }));
        if (dateToUse === todayStr) setDone(currentList);
        toast.error(err?.message || "Could not update task completion on server.");
      }
      return;
    }

    // Offline/guest anti-double-XP tracking
    if (nextCompleted) {
      const xpKey = `sg-${prefix}-xp-awarded`;
      let awardedIds: string[] = [];
      try {
        awardedIds = JSON.parse(localStorage.getItem(xpKey) || "[]");
      } catch {}
      if (!awardedIds.includes(taskId)) {
        try {
          localStorage.setItem(xpKey, JSON.stringify([...awardedIds, taskId]));
        } catch {}
        addPoints(15);
        toast.success("+15 XP! Task marked as completed 🎉");
      }
    }
  };



  const week = getWeekDays();

  const selectedDayInfo = week.find((w) => w.dateStr === selectedDateStr) || {

    d: "Day",

    n: new Date().getDate(),

    dateStr: selectedDateStr,

    today: selectedDateStr === todayStr,

    isPast: selectedDateStr < todayStr,

    isFuture: selectedDateStr > todayStr,

    formattedLabel: selectedDateStr,

  };



  const selectedDayStats = getDayStats(selectedDateStr, selectedDayInfo.isPast);

  const activeChecklistTasks = selectedDayStats.tasks;

  const activeChecklistDone = selectedDayStats.done;



  const todayStats = getDayStats(todayStr, false);

  const displayProgress = selectedDayInfo.today ? todayStats.percent : selectedDayStats.percent;

  const pose: GeniePose = displayProgress < 34 ? "low" : displayProgress < 67 ? "mid" : "high";

  const hasAnyCourseOrExam = enrolledCount > 0 || exams.length > 0;

  const line = !hasAnyCourseOrExam
    ? "Add your courses or exams to start your learning journey."
    : displayProgress === 0
      ? "Ready to tackle today's study goals? Let's get started!"
      : {
          low: "Let's get going — one step at a time!",
          mid: "Nice pace! Keep that streak alive.",
          high: "Incredible! Your wish is almost granted.",
        }[pose];

  const firstName = user?.fullName ? user.fullName.split(" ")[0] : "Scholar";

  const todayDateStr = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  const resolveCourseDisplayName = (rawName?: string, courseId?: string | number): string => {
    if (courseId !== undefined && courseId !== null) {
      const byId = enrolledCourses.find((c) => String(c.id) === String(courseId));
      if (byId?.name) return byId.name;
    }
    const trimmed = (rawName || "").trim();
    if (!trimmed) return "Course";
    const byNameOrCode = enrolledCourses.find(
      (c) =>
        c.name.toLowerCase().trim() === trimmed.toLowerCase() ||
        (c.code && c.code.toLowerCase().trim() === trimmed.toLowerCase())
    );
    if (byNameOrCode?.name) return byNameOrCode.name;
    const codeMatch = trimmed.match(/^C-(\d+)$/i);
    if (codeMatch) {
      const byNumericId = enrolledCourses.find((c) => String(c.id) === codeMatch[1]);
      if (byNumericId?.name) return byNumericId.name;
      return "Course";
    }
    return trimmed;
  };

  const formatMinutes = (mins: number): string => {
    if (mins <= 0) return "0m";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  };

  const activeTaskCourses = Array.from(
    new Set(
      activeChecklistTasks
        .map((t) => resolveCourseDisplayName(t.course, t.courseId))
        .filter(Boolean)
    )
  );

  const openTaskInReviewMode = (task: TaskItem) => {
    const matchedCourse = enrolledCourses.find(
      (c) =>
        (task.courseId && String(c.id) === String(task.courseId)) ||
        c.name.toLowerCase().trim() === task.course.toLowerCase().trim()
    );
    const cid = matchedCourse?.id || task.courseId || task.course;
    if (matchedCourse) {
      saveActiveCourse(matchedCourse);
    }
    if (
      task.taskType === "CHEAT_SHEET_REVIEW" ||
      task.label.toLowerCase().trim() === "review cheat sheets"
    ) {
      try {
        sessionStorage.setItem(
          "sg-open-course-tab",
          JSON.stringify({ courseId: String(cid), tab: "cheatsheets" })
        );
      } catch {}
      nav({ to: "/courses" });
      return;
    }
    const chaps = matchedCourse?.topics ? groupTopicsIntoChapters(matchedCourse.topics, matchedCourse.name) : [];
    const targetChap = chaps.find((ch) =>
      ch.topics.some(
        (tp) =>
          (task.topicRef && String(tp.id) === String(task.topicRef)) ||
          tp.name.toLowerCase().trim() === task.label.toLowerCase().trim()
      )
    );
    const chapterNum = targetChap?.chapterNumber || 1;
    nav({
      to: "/courses/$courseId/chapters/$chapterId",
      params: { courseId: String(cid), chapterId: String(chapterNum) },
      search: { topicId: task.topicRef || task.label },
    } as any);
  };

  const [showAllTasks, setShowAllTasks] = useState(false);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});

  const todayTasks = getTasksForDate(todayStr);
  const todayDoneList = doneMap[todayStr] ?? done;
  const nextUpTask = todayTasks.find((t) => !todayDoneList.includes(t.id)) ?? null;

  const nearestUpcomingExam = exams
    .filter((e) => e.date && daysUntil(e.date) >= 0)
    .sort((a, b) => daysUntil(a.date) - daysUntil(b.date))[0];
  const nearestExamDays = nearestUpcomingExam ? daysUntil(nearestUpcomingExam.date) : null;

  const contextualGenieLine =
    nearestExamDays === 0 && nearestUpcomingExam
      ? `${resolveCourseDisplayName(nearestUpcomingExam.course)} exam is today — stay focused!`
      : nearestExamDays === 1 && nearestUpcomingExam
        ? `${resolveCourseDisplayName(nearestUpcomingExam.course)} exam is tomorrow.`
        : todayStats.total > 0 && todayStats.completed === todayStats.total
          ? "All of today's tasks are complete!"
          : todayStats.total > 0
            ? `${todayStats.total - todayStats.completed} ${todayStats.total - todayStats.completed === 1 ? "task" : "tasks"} left today.`
            : line;

  const unfinishedTasks = activeChecklistTasks.filter((t) => !activeChecklistDone.includes(t.id));
  const completedTasks = activeChecklistTasks.filter((t) => activeChecklistDone.includes(t.id));
  const visibleUnfinishedTasks = showAllTasks ? unfinishedTasks : unfinishedTasks.slice(0, 3);

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden grid gap-4 sm:gap-6 lg:grid-cols-12 pb-24 sm:pb-12">
      {/* 1. Merged Welcome + Next Up Card */}
      <Card className="lg:col-span-12 min-w-0 max-w-full p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            <Genie pose={pose} className="h-14 w-14 sm:h-16 sm:w-16 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                {todayDateStr}
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight truncate">
                Welcome back, {firstName}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground line-clamp-1">
                {contextualGenieLine}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-2.5 rounded-2xl border border-border/70 bg-muted/35 px-3 py-2">
              <ProgressRing value={todayStats.percent} size={38} stroke={4}>
                <span className="text-[10px] font-bold tabular-nums">{todayStats.percent}%</span>
              </ProgressRing>
              <div className="text-xs">
                <div className="font-bold text-foreground tabular-nums">
                  {todayStats.completed}/{todayStats.total} tasks
                </div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {formatMinutes(todayStats.completedMinutes)} / {formatMinutes(todayStats.totalMinutes)}
                </div>
              </div>
            </div>

            {nextUpTask ? (
              <div
                data-testid="next-up-card"
                className="flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-3.5 py-2"
              >
                <div className="min-w-0 max-w-[200px]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-primary">
                    Next up
                  </div>
                  <div className="truncate text-xs font-bold text-foreground">
                    {nextUpTask.label}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {nextUpTask.min}m
                  </div>
                </div>
                <Button variant="magic" size="sm" asChild className="shrink-0 gap-1.5 rounded-xl font-bold">
                  <Link to="/pomodoro">
                    <Play className="h-3.5 w-3.5" /> Start
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-2xl border border-border/70 bg-muted/35 px-3 py-2 text-xs font-semibold text-muted-foreground">
                <Check className="h-4 w-4 text-emerald-500" />
                <span>{todayStats.total > 0 ? "All caught up for today" : "No tasks scheduled today"}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {!hasMaterials && (
        <Card className="lg:col-span-12 border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent p-5 shadow-soft">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400 ring-4 ring-amber-500/10">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-base font-bold text-foreground">
                    Action Required: Upload Course Material
                  </h3>
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wide">
                    Notice
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed max-w-2xl">
                  Your personalized <strong>Study Plan</strong>, active-recall <strong>Flashcards</strong>, and practice <strong>Quizzes</strong> are currently locked. Upload your course syllabus, lecture slides, or PDF notes to activate them.
                </p>
              </div>
            </div>
            <Button variant="magic" size="default" asChild className="shrink-0 gap-2 font-bold shadow-soft">
              <Link to="/courses">
                <Upload className="h-4 w-4" /> Upload Material
              </Link>
            </Button>
          </div>
        </Card>
      )}

      {/* 2. Left Column (~65%): My Study Plan */}
      <Card className="lg:col-span-8 min-w-0 max-w-full">
        {/* Card Header */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold">My Study Plan</h2>
              <span className="rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-[11px] font-bold border border-primary/20">
                {selectedDayInfo.today ? "Today" : selectedDayInfo.formattedLabel}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              {!hasMaterials
                ? "Upload your course material to generate your daily plan, flashcards, and quizzes."
                : activeTaskCourses.length > 0
                  ? `Active courses: ${activeTaskCourses.join(", ")}`
                  : "Personalized tasks appear here once you generate a study plan."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!selectedDayInfo.today && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedDateStr(todayStr)}
                className="gap-1 text-xs font-semibold text-primary border-primary/30 hover:bg-primary/10 rounded-xl"
              >
                Today ↩
              </Button>
            )}
            {hasPlans && hasMaterials && (
              <Button size="sm" variant="secondary" asChild className="text-xs font-semibold rounded-xl">
                <Link to="/plan">View Full Plan</Link>
              </Button>
            )}
            {selectedDayInfo.today && hasPlans && hasMaterials && activeChecklistTasks.length > 0 && (
              <Button variant="magic" size="sm" asChild className="text-xs font-semibold rounded-xl">
                <Link to="/pomodoro">
                  <Timer className="mr-1.5 h-3.5 w-3.5" /> Start Focus Session
                </Link>
              </Button>
            )}
          </div>
        </div>

        {/* Compact Week Strip */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 min-w-0 max-w-full mb-4">
          {week.map((w) => {
            const isSelected = w.dateStr === selectedDateStr;
            const stats = getDayStats(w.dateStr, w.isPast);
            const ringValue = stats.total > 0 ? stats.percent : 0;

            return (
              <button
                key={w.dateStr}
                type="button"
                onClick={() => setSelectedDateStr(w.dateStr)}
                className={cn(
                  "group relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 px-1 transition-all cursor-pointer border text-center select-none",
                  isSelected
                    ? "border-primary bg-primary/15 text-primary shadow-soft ring-2 ring-primary/30 font-bold"
                    : w.today
                      ? "border-primary/40 bg-primary/5 text-foreground font-semibold hover:bg-primary/10"
                      : "border-border/50 bg-muted/40 text-muted-foreground hover:bg-accent hover:text-foreground hover:border-border"
                )}
                title={`${w.formattedLabel}: ${stats.completed}/${stats.total} tasks completed`}
              >
                <span className={cn("text-[9px] font-bold uppercase tracking-wider", isSelected ? "text-primary" : "opacity-75")}>
                  {w.d}
                </span>
                <ProgressRing value={ringValue} size={26} stroke={2.5}>
                  <span className="font-display text-[10px] font-bold leading-none tabular-nums">
                    {w.n}
                  </span>
                </ProgressRing>
              </button>
            );
          })}
        </div>

        {/* Task List */}
        {!hasMaterials ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-amber-500/40 bg-amber-500/5 py-10 px-6 text-center">
            <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-4 ring-amber-500/10">
              <UploadCloud className="h-6 w-6" />
            </div>
            <h3 className="font-display text-base sm:text-lg font-bold text-foreground">
              {courseName && courseName !== "No active course"
                ? `Course Material Not Uploaded for ${courseName}`
                : "Course Material Not Uploaded Yet"}
            </h3>
            <p className="mt-1.5 max-w-md text-xs text-muted-foreground leading-relaxed">
              Your personalized <strong>Study Plan</strong>, active-recall <strong>Flashcards</strong>, and practice <strong>Quizzes</strong> are locked until you upload course material.
            </p>
            <Button variant="magic" size="sm" asChild className="mt-4 gap-2 font-bold shadow-soft rounded-xl">
              <Link to="/courses">
                <Upload className="h-4 w-4" />
                Upload Course Material
              </Link>
            </Button>
          </div>
        ) : activeChecklistTasks.length > 0 ? (
          <div className="space-y-2.5">
            {visibleUnfinishedTasks.map((task) => {
              const taskCourseName = resolveCourseDisplayName(task.course, task.courseId);
              const isExpanded = Boolean(expandedTaskIds[task.id]);
              return (
                <div
                  key={task.id}
                  data-testid="unfinished-task-row"
                  className="rounded-xl border border-border/60 bg-card transition hover:border-primary/50 hover:shadow-2xs"
                >
                  <div
                    onClick={() => openTaskInReviewMode(task)}
                    className="flex cursor-pointer items-center justify-between gap-2.5 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={`Toggle task ${task.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTask(task.id, selectedDateStr);
                        }}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-muted-foreground/30 hover:border-primary transition"
                      />
                      <span className="truncate text-sm font-semibold text-foreground">
                        {task.label}
                      </span>
                      <span className="hidden sm:inline shrink-0 text-xs text-muted-foreground">
                        · {taskCourseName}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs text-muted-foreground tabular-nums">{task.min}m</span>
                      <span className="rounded-md bg-accent px-2 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase">
                        {task.tag}
                      </span>
                      {task.description && (
                        <button
                          type="button"
                          aria-label={`Details for ${task.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedTaskIds((prev) => ({ ...prev, [task.id]: !prev[task.id] }));
                          }}
                          className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                        >
                          {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      )}
                      {selectedDayInfo.today && (
                        <Button
                          variant="ghost"
                          size="sm"
                          asChild
                          className="h-7 w-7 p-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link to="/pomodoro" title="Start focus session">
                            <Play className="h-3.5 w-3.5 text-primary" />
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                  {isExpanded && task.description && (
                    <div className="border-t border-border/50 px-10 py-2 text-xs text-muted-foreground">
                      {task.description}
                    </div>
                  )}
                </div>
              );
            })}

            {unfinishedTasks.length > 3 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-xs font-semibold text-primary"
                onClick={() => setShowAllTasks((prev) => !prev)}
              >
                {showAllTasks ? "Show less" : `Show all ${unfinishedTasks.length}`}
              </Button>
            )}

            {completedTasks.length > 0 && (
              <div className="pt-2 border-t border-border/50">
                <button
                  type="button"
                  onClick={() => setCompletedExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted/50"
                >
                  <span>Completed ({completedTasks.length})</span>
                  {completedExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
                {completedExpanded && (
                  <div className="mt-2 space-y-1.5" data-testid="completed-tasks-group">
                    {completedTasks.map((task) => (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground opacity-75"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            aria-label={`Toggle task ${task.label}`}
                            onClick={() => toggleTask(task.id, selectedDateStr)}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-500 bg-emerald-500 text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <span className="truncate line-through">{task.label}</span>
                          <span className="hidden sm:inline shrink-0">· {resolveCourseDisplayName(task.course, task.courseId)}</span>
                        </div>
                        <span className="shrink-0 tabular-nums">{task.min}m</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-10 px-4 text-center text-muted-foreground">
            <BookOpen className="mb-2 h-7 w-7 text-muted-foreground/50" />
            <div className="text-sm font-semibold text-foreground">
              {selectedDayInfo.today ? "No tasks scheduled for today" : `No tasks scheduled for ${selectedDayInfo.formattedLabel}`}
            </div>
            <p className="mt-1 max-w-xs text-xs">
              {enrolledCount === 0
                ? "Add a college course to upload syllabus and generate your personalized daily plan."
                : selectedDayInfo.isPast
                  ? "This was a rest day with no active study tasks recorded."
                  : "Enjoy your rest day or jump into active recall with your flashcards and quizzes."}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {enrolledCount === 0 ? (
                <Button variant="magic" size="sm" asChild className="gap-1.5 rounded-xl font-semibold">
                  <Link to="/courses">
                    Add First Course
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" asChild className="text-xs font-semibold rounded-xl">
                    <Link to="/flashcards">⚡ Review Flashcards</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild className="text-xs font-semibold rounded-xl">
                    <Link to="/quiz">🎯 Practice Quiz</Link>
                  </Button>
                  {!selectedDayInfo.today && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedDateStr(todayStr)}
                      className="text-xs font-semibold text-primary rounded-xl"
                    >
                      Jump to Today
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* 3. Right Column (~35%): Upcoming Exams & Classmate Challenges Teaser */}
      <div className="lg:col-span-4 space-y-4 min-w-0 max-w-full">
        <UpcomingExamsCard
          exams={exams}
          resolveCourseName={(c) => resolveCourseDisplayName(c)}
          onRemove={async () => {
            const fresh = await fetchAndSyncExams();
            setExams(fresh);
          }}
        />

        <ChallengeTeaserCard
          challenges={challenges}
          loading={loadingChallenges}
          error={challengesError}
          onRetry={() => void loadChallenges(enrolledCourses, exams)}
          onJoinSubmit={handleJoinChallengeWithOptions}
        />
      </div>

      {/* Mobile sticky bottom Start button */}
      {nextUpTask && (
        <div className="sm:hidden fixed bottom-4 left-4 right-20 z-30">
          <Button variant="magic" asChild className="w-full gap-2 rounded-2xl shadow-lg font-bold">
            <Link to="/pomodoro">
              <Play className="h-4 w-4" />
              Start: {nextUpTask.label}
            </Link>
          </Button>
        </div>
      )}



      {/* CHALLENGE JOINED CELEBRATION MODAL */}

      <Dialog open={successModalOpen} onOpenChange={setSuccessModalOpen}>

        <DialogContent className="rounded-2xl max-w-lg">

          <DialogHeader>

            <DialogTitle className="font-display text-2xl flex items-center gap-2 text-foreground">

              <Sparkles className="h-6 w-6 text-primary" />

              Challenge Joined! 🚀

            </DialogTitle>

          </DialogHeader>

          <div className="flex flex-col gap-4 py-2">

            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5">

              <p className="text-sm font-semibold text-foreground">

                You are now competing in the <span className="text-primary font-bold">{joinedResult?.courseName}</span> {joinedResult?.examType} challenge!

              </p>

              <p className="mt-1 text-xs text-muted-foreground flex items-center gap-1.5">

                <Clock className="h-3.5 w-3.5 text-primary" />

                Exam scheduled for {joinedResult?.examDate} ({joinedResult?.planDays} days remaining)

              </p>

            </div>



            <div className="grid gap-2">

              <div className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-sm">

                <div className="rounded-lg bg-primary/10 p-2 text-primary">

                  <BookOpen className="h-4 w-4" />

                </div>

                <div>

                  <div className="text-sm font-bold text-foreground">1. Syllabus Adopted</div>

                  <div className="text-xs text-muted-foreground">

                    Loaded {joinedResult?.chaptersCount} chapters uploaded by classmates directly into your course profile.

                  </div>

                </div>

              </div>



              <div className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-sm">

                <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">

                  <Calendar className="h-4 w-4" />

                </div>

                <div>

                  <div className="text-sm font-bold text-foreground">2. Day-by-Day Study Plan Ready</div>

                  <div className="text-xs text-muted-foreground">

                    Personalized study timeline mapped out day-by-day up to your exam day.

                  </div>

                </div>

              </div>



              <div className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-sm">

                <div className="rounded-lg bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">

                  <Brain className="h-4 w-4" />

                </div>

                <div>

                  <div className="text-sm font-bold text-foreground">3. Active-Recall Flashcards Ready</div>

                  <div className="text-xs text-muted-foreground">

                    {joinedResult?.cardsCount} bite-sized NotebookLM-style flashcards prepared for rapid spaced review.

                  </div>

                </div>

              </div>



              <div className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-sm">

                <div className="rounded-lg bg-violet-500/10 p-2 text-violet-600 dark:text-violet-400">

                  <ShieldCheck className="h-4 w-4" />

                </div>

                <div>

                  <div className="text-sm font-bold text-foreground">4. Exam Practice Quiz Prepared</div>

                  <div className="text-xs text-muted-foreground">

                    {joinedResult?.quizCount} exam questions ready with immediate explanations.

                  </div>

                </div>

              </div>

            </div>



            <div className="mt-2 flex flex-col gap-2">

              <Button

                variant="magic"

                className="w-full gap-2 font-bold shadow-soft"

                onClick={() => {

                  setSuccessModalOpen(false);

                  nav({ to: "/plan" });

                }}

              >

                <Calendar className="h-4 w-4" />

                View Study Plan

              </Button>

              <div className="grid grid-cols-2 gap-2">

                <Button

                  variant="outline"

                  className="gap-1.5 font-semibold"

                  onClick={() => {

                    setSuccessModalOpen(false);

                    nav({ to: "/flashcards" });

                  }}

                >

                  <Brain className="h-4 w-4 text-primary" />

                  Flashcards

                </Button>

                <Button

                  variant="outline"

                  className="gap-1.5 font-semibold"

                  onClick={() => {

                    setSuccessModalOpen(false);

                    nav({ to: "/quiz" });

                  }}

                >

                  <ShieldCheck className="h-4 w-4 text-primary" />

                  Take Quiz

                </Button>

              </div>

              <Button

                variant="ghost"

                size="sm"

                className="text-xs text-muted-foreground mt-1"

                onClick={() => setSuccessModalOpen(false)}

              >

                Stay on Dashboard

              </Button>

            </div>

          </div>

        </DialogContent>

      </Dialog>

      <ReportCourseDialog

        open={reportDialogOpen}

        onOpenChange={setReportDialogOpen}

        courseName={reportingCourse.name}

        courseId={reportingCourse.id}

      />

    </div>

  );

}

