import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authService, browseService, gamificationService } from "./api/services";
import { getStoredAccessToken, getStoredUser, fetchApi } from "./api/client";
import { getUserStoragePrefix, saveUserAcademicProfile } from "./courses-util";
import type { BadgeItem, StreakState, UserSummary } from "./api/types";
import { setAppLanguage } from "./i18n";
import { setSettingsLanguage } from "@/features/settings/i18n";
import { BadgeCelebrationModal } from "@/components/BadgeCelebrationModal";

type Lang = "en" | "ar";
export type ThemeMode = "light" | "dark" | "auto";

/** Daytime: 06:00–18:59 -> Light, Nighttime: 19:00–05:59 -> Dark */
export function isNightTimeNow(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour < 6 || hour >= 19;
}

export function resolveDarkFromThemeMode(mode: ThemeMode, now: Date = new Date()): boolean {
  if (mode === "auto") return isNightTimeNow(now);
  return mode === "dark";
}

type Ctx = {
  dark: boolean;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleDark: () => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  points: number;
  addPoints: (n: number) => void;
  streak: number;
  studiedToday: boolean;
  streakAtRisk: boolean;
  streakState: StreakState;
  expiresAt: string | null;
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
  celebrateBadges: (badges: BadgeItem[]) => void;
};

const GLOBAL_APP_CTX_KEY = "__studygenie_app_ctx__";
const AppCtx: ReturnType<typeof createContext<Ctx | null>> =
  (globalThis as Record<string, any>)[GLOBAL_APP_CTX_KEY] ??
  ((globalThis as Record<string, any>)[GLOBAL_APP_CTX_KEY] = createContext<Ctx | null>(null));

export function AppProvider({ children }: { children: ReactNode }) {
  const [themeMode, setThemeModeState] = useState<ThemeMode>("light");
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
  const [streak, setStreak] = useState<number>(0);
  const [studiedToday, setStudiedToday] = useState<boolean>(false);
  const [streakAtRisk, setStreakAtRisk] = useState<boolean>(false);
  const [streakState, setStreakState] = useState<StreakState>("NONE");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const queryClient = useQueryClient();
  // Initialize user from verified stored session, re-validated with /api/auth/me immediately
  const [user, setUser] = useState<UserSummary | null>(() => getStoredUser());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => !!getStoredAccessToken());
  const [isBackendOnline, setIsBackendOnline] = useState<boolean | null>(null);
  const seenBadgeIdsRef = useRef<Set<string> | null>(null);
  const [celebrationQueue, setCelebrationQueue] = useState<BadgeItem[]>([]);

  const celebrateBadges = useCallback((badges: BadgeItem[]) => {
    if (!badges || badges.length === 0) return;
    if (!seenBadgeIdsRef.current) {
      seenBadgeIdsRef.current = new Set();
    }
    const fresh: BadgeItem[] = [];
    for (const b of badges) {
      if (!seenBadgeIdsRef.current.has(b.id)) {
        seenBadgeIdsRef.current.add(b.id);
        fresh.push(b);
      }
    }
    if (fresh.length > 0) {
      setCelebrationQueue((prev) => [...prev, ...fresh]);
    }
  }, []);

  const dismissBadgeCelebration = useCallback(() => {
    setCelebrationQueue((prev) => prev.slice(1));
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sg-theme");
      const initialMode: ThemeMode =
        saved === "dark" || saved === "auto" || saved === "light" ? saved : "light";
      setThemeModeState(initialMode);
      setDark(resolveDarkFromThemeMode(initialMode));
    } catch {
      setThemeModeState("light");
      setDark(false);
    }
  }, []);

  useEffect(() => {
    const sync = () => setDark(resolveDarkFromThemeMode(themeMode));
    sync();

    if (themeMode !== "auto") return;

    const interval = setInterval(sync, 60_000);
    const onVisibilityOrFocus = () => sync();
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [themeMode]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    try {
      localStorage.setItem("sg-theme", mode);
    } catch {}
    setThemeModeState(mode);
    setDark(resolveDarkFromThemeMode(mode));
  }, []);

  const toggleDark = () => {
    const nextMode: ThemeMode = dark ? "light" : "dark";
    setThemeMode(nextMode);
  };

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

        const currentStreak = Math.max(0, profile.currentStreakDays ?? 0);
        const resolvedState: StreakState =
          profile.streakState ??
          (profile.streakAtRisk ? "HOURGLASS" : currentStreak > 0 ? "NORMAL" : "NONE");
        setStreak(resolvedState === "LOST" || resolvedState === "NONE" ? 0 : currentStreak);
        setStudiedToday(Boolean(profile.studiedToday));
        setStreakAtRisk(resolvedState === "HOURGLASS");
        setStreakState(resolvedState);
        setExpiresAt(profile.expiresAt ?? null);
        setIsBackendOnline(true);

        const unlocked = Array.isArray(profile.unlockedBadges) ? profile.unlockedBadges : [];
        if (seenBadgeIdsRef.current === null) {
          seenBadgeIdsRef.current = new Set(unlocked.map((b) => b.id));
        } else {
          const newlyUnlocked = unlocked.filter((b) => !seenBadgeIdsRef.current!.has(b.id));
          if (newlyUnlocked.length > 0) {
            celebrateBadges(newlyUnlocked);
          }
        }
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
      let browserTz: string | undefined;
      try {
        browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
      } catch {}
      const res = await authService.login(email, password, rememberMe, browserTz);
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

  useEffect(() => {
    if (!isAuthenticated || !getStoredAccessToken() || !user) return;
    let browserTz = "";
    try {
      browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {}
    if (!browserTz || user.timezone === browserTz || typeof authService.updateTimezone !== "function") return;
    authService
      .updateTimezone(browserTz)
      .then((updated) => {
        if (updated) {
          setUser(updated);
          refreshGamification();
        }
      })
      .catch(() => {});
  }, [isAuthenticated, user?.id, user?.timezone]);

  useEffect(() => {
    if (!isAuthenticated || !getStoredAccessToken() || !expiresAt) return;
    const timer = setInterval(() => {
      refreshGamification();
    }, 60_000);
    return () => clearInterval(timer);
  }, [isAuthenticated, expiresAt]);

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      queryClient.clear();
      setUser(null);
      setIsAuthenticated(false);
      setStreak(0);
      setStudiedToday(false);
      setStreakAtRisk(false);
      setStreakState("NONE");
      setExpiresAt(null);
    }
  };

  return (
    <AppCtx.Provider
      value={{
        dark,
        themeMode,
        setThemeMode,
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
              gamificationService.syncProgress({ points: next }).catch(() => {});
            }
          } catch {
            setPoints((prev) => prev + n);
          }
        },
        streak,
        studiedToday,
        streakAtRisk,
        streakState,
        expiresAt,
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
        celebrateBadges,
      }}
    >
      {children}
      <BadgeCelebrationModal badges={celebrationQueue} onDismiss={dismissBadgeCelebration} />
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

export const themeInitScript = `try{var t=localStorage.getItem('sg-theme');var h=new Date().getHours();if(t==='dark'||(t==='auto'&&(h<6||h>=19)))document.documentElement.classList.add('dark');var l=localStorage.getItem('sg-lang');if(l==='ar'){document.documentElement.dir='rtl';document.documentElement.lang='ar';}else{document.documentElement.dir='ltr';document.documentElement.lang='en';}}catch(e){}`;
