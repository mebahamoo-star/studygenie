import { settingsAxiosClient } from "./axiosClient";
import { getStoredUser } from "@/lib/api/client";
import type { UserSummary } from "@/lib/api/types";
import {
  DEFAULT_USER_SETTINGS,
  type AvailabilityBlock,
  type EnrolledCourseItem,
  type ServerPomodoroSettings,
  type UserSettingsPayload,
} from "../constants/settingsConstants";

function dispatchUserSyncPatch(patch: Partial<UserSummary>) {
  if (typeof window === "undefined") return;
  const stored = getStoredUser();
  if (stored) {
    const merged = { ...stored, ...patch };
    window.dispatchEvent(new CustomEvent("sg-user-sync", { detail: merged }));
  } else {
    window.dispatchEvent(new CustomEvent("sg-user-sync"));
  }
}

/**
 * All active Settings methods are backed by the real Spring Boot API.
 */
export const USE_MOCK_API = false;

interface ServerUserSettingsResponse {
  hasSavedSettings: boolean;
  hasSavedAvailability: boolean;
  profile?: {
    displayName?: string | null;
    email?: string | null;
    avatarUrl?: string | null;
    universityId?: number | string | null;
    universityName?: string | null;
    collegeId?: number | string | null;
    collegeName?: string | null;
    department?: string | null;
  };
  pomodoro?: Partial<ServerPomodoroSettings>;
  availability?: AvailabilityBlock[];
  privacy?: {
    showOnLeaderboards?: boolean;
  };
  languageRegion?: {
    language?: "en" | "ar";
    timezone?: string;
    timeFormat?: "12h" | "24h";
    firstDayOfWeek?: "SUNDAY" | "SATURDAY" | "MONDAY";
  };
}

function mapServerSettingsToPayload(
  raw: ServerUserSettingsResponse
): UserSettingsPayload {
  const defaultPomo: ServerPomodoroSettings = {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    sessionsBeforeLongBreak: 4,
    autoStartBreaks: false,
    autoStartNextFocus: false,
    soundEnabled: true,
    soundVolume: 70,
  };

  const pomodoro: ServerPomodoroSettings = {
    focusMinutes: raw.pomodoro?.focusMinutes ?? defaultPomo.focusMinutes,
    shortBreakMinutes:
      raw.pomodoro?.shortBreakMinutes ?? defaultPomo.shortBreakMinutes,
    longBreakMinutes:
      raw.pomodoro?.longBreakMinutes ?? defaultPomo.longBreakMinutes,
    sessionsBeforeLongBreak:
      raw.pomodoro?.sessionsBeforeLongBreak ??
      defaultPomo.sessionsBeforeLongBreak,
    autoStartBreaks:
      raw.pomodoro?.autoStartBreaks ?? defaultPomo.autoStartBreaks,
    autoStartNextFocus:
      raw.pomodoro?.autoStartNextFocus ?? defaultPomo.autoStartNextFocus,
    soundEnabled: raw.pomodoro?.soundEnabled ?? defaultPomo.soundEnabled,
    soundVolume: raw.pomodoro?.soundVolume ?? defaultPomo.soundVolume,
  };

  return {
    hasSavedSettings: Boolean(raw.hasSavedSettings),
    hasSavedAvailability: Boolean(raw.hasSavedAvailability),
    profile: {
      displayName: raw.profile?.displayName ?? "",
      email: raw.profile?.email ?? "",
      avatarUrl: raw.profile?.avatarUrl ?? null,
      universityId:
        raw.profile?.universityId != null
          ? String(raw.profile.universityId)
          : "",
      collegeId:
        raw.profile?.collegeId != null ? String(raw.profile.collegeId) : "",
    },
    studyPreferences: {
      ...DEFAULT_USER_SETTINGS.studyPreferences,
      pomodoroFocusMinutes: pomodoro.focusMinutes,
      pomodoroShortBreakMinutes: pomodoro.shortBreakMinutes,
      pomodoroLongBreakMinutes: pomodoro.longBreakMinutes,
      pomodoroSessionsBeforeLongBreak: pomodoro.sessionsBeforeLongBreak,
    },
    pomodoro,
    availability: Array.isArray(raw.availability) ? raw.availability : [],
    notifications: { ...DEFAULT_USER_SETTINGS.notifications },
    privacy: {
      ...DEFAULT_USER_SETTINGS.privacy,
      showOnLeaderboards: raw.privacy?.showOnLeaderboards ?? true,
    },
    languageRegion: {
      language: raw.languageRegion?.language === "ar" ? "ar" : "en",
      timezone: raw.languageRegion?.timezone || "Asia/Amman",
      timeFormat: raw.languageRegion?.timeFormat === "24h" ? "24h" : "12h",
      firstDayOfWeek:
        raw.languageRegion?.firstDayOfWeek === "MONDAY" ||
        raw.languageRegion?.firstDayOfWeek === "SATURDAY"
          ? raw.languageRegion.firstDayOfWeek
          : "SUNDAY",
    },
    pdfs: [],
  };
}

