import { redirect } from "@tanstack/react-router";
import { getStoredAccessToken, refreshAccessToken } from "@/lib/api/client";
import { authService } from "@/lib/api/services";
import type { UserSummary } from "@/lib/api/types";

export interface AdminGuardDeps {
  hasToken?: () => boolean;
  getMe?: () => Promise<UserSummary>;
}

const ADMIN_GUARD_TTL_MS = 5 * 60 * 1000;
let cachedAdminCheck: { user: UserSummary; ts: number; token: string | null } | null = null;
let inFlightAdminCheck: Promise<UserSummary> | null = null;

export function clearAdminGuardCache() {
  cachedAdminCheck = null;
  inFlightAdminCheck = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("sg-session-cleared", () => clearAdminGuardCache());
  window.addEventListener("sg-auth-401", () => clearAdminGuardCache());
  window.addEventListener("sg-user-sync", (e: Event) => {
    const detail = (e as CustomEvent<UserSummary>).detail;
    if (detail) {
      cachedAdminCheck = { user: detail, ts: Date.now(), token: getStoredAccessToken() };
    } else {
      clearAdminGuardCache();
    }
  });
}

/**
 * Verifies admin/moderator authorization directly against the backend (`GET /api/auth/me`).
 * Never trusts roles stored in localStorage or offline mock fallbacks.
 */
export async function verifyAdminRouteAccess(
  pathname: string,
  deps: AdminGuardDeps = {},
): Promise<UserSummary> {
  const hasToken = deps.hasToken ?? (() => Boolean(getStoredAccessToken()));
  const getMe = deps.getMe ?? (() => authService.getMe());

  if (!hasToken()) {
    clearAdminGuardCache();
    throw redirect({ to: "/login" });
  }

  const currentToken = getStoredAccessToken();

  // If using default getMe and recently verified within 5 min with the same token, return cached result
  if (
    !deps.getMe &&
    cachedAdminCheck &&
    cachedAdminCheck.token === currentToken &&
    Date.now() - cachedAdminCheck.ts < ADMIN_GUARD_TTL_MS
  ) {
    const cached = cachedAdminCheck.user;
    if (cached.role === "MODERATOR" && !pathname.startsWith("/admin/reports")) {
      throw redirect({ to: "/admin/reports" });
    }
    return cached;
  }

  let currentUser: UserSummary | null = null;
  try {
    if (!deps.getMe) {
      if (!inFlightAdminCheck) {
        inFlightAdminCheck = getMe().finally(() => {
          inFlightAdminCheck = null;
        });
      }
      currentUser = await inFlightAdminCheck;
    } else {
      currentUser = await getMe();
    }
  } catch {
    // If the call failed (e.g. expired access token), attempt token refresh and retry before redirecting
    try {
      const refreshedToken = await refreshAccessToken();
      if (refreshedToken) {
        currentUser = await getMe();
      }
    } catch {
      currentUser = null;
    }
  }

  if (!currentUser || (currentUser.role !== "ADMIN" && currentUser.role !== "MODERATOR")) {
    clearAdminGuardCache();
    throw redirect({ to: "/dashboard" });
  }

  if (currentUser.role === "MODERATOR" && !pathname.startsWith("/admin/reports")) {
    throw redirect({ to: "/admin/reports" });
  }

  if (!deps.getMe) {
    cachedAdminCheck = { user: currentUser, ts: Date.now(), token: currentToken };
    try {
      localStorage.setItem("sg_user", JSON.stringify(currentUser));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("sg-user-sync", { detail: currentUser }));
      }
    } catch {}
  }

  return currentUser;
}
