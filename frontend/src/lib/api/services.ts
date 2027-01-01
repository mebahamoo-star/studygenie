import { fetchApi, getApiBaseUrl, clearAuthSession, getStoredRefreshToken, saveAuthSession } from "./client";

import type {
  AccountStatus,
  AdminAuditLogDto,
  AdminChatReportDto,
  AdminCollegeDto,
  AdminCourseDto,
  AdminOverviewDto,
  AdminPageResponse,
  AdminReportCountsDto,
  AdminReportDto,
  AdminTopicDto,
  AdminUniversityDto,
  AdminUserDto,
  ApiResponse,
  AuthResponse,
  ChatMessageDto,
  ChatMessageType,
  ChatMuteDto,
  ChatPageDto,
  ChatThreadDto,
  ChatUnreadDto,
  ClientQuizQuestion,
  College,
  Course,
  CourseStatus,
  GamificationProfile,
  GenieQuotaDto,
  LeaderboardEntry,
  PlanResponseData,
  PlanTask,
  ProgressResponse,
  QuizSubmissionResponse,
  RegisterVerificationResponse,
  ReviewItem,
  ReviewResponse,
  TopHelperDto,
  Topic,
  University,
  UserRole,
  UserSummary,
} from "./types";

export const authService = {
  async register(fullName: string, email: string, password: string): Promise<RegisterVerificationResponse> {
    const res = await fetchApi<RegisterVerificationResponse>("/api/auth/register", {
      method: "POST",

      body: JSON.stringify({ fullName, email, password }),
    });

    return res.data!;
  },

  async verifyEmail(email: string, otp: string): Promise<AuthResponse> {
    const res = await fetchApi<AuthResponse>("/api/auth/verify-email", {
      method: "POST",

      body: JSON.stringify({ email, otp }),
    });

    if (res.data) saveAuthSession(res.data);

    return res.data!;
  },

  async resendVerification(email: string): Promise<void> {
    await fetchApi("/api/auth/resend-verification", {
      method: "POST",

      body: JSON.stringify({ email }),
    });
  },

  async login(
    email: string,
    password: string,
    rememberMe = false,
    timezone?: string,
  ): Promise<AuthResponse> {
    const res = await fetchApi<AuthResponse>("/api/auth/login", {
      method: "POST",

      body: JSON.stringify({
        email,
        password,
        rememberMe,
        ...(timezone ? { timezone } : {}),
      }),
    });

    if (res.data) saveAuthSession(res.data);

    return res.data!;
  },

  async updateTimezone(timezone: string): Promise<UserSummary> {
    const res = await fetchApi<UserSummary>("/api/users/me/timezone", {
      method: "PUT",
      body: JSON.stringify({ timezone }),
    });
    if (res.data) {
      try {
        localStorage.setItem("sg_user", JSON.stringify(res.data));
      } catch {}
    }
    return res.data!;
  },

  async forgotPassword(email: string): Promise<void> {
    await fetchApi("/api/auth/forgot-password", {
      method: "POST",

      body: JSON.stringify({ email }),
    });
  },

  async verifyResetCode(email: string, code: string): Promise<void> {
    await fetchApi("/api/auth/verify-reset-code", {
      method: "POST",

      body: JSON.stringify({ email, code }),
    });
  },

  async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
    await fetchApi("/api/auth/reset-password", {
      method: "POST",

      body: JSON.stringify({ email, code, newPassword }),
    });
  },

  async logout(): Promise<void> {
    const refreshToken = getStoredRefreshToken();

    if (refreshToken) {
      try {
        await fetchApi("/api/auth/logout", {
          method: "POST",

          body: JSON.stringify({ refreshToken }),
        });
      } catch {
        // Ignore logout network errors
      }
    }

    clearAuthSession();
  },

  async getMe(): Promise<UserSummary> {
    const res = await fetchApi<UserSummary>("/api/auth/me");

    return res.data!;
  },

  async getOAuthInfo(redirectUri?: string): Promise<{
    googleConfigured: boolean;

    microsoftConfigured: boolean;

    googleAuthUrl: string;

    microsoftAuthUrl: string;
  }> {
    const url = redirectUri
      ? `/api/auth/oauth/info?redirectUri=${encodeURIComponent(redirectUri)}`
      : "/api/auth/oauth/info";

    const res = await fetchApi<{
      googleConfigured: boolean;

      microsoftConfigured: boolean;

      googleAuthUrl: string;

      microsoftAuthUrl: string;
    }>(url);

    return (
      res.data || {
        googleConfigured: false,
        microsoftConfigured: false,
        googleAuthUrl: "",
        microsoftAuthUrl: "",
      }
    );
  },

  async oauthLogin(
    provider: "google" | "microsoft",
    code?: string,
    idToken?: string,
    redirectUri?: string,
  ): Promise<AuthResponse> {
    const res = await fetchApi<AuthResponse>("/api/auth/oauth/login", {
      method: "POST",

      body: JSON.stringify({ provider, code, idToken, redirectUri }),
    });

    if (res.data) saveAuthSession(res.data);

    return res.data!;
  },
};

function mapBackendCourseStatus(raw: string): CourseStatus {
  switch (raw?.toUpperCase()) {
    case "READY":
      return "ready";

    case "PENDING_PARSE":

    case "PARSING":
      return "processing";

    case "NO_SYLLABUS":

    case "FAILED":

    default:
      return "none";
  }
}

export interface DraftParseJob {
  id: number;
  courseId: number;
  fileName: string;
  status: "QUEUED" | "UPLOADING" | "ANALYZING" | "READY" | "FAILED";
  progress: number;
  topicCount: number;
  fileStored: boolean;
  suggestedCourseType?: CourseType | string | null;
  errorMessage?: string | null;
}

export interface DraftCourse {
  id: number;
  name: string;
  code?: string | null;
  collegeId?: number | null;
  courseType: CourseType;
  jobs: DraftParseJob[];
  topics: any[];
  createdAt?: string;
}

export function mapCourseFromDto(c: any, defaultCodePrefix = "CS "): Course {
  return {
    id: c.id,
    name: c.name,
    code: c.code || `${defaultCodePrefix}${c.id}`,
    collegeId: c.collegeId,
    status: mapBackendCourseStatus(c.status),
    courseType: c.courseType || "THEORY",
    ownerId: c.ownerId ?? null,
    archivedAt: c.archivedAt ?? null,
    deletedAt: c.deletedAt ?? null,
    memberCount: typeof c.memberCount === "number" ? c.memberCount : 0,
    readOnly: Boolean(c.readOnly),
  };
}

function createEmptyPlanResponse(examType?: string): PlanResponseData {
  return {
    tasks: [],
    skippedTopics: [],
    ...(examType ? { examType } : {}),
    summary: {
      mode: "NORMAL",
      study_days: 0,
      capacity_minutes: 0,
      planned_minutes: 0,
      planned_topics: 0,
      skipped_count: 0,
      feasible: true,
      warnings: [],
    },
  };
}