function buildServerPatchBody(
  partial: Partial<UserSettingsPayload>
): Record<string, unknown> {
  const body: Record<string, unknown> = {};

  if (partial.pomodoro) {
    body["pomodoro"] = {
      focusMinutes: partial.pomodoro.focusMinutes,
      shortBreakMinutes: partial.pomodoro.shortBreakMinutes,
      longBreakMinutes: partial.pomodoro.longBreakMinutes,
      sessionsBeforeLongBreak: partial.pomodoro.sessionsBeforeLongBreak,
      autoStartBreaks: partial.pomodoro.autoStartBreaks,
      autoStartNextFocus: partial.pomodoro.autoStartNextFocus,
      soundEnabled: partial.pomodoro.soundEnabled,
      soundVolume: partial.pomodoro.soundVolume,
    };
  }

  if (partial.privacy && partial.privacy.showOnLeaderboards !== undefined) {
    body["privacy"] = {
      showOnLeaderboards: partial.privacy.showOnLeaderboards,
    };
  }

  if (partial.languageRegion) {
    const lr: Record<string, unknown> = {};
    if (partial.languageRegion.language !== undefined) {
      lr["language"] = partial.languageRegion.language;
    }
    if (partial.languageRegion.timezone !== undefined) {
      lr["timezone"] = partial.languageRegion.timezone;
    }
    if (partial.languageRegion.timeFormat !== undefined) {
      lr["timeFormat"] = partial.languageRegion.timeFormat;
    }
    if (partial.languageRegion.firstDayOfWeek !== undefined) {
      lr["firstDayOfWeek"] = partial.languageRegion.firstDayOfWeek;
    }
    if (Object.keys(lr).length > 0) {
      body["languageRegion"] = lr;
    }
  }

  if (partial.availability !== undefined) {
    body["availability"] = partial.availability;
  }

  return body;
}

