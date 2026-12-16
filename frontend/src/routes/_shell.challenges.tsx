import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { pageHead } from "@/lib/head";
import { useApp } from "@/lib/app-state";
import { browseService, examService, type CommunityChallenge } from "@/lib/api/services";
import { loadExamsForUser, saveExam, daysUntil, type Exam } from "@/lib/exam";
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
  const [challenges, setChallenges] = useState<CommunityChallenge[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<Course[]>(() => getUserCourses());
  const [exams, setExams] = useState<Exam[]>(() => loadExamsForUser());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const academic = getUserAcademicProfile();
  const universityName = user?.universityName || academic?.uni?.name || null;
  const collegeName = user?.college || academic?.col?.name || null;

  const fetchChallenges = async () => {
    setLoading(true);
    setError(null);
    try {
      const [remote, myCourses] = await Promise.all([
        examService.getCommunityChallenges(),
        browseService.getEnrolledCourses().catch(() => getUserCourses()),
      ]);
      if (myCourses) setEnrolledCourses(myCourses);
      const list = (remote || []).filter((item) => !item.examDate || daysUntil(item.examDate) >= 0);
      setChallenges(list);
    } catch (err: any) {
      setError(err?.message || "Failed to load classmate challenges.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchChallenges();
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

    setChallenges((prev) => prev.filter((item) => String(item.courseId) !== String(ch.courseId)));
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
        onRetry={() => void fetchChallenges()}
        onJoinSubmit={handleJoinSubmit}
        onReportCourse={() => toast.info("Open the course page to report details.")}
      />
    </div>
  );
}
