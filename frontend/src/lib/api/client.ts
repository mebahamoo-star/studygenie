import { Capacitor } from "@capacitor/core";
import type { ApiResponse, AuthResponse, UserSummary } from "./types";

export function getApiBaseUrl(): string {
  if (Capacitor.isNativePlatform()) {
    return (import.meta.env["VITE_API_URL"] as string) || "http://10.0.2.2:8080";
  }
  if (typeof window !== "undefined") {
    // In browser, always use relative path ("") so all API requests go through
    // Vite's reverse proxy on the same port (5173). This allows mobile devices,
    // tablets, and WhatsApp in-app browser to access the backend API and parse syllabi
    // without port 8080 firewall blocking or CORS issues.
    return "";
  }
  return (import.meta.env["VITE_API_URL"] as string) || "http://127.0.0.1:8080";
}

export const API_BASE_URL = getApiBaseUrl();

const STORAGE_KEYS = {
  ACCESS_TOKEN: "sg_access_token",
  REFRESH_TOKEN: "sg_refresh_token",
  USER: "sg_user",
};

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
  } catch {
    return null;
  }
}

export function getStoredUser(): UserSummary | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuthSession(auth: AuthResponse) {
  try {
    const prevUserRaw = localStorage.getItem(STORAGE_KEYS.USER);
    let isDifferentUser = true;
    if (prevUserRaw) {
      try {
        const prev = JSON.parse(prevUserRaw);
        if (prev?.id && auth.user?.id && String(prev.id) === String(auth.user.id)) {
          isDifferentUser = false;
        }
      } catch {}
    }

    if (isDifferentUser) {
      // Purge all shared/legacy un-scoped keys so new/switched user never inherits foreign data
      const legacyKeys = [
        "sg-user-courses",
        "sg-active-cards",
        "sg-active-plan",
        "sg-active-course",
        "sg-active-kit",
        "sg-active-quiz",
        "sg-task-kits",
        "sg-exams",
        "sg-exam",
        "sg-user-uni",
        "sg-user-col",
        "sg-user-major",
        "sg-catalog-cache",
        "sg-challenges-cache",
        "sg-uploads",
        "sg-guest-courses",
        "sg-guest-exams",
        "sg-guest-exam",
        "sg-guest-active-course",
        "sg-guest-active-plan",
        "sg-guest-task-kits",
      ];
      legacyKeys.forEach((k) => localStorage.removeItem(k));
    }

    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, auth.accessToken);
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, auth.refreshToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(auth.user));
    try {
      sessionStorage.removeItem("sg_post_exam_dismissed_ids");
    } catch {}
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sg-user-sync", { detail: auth.user }));
      window.dispatchEvent(new Event("sg-exams-updated"));
      window.dispatchEvent(new Event("sg-post-exam-check"));
    }
  } catch (err) {
    console.error("Failed to save auth session to localStorage", err);
  }
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);

    // Purge legacy un-scoped cache and guest caches so subsequent signups start 100% clean
    const legacyKeys = [
      "sg-user-courses",
      "sg-active-cards",
      "sg-active-plan",
      "sg-active-course",
      "sg-active-kit",
      "sg-active-quiz",
      "sg-task-kits",
      "sg-exams",
      "sg-exam",
      "sg-user-uni",
      "sg-user-col",
      "sg-user-major",
      "sg-catalog-cache",
      "sg-challenges-cache",
      "sg-uploads",
      "sg-guest-courses",
      "sg-guest-exams",
      "sg-guest-exam",
      "sg-guest-active-course",
      "sg-guest-active-plan",
      "sg-guest-task-kits",
    ];
    legacyKeys.forEach((k) => localStorage.removeItem(k));
    try {
      sessionStorage.removeItem("sg_post_exam_dismissed_ids");
    } catch {}
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-exams-updated"));
      window.dispatchEvent(new Event("sg-session-cleared"));
    }
  } catch (err) {
    console.error("Failed to clear auth session", err);
  }
}

let isRefreshing = false;
let refreshSubscribers: ((token: string | null) => void)[] = [];

function onTokenRefreshed(newToken: string | null) {
  refreshSubscribers.forEach((cb) => cb(newToken));
  refreshSubscribers = [];
}