export const settingsApi = {
  /**
   * GET /api/users/me/settings -> real backend settings & availability
   */
  async getSettings(): Promise<UserSettingsPayload> {
    const response = await settingsAxiosClient.get("/api/users/me/settings");
    const raw = (response.data?.data ?? response.data) as ServerUserSettingsResponse;
    return mapServerSettingsToPayload(raw);
  },

  /**
   * PATCH /api/users/me/settings -> partial update (active fields only)
   */
  async updateSettings(
    partial: Partial<UserSettingsPayload>
  ): Promise<UserSettingsPayload> {
    const body = buildServerPatchBody(partial);
    const response = await settingsAxiosClient.patch(
      "/api/users/me/settings",
      body
    );
    const raw = (response.data?.data ?? response.data) as ServerUserSettingsResponse;
    return mapServerSettingsToPayload(raw);
  },

  /**
   * PUT /api/users/me/availability -> replaces authenticated user's availability blocks
   */
  async updateAvailability(
    slots: AvailabilityBlock[]
  ): Promise<AvailabilityBlock[]> {
    const response = await settingsAxiosClient.put(
      "/api/users/me/availability",
      slots
    );
    return response.data?.data ?? response.data ?? [];
  },

  /**
   * PATCH /api/users/me/profile -> updates authenticated user's profile
   */
  async updateProfile(payload: {
    displayName: string;
    avatarUrl?: string | null;
    college?: string;
  }): Promise<Partial<UserSummary> & { fullName?: string }> {
    const response = await settingsAxiosClient.patch("/api/users/me/profile", {
      fullName: payload.displayName,
      ...(payload.college !== undefined ? { college: payload.college } : {}),
    });
    const next = response.data?.data ?? response.data;
    if (next) dispatchUserSyncPatch(next);
    return next;
  },

  /**
   * POST /api/users/me/avatar -> multipart/form-data upload ("avatar" field)
   */
  async uploadAvatar(
    file: Blob | File,
    _fallbackDataUrl?: string
  ): Promise<Partial<UserSummary> & { avatarUrl?: string | null }> {
    const formData = new FormData();
    const uploadFile =
      file instanceof File
        ? file
        : new File([file], "avatar.jpg", { type: file.type || "image/jpeg" });
    formData.append("avatar", uploadFile);

    const response = await settingsAxiosClient.post(
      "/api/users/me/avatar",
      formData
    );
    const raw = response.data?.data ?? response.data;
    const userData: Partial<UserSummary> = raw?.user
      ? { ...raw.user, avatarUrl: raw.avatarUrl ?? raw.user.avatarUrl }
      : raw;
    dispatchUserSyncPatch(userData);
    return userData;
  },

  /**
   * DELETE /api/users/me/avatar -> removes avatar from backend & storage
   */
  async removeAvatar(): Promise<
    Partial<UserSummary> & { avatarUrl?: string | null }
  > {
    const response = await settingsAxiosClient.delete("/api/users/me/avatar");
    const userData: Partial<UserSummary> = response.data?.data ?? response.data;
    dispatchUserSyncPatch({ avatarUrl: null, ...(userData || {}) });
    return userData;
  },

  /**
   * POST /api/users/me/password -> { currentPassword, newPassword }
   */
  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ success: boolean }> {
    const response = await settingsAxiosClient.post(
      "/api/users/me/password",
      payload
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  /**
   * POST /api/users/me/logout-all -> revokes refresh tokens only
   */
  async logoutAllDevices(): Promise<{
    revokedSessions?: number;
    scope?: string;
  }> {
    const response = await settingsAxiosClient.post("/api/users/me/logout-all");
    return response.data?.data ?? response.data ?? {};
  },

  /**
   * GET /api/v1/courses/enrolled -> maps CourseDto[] to EnrolledCourseItem[]
   */
  async getCourses(): Promise<EnrolledCourseItem[]> {
    const response = await settingsAxiosClient.get("/api/v1/courses/enrolled");
    const raw = response.data?.data ?? response.data ?? [];
    if (!Array.isArray(raw)) return [];
    return raw.map((c: Record<string, unknown>) => ({
      id: String(c["id"] ?? ""),
      name: String(c["name"] ?? ""),
      code: String(c["code"] ?? ""),
      examDate:
        typeof c["examDate"] === "string" && c["examDate"].trim()
          ? c["examDate"]
          : "",
      progressPercent:
        typeof c["progressPercent"] === "number" ? c["progressPercent"] : 0,
      participantsCount:
        typeof c["memberCount"] === "number"
          ? c["memberCount"]
          : typeof c["participantsCount"] === "number"
            ? c["participantsCount"]
            : 0,
    }));
  },

  /**
   * Exam date editing is deferred from Settings (read-only).
   */
  async updateCourse(
    _courseId: string,
    _payload: { examDate: string }
  ): Promise<EnrolledCourseItem> {
    throw new Error("Editing exam dates from Settings is not available yet.");
  },

  /**
   * POST /api/v1/courses/{courseId}/leave
   */
  async leaveCourse(courseId: string): Promise<{ removedId: string }> {
    await settingsAxiosClient.post(
      `/api/v1/courses/${encodeURIComponent(courseId)}/leave`,
      { keepPlansAndProgress: true }
    );
    return { removedId: courseId };
  },

  /**
   * Export data is deferred until built on the backend.
   */
  async exportData(): Promise<Record<string, unknown>> {
    throw new Error("Data export is not available yet.");
  },

  /**
   * Account deletion is deferred until built on the backend.
   */
  async deleteAccount(_payload: {
    password: string;
  }): Promise<{ deleted: boolean }> {
    throw new Error("Account deletion is not available yet.");
  },
};
