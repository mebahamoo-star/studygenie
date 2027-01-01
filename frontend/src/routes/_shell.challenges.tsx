import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { pageHead } from "@/lib/head";
import { useApp } from "@/lib/app-state";
import { browseService, type CommunityChallenge } from "@/lib/api/services";
import { useChallenges } from "@/hooks/useChallenges";
import { loadExamsForUser, saveExam, type Exam } from "@/lib/exam";
import { getUserAcademicProfile, getUserCourses, getUserStoragePrefix, saveActivePlan, saveUserCourses } from "@/lib/courses-util";
import type { Course } from "@/lib/api/types";
import { ClassmateChallengesSection } from "@/components/challenges/ClassmateChallengesSection";
import type { ChallengeJoinSubmit } from "@/components/challenges/ChallengeJoinDialog";

export const Route = createFileRoute("/_shell/challenges")({
  head: pageHead("Classmate Challenges", "Discover and join classmate exam challenges in your college."),
  component: ChallengesPage,
});

function ChallengesPage() {
  const nav = useNavigate();
  const { user } = useApp();
  const {
    challenges,
    loading,
    error,
    isProfileIncomplete,
    refetch,
    invalidateChallenges,
  } = useChallenges({ scope: "all" });
  const [enrolledCourses, setEnrolledCourses] = useState<Course[]>(() => getUserCourses());
  const [exams, setExams] = useState<Exam[]>(() => loadExamsForUser());
  const [highlightExamId, setHighlightExamId] = useState<number | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const id = Number(sp.get("highlightExamId"));
      return Number.isFinite(id) && id > 0 ? id : null;
    } catch {
      return null;
    }
  });
  const [highlightCourseId, setHighlightCourseId] = useState<number | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const id = Number(sp.get("courseId"));
      return Number.isFinite(id) && id > 0 ? id : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const onOpenExamNotif = (e: Event) => {
      const detail = (e as CustomEvent<{ highlightExamId?: string; courseId?: string }>).detail;
      const exId = Number(detail?.highlightExamId);
      const cId = Number(detail?.courseId);
      setHighlightExamId(Number.isFinite(exId) && exId > 0 ? exId : null);
      setHighlightCourseId(Number.isFinite(cId) && cId > 0 ? cId : null);
      void invalidateChallenges();
      void refetch();
    };
    window.addEventListener("sg-open-exam-notification", onOpenExamNotif);
    return () => window.removeEventListener("sg-open-exam-notification", onOpenExamNotif);
  }, [invalidateChallenges, refetch]);

  const academic = getUserAcademicProfile();
  const universityName = user?.universityName || academic?.uni?.name || null;
  const collegeName = user?.college || academic?.col?.name || null;

  useEffect(() => {
    browseService.getEnrolledCourses()
      .then((myCourses) => {
        if (myCourses) setEnrolledCourses(myCourses);
      })
      .catch(() => {});
  }, []);

  const handleJoinSubmit = async (ch: CommunityChallenge, params: ChallengeJoinSubmit) => {
    if (!ch.courseId) return;
    const todayStr = new Date().toISOString().slice(0, 10);
    const planRes = await browseService.joinCourse(ch.courseId, {
      examDate: params.examDate,
      dailyHours: params.dailyHours,
      mode: params.mode,
      examType: params.examType,
      autoDailyTime: params.autoDailyTime,
      clientToday: todayStr,
      joinOnly: params.joinOnly,
    });

    const nextCourse: Course = {
      id: ch.courseId,
      name: ch.courseName,
      code: `C-${ch.courseId}`,
      status: "ready",
      topics: [],
    };
    const updatedCourses = [...enrolledCourses.filter((c) => String(c.id) !== String(ch.courseId)), nextCourse];
    setEnrolledCourses(updatedCourses);
    saveUserCourses(updatedCourses);

    saveExam({
      course: ch.courseName,
      courseId: Number(ch.courseId),
      type: params.examType,
      date: params.examDate,
      professor: ch.professor,
      uploaderName: ch.uploaderName,
    });
    setExams(loadExamsForUser());

    if (!params.joinOnly && planRes?.tasks?.length) {
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-plan-${ch.courseId}`, JSON.stringify(planRes));
      saveActivePlan(planRes);
    }

    await invalidateChallenges();
    toast.success(
      params.joinOnly
        ? `Joined ${ch.courseName}!`
        : `Joined ${ch.courseName} and generated your study plan!`,
    );
    if (!params.joinOnly) {
      nav({ to: "/plan" });
    }
  };

  return (
    <div className="w-full max-w-full min-w-0">
      <ClassmateChallengesSection
        challenges={challenges}
        myJoinedCourses={enrolledCourses.map((c) => {
          const matchedExam = exams.find((e) => e.course.toLowerCase().trim() === c.name.toLowerCase().trim());
          return {
            id: c.id,
            name: c.name,
            ...(matchedExam?.date ? { examDate: matchedExam.date } : {}),
            progressPercent: 0,
          };
        })}
        universityName={universityName}
        collegeName={collegeName}
        userId={user?.id}
        loading={loading}
        error={error}
        isProfileIncomplete={isProfileIncomplete}
        timezone={user?.timezone}
        highlightExamId={highlightExamId}
        highlightCourseId={highlightCourseId}
        onRetry={() => void refetch()}
        onJoinSubmit={handleJoinSubmit}
        onReportCourse={() => toast.info("Open the course page to report details.")}
      />
    </div>
  );
}