export async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) {
    clearAuthSession();
    return null;
  }

  if (isRefreshing) {
    return new Promise((resolve) => {
      refreshSubscribers.push((token) => resolve(token));
    });
  }

  isRefreshing = true;

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      clearAuthSession();
      onTokenRefreshed(null);
      return null;
    }

    const payload: ApiResponse<AuthResponse> = await res.json();
    if (payload.success && payload.data?.accessToken) {
      saveAuthSession(payload.data);
      onTokenRefreshed(payload.data.accessToken);
      return payload.data.accessToken;
    }

    clearAuthSession();
    onTokenRefreshed(null);
    return null;
  } catch (err) {
    clearAuthSession();
    onTokenRefreshed(null);
    return null;
  } finally {
    isRefreshing = false;
  }
}

const devEndpointCounts = new Map<string, number>();

function normalizeEndpointPath(endpoint: string): string {
  try {
    const withoutOrigin = endpoint.replace(/^https?:\/\/[^/]+/, "");
    return withoutOrigin.split("?")[0] || "/";
  } catch {
    return endpoint;
  }
}

export function getDevRequestCounts(): Record<string, number> {
  return Object.fromEntries(devEndpointCounts.entries());
}

export function getDevEndpointCount(path: string): number {
  return devEndpointCounts.get(path) ?? 0;
}

export function resetDevRequestCounts(): void {
  devEndpointCounts.clear();
  if (typeof window !== "undefined") {
    (window as any).__sgDevRequestCounts = {};
  }
}

function recordDevRequest(method: string, endpoint: string): void {
  if (!import.meta.env.DEV) return;
  const pathOnly = normalizeEndpointPath(endpoint);
  const nextPathCount = (devEndpointCounts.get(pathOnly) ?? 0) + 1;
  devEndpointCounts.set(pathOnly, nextPathCount);
  const methodKey = `${method.toUpperCase()} ${pathOnly}`;
  devEndpointCounts.set(methodKey, (devEndpointCounts.get(methodKey) ?? 0) + 1);
  if (typeof window !== "undefined") {
    (window as any).__sgDevRequestCounts = getDevRequestCounts();
  }
  const isTestEnv = typeof import.meta !== "undefined" && (import.meta as any).env?.MODE === "test";
  if (!isTestEnv) {
    console.debug(`[StudyGenie API #${nextPathCount}] ${method.toUpperCase()} ${pathOnly}`);
  }
}

export async function fetchApi<T = any>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const baseUrl = getApiBaseUrl();
  const url = endpoint.startsWith("http") ? endpoint : `${baseUrl}${endpoint}`;
  const headers = new Headers(options.headers || {});
  const method = (options.method || "GET").toUpperCase();
  recordDevRequest(method, endpoint);

  // Append JSON content type if body is not FormData
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  // Append Bearer token if present
  let token = getStoredAccessToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch (networkError) {
    // Backend unreachable / network down
    const err = new Error("BACKEND_OFFLINE");
    (err as any).isOffline = true;
    throw err;
  }

  // Handle 401 Unauthorized by attempting a token refresh
  // Only skip refresh for authentication endpoints that do not accept refresh tokens
  const isNoRefreshAuthEndpoint =
    endpoint.includes("/api/auth/refresh") ||
    endpoint.includes("/api/auth/login") ||
    endpoint.includes("/api/auth/register") ||
    endpoint.includes("/api/auth/forgot-password") ||
    endpoint.includes("/api/auth/verify-reset-code") ||
    endpoint.includes("/api/auth/reset-password");

  if (response.status === 401 && !isNoRefreshAuthEndpoint) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers.set("Authorization", `Bearer ${newToken}`);
      recordDevRequest(method, endpoint);
      try {
        response = await fetch(url, { ...options, headers });
      } catch (retryError) {
        const err = new Error("BACKEND_OFFLINE");
        (err as any).isOffline = true;
        throw err;
      }
      if (response.status === 401) {
        clearAuthSession();
      } else if (typeof window !== "undefined" && !endpoint.includes("/api/auth/me")) {
        window.dispatchEvent(new Event("sg-auth-401"));
      }
    }
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return { success: true, data: null as unknown as T };
  }

  let json: ApiResponse<T>;
  try {
    json = await response.json();
  } catch {
    throw new Error(`Failed to parse response: ${response.status} ${response.statusText}`);
  }

  if (!response.ok || json.success === false) {
    const rawMessage = json.message || `Request failed with status ${response.status}`;
    const isBusy =
      response.status === 503 ||
      json.errorCode === "SERVICE_BUSY" ||
      json.error_code === "SERVICE_BUSY" ||
      /service busy/i.test(rawMessage);
    const message = isBusy ? "Service busy, try again" : rawMessage;
    const err = new Error(message);
    (err as any).status = response.status;
    (err as any).isServiceBusy = isBusy;
    (err as any).data = json;
    throw err;
  }

  return json;
}
