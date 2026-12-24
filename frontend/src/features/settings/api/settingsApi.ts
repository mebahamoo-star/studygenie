import { settingsAxiosClient } from "./axiosClient";
import { mockSettingsApi } from "./settingsApi.mock";
import { getStoredAccessToken, getStoredUser } from "@/lib/api/client";
import type { UserSummary } from "@/lib/api/types";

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
import type {
  AvailabilityBlock,
  EnrolledCourseItem,
  UserSettingsPayload,
} from "../constants/settingsConstants";

/**
 * Single configuration flag to toggle between the Mock API layer and the real Spring Boot backend.
 * Set `VITE_SETTINGS_USE_REAL_API=true` in `.env` or flip `USE_MOCK_API` to `false` to connect directly to Spring Boot.
 */
export const USE_MOCK_API: boolean =
  import.meta.env["VITE_SETTINGS_USE_REAL_API"] !== "true";

const hasAuthSession = (): boolean => Boolean(getStoredAccessToken());

export const settingsApi = {
  /**
   * GET /api/users/me/settings -> full settings object
   */
  async getSettings(): Promise<UserSettingsPayload> {
    if (USE_MOCK_API) {
      return mockSettingsApi.getSettings();
    }
    const response = await settingsAxiosClient.get("/api/users/me/settings");
    return response.data?.data ?? response.data;
  },

  /**
   * PATCH /api/users/me/settings -> partial update
   */
  async updateSettings(
    partial: Partial<UserSettingsPayload>
  ): Promise<UserSettingsPayload> {
    if (USE_MOCK_API) {
      return mockSettingsApi.patchSettings(partial);
    }
    const response = await settingsAxiosClient.patch(
      "/api/users/me/settings",
      partial
    );
    return response.data?.data ?? response.data;
  },

  /**
   * PUT /api/users/me/availability -> array of {dayOfWeek, startTime, endTime}
   */
  async updateAvailability(
    slots: AvailabilityBlock[]
  ): Promise<AvailabilityBlock[]> {
    if (USE_MOCK_API) {
      return mockSettingsApi.updateAvailability(slots);
    }
    const response = await settingsAxiosClient.put(
      "/api/users/me/availability",
      slots
    );
    return response.data?.data ?? response.data;
  },

  /**
   * PATCH /api/users/me/profile -> updates authenticated user's fullName in backend (partial update)
   */
  async updateProfile(payload: {
    displayName: string;
    avatarUrl?: string | null;
    college?: string;
  }): Promise<Partial<UserSummary> & { fullName?: string }> {
    if (!USE_MOCK_API || hasAuthSession()) {
      const response = await settingsAxiosClient.patch("/api/users/me/profile", {
        fullName: payload.displayName,
        ...(payload.college !== undefined ? { college: payload.college } : {}),
      });
      if (USE_MOCK_API) {
        await mockSettingsApi.patchSettings({
          profile: {
            displayName: payload.displayName,
            avatarUrl: payload.avatarUrl ?? null,
          } as UserSettingsPayload["profile"],
        });
      }
      const next = response.data?.data ?? response.data;
      if (next) dispatchUserSyncPatch(next);
      return next;
    }
    const updated = await mockSettingsApi.patchSettings({
      profile: {
        displayName: payload.displayName,
        avatarUrl: payload.avatarUrl ?? null,
      } as UserSettingsPayload["profile"],
    });
    const next = { fullName: updated.profile.displayName, avatarUrl: updated.profile.avatarUrl };
    dispatchUserSyncPatch(next);
    return next;
  },

  /**
   * POST /api/users/me/avatar -> multipart/form-data upload ("avatar" field)
   */
  async uploadAvatar(
    file: Blob | File,
    fallbackDataUrl?: string,
  ): Promise<Partial<UserSummary> & { avatarUrl?: string | null }> {
    if (!USE_MOCK_API || hasAuthSession()) {
      const formData = new FormData();
      const uploadFile =
        file instanceof File ? file : new File([file], "avatar.jpg", { type: file.type || "image/jpeg" });
      formData.append("avatar", uploadFile);

      const response = await settingsAxiosClient.post("/api/users/me/avatar", formData);
      const raw = response.data?.data ?? response.data;
      const userData: Partial<UserSummary> = raw?.user
        ? { ...raw.user, avatarUrl: raw.avatarUrl ?? raw.user.avatarUrl }
        : raw;
      if (USE_MOCK_API && userData?.avatarUrl) {
        await mockSettingsApi.patchSettings({
          profile: {
            avatarUrl: userData.avatarUrl,
          } as UserSettingsPayload["profile"],
        });
      }
      dispatchUserSyncPatch(userData);
      return userData;
    }

    const nextUrl = fallbackDataUrl ?? null;
    await mockSettingsApi.patchSettings({
      profile: {
        avatarUrl: nextUrl,
      } as UserSettingsPayload["profile"],
    });
    const next = { avatarUrl: nextUrl };
    dispatchUserSyncPatch(next);
    return next;
  },

  /**
   * DELETE /api/users/me/avatar -> removes avatar from backend & storage
   */
  async removeAvatar(): Promise<Partial<UserSummary> & { avatarUrl?: string | null }> {
    if (!USE_MOCK_API || hasAuthSession()) {
      const response = await settingsAxiosClient.delete("/api/users/me/avatar");
      const userData: Partial<UserSummary> = response.data?.data ?? response.data;
      if (USE_MOCK_API) {
        await mockSettingsApi.patchSettings({
          profile: {
            avatarUrl: null,
          } as UserSettingsPayload["profile"],
        });
      }
      dispatchUserSyncPatch({ avatarUrl: null, ...(userData || {}) });
      return userData;
    }

    await mockSettingsApi.patchSettings({
      profile: {
        avatarUrl: null,
      } as UserSettingsPayload["profile"],
    });
    const next = { avatarUrl: null };
    dispatchUserSyncPatch(next);
    return next;
  },

  /**
   * POST /api/users/me/password -> {currentPassword, newPassword}
   */
  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ success: boolean }> {
    if (USE_MOCK_API && !hasAuthSession()) {
      return mockSettingsApi.changePassword(payload);
    }
    const response = await settingsAxiosClient.post(
      "/api/users/me/password",
      payload
    );
    return response.data?.data ?? response.data ?? { success: true };
  },

  /**
   * POST /api/users/me/logout-all
   */
  async logoutAllDevices(): Promise<{ revokedSessions?: number }> {
    if (USE_MOCK_API) {
      return mockSettingsApi.logoutAllDevices();
    }
    const response = await settingsAxiosClient.post("/api/users/me/logout-all");
    return response.data?.data ?? response.data ?? {};
  },

  /**
   * GET /api/users/me/courses
   */
  async getCourses(): Promise<EnrolledCourseItem[]> {
    if (USE_MOCK_API) {
      return mockSettingsApi.getCourses();
    }
    const response = await settingsAxiosClient.get("/api/users/me/courses");
    return response.data?.data ?? response.data;
  },

  /**
   * PATCH /api/users/me/courses/{id}
   */
  async updateCourse(
    courseId: string,
    payload: { examDate: string }
  ): Promise<EnrolledCourseItem> {
    if (USE_MOCK_API) {
      return mockSettingsApi.updateCourse(courseId, payload);
    }
    const response = await settingsAxiosClient.patch(
      `/api/users/me/courses/${encodeURIComponent(courseId)}`,
      payload
    );
    return response.data?.data ?? response.data;
  },

  /**
   * DELETE /api/users/me/courses/{id}
   */
  async leaveCourse(courseId: string): Promise<{ removedId: string }> {
    if (USE_MOCK_API) {
      return mockSettingsApi.leaveCourse(courseId);
    }
    await settingsAxiosClient.delete(
      `/api/users/me/courses/${encodeURIComponent(courseId)}`
    );
    return { removedId: courseId };
  },

  /**
   * GET /api/users/me/export
   */
  async exportData(): Promise<Record<string, unknown>> {
    if (USE_MOCK_API) {
      return mockSettingsApi.exportUserData();
    }
    const response = await settingsAxiosClient.get("/api/users/me/export");
    return response.data?.data ?? response.data;
  },

  /**
   * DELETE /api/users/me -> requires password
   */
  async deleteAccount(payload: { password: string }): Promise<{ deleted: boolean }> {
    if (USE_MOCK_API) {
      return mockSettingsApi.deleteAccount(payload);
    }
    await settingsAxiosClient.delete("/api/users/me", {
      data: payload,
    });
    return { deleted: true };
  },
};
