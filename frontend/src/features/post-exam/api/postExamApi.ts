import { settingsAxiosClient } from "@/features/settings/api/axiosClient";
import type {
  CourseFeedbackSummaryResponse,
  CourseReportResponse,
  EnrollmentStatus,
  ExamCheckinPayload,
  ExamFeedbackPayload,
  PendingExamCheckin,
  PostExamEnrollment,
} from "../constants/postExamConstants";
import { mockPostExamApi } from "./postExamApi.mock";

/**
 * Toggle for legacy mock-only endpoints (report, reopen, archive, getEnrollments).
 * Check-in and feedback endpoints ALWAYS hit the real backend.
 */
export const USE_POST_EXAM_MOCK_API: boolean =
  import.meta.env["VITE_POST_EXAM_USE_REAL_API"] !== "true";

export const postExamApi = {
  async getPendingCheckin(): Promise<PendingExamCheckin | null> {
    const response = await settingsAxiosClient.get("/api/v1/exams/pending-checkin");
    const data = response.data?.data ?? null;
    if (!data || typeof data.examId !== "number") {
      return null;
    }
    return {
      examId: data.examId,
      courseId: typeof data.courseId === "number" ? data.courseId : null,
      courseName: data.courseName ?? "",
      courseCode: data.courseCode ?? null,
      examType: data.examType ?? "",
      examDate: data.examDate ?? "",
      topics: Array.isArray(data.topics) ? data.topics : [],
    };
  },

  async submitExamCheckin(
    examId: number,
    payload: ExamCheckinPayload
  ): Promise<{ success: boolean }> {
    const response = await settingsAxiosClient.post(
      `/api/v1/exams/${encodeURIComponent(String(examId))}/checkin`,
      payload
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  async dismissExamCheckin(examId: number): Promise<{ success: boolean }> {
    const response = await settingsAxiosClient.post(
      `/api/v1/exams/${encodeURIComponent(String(examId))}/checkin/dismiss`
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  async getEnrollments(status?: EnrollmentStatus): Promise<PostExamEnrollment[]> {
    if (USE_POST_EXAM_MOCK_API) {
      return mockPostExamApi.getEnrollments(status);
    }
    const response = await settingsAxiosClient.get("/api/enrollments", {
      params: status ? { status } : undefined,
    });
    return response.data?.data ?? response.data ?? [];
  },

  async markCelebrationSeen(enrollmentId: string): Promise<{ success: boolean }> {
    const response = await settingsAxiosClient.post(
      `/api/enrollments/${encodeURIComponent(enrollmentId)}/celebration-seen`
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  async submitFeedback(
    enrollmentId: string,
    payload: ExamFeedbackPayload
  ): Promise<{ success: boolean }> {
    const response = await settingsAxiosClient.post(
      `/api/enrollments/${encodeURIComponent(enrollmentId)}/feedback`,
      payload
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  async getCourseReport(enrollmentId: string): Promise<CourseReportResponse> {
    if (USE_POST_EXAM_MOCK_API) {
      return mockPostExamApi.getCourseReport(enrollmentId);
    }
    const response = await settingsAxiosClient.get(
      `/api/enrollments/${encodeURIComponent(enrollmentId)}/report`
    );
    return response.data?.data ?? response.data;
  },

  async reopenEnrollment(enrollmentId: string): Promise<PostExamEnrollment> {
    if (USE_POST_EXAM_MOCK_API) {
      return mockPostExamApi.reopenEnrollment(enrollmentId);
    }
    const response = await settingsAxiosClient.post(
      `/api/enrollments/${encodeURIComponent(enrollmentId)}/reopen`
    );
    return response.data?.data ?? response.data;
  },

  async archiveEnrollment(enrollmentId: string): Promise<PostExamEnrollment> {
    if (USE_POST_EXAM_MOCK_API) {
      return mockPostExamApi.archiveEnrollment(enrollmentId);
    }
    const response = await settingsAxiosClient.post(
      `/api/enrollments/${encodeURIComponent(enrollmentId)}/archive`
    );
    return response.data?.data ?? response.data;
  },

  async getCourseFeedbackSummary(
    courseNameOrId: string | number
  ): Promise<CourseFeedbackSummaryResponse> {
    const response = await settingsAxiosClient.get(
      `/api/courses/${encodeURIComponent(String(courseNameOrId))}/feedback-summary`
    );
    return response.data?.data ?? response.data;
  },
};