export const browseService = {
  async getUniversities(): Promise<University[]> {
    const res = await fetchApi<University[]>("/api/v1/universities");

    return res.data || [];
  },

  async createUniversity(name: string, city?: string): Promise<University> {
    const res = await fetchApi<University>("/api/v1/universities", {
      method: "POST",

      body: JSON.stringify({ name, city }),
    });

    return res.data!;
  },

  async setMyUniversity(universityId: number | string, collegeId?: number | string): Promise<void> {
    const res = await fetchApi<any>("/api/auth/me/university", {
      method: "PUT",
      body: JSON.stringify({
        universityId: Number(universityId),
        collegeId: collegeId ? Number(collegeId) : undefined,
      }),
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        res.data ? new CustomEvent("sg-user-sync", { detail: res.data }) : new CustomEvent("sg-user-sync"),
      );
    }
  },

  async setMyAcademic(
    universityId?: number | string | null,
    collegeId?: number | string | null,
    department?: string | null,
  ): Promise<void> {
    const res = await fetchApi<any>("/api/auth/me/academic", {
      method: "PUT",
      body: JSON.stringify({
        universityId: universityId ? Number(universityId) : undefined,
        collegeId: collegeId ? Number(collegeId) : undefined,
        department: department || undefined,
      }),
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        res.data ? new CustomEvent("sg-user-sync", { detail: res.data }) : new CustomEvent("sg-user-sync"),
      );
    }
  },

  async createCollege(universityId: number | string, name: string): Promise<College> {
    const res = await fetchApi<College>(`/api/v1/universities/${universityId}/colleges`, {
      method: "POST",

      body: JSON.stringify({ name }),
    });

    return res.data!;
  },

  async getColleges(universityId: number | string): Promise<College[]> {
    const res = await fetchApi<College[]>(`/api/v1/universities/${universityId}/colleges`);

    return res.data || [];
  },

  async getAllCourses(collegeId?: number | string): Promise<Course[]> {
    const isNum = collegeId && !isNaN(Number(collegeId));

    const url = isNum ? `/api/v1/courses?collegeId=${collegeId}` : `/api/v1/courses`;

    try {
      const res = await fetchApi<any[]>(url);

      return (res.data || []).map((c) => mapCourseFromDto(c, "CS "));
    } catch {
      return [];
    }
  },

  async getEnrolledCourses(): Promise<Course[]> {
    try {
      const res = await fetchApi<any[]>("/api/v1/courses/enrolled");

      return (res.data || []).map((c) => mapCourseFromDto(c, "C-"));
    } catch {
      return [];
    }
  },

  async deleteCourse(courseId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}`, {
      method: "DELETE",
    });
  },

  async resetCourseSyllabus(courseId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/syllabus`, {
      method: "DELETE",
    });
  },

  async reportCourse(data: {
    courseId?: number | string | null;
    courseName: string;
    reason: string;
    details?: string;
    reportedBy?: string;
  }): Promise<any> {
    return courseReportService.reportCourse(data);
  },

  async enrollCourse(courseId: number | string): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/enroll`, {
      method: "POST",
    });

    const c = res.data!;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }

    return {
      id: c.id,

      name: c.name,

      code: c.code || `CS ${c.id}`,

      collegeId: c.collegeId,

      status: mapBackendCourseStatus(c.status),

      courseType: c.courseType || "THEORY",
    };
  },

  async unenrollCourse(courseId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/enroll`, {
      method: "DELETE",
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }
  },

  async leaveCourse(courseId: number | string, keepPlansAndProgress: boolean): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/leave`, {
      method: "POST",
      body: JSON.stringify({ keepPlansAndProgress }),
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }
  },

  async archiveCourse(courseId: number | string): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/archive`, {
      method: "POST",
    });
    const c = res.data!;
    return {
      id: c.id,
      name: c.name,
      code: c.code || `C-${c.id}`,
      collegeId: c.collegeId,
      status: mapBackendCourseStatus(c.status),
      courseType: c.courseType || "THEORY",
      ownerId: c.ownerId ?? null,
      archivedAt: c.archivedAt ?? null,
      deletedAt: c.deletedAt ?? null,
      memberCount: typeof c.memberCount === "number" ? c.memberCount : 0,
      readOnly: Boolean(c.readOnly),
    };
  },

  async unarchiveCourse(courseId: number | string): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/unarchive`, {
      method: "POST",
    });
    const c = res.data!;
    return {
      id: c.id,
      name: c.name,
      code: c.code || `C-${c.id}`,
      collegeId: c.collegeId,
      status: mapBackendCourseStatus(c.status),
      courseType: c.courseType || "THEORY",
      ownerId: c.ownerId ?? null,
      archivedAt: c.archivedAt ?? null,
      deletedAt: c.deletedAt ?? null,
      memberCount: typeof c.memberCount === "number" ? c.memberCount : 0,
      readOnly: Boolean(c.readOnly),
    };
  },

  async transferOwnership(courseId: number | string, newOwnerId: number): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/transfer-ownership`, {
      method: "POST",
      body: JSON.stringify({ newOwnerId }),
    });
    const c = res.data!;
    return {
      id: c.id,
      name: c.name,
      code: c.code || `C-${c.id}`,
      collegeId: c.collegeId,
      status: mapBackendCourseStatus(c.status),
      courseType: c.courseType || "THEORY",
      ownerId: c.ownerId ?? null,
      archivedAt: c.archivedAt ?? null,
      deletedAt: c.deletedAt ?? null,
      memberCount: typeof c.memberCount === "number" ? c.memberCount : 0,
      readOnly: Boolean(c.readOnly),
    };
  },

  async getCourseMembers(courseId: number | string): Promise<import("./types").CourseMemberDto[]> {
    const res = await fetchApi<import("./types").CourseMemberDto[]>(`/api/v1/courses/${courseId}/members`);
    return res.data || [];
  },

  async syncEnrolledCourses(courseIdentifiers: (number | string)[]): Promise<Course[]> {
    const res = await fetchApi<any[]>("/api/v1/courses/sync-enrolled", {
      method: "POST",

      body: JSON.stringify(courseIdentifiers.map(String)),
    });

    return (res.data || []).map((c: any) => ({
      id: c.id,

      name: c.name,

      code: c.code || `CS ${c.id}`,

      collegeId: c.collegeId,

      status: mapBackendCourseStatus(c.status),
    }));
  },

  async getCourses(collegeId: number | string): Promise<Course[]> {
    const isNum = collegeId && !isNaN(Number(collegeId));

    const url = isNum ? `/api/v1/colleges/${collegeId}/courses` : `/api/v1/courses`;

    try {
      const res = await fetchApi<any[]>(url);

      return (res.data || []).map((c) => ({
        id: c.id,

        name: c.name,

        code: c.code || `CS ${c.id}`,

        collegeId: c.collegeId,

        status: mapBackendCourseStatus(c.status),
      }));
    } catch {
      return [];
    }
  },

  async getCourse(courseId: number | string): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}`);

    const c = res.data!;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }

    return {
      id: c.id,

      name: c.name,

      code: c.code || `CS ${c.id}`,

      collegeId: c.collegeId,

      status: mapBackendCourseStatus(c.status),

      courseType: c.courseType || "THEORY",
    };
  },

  async getCourseTopics(courseId: number | string): Promise<Topic[]> {
    const res = await fetchApi<any[]>(`/api/v1/courses/${courseId}/topics`);

    return (res.data || []).map((t: any) => ({
      id: t.id || t.orderIndex,
      name: t.chapterTitle || t.name,
      complexity: t.complexity || "medium",
      isCore: t.isCore ?? true,
      customMinutes: t.customMinutes ?? null,
      reviewDataJson: t.reviewDataJson ?? null,
      slideCount: t.slideCount ?? t.slide_count ?? undefined,
      durationMinutes: t.customMinutes && t.customMinutes > 0
        ? t.customMinutes
        : Math.round((t.estimatedHours || 0.17) * 60),
      contentExcerpt: t.contentExcerpt || t.content_excerpt,
    }));
  },

  async addCourseTopic(
    courseId: number | string,
    chapterTitle: string,
    estimatedHours?: number,
  ): Promise<Topic> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/topics`, {
      method: "POST",

      body: JSON.stringify({ chapterTitle, estimatedHours }),
    });

    const t = res.data!;

    return {
      id: t.id || t.orderIndex,

      name: t.chapterTitle || chapterTitle,

      durationMinutes: Math.round((t.estimatedHours || 2) * 60),
    };
  },

  async deleteCourseTopic(courseId: number | string, topicId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/topics/${topicId}`, {
      method: "DELETE",
    });
  },

  async getCompletedTopics(courseId: number | string): Promise<number[]> {
    const res = await fetchApi<number[]>(`/api/v1/courses/${courseId}/topics/completed`);
    return res.data || [];
  },

  async completeReadingTopic(
    courseId: number | string,
    topicId: number | string,
    rating: "GOT_IT" | "REVIEW_AGAIN" | "HARD" = "GOT_IT",
  ): Promise<{
    topicId: number;
    completed: boolean;
    xpGranted: boolean;
    totalPoints: number;
    scheduledReviewDate?: string | null;
  }> {
    const res = await fetchApi<{
      topicId: number;
      completed: boolean;
      xpGranted: boolean;
      totalPoints: number;
      scheduledReviewDate?: string | null;
    }>(`/api/v1/courses/${courseId}/topics/${topicId}/complete`, {
      method: "POST",
      body: JSON.stringify({ rating }),
    });
    return res.data!;
  },

  async updateTopicDuration(
    courseId: number | string,
    topicId: number | string,
    minutes: number,
  ): Promise<Topic> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/topics/${topicId}`, {
      method: "PATCH",
      body: JSON.stringify({ minutes }),
    });
    const t = res.data!;
    return {
      id: t.id || t.orderIndex,
      name: t.chapterTitle || t.name,
      complexity: t.complexity || "medium",
      isCore: t.isCore ?? true,
      customMinutes: t.customMinutes ?? minutes,
      reviewDataJson: t.reviewDataJson ?? null,
      durationMinutes: t.customMinutes ?? minutes,
      contentExcerpt: t.contentExcerpt || t.content_excerpt,
    };
  },

  getSyllabusFileUrl(courseId: number | string, fileName: string): string {
    return `${getApiBaseUrl()}/api/v1/courses/${courseId}/files/${encodeURIComponent(fileName || "syllabus.pdf")}`;
  },

  async deleteSyllabusFile(courseId: number | string, fileName: string): Promise<void> {
    await fetchApi<void>(
      `/api/v1/courses/${courseId}/files/${encodeURIComponent(fileName || "syllabus.pdf")}`,
      { method: "DELETE" },
    );
  },

  async findSimilarCourses(name: string): Promise<Course[]> {
    const res = await fetchApi<any[]>(
      `/api/v1/courses/similar?name=${encodeURIComponent(name.trim())}`,
    );
    return (res.data || []).map((c: any) => ({
      ...c,
      status: mapBackendCourseStatus(c.status),
    }));
  },

  async getCurrentDraft(): Promise<DraftCourse | null> {
    const res = await fetchApi<DraftCourse | null>("/api/v1/courses/drafts/current");
    return res.data ?? null;
  },

  async createOrUpdateDraft(payload: {
    name: string;
    code?: string;
    courseType?: CourseType;
  }): Promise<DraftCourse> {
    const res = await fetchApi<DraftCourse>("/api/v1/courses/drafts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!res.data) throw new Error("Failed to save draft course");
    return res.data;
  },

  async uploadDraftFile(courseId: number | string, file: File): Promise<DraftParseJob> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetchApi<DraftParseJob>(`/api/v1/courses/drafts/${courseId}/files`, {
      method: "POST",
      body: formData,
    });
    if (!res.data) throw new Error("Failed to queue draft file");
    return res.data;
  },

  async getDraftJobStatus(courseId: number | string, jobId: number | string): Promise<DraftParseJob> {
    const res = await fetchApi<DraftParseJob>(
      `/api/v1/courses/drafts/${courseId}/files/${jobId}/status`,
    );
    if (!res.data) throw new Error("Failed to fetch parse job status");
    return res.data;
  },

  async retryDraftJob(courseId: number | string, jobId: number | string): Promise<DraftParseJob> {
    const res = await fetchApi<DraftParseJob>(
      `/api/v1/courses/drafts/${courseId}/files/${jobId}/retry`,
      { method: "POST" },
    );
    if (!res.data) throw new Error("Failed to retry parse job");
    return res.data;
  },

  async deleteDraftFile(courseId: number | string, jobId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/drafts/${courseId}/files/${jobId}`, {
      method: "DELETE",
    });
  },

  async renameDraftTopic(
    courseId: number | string,
    topicId: number | string,
    title: string,
  ): Promise<any> {
    const res = await fetchApi<any>(`/api/v1/courses/drafts/${courseId}/topics/${topicId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
    return res.data;
  },

  async deleteDraftTopic(courseId: number | string, topicId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/drafts/${courseId}/topics/${topicId}`, {
      method: "DELETE",
    });
  },

  async confirmDraft(
    courseId: number | string,
    payload?: { name?: string; code?: string; courseType?: CourseType },
  ): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/drafts/${courseId}/confirm`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    });
    if (!res.data) throw new Error("Failed to confirm draft course");
    return {
      ...res.data,
      status: mapBackendCourseStatus(res.data.status),
    };
  },

  async cancelDraft(courseId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/drafts/${courseId}`, {
      method: "DELETE",
    });
  },

  async createCourse(
    collegeId: number | string,
    name: string,
    courseType: "THEORY" | "PROBLEM_SOLVING" | "MIXED" = "THEORY",
  ): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/colleges/${collegeId}/courses`, {
      method: "POST",

      body: JSON.stringify({ name, courseType }),
    });

    const c = res.data!;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }

    return {
      id: c.id,

      name: c.name,

      code: c.code && String(c.code).trim().toUpperCase() !== "CUSTOM" ? c.code : "",

      collegeId: c.collegeId,

      status: mapBackendCourseStatus(c.status),

      courseType: c.courseType || courseType,
    };
  },

  async updateCourseType(
    courseId: number | string,
    courseType: "THEORY" | "PROBLEM_SOLVING" | "MIXED",
  ): Promise<Course> {
    const res = await fetchApi<any>(`/api/v1/courses/${courseId}/type`, {
      method: "PATCH",
      body: JSON.stringify({ courseType }),
    });
    const c = res.data!;
    return {
      id: c.id,
      name: c.name,
      code: c.code && String(c.code).trim().toUpperCase() !== "CUSTOM" ? c.code : "",
      collegeId: c.collegeId,
      status: mapBackendCourseStatus(c.status),
      courseType: c.courseType || courseType,
    };
  },

  async logPracticeAttempt(
    courseId: number | string,
    taskId: number | string,
    params: {
      correctCount: number;
      wrongCount: number;
      skippedCount: number;
      clientToday?: string;
    },
  ): Promise<import("./types").PracticeLogResult> {
    const res = await fetchApi<import("./types").PracticeLogResult>(
      `/api/v1/courses/${courseId}/plan/tasks/${taskId}/practice-log`,
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    );
    return res.data!;
  },

  async getPracticeFiles(courseId: number | string): Promise<import("./types").PracticeFileItem[]> {
    const res = await fetchApi<import("./types").PracticeFileItem[]>(
      `/api/v1/courses/${courseId}/practice-files`,
    );
    return res.data || [];
  },

  async uploadPracticeFile(
    courseId: number | string,
    params: {
      file: File;
      title?: string;
      fileType: "PROBLEM_SHEET" | "PAST_EXAM";
      linkedTopicIds?: number[];
      questionCount?: number;
    },
  ): Promise<import("./types").PracticeFileItem> {
    const formData = new FormData();
    formData.append("file", params.file);
    if (params.title) formData.append("title", params.title);
    formData.append("fileType", params.fileType);
    if (params.linkedTopicIds && params.linkedTopicIds.length > 0) {
      params.linkedTopicIds.forEach((id) => formData.append("linkedTopicIds", String(id)));
    }
    if (params.questionCount !== undefined) {
      formData.append("questionCount", String(params.questionCount));
    }
    const res = await fetchApi<import("./types").PracticeFileItem>(
      `/api/v1/courses/${courseId}/practice-files`,
      {
        method: "POST",
        body: formData,
      },
    );
    return res.data!;
  },

  async updatePracticeFile(
    courseId: number | string,
    fileId: number | string,
    params: { title?: string; fileType?: string; linkedTopicIds?: number[] },
  ): Promise<import("./types").PracticeFileItem> {
    const res = await fetchApi<import("./types").PracticeFileItem>(
      `/api/v1/courses/${courseId}/practice-files/${fileId}`,
      {
        method: "PATCH",
        body: JSON.stringify(params),
      },
    );
    return res.data!;
  },

  getPracticeFileDownloadUrl(courseId: number | string, fileId: number | string): string {
    return `${getApiBaseUrl()}/api/v1/courses/${courseId}/practice-files/${fileId}/download`;
  },

  async deletePracticeFile(courseId: number | string, fileId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/practice-files/${fileId}`, {
      method: "DELETE",
    });
  },

  async getCheatSheets(
    courseId: number | string,
  ): Promise<import("./types").CheatSheetListResponse> {
    const res = await fetchApi<import("./types").CheatSheetListResponse>(
      `/api/v1/courses/${courseId}/cheat-sheets`,
    );
    return res.data!;
  },

  async generateCheatSheets(
    courseId: number | string,
    params: {
      chapterId?: string | undefined;
      chapterNumber?: number | undefined;
      chapterTitle: string;
      topicIds: number[];
      tableTypes?: import("./types").CheatSheetType[] | undefined;
      language?: string | undefined;
      forceRegenerate?: boolean | undefined;
    },
  ): Promise<import("./types").CheatSheetListResponse> {
    const res = await fetchApi<import("./types").CheatSheetListResponse>(
      `/api/v1/courses/${courseId}/cheat-sheets/generate`,
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    );
    return res.data!;
  },

  async updateCheatSheet(
    courseId: number | string,
    sheetId: number | string,
    params: {
      title?: string | undefined;
      pinned?: boolean | undefined;
      columns?: string[] | undefined;
      rows?: import("./types").CheatSheetRowDto[] | undefined;
      selfTestResults?: Record<string, string> | undefined;
    },
  ): Promise<import("./types").CheatSheetItem> {
    const res = await fetchApi<import("./types").CheatSheetItem>(
      `/api/v1/courses/${courseId}/cheat-sheets/${sheetId}`,
      {
        method: "PATCH",
        body: JSON.stringify(params),
      },
    );
    return res.data!;
  },

  async regenerateCheatSheet(
    courseId: number | string,
    sheetId: number | string,
  ): Promise<import("./types").CheatSheetItem> {
    const res = await fetchApi<import("./types").CheatSheetItem>(
      `/api/v1/courses/${courseId}/cheat-sheets/${sheetId}/regenerate`,
      {
        method: "POST",
      },
    );
    return res.data!;
  },

  async deleteCheatSheet(
    courseId: number | string,
    sheetId: number | string,
  ): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/cheat-sheets/${sheetId}`, {
      method: "DELETE",
    });
  },

  async joinCourse(
    courseId: number | string,
    params: {
      examDate: string;
      dailyHours: number;
      mode: "normal" | "survival";
      selectedTopicIds?: (number | string)[] | undefined;
      restWeekdays?: number[] | undefined;
      weekdayHours?: Record<number, number> | null | undefined;
      clearWeekdayHours?: boolean | undefined;
      examType?: string | undefined;
      clientToday?: string | undefined;
      autoDailyTime?: boolean | undefined;
      joinOnly?: boolean | undefined;
    },
  ): Promise<PlanResponseData> {
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/join`, {
      method: "POST",
      body: JSON.stringify({
        examDate: params.examDate,
        dailyHours: params.dailyHours,
        mode: params.mode,
        selected_topic_ids: params.selectedTopicIds,
        rest_weekdays: params.restWeekdays,
        weekday_hours: params.clearWeekdayHours ? {} : (params.weekdayHours ?? undefined),
        clear_weekday_hours: params.clearWeekdayHours,
        exam_type: params.examType,
        client_today: params.clientToday,
        auto_daily_time: params.autoDailyTime,
        join_only: params.joinOnly,
      }),
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }
    return res.data!;
  },

  async getCoursePreview(courseId: number | string): Promise<CoursePreview> {
    const res = await fetchApi<CoursePreview>(`/api/v1/courses/${courseId}/preview`);
    return res.data!;
  },

  async generateOrUpdatePlan(
    courseId: number | string,
    params: {
      examDate: string;
      dailyHours: number;
      mode: "normal" | "survival";
      selectedTopicIds?: (number | string)[] | undefined;
      restWeekdays?: number[] | undefined;
      weekdayHours?: Record<number, number> | null | undefined;
      clearWeekdayHours?: boolean | undefined;
      prioritizeHardTopics?: boolean | undefined;
      clientToday?: string | undefined;
      examType?: string | undefined;
      autoDailyTime?: boolean | undefined;
    },
  ): Promise<PlanResponseData> {
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/plan`, {
      method: "POST",
      body: JSON.stringify({
        examDate: params.examDate,
        dailyHours: params.dailyHours,
        mode: params.mode,
        selected_topic_ids: params.selectedTopicIds,
        rest_weekdays: params.restWeekdays,
        weekday_hours: params.clearWeekdayHours ? {} : (params.weekdayHours ?? undefined),
        clear_weekday_hours: params.clearWeekdayHours,
        prioritize_hard_topics: params.prioritizeHardTopics,
        client_today: params.clientToday,
        exam_type: params.examType,
        auto_daily_time: params.autoDailyTime,
      }),
    });
    return res.data!;
  },

  async estimateAutoDailyTime(
    courseId: number | string,
    params: {
      examDate: string;
      clientToday?: string | undefined;
      selectedTopicIds?: (number | string)[] | undefined;
      restWeekdays?: number[] | undefined;
      mode: "normal" | "survival";
    },
  ): Promise<import("./types").AutoDailyTimeEstimate> {
    const res = await fetchApi<import("./types").AutoDailyTimeEstimate>(
      `/api/v1/courses/${courseId}/plan/auto-daily-time`,
      {
        method: "POST",
        body: JSON.stringify({
          examDate: params.examDate,
          client_today: params.clientToday,
          selected_topic_ids: params.selectedTopicIds,
          rest_weekdays: params.restWeekdays,
          mode: params.mode,
        }),
      },
    );
    return res.data!;
  },

  async getCoursePlans(courseId: number | string): Promise<PlanResponseData[]> {
    const res = await fetchApi<PlanResponseData[]>(`/api/v1/courses/${courseId}/plans`);
    return res.data || [];
  },

  async getCoursePlan(courseId: number | string, examType?: string): Promise<PlanResponseData> {
    const qs = examType ? `?examType=${encodeURIComponent(examType)}` : "";
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/plan${qs}`);
    return res.data ?? createEmptyPlanResponse(examType);
  },

  async togglePlanTaskCompletion(
    courseId: number | string,
    taskId: number | string,
    isCompleted: boolean,
  ): Promise<{ task: PlanTask; xpGranted: boolean }> {
    const res = await fetchApi<PlanTask>(`/api/v1/courses/${courseId}/plan/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ isCompleted, is_completed: isCompleted }),
    });
    return {
      task: res.data!,
      xpGranted: res.message === "XP_GRANTED",
    };
  },

  async migratePlanCompletions(
    courseId: number | string,
    completedKeys: string[],
  ): Promise<PlanResponseData> {
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/plan/tasks/migrate`, {
      method: "POST",
      body: JSON.stringify({ completedKeys, completed_keys: completedKeys }),
    });
    return res.data!;
  },

  async rescheduleCoursePlan(
    courseId: number | string,
    options?: { examDate?: string; clientToday?: string; examType?: string },
  ): Promise<PlanResponseData> {
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/plan/reschedule`, {
      method: "POST",
      body: options ? JSON.stringify(options) : undefined,
    });
    return res.data!;
  },

  async archiveCoursePlan(courseId: number | string, examType?: string): Promise<PlanResponseData> {
    const qs = examType ? `?examType=${encodeURIComponent(examType)}` : "";
    const res = await fetchApi<PlanResponseData>(`/api/v1/courses/${courseId}/plan/archive${qs}`, {
      method: "POST",
      body: examType ? JSON.stringify({ examType }) : undefined,
    });
    return res.data!;
  },
};

