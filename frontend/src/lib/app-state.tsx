import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authService, browseService, gamificationService } from "./api/services";
import { getStoredAccessToken, getStoredUser, fetchApi } from "./api/client";
import { getUserStoragePrefix, saveUserAcademicProfile } from "./courses-util";
import type { UserSummary } from "./api/types";
import { setAppLanguage } from "./i18n";
import { setSettingsLanguage } from "@/features/settings/i18n";

type Lang = "en" | "ar";

type Ctx = {
  dark: boolean;
  toggleDark: () => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  points: number;
  addPoints: (n: number) => void;
  streak: number;
  user: UserSummary | null;
  isAuthenticated: boolean;
  isBackendOnline: boolean | null;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  register: (fullName: string, email: string, password: string) => Promise<{ verificationRequired: boolean; email: string }>;
  verifyEmail: (email: string, otp: string) => Promise<void>;
  loginWithOAuth: (
    provider: "google" | "microsoft",
    code?: string,
    idToken?: string,
    redirectUri?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshGamification: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(false);
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window === "undefined") return "en";
    try {
      return localStorage.getItem("sg-lang") === "ar" ? "ar" : "en";
    } catch {
      return "en";
    }
  });

  const setLang = (nextLang: Lang) => {
    setLangState(nextLang);
    try {
      localStorage.setItem("sg-lang", nextLang);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
      document.documentElement.lang = lang;
    }
    setAppLanguage(lang);
    setSettingsLanguage(lang);
  }, [lang]);
  const [points, setPoints] = useState<number>(() => {
    try {
      const prefix = getUserStoragePrefix();
      const saved =
        localStorage.getItem(`sg-${prefix}-points`) || localStorage.getItem("sg-points");
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });
  const [streak, setStreak] = useState<number>(() => {
    try {
      const prefix = getUserStoragePrefix();
      const saved =
        localStorage.getItem(`sg-${prefix}-streak`) || localStorage.getItem("sg-streak");
      return saved ? Number(saved) : 1;
    } catch {
      return 1;
    }
  });
  const queryClient = useQueryClient();
  // Initialize user from verified stored session, re-validated with /api/auth/me immediately
  const [user, setUser] = useState<UserSummary | null>(() => getStoredUser());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => !!getStoredAccessToken());
  const [isBackendOnline, setIsBackendOnline] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(localStorage.getItem("sg-theme") === "dark");
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const toggleDark = () =>
    setDark((d) => {
      localStorage.setItem("sg-theme", d ? "light" : "dark");
      return !d;
    });

  useEffect(() => {
    let active = true;
    fetchApi("/api/health")
      .then(() => {
        if (active) setIsBackendOnline(true);
      })
      .catch(() => {
        if (active) setIsBackendOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshGamification = async () => {
    if (!getStoredAccessToken()) return;
    try {
      const prefix = getUserStoragePrefix();
      const profile = await gamificationService.getProfile();
      if (profile) {
        // Server XP & streak are the authoritative source of truth
        const serverXp = Math.max(0, profile.currentXp || 0);
        try {
          localStorage.setItem(`sg-${prefix}-points`, String(serverXp));
          localStorage.setItem("sg-points", String(serverXp));
        } catch {}
        setPoints(serverXp);

        const currentStreak = Math.max(profile.currentStreakDays || 0, 1);
        setStreak(currentStreak);
        try {
          localStorage.setItem(`sg-${prefix}-streak`, String(currentStreak));
          localStorage.setItem("sg-streak", String(currentStreak));
        } catch {}
        setIsBackendOnline(true);
      }
    } catch (err: any) {
      if (err?.isOffline) {
        setIsBackendOnline(false);
      }
    }
  };

  const syncAcademicUniversity = (me: UserSummary) => {
    if (me.universityName) {
      saveUserAcademicProfile({
        uni: {
          ...(me.universityId != null ? { id: me.universityId } : {}),
          name: me.universityName,
        },
      });
    }
  };

  const refreshUser = useCallback(async () => {
    if (!getStoredAccessToken()) return;
    try {
      const me = await authService.getMe();
      if (me) {
        setUser(me);
        syncAcademicUniversity(me);
        setIsBackendOnline(true);
        try {
          localStorage.setItem("sg_user", JSON.stringify(me));
        } catch {}
      }
    } catch (err: any) {
      if (err?.isOffline) {
        setIsBackendOnline(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (isAuthenticated && getStoredAccessToken()) {
      refreshGamification();

      const syncCurrentUser = () => {
        if (!active || !getStoredAccessToken()) return;
        authService
          .getMe()
          .then((me) => {
            if (active && me) {
              setUser(me);
              syncAcademicUniversity(me);
              setIsBackendOnline(true);
              try {
                localStorage.setItem("sg_user", JSON.stringify(me));
              } catch {}

              // Pre-warm courses data in query cache for instant page loads
              queryClient
                .prefetchQuery({
                  queryKey: ["courses", "enrolled"],
                  queryFn: () => browseService.getEnrolledCourses(),
                  staleTime: 60_000,
                })
                .catch(() => {});
            }
          })
          .catch((err: any) => {
            if (err?.isOffline) {
              setIsBackendOnline(false);
            }
          });
      };

      // 1. Initial sync
      syncCurrentUser();

      // 2. Window focus & tab visibility change sync so role updates appear immediately
      const handleVisibilityOrFocus = () => {
        if (typeof document !== "undefined" && document.visibilityState === "visible") {
          syncCurrentUser();
        }
      };

      // 3. Custom event for immediate sync (e.g. from admin actions or route guards)
      const handleUserSyncEvent = (e: Event) => {
        const customEvent = e as CustomEvent<UserSummary>;
        if (customEvent.detail) {
          setUser(customEvent.detail);
          syncAcademicUniversity(customEvent.detail);
          try {
            localStorage.setItem("sg_user", JSON.stringify(customEvent.detail));
          } catch {}
        } else {
          syncCurrentUser();
        }
      };

      // 4. Periodic polling every 15 seconds so role updates show up automatically without page refresh
      const pollTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "visible") {
          syncCurrentUser();
        }
      }, 15_000);

      window.addEventListener("focus", handleVisibilityOrFocus);
      document.addEventListener("visibilitychange", handleVisibilityOrFocus);
      window.addEventListener("sg-user-sync", handleUserSyncEvent);

      return () => {
        active = false;
        clearInterval(pollTimer);
        window.removeEventListener("focus", handleVisibilityOrFocus);
        document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
        window.removeEventListener("sg-user-sync", handleUserSyncEvent);
      };
    }
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    const handleSessionCleared = () => {
      queryClient.clear();
      setUser(null);
      setIsAuthenticated(false);
    };
    window.addEventListener("sg-session-cleared", handleSessionCleared);
    return () => {
      window.removeEventListener("sg-session-cleared", handleSessionCleared);
    };
  }, [queryClient]);

  useEffect(() => {
    const handlePointsUpdate = (e: any) => {
      try {
        if (e && typeof e.detail === "number" && !isNaN(e.detail)) {
          setPoints(e.detail);
          return;
        }
        const prefix = getUserStoragePrefix();
        const saved =
          localStorage.getItem(`sg-${prefix}-points`) || localStorage.getItem("sg-points");
        if (saved !== null) {
          const val = Number(saved);
          if (!isNaN(val)) {
            setPoints(val);
          }
        }
      } catch {}
    };
    window.addEventListener("sg-points-updated", handlePointsUpdate);
    window.addEventListener("storage", handlePointsUpdate);
    return () => {
      window.removeEventListener("sg-points-updated", handlePointsUpdate);
      window.removeEventListener("storage", handlePointsUpdate);
    };
  }, [user]);

  const allowOfflineFallback =
    !import.meta.env.PROD && import.meta.env.VITE_ENABLE_OFFLINE_MOCK === "true";

  const login = async (email: string, password: string, rememberMe = false) => {
    try {
      const res = await authService.login(email, password, rememberMe);
      setUser(res.user);
      setIsAuthenticated(true);
      setIsBackendOnline(true);
      await refreshGamification();
    } catch (err: any) {
      if (err?.isOffline) {
        setIsBackendOnline(false);
        if (allowOfflineFallback) {
          const mockUser: UserSummary = {
            id: 1,
            fullName: email.split("@")[0] || "Student",
            email,
            role: "STUDENT",
            status: "ACTIVE",
          };
          setUser(mockUser);
          setIsAuthenticated(true);
          return;
        }
      }
      throw err;
    }
  };

  const register = async (fullName: string, email: string, password: string): Promise<{ verificationRequired: boolean; email: string }> => {
    try {
      const res = await authService.register(fullName, email, password);
      setIsBackendOnline(true);
      return {
        verificationRequired: res.verificationRequired ?? true,
        email: res.email || email,
      };
    } catch (err: any) {
      if (err?.isOffline) {
        setIsBackendOnline(false);
        if (allowOfflineFallback) {
          const mockUser: UserSummary = {
            id: 1,
            fullName,
            email,
            role: "STUDENT",
            status: "ACTIVE",
          };
          setUser(mockUser);
          setIsAuthenticated(true);
          return { verificationRequired: false, email };
        }
      }
      throw err;
    }
  };

  const verifyEmail = async (email: string, otp: string) => {
    const res = await authService.verifyEmail(email, otp);
    setUser(res.user);
    setIsAuthenticated(true);
    setIsBackendOnline(true);
    await refreshGamification();
  };

  const loginWithOAuth = async (
    provider: "google" | "microsoft",
    code?: string,
    idToken?: string,
    redirectUri?: string,
  ) => {
    try {
      const res = await authService.oauthLogin(provider, code, idToken, redirectUri);
      setUser(res.user);
      setIsAuthenticated(true);
      setIsBackendOnline(true);
      await refreshGamification();
    } catch (err) {
      if (!isBackendOnline && allowOfflineFallback) {
        const mockUser: UserSummary = {
          id: 1,
          fullName: provider === "google" ? "Google Student" : "Windows Student",
          email: provider === "google" ? "google.student@gmail.com" : "windows.student@outlook.com",
          role: "STUDENT",
          status: "ACTIVE",
        };
        setUser(mockUser);
        setIsAuthenticated(true);
        return;
      }
      throw err;
    }
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      queryClient.clear();
      setUser(null);
      setIsAuthenticated(false);
    }
  };

  return (
    <AppCtx.Provider
      value={{
        dark,
        toggleDark,
        lang,
        setLang,
        points,
        addPoints: (n: number) => {
          if (!n || typeof n !== "number" || isNaN(n) || n <= 0) return;
          try {
            const prefix = getUserStoragePrefix();
            const raw =
              localStorage.getItem(`sg-${prefix}-points`) || localStorage.getItem("sg-points");
            const current = raw !== null ? Number(raw) : 0;
            const safeCurrent = isNaN(current) ? 0 : current;
            const next = safeCurrent + n;

            localStorage.setItem(`sg-${prefix}-points`, String(next));
            localStorage.setItem("sg-points", String(next));
            setPoints(next);

            window.dispatchEvent(new CustomEvent("sg-points-updated", { detail: next }));

            if (getStoredAccessToken()) {
              gamificationService.syncProgress({ points: next, streak }).catch(() => {});
            }
          } catch {
            setPoints((prev) => prev + n);
          }
        },
        streak,
        user,
        isAuthenticated,
        isBackendOnline,
        login,
        register,
        verifyEmail,
        loginWithOAuth,
        logout,
        refreshGamification,
        refreshUser,
      }}
    >
      {children}
    </AppCtx.Provider>
  );
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

export function useOptionalApp() {
  return useContext(AppCtx);
}

export const themeInitScript = `try{if(localStorage.getItem('sg-theme')==='dark')document.documentElement.classList.add('dark');var l=localStorage.getItem('sg-lang');if(l==='ar'){document.documentElement.dir='rtl';document.documentElement.lang='ar';}else{document.documentElement.dir='ltr';document.documentElement.lang='en';}}catch(e){}`;