export const syllabusService = {
  async parseSyllabus(
    file: File,
    courseName?: string,
    courseId?: number | string,
    languageHint = "auto",
  ): Promise<any> {
    const formData = new FormData();

    formData.append("file", file);

    if (courseName) formData.append("course_name", courseName);

    if (courseId && !String(courseId).startsWith("c-") && !String(courseId).startsWith("course-")) {
      formData.append("course_id", String(courseId));
    }

    formData.append("language_hint", languageHint);

    const res = await fetchApi<any>("/api/v1/syllabus/parse", {
      method: "POST",

      body: formData,
    });

    return res.data;
  },
};

export const studyService = {
  async generateStudyKit(courseId: number | string, topicIds: number[]): Promise<any> {
    const res = await fetchApi<any>("/api/v1/study-kits/generate", {
      method: "POST",

      body: JSON.stringify({ courseId, topicIds }),
    });

    return res.data;
  },

  async getStudyKits(courseId?: number | string): Promise<any[]> {
    const query =
      courseId !== undefined && courseId !== null && !isNaN(Number(courseId))
        ? `?courseId=${Number(courseId)}`
        : "";
    const res = await fetchApi<any[]>(`/api/v1/study-kits${query}`);
    return res.data || [];
  },

  async getStudyKit(kitId: string): Promise<any> {
    const res = await fetchApi<any>(`/api/v1/study-kits/${encodeURIComponent(kitId)}`);
    return res.data;
  },

  async getDueCards(kitId: string | number, limit?: number): Promise<any[]> {
    const query = limit ? `?limit=${limit}` : "";

    const res = await fetchApi<any[]>(`/api/v1/study-kits/${kitId}/due${query}`);

    return res.data || [];
  },

  async reviewCards(kitId: string | number, items: ReviewItem[]): Promise<ReviewResponse> {
    const submissionId = crypto.randomUUID();

    const res = await fetchApi<ReviewResponse>(`/api/v1/study-kits/${kitId}/review`, {
      method: "POST",

      body: JSON.stringify({ submissionId, items }),
    });

    return res.data!;
  },

  async submitQuiz(
    kitId: string | number,
    answers: {
      questionId: string;
      selectedOptionIndex?: number | null;
      answerText?: string | null;
      selfAssessedCorrect?: boolean | null;
    }[],
  ): Promise<QuizSubmissionResponse> {
    const submissionId = crypto.randomUUID();

    const res = await fetchApi<QuizSubmissionResponse>(
      `/api/v1/study-kits/${kitId}/quiz-submissions`,

      {
        method: "POST",

        body: JSON.stringify({ submissionId, answers }),
      },
    );

    return res.data!;
  },

  async getQuizQuestions(kitId: string | number): Promise<ClientQuizQuestion[]> {
    const res = await fetchApi<ClientQuizQuestion[]>(`/api/v1/study-kits/${kitId}/quiz`);
    return res.data || [];
  },

  async checkQuizAnswer(
    kitId: string | number,
    answer: {
      questionId: string;
      selectedOptionIndex?: number | null;
      answerText?: string | null;
      selfAssessedCorrect?: boolean | null;
    },
  ): Promise<QuizSubmissionResponse["results"][number]> {
    const res = await fetchApi<QuizSubmissionResponse["results"][number]>(
      `/api/v1/study-kits/${kitId}/quiz-check`,
      {
        method: "POST",
        body: JSON.stringify(answer),
      },
    );
    return res.data!;
  },

  async getProgress(kitId: string | number): Promise<any> {
    const res = await fetchApi<any>(`/api/v1/study-kits/${kitId}/progress`);

    return res.data;
  },
};

export const gamificationService = {
  async getProfile(): Promise<GamificationProfile> {
    const res = await fetchApi<GamificationProfile>("/api/v1/gamification/profile");
    return res.data!;
  },

  async syncProgress(data: { points?: number }): Promise<GamificationProfile> {
    const res = await fetchApi<GamificationProfile>("/api/v1/gamification/sync", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return res.data!;
  },

  async recordActivity(actionType: string, eventId?: string): Promise<GamificationProfile> {
    const res = await fetchApi<GamificationProfile>("/api/v1/gamification/activity", {
      method: "POST",
      body: JSON.stringify({ actionType, ...(eventId ? { eventId } : {}) }),
    });
    return res.data!;
  },

  async getLeaderboard(): Promise<LeaderboardEntry[]> {
    const res = await fetchApi<LeaderboardEntry[]>("/api/v1/gamification/leaderboard");
    return res.data || [];
  },
};

export const userService = {
  async getPublicProfile(userId: number | string): Promise<import("./types").PublicUserProfile> {
    const res = await fetchApi<import("./types").PublicUserProfile>(`/api/users/${userId}/public`);
    if (!res.data) {
      throw new Error("Public profile not found");
    }
    return res.data;
  },
};

export interface RemoteExam {
  id: number;
  course: string;
  type: string;
  date: string;
  professor?: string;
  uploaderName?: string;
  uploader_name?: string;
  studentId?: number;
  student_id?: number;
  courseId?: number;
  course_id?: number;
}

export interface ChallengeExamItem {
  id: number;
  examType: string;
  examDate: string;
  professor?: string | null;
}

export interface ChallengeRecentJoiner {
  id: number;
  displayName: string;
  avatarUrl?: string | null;
}

export interface ChallengeActivity {
  joinedCount: number;
  recentJoiners: ChallengeRecentJoiner[];
  activeLast24hCount: number;
  averageProgressPercent?: number | null;
}

export interface CoursePreview {
  id: number;
  name: string;
  collegeId?: number | null;
  collegeName?: string | null;
  status: string;
  chapterCount: number;
  topicCount: number;
  estimatedReviewHours: number;
  joinedCount: number;
  uploaderId?: number | null;
  uploaderName?: string | null;
  topicTitles: string[];
  sampleTopic?: {
    id: number;
    title: string;
    keyPoints: string[];
  } | null;
  exams: ChallengeExamItem[];
  isMember: boolean;
}

export interface CommunityChallenge {
  id?: number | null;
  courseId?: number | null;
  courseName: string;
  examType: string;
  examDate: string;
  professor?: string;
  uploaderId?: number | null;
  uploaderName?: string;
  universityName?: string;
  collegeId?: number | null;
  collegeName?: string;
  hasSyllabus?: boolean;
  chaptersCount?: number;
  topicsCount?: number;
  estimatedReviewHours?: number;
  peerCount?: number;
  isJoined?: boolean;
  exams?: ChallengeExamItem[];
  activity?: ChallengeActivity | null;
}

export function mapCommunityChallenge(item: any): CommunityChallenge {
  return {
    id: item.id,
    courseId: item.course_id || item.courseId,
    courseName: item.course_name || item.courseName || item.course,
    examType: item.exam_type || item.examType || item.type || "Midterm Exam",
    examDate: item.exam_date || item.examDate || item.date,
    professor: item.professor || undefined,
    uploaderId: item.uploader_id ?? item.uploaderId ?? null,
    uploaderName: item.uploader_name || item.uploaderName || "Classmate",
    universityName: item.university_name || item.universityName,
    collegeId: item.college_id ?? item.collegeId ?? null,
    collegeName: item.college_name || item.collegeName,
    hasSyllabus: item.has_syllabus ?? item.hasSyllabus ?? false,
    chaptersCount: item.chapters_count ?? item.chaptersCount ?? 0,
    topicsCount: item.topics_count ?? item.topicsCount ?? item.chapters_count ?? item.chaptersCount ?? 0,
    estimatedReviewHours: item.estimated_review_hours ?? item.estimatedReviewHours ?? 0,
    peerCount: item.peer_count ?? item.peerCount ?? 1,
    isJoined: item.is_joined ?? item.isJoined ?? false,
    exams: Array.isArray(item.exams)
      ? item.exams.map((ex: any) => ({
          id: ex.id,
          examType: ex.exam_type || ex.examType || "Exam",
          examDate: ex.exam_date || ex.examDate,
          professor: ex.professor ?? null,
        }))
      : [],
    activity: item.activity
      ? {
          joinedCount: item.activity.joined_count ?? item.activity.joinedCount ?? 1,
          recentJoiners: Array.isArray(item.activity.recent_joiners ?? item.activity.recentJoiners)
            ? (item.activity.recent_joiners ?? item.activity.recentJoiners).map((rj: any) => ({
                id: rj.id,
                displayName: rj.display_name || rj.displayName || "Classmate",
                avatarUrl: rj.avatar_url ?? rj.avatarUrl ?? null,
              }))
            : [],
          activeLast24hCount: item.activity.active_last_24h_count ?? item.activity.activeLast24hCount ?? 0,
          averageProgressPercent:
            item.activity.average_progress_percent ?? item.activity.averageProgressPercent ?? null,
        }
      : null,
  };
}

export const examService = {
  async getCommunityChallenges(
    options?: { scope?: "discover" | "all"; page?: number; size?: number } | number | string,
    pageArg = 0,
    sizeArg = 20,
  ): Promise<CommunityChallenge[]> {
    try {
      const opts =
        options && typeof options === "object"
          ? options
          : { scope: "discover" as const, page: pageArg, size: sizeArg };
      const scope = opts.scope === "all" ? "all" : "discover";
      const page = opts.page ?? 0;
      const size = opts.size ?? 20;

      const params = new URLSearchParams();
      params.set("scope", scope);
      if (page > 0) params.set("page", String(page));
      if (size !== 20) params.set("size", String(size));
      const url = `/api/v1/exams/challenges?${params.toString()}`;
      const res = await fetchApi<any[]>(url);
      if (!res.data) return [];
      return res.data.map(mapCommunityChallenge);
    } catch (err: any) {
      console.error("Failed to fetch community challenges", {
        status: err?.status,
        body: err?.data ?? err?.message,
      });
      throw err;
    }
  },

  async getExams(): Promise<RemoteExam[]> {
    const res = await fetchApi<RemoteExam[]>("/api/v1/exams");
    return res.data || [];
  },

  async createExam(data: {
    course: string;
    type: string;
    date: string;
    professor?: string;
    uploaderName?: string;
    studentEmail?: string;
    courseId?: number | string;
  }): Promise<RemoteExam> {
    const payload = {
      course: data.course,
      type: data.type,
      date: data.date,
      professor: data.professor,
      uploader_name: data.uploaderName,
      student_email: data.studentEmail,
      course_id:
        data.courseId != null && !isNaN(Number(data.courseId)) ? Number(data.courseId) : undefined,
    };
    const res = await fetchApi<RemoteExam>("/api/v1/exams", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async deleteExam(id: number | string): Promise<void> {
    await fetchApi<void>("/api/v1/exams/" + id, {
      method: "DELETE",
    });
  },
};

export const courseReportService = {
  async reportCourse(data: {
    courseId?: number | string | null;
    courseName: string;
    reason: string;
    details?: string;
    reportedBy?: string;
  }): Promise<any> {
    const cid =
      data.courseId &&
      !String(data.courseId).startsWith("c-") &&
      !String(data.courseId).startsWith("course-")
        ? Number(data.courseId)
        : null;
    const res = await fetchApi<any>("/api/v1/courses/report", {
      method: "POST",
      body: JSON.stringify({
        course_id: cid,
        course_name: data.courseName,
        reason: data.reason,
        details: data.details || "",
        reported_by: data.reportedBy || "",
      }),
    });
    return res.data;
  },

  async getReports(): Promise<any[]> {
    const res = await fetchApi<any[]>("/api/v1/courses/reports");
    return res.data || [];
  },
};

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      searchParams.set(key, String(val));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : "";
}

export const adminService = {
  async getOverview(): Promise<AdminOverviewDto> {
    const res = await fetchApi<AdminOverviewDto>("/api/admin/overview");
    return res.data!;
  },

  async getReportCounts(): Promise<AdminReportCountsDto> {
    const res = await fetchApi<AdminReportCountsDto>("/api/admin/reports/counts");
    return res.data!;
  },

  async getReports(
    params: {
      status?: string;
      reason?: string;
      courseId?: number;
      search?: string;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminReportDto>> {
    const res = await fetchApi<AdminPageResponse<AdminReportDto>>(
      `/api/admin/reports${buildQuery(params)}`,
    );
    return res.data!;
  },

  async getReport(id: number): Promise<AdminReportDto> {
    const res = await fetchApi<AdminReportDto>(`/api/admin/reports/${id}`);
    return res.data!;
  },

  async updateReport(
    id: number,
    payload: { status?: string; adminNote?: string },
  ): Promise<AdminReportDto> {
    const res = await fetchApi<AdminReportDto>(`/api/admin/reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async getChatReports(
    params: {
      status?: string;
      reason?: string;
      courseId?: number;
      search?: string;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminChatReportDto>> {
    const res = await fetchApi<AdminPageResponse<AdminChatReportDto>>(
      `/api/admin/chat-reports${buildQuery(params)}`,
    );
    return res.data!;
  },

  async getChatReport(id: number): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/chat-reports/${id}`);
    return res.data!;
  },

  async updateChatReport(
    id: number,
    payload: { status?: string; adminNote?: string },
  ): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/chat-reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async deleteReportedChatMessage(id: number): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/chat-reports/${id}/delete-message`, {
      method: "POST",
    });
    return res.data!;
  },

  async muteReportedChatAuthor(
    id: number,
    payload: { durationMinutes?: number; reason?: string } = {},
  ): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/chat-reports/${id}/mute-author`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async getGenieReports(
    params: {
      status?: string;
      reason?: string;
      courseId?: number;
      search?: string;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminChatReportDto>> {
    const res = await fetchApi<AdminPageResponse<AdminChatReportDto>>(
      `/api/admin/genie-reports${buildQuery(params)}`,
    );
    return res.data!;
  },

  async getGenieReport(id: number): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/genie-reports/${id}`);
    return res.data!;
  },

  async updateGenieReport(
    id: number,
    payload: { status?: string; adminNote?: string },
  ): Promise<AdminChatReportDto> {
    const res = await fetchApi<AdminChatReportDto>(`/api/admin/genie-reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async getCourses(
    params: {
      universityId?: number;
      collegeId?: number;
      status?: string;
      minEnrollments?: number;
      minTopics?: number;
      search?: string;
      includeDeleted?: boolean;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminCourseDto>> {
    const res = await fetchApi<AdminPageResponse<AdminCourseDto>>(
      `/api/admin/courses${buildQuery(params)}`,
    );
    return res.data!;
  },

  async getCourse(id: number | string): Promise<AdminCourseDto> {
    const res = await fetchApi<AdminCourseDto>(`/api/admin/courses/${id}`);
    return res.data!;
  },

  async getCourseById(id: number | string): Promise<AdminCourseDto> {
    return this.getCourse(id);
  },

  async updateCourse(
    id: number | string,
    payload: {
      code?: string;
      name?: string;
      collegeId?: number;
      status?: string;
      verified?: boolean;
      locked?: boolean;
    },
  ): Promise<AdminCourseDto> {
    const res = await fetchApi<AdminCourseDto>(`/api/admin/courses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async deleteCourse(id: number | string): Promise<void> {
    await fetchApi<void>(`/api/admin/courses/${id}`, {
      method: "DELETE",
    });
  },

  async mergeCourse(
    sourceCourseId: number | string,
    targetCourseId: number | string,
  ): Promise<AdminCourseDto> {
    const res = await fetchApi<AdminCourseDto>(`/api/admin/courses/${sourceCourseId}/merge`, {
      method: "POST",
      body: JSON.stringify({ targetCourseId: Number(targetCourseId) }),
    });
    return res.data!;
  },

  async mergeCourses(
    sourceCourseId: number | string,
    targetCourseId: number | string,
  ): Promise<AdminCourseDto> {
    return this.mergeCourse(sourceCourseId, targetCourseId);
  },

  async reanalyzeCourse(id: number | string): Promise<AdminCourseDto> {
    const res = await fetchApi<AdminCourseDto>(`/api/admin/courses/${id}/reanalyze`, {
      method: "POST",
    });
    return res.data!;
  },

  async updateTopic(
    courseId: number | string,
    topicId: number | string,
    payload: {
      chapterTitle?: string;
      title?: string;
      estimatedHours?: number;
      orderIndex?: number;
      weekNumber?: number;
    },
  ): Promise<AdminTopicDto> {
    const body = {
      chapterTitle: payload.chapterTitle ?? payload.title,
      estimatedHours: payload.estimatedHours,
      orderIndex: payload.orderIndex ?? payload.weekNumber,
    };
    const res = await fetchApi<AdminTopicDto>(`/api/admin/courses/${courseId}/topics/${topicId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    return res.data!;
  },

  async updateCourseTopic(
    courseId: number | string,
    topicId: number | string,
    payload: {
      chapterTitle?: string;
      title?: string;
      estimatedHours?: number;
      orderIndex?: number;
      weekNumber?: number;
    },
  ): Promise<AdminTopicDto> {
    return this.updateTopic(courseId, topicId, payload);
  },

  async deleteTopic(courseId: number | string, topicId: number | string): Promise<void> {
    await fetchApi<void>(`/api/admin/courses/${courseId}/topics/${topicId}`, {
      method: "DELETE",
    });
  },

  async deleteCourseTopic(courseId: number | string, topicId: number | string): Promise<void> {
    return this.deleteTopic(courseId, topicId);
  },

  async listUniversities(): Promise<AdminUniversityDto[]> {
    const res = await fetchApi<AdminUniversityDto[]>("/api/admin/universities");
    return res.data || [];
  },

  async createUniversity(
    input: string | { name: string; city?: string; website?: string },
  ): Promise<AdminUniversityDto> {
    const name = typeof input === "string" ? input : input.name;
    const city = typeof input === "object" ? input.city : undefined;
    const res = await fetchApi<AdminUniversityDto>("/api/admin/universities", {
      method: "POST",
      body: JSON.stringify({ name, city }),
    });
    return res.data!;
  },

  async updateUniversity(
    id: number | string,
    input: string | { name: string; city?: string },
  ): Promise<AdminUniversityDto> {
    const payload = typeof input === "string" ? { name: input } : input;
    const res = await fetchApi<AdminUniversityDto>(`/api/admin/universities/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async deleteUniversity(id: number | string): Promise<void> {
    await fetchApi<void>(`/api/admin/universities/${id}`, {
      method: "DELETE",
    });
  },

  async listColleges(universityId?: number | string): Promise<AdminCollegeDto[]> {
    const res = await fetchApi<AdminCollegeDto[]>(
      `/api/admin/colleges${buildQuery({ universityId })}`,
    );
    return res.data || [];
  },

  async createCollege(
    universityIdOrPayload: number | string | { universityId: number | string; name: string },
    maybeName?: string,
  ): Promise<AdminCollegeDto> {
    const payload =
      typeof universityIdOrPayload === "object"
        ? {
            universityId: Number(universityIdOrPayload.universityId),
            name: universityIdOrPayload.name,
          }
        : { universityId: Number(universityIdOrPayload), name: maybeName || "" };
    const res = await fetchApi<AdminCollegeDto>("/api/admin/colleges", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async updateCollege(id: number, universityId: number, name: string): Promise<AdminCollegeDto> {
    const res = await fetchApi<AdminCollegeDto>(`/api/admin/colleges/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ universityId, name }),
    });
    return res.data!;
  },

  async deleteCollege(id: number | string): Promise<void> {
    await fetchApi<void>(`/api/admin/colleges/${id}`, {
      method: "DELETE",
    });
  },

  async getUsers(
    params: {
      search?: string;
      role?: string;
      status?: string;
      universityId?: number;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminUserDto>> {
    const res = await fetchApi<AdminPageResponse<AdminUserDto>>(
      `/api/admin/users${buildQuery(params)}`,
    );
    return res.data!;
  },

  async getUser(id: number): Promise<AdminUserDto> {
    const res = await fetchApi<AdminUserDto>(`/api/admin/users/${id}`);
    return res.data!;
  },

  async updateUserRole(id: number | string, role: UserRole): Promise<AdminUserDto> {
    const res = await fetchApi<AdminUserDto>(`/api/admin/users/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
    return res.data!;
  },

  async updateUserStatus(id: number | string, status: AccountStatus): Promise<AdminUserDto> {
    const res = await fetchApi<AdminUserDto>(`/api/admin/users/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    return res.data!;
  },

  async resetUserPassword(id: number | string): Promise<{ message: string }> {
    const res = await fetchApi<void>(`/api/admin/users/${id}/reset-password`, {
      method: "POST",
    });
    return { message: res.message || "Password reset email triggered" };
  },

  async triggerPasswordReset(id: number | string): Promise<{ message: string }> {
    return this.resetUserPassword(id);
  },

  async getAuditLogs(
    params: {
      adminId?: number;
      action?: string;
      targetType?: string;
      search?: string;
      page?: number;
      size?: number;
    } = {},
  ): Promise<AdminPageResponse<AdminAuditLogDto>> {
    const res = await fetchApi<AdminPageResponse<AdminAuditLogDto>>(
      `/api/admin/audit-log${buildQuery(params)}`,
    );
    return res.data!;
  },
};

export const chatService = {
  async getMessages(
    courseId: number | string,
    params: { page?: number; size?: number; type?: ChatMessageType; topicId?: number | string } = {},
  ): Promise<ChatPageDto> {
    const res = await fetchApi<ChatPageDto>(`/api/v1/courses/${courseId}/chat/messages${buildQuery(params)}`);
    return res.data!;
  },

  async getMissedMessages(courseId: number | string, afterId: number): Promise<ChatMessageDto[]> {
    const res = await fetchApi<ChatMessageDto[]>(
      `/api/v1/courses/${courseId}/chat/messages/missed?afterId=${afterId}`,
    );
    return res.data ?? [];
  },

  async getThread(courseId: number | string, parentId: number): Promise<ChatThreadDto> {
    const res = await fetchApi<ChatThreadDto>(`/api/v1/courses/${courseId}/chat/messages/${parentId}/thread`);
    return res.data!;
  },

  async sendMessage(
    courseId: number | string,
    payload: { content: string; type?: ChatMessageType; parentId?: number | null; topicId?: number | null },
  ): Promise<ChatMessageDto> {
    const res = await fetchApi<ChatMessageDto>(`/api/v1/courses/${courseId}/chat/messages`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async deleteMessage(courseId: number | string, messageId: number): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/chat/messages/${messageId}`, {
      method: "DELETE",
    });
  },

  async toggleBestAnswer(courseId: number | string, messageId: number): Promise<ChatMessageDto> {
    const res = await fetchApi<ChatMessageDto>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/answer`, {
      method: "PATCH",
    });
    return res.data!;
  },

  async togglePin(courseId: number | string, messageId: number): Promise<ChatMessageDto> {
    const res = await fetchApi<ChatMessageDto>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/pin`, {
      method: "PATCH",
    });
    return res.data!;
  },

  async reportMessage(
    courseId: number | string,
    messageId: number,
    payload: { reason: string; details?: string },
  ): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/report`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getPinned(courseId: number | string): Promise<ChatMessageDto[]> {
    const res = await fetchApi<ChatMessageDto[]>(`/api/v1/courses/${courseId}/chat/pinned`);
    return res.data ?? [];
  },

  async getTopHelpers(courseId: number | string): Promise<TopHelperDto[]> {
    const res = await fetchApi<TopHelperDto[]>(`/api/v1/courses/${courseId}/chat/top-helpers`);
    return res.data ?? [];
  },

  async getUnread(courseId: number | string): Promise<ChatUnreadDto> {
    const res = await fetchApi<ChatUnreadDto>(`/api/v1/courses/${courseId}/chat/unread`);
    return res.data!;
  },

  async markAsRead(courseId: number | string): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/chat/read`, {
      method: "POST",
    });
  },

  async getMutes(courseId: number | string): Promise<ChatMuteDto[]> {
    const res = await fetchApi<ChatMuteDto[]>(`/api/v1/courses/${courseId}/chat/mutes`);
    return res.data ?? [];
  },

  async muteStudent(
    courseId: number | string,
    payload: { studentId: number; reason?: string; durationMinutes?: number },
  ): Promise<ChatMuteDto> {
    const res = await fetchApi<ChatMuteDto>(`/api/v1/courses/${courseId}/chat/mutes`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data!;
  },

  async unmuteStudent(courseId: number | string, studentId: number): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/chat/mutes/${studentId}`, {
      method: "DELETE",
    });
  },

  async getGenieQuota(courseId: number | string): Promise<GenieQuotaDto> {
    const res = await fetchApi<GenieQuotaDto>(`/api/v1/courses/${courseId}/chat/genie/quota`);
    return res.data!;
  },

  async retryGenie(courseId: number | string, messageId: number): Promise<ChatMessageDto> {
    const res = await fetchApi<ChatMessageDto>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/retry`, {
      method: "POST",
    });
    return res.data!;
  },

  async feedbackGenie(
    courseId: number | string,
    messageId: number,
    helpful: boolean,
  ): Promise<ChatMessageDto> {
    const res = await fetchApi<ChatMessageDto>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/feedback`, {
      method: "POST",
      body: JSON.stringify({ helpful }),
    });
    return res.data!;
  },

  async reportWrongGenieAnswer(
    courseId: number | string,
    messageId: number,
    payload: { reason: string; details?: string },
  ): Promise<void> {
    await fetchApi<void>(`/api/v1/courses/${courseId}/chat/messages/${messageId}/report-wrong`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};

export interface DashboardPlanSummaryDto {
  studyPlanId: number;
  courseId: number;
  courseName: string;
  examDate: string;
  examType?: string | null;
  mode?: string | null;
  dailyHours?: number | null;
  tasks: any[];
  totalTasks?: number;
  completedTasks?: number;
  overdueTasks?: number;
}

export interface DashboardSummaryData {
  courses: Course[];
  plans: DashboardPlanSummaryDto[];
  exams: RemoteExam[];
  challenges: CommunityChallenge[];
  challengesProfileIncomplete: boolean;
}

export const dashboardService = {
  async getSummary(from?: string, to?: string): Promise<DashboardSummaryData> {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    const url = qs ? `/api/v1/dashboard/summary?${qs}` : "/api/v1/dashboard/summary";
    const res = await fetchApi<any>(url);
    const raw = res.data || {};
    return {
      courses: Array.isArray(raw.courses) ? raw.courses.map((c: any) => mapCourseFromDto(c, "C-")) : [],
      plans: Array.isArray(raw.plans) ? raw.plans : [],
      exams: Array.isArray(raw.exams) ? raw.exams : [],
      challenges: Array.isArray(raw.challenges) ? raw.challenges.map(mapCommunityChallenge) : [],
      challengesProfileIncomplete: Boolean(raw.challengesProfileIncomplete),
    };
  },
};

export type NotificationType = "CHAT_MESSAGE" | "EXAM_ADDED";

export interface NotificationItemDto {
  id: number;
  type: NotificationType;
  courseId?: number | null;
  courseName?: string | null;
  channel?: string | null;
  sourceId?: number | null;
  parentSourceId?: number | null;
  senderId?: number | null;
  senderName?: string | null;
  preview?: string | null;
  unreadCount: number;
  read: boolean;
  available: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationListDto {
  notifications: NotificationItemDto[];
  unreadCount: number;
}

export interface NotificationEventDto {
  eventType: string;
  notification: NotificationItemDto;
  unreadCount: number;
}

export const notificationService = {
  async getNotifications(): Promise<NotificationListDto> {
    const res = await fetchApi<NotificationListDto>("/api/v1/notifications");
    return res.data ?? { notifications: [], unreadCount: 0 };
  },

  async markAsRead(id: number): Promise<NotificationListDto> {
    const res = await fetchApi<NotificationListDto>(`/api/v1/notifications/${id}/read`, {
      method: "POST",
    });
    return res.data ?? { notifications: [], unreadCount: 0 };
  },

  async markAllAsRead(): Promise<{ unreadCount: number }> {
    const res = await fetchApi<{ unreadCount: number }>("/api/v1/notifications/read-all", {
      method: "POST",
    });
    return res.data ?? { unreadCount: 0 };
  },

  async setActiveChat(courseId: number | null, channel?: string | null): Promise<{ unreadCount: number }> {
    const res = await fetchApi<{ unreadCount: number }>("/api/v1/notifications/active-chat", {
      method: "POST",
      body: JSON.stringify({ courseId, channel: channel ?? null }),
      keepalive: courseId === null,
    });
    return res.data ?? { unreadCount: 0 };
  },
};
