import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import settingsI18n, { setSettingsLanguage } from "./i18n";
import { SettingsLayout } from "./components/SettingsLayout";
import { SettingsSkeletonLoader } from "./components/SkeletonLoader";
import { ConfirmModal } from "./components/ConfirmModal";
import { ToastContainer, type ToastMessage } from "./components/Toast";
import { ProfileSection } from "./sections/ProfileSection";
import { SecuritySection } from "./sections/SecuritySection";
import { StudyPreferencesSection } from "./sections/StudyPreferencesSection";
import { PrivacySection } from "./sections/PrivacySection";
import { CoursesSection } from "./sections/CoursesSection";
import { LanguageSection } from "./sections/LanguageSection";
import { PomodoroSettingsSection } from "./sections/PomodoroSettingsSection";
import { useSettings } from "./hooks/useSettings";
import { settingsApi } from "./api/settingsApi";
import {
  cacheServerPomodoroSettings,
  readPomodoroSettings,
  toServerPomodoroPayload,
  type PomodoroSettings,
} from "./hooks/usePomodoroSettings";
import { useAutoSave } from "./hooks/useAutoSave";
import { useUnsavedChanges } from "./hooks/useUnsavedChanges";
import { useMediaQuery } from "./hooks/useMediaQuery";
import {
  useApp,
  resolveDarkFromThemeMode,
  type ThemeMode,
} from "@/lib/app-state";
import {
  parseSettingsTabFromUrl,
  VALID_SETTINGS_TABS,
  type AvailabilityBlock,
  type LanguageRegionSettings,
  type PrivacyGamificationSettings,
  type ProfileSettings,
  type SectionId,
  type SettingsTabId,
  type StudyPreferencesSettings,
  type UserSettingsPayload,
} from "./constants/settingsConstants";

const TAB_SECTIONS_MAP: Record<SettingsTabId, SectionId[]> = {
  profile: ["profile", "security"],
  study: ["studyPreferences", "courses"],
  pomodoro: ["pomodoro"],
  privacy: ["privacy", "language"],
};

export interface SettingsPageProps {
  initialTab?: SettingsTabId | undefined;
}

function getLocalLanguage(): "en" | "ar" {
  if (typeof window === "undefined") return "en";
  try {
    return localStorage.getItem("sg-lang") === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

function SettingsPageContent({ initialTab }: SettingsPageProps) {
  const { t } = useTranslation();
  const isMobile = useMediaQuery("(max-width: 767px)");

  let appCtx: ReturnType<typeof useApp> | null = null;
  try {
    appCtx = useApp();
  } catch {
    appCtx = null;
  }

  const [activeTab, setActiveTab] = useState<SettingsTabId>(() => {
    if (initialTab && VALID_SETTINGS_TABS.includes(initialTab)) {
      return initialTab;
    }
    if (typeof window !== "undefined") {
      return parseSettingsTabFromUrl(window.location.pathname);
    }
    return "profile";
  });

  const [isMobileListView, setIsMobileListView] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname;
    return path === "/settings" || path === "/settings/";
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [pendingTabTarget, setPendingTabTarget] =
    useState<SettingsTabId | null>(null);
  const [pendingBackModal, setPendingBackModal] = useState<boolean>(false);
  const [localThemeMode, setLocalThemeMode] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "light";
    try {
      const saved = localStorage.getItem("sg-theme");
      if (saved === "dark" || saved === "auto" || saved === "light") return saved;
      return document.documentElement.classList.contains("dark")
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  });

  const activeThemeMode = appCtx ? appCtx.themeMode : localThemeMode;
  const isDarkMode = appCtx
    ? appCtx.dark
    : resolveDarkFromThemeMode(localThemeMode);

  const pushToast = useCallback((type: "success" | "error", message: string) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleChangeThemeMode = useCallback(
    (nextMode: ThemeMode) => {
      setLocalThemeMode(nextMode);
      const nextDark = resolveDarkFromThemeMode(nextMode);
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("sg-theme", nextMode);
        } catch {
          // Ignore storage errors
        }
        document.documentElement.classList.toggle("dark", nextDark);
      }
      if (appCtx?.setThemeMode) {
        appCtx.setThemeMode(nextMode);
      }
      pushToast("success", t("toasts.autoSaved"));
    },
    [appCtx, t, pushToast]
  );

  const handleToggleDarkMode = useCallback(() => {
    handleChangeThemeMode(isDarkMode ? "light" : "dark");
  }, [isDarkMode, handleChangeThemeMode]);

  const {
    settings,
    courses,
    isLoading,
    error,
    refresh,
    setOptimisticSettings,
    savePartialSettings,
    saveAvailability,
    updateCourseExamDate,
    leaveCourseChallenge,
  } = useSettings();

  // Track initial server hydration so server defaults never overwrite local values
  // for a user who has never saved settings yet.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (!settings || hydratedRef.current) return;
    hydratedRef.current = true;

    if (settings.hasSavedSettings) {
      if (settings.pomodoro) {
        cacheServerPomodoroSettings(settings.pomodoro);
      }
      const serverLang = settings.languageRegion.language;
      setSettingsLanguage(serverLang);
      if (appCtx?.setLang && appCtx.lang !== serverLang) {
        appCtx.setLang(serverLang);
      }
    } else {
      // Preserve local language and Pomodoro values until the user's first save.
      const localLang = appCtx?.lang ?? getLocalLanguage();
      setSettingsLanguage(localLang);
      const localPomo = toServerPomodoroPayload(readPomodoroSettings());
      setOptimisticSettings((prev) =>
        prev
          ? {
              ...prev,
              pomodoro: localPomo,
              languageRegion: {
                ...prev.languageRegion,
                language: localLang,
              },
            }
          : prev
      );
    }
  }, [settings, appCtx, setOptimisticSettings]);

  const saveWithFirstTimeDefaults = useCallback(
    async (
      partial: Partial<UserSettingsPayload>
    ): Promise<UserSettingsPayload> => {
      if (settings && !settings.hasSavedSettings) {
        const localPomo = toServerPomodoroPayload(readPomodoroSettings());
        const localLang = appCtx?.lang ?? getLocalLanguage();
        const seededPatch: Partial<UserSettingsPayload> = {
          pomodoro: partial.pomodoro ?? localPomo,
          languageRegion: {
            timezone: settings.languageRegion.timezone,
            timeFormat: settings.languageRegion.timeFormat,
            firstDayOfWeek: settings.languageRegion.firstDayOfWeek,
            language: localLang,
            ...partial.languageRegion,
          },
          ...(partial.privacy ? { privacy: partial.privacy } : {}),
          ...(partial.availability !== undefined
            ? { availability: partial.availability }
            : {}),
        };
        const updated = await savePartialSettings(seededPatch);
        if (updated.pomodoro) {
          cacheServerPomodoroSettings(updated.pomodoro);
        }
        return updated;
      }
      const updated = await savePartialSettings(partial);
      if (updated.pomodoro && partial.pomodoro) {
        cacheServerPomodoroSettings(updated.pomodoro);
      }
      return updated;
    },
    [settings, appCtx?.lang, savePartialSettings]
  );

  const { dirtySections, setSectionDirty } = useUnsavedChanges();

  const dirtyTabs = useMemo<Partial<Record<SettingsTabId, boolean>>>(() => {
    const result: Partial<Record<SettingsTabId, boolean>> = {};
    for (const tabId of VALID_SETTINGS_TABS) {
      const childSections = TAB_SECTIONS_MAP[tabId];
      result[tabId] = childSections.some((sec) => Boolean(dirtySections[sec]));
    }
    return result;
  }, [dirtySections]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const currentPath = window.location.pathname;
    if (isMobile) {
      if (currentPath === "/settings" || currentPath === "/settings/") {
        setIsMobileListView(true);
      } else {
        setIsMobileListView(false);
        const tabFromUrl = parseSettingsTabFromUrl(currentPath);
        setActiveTab(tabFromUrl);
      }
    } else {
      setIsMobileListView(false);
      if (currentPath === "/settings" || currentPath === "/settings/") {
        const targetUrl = `/settings/${activeTab}`;
        window.history.replaceState(null, "", targetUrl);
      }
    }

    const handlePopState = () => {
      const path = window.location.pathname;
      if (path === "/settings" || path === "/settings/") {
        setIsMobileListView(true);
      } else {
        setIsMobileListView(false);
        const tabFromUrl = parseSettingsTabFromUrl(path);
        setActiveTab(tabFromUrl);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isMobile, activeTab]);

  useEffect(() => {
    if (initialTab && VALID_SETTINGS_TABS.includes(initialTab)) {
      setActiveTab(initialTab);
      setIsMobileListView(false);
    }
  }, [initialTab]);

  const applyTabNavigation = useCallback((nextTab: SettingsTabId) => {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const targetUrl = `/settings/${nextTab}`;
      if (window.location.pathname !== targetUrl) {
        window.history.pushState(null, "", targetUrl);
      }
    }
  }, []);

  const handleSelectTab = (nextTab: SettingsTabId) => {
    if (nextTab === activeTab) return;
    if (dirtyTabs[activeTab]) {
      setPendingTabTarget(nextTab);
    } else {
      applyTabNavigation(nextTab);
    }
  };

  const handleMobileNavigateToSection = (nextTab: SettingsTabId) => {
    setActiveTab(nextTab);
    setIsMobileListView(false);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", `/settings/${nextTab}`);
    }
  };

  const handleMobileNavigateBack = useCallback(() => {
    if (dirtyTabs[activeTab]) {
      setPendingBackModal(true);
    } else {
      setIsMobileListView(true);
      if (typeof window !== "undefined") {
        window.history.pushState(null, "", "/settings");
      }
    }
  }, [dirtyTabs, activeTab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onNativeBack = (event: Event) => {
      if (isMobile && !isMobileListView) {
        event.preventDefault();
        handleMobileNavigateBack();
      }
    };
    window.addEventListener("sg-native-back", onNativeBack);
    return () => window.removeEventListener("sg-native-back", onNativeBack);
  }, [isMobile, isMobileListView, handleMobileNavigateBack]);

  const handleConfirmDiscardTabChanges = () => {
    const sectionsToClear = TAB_SECTIONS_MAP[activeTab];
    sectionsToClear.forEach((sec) => setSectionDirty(sec, false));
    if (pendingTabTarget) {
      applyTabNavigation(pendingTabTarget);
    }
    setPendingTabTarget(null);
  };

  const handleConfirmDiscardBack = () => {
    const sectionsToClear = TAB_SECTIONS_MAP[activeTab];
    sectionsToClear.forEach((sec) => setSectionDirty(sec, false));
    setIsMobileListView(true);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", "/settings");
    }
    setPendingBackModal(false);
  };

  const { triggerAutoSave } = useAutoSave({
    settings,
    setOptimisticSettings,
    savePartialSettings: saveWithFirstTimeDefaults,
    onSuccessToast: (msg) => pushToast("success", msg || t("toasts.autoSaved")),
    onErrorToast: (msg) => pushToast("error", msg || t("toasts.saveError")),
  });

  useEffect(() => {
    if (appCtx?.lang) {
      setSettingsLanguage(appCtx.lang);
    } else if (settings?.languageRegion.language) {
      setSettingsLanguage(settings.languageRegion.language);
    }
  }, [appCtx?.lang, settings?.languageRegion.language]);

  const activeLanguage: "en" | "ar" =
    appCtx?.lang || settings?.languageRegion.language || "en";
  const isRtl = activeLanguage === "ar";

  const effectiveProfile = useMemo<ProfileSettings | null>(() => {
    if (!settings) return null;
    const resolvedAvatarUrl =
      appCtx?.user && "avatarUrl" in appCtx.user
        ? appCtx.user.avatarUrl ?? null
        : settings.profile.avatarUrl;
    return {
      ...settings.profile,
      displayName: appCtx?.user?.fullName || settings.profile.displayName,
      email: appCtx?.user?.email || settings.profile.email,
      avatarUrl: resolvedAvatarUrl,
    };
  }, [settings, appCtx?.user]);

  const syncGlobalUser = (partial: {
    fullName?: string;
    fullNameUpdatedAt?: string | null;
    avatarUrl?: string | null;
    college?: string | null;
  }) => {
    if (appCtx?.user && typeof window !== "undefined") {
      const nextUser = {
        ...appCtx.user,
        ...(partial.fullName !== undefined
          ? { fullName: partial.fullName }
          : {}),
        ...(partial.fullNameUpdatedAt !== undefined
          ? { fullNameUpdatedAt: partial.fullNameUpdatedAt }
          : {}),
        ...(partial.avatarUrl !== undefined
          ? { avatarUrl: partial.avatarUrl }
          : {}),
        ...(partial.college !== undefined ? { college: partial.college } : {}),
      };
      window.dispatchEvent(new CustomEvent("sg-user-sync", { detail: nextUser }));
    }
  };

  const handleSaveProfile = async (updatedProfile: ProfileSettings) => {
    const saved = await settingsApi.updateProfile({
      displayName: updatedProfile.displayName,
      avatarUrl: updatedProfile.avatarUrl,
      college: updatedProfile.collegeId,
    });
    setOptimisticSettings((prev) =>
      prev ? { ...prev, profile: updatedProfile } : prev
    );
    syncGlobalUser({
      fullName: saved?.fullName ?? updatedProfile.displayName,
      ...(saved && "college" in saved
        ? { college: saved.college ?? null }
        : { college: updatedProfile.collegeId || null }),
      ...(saved && "fullNameUpdatedAt" in saved
        ? { fullNameUpdatedAt: saved.fullNameUpdatedAt ?? null }
        : {}),
      ...(saved && "avatarUrl" in saved
        ? { avatarUrl: saved.avatarUrl ?? null }
        : {}),
    });
    await appCtx?.refreshUser?.();
  };

  const handleUploadAvatar = async (
    blob: Blob,
    fallbackDataUrl: string
  ): Promise<string | null> => {
    const result = await settingsApi.uploadAvatar(blob, fallbackDataUrl);
    const nextUrl = result?.avatarUrl ?? fallbackDataUrl;
    if (effectiveProfile) {
      setOptimisticSettings((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                avatarUrl: nextUrl,
              },
            }
          : prev
      );
    }
    syncGlobalUser({ avatarUrl: nextUrl });
    await appCtx?.refreshUser?.();
    return nextUrl;
  };

  const handleRemoveAvatar = async (): Promise<void> => {
    await settingsApi.removeAvatar();
    if (effectiveProfile) {
      setOptimisticSettings((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                avatarUrl: null,
              },
            }
          : prev
      );
    }
    syncGlobalUser({ avatarUrl: null });
    await appCtx?.refreshUser?.();
  };

  const handlePasswordChanged = async () => {
    if (appCtx?.isAuthenticated && appCtx?.logout) {
      pushToast("success", "Please log in with your new password");
      await appCtx.logout();
    }
  };

  const handleSaveStudyPreferences = async (
    _prefs: StudyPreferencesSettings,
    slots: AvailabilityBlock[]
  ) => {
    await saveAvailability(slots);
  };

  const handleSavePomodoro = async (next: PomodoroSettings) => {
    await saveWithFirstTimeDefaults({
      pomodoro: toServerPomodoroPayload(next),
    });
  };

  const handleAutoSavePrivacy = (
    partial: Partial<PrivacyGamificationSettings>,
    fieldKey: string
  ) => {
    triggerAutoSave("privacy", partial, fieldKey);
  };

  const handleAutoSaveLanguageRegion = (
    partial: Partial<LanguageRegionSettings>,
    fieldKey: string
  ) => {
    triggerAutoSave("languageRegion", partial, fieldKey);
  };

  const handleLanguageChange = (nextLang: "en" | "ar") => {
    setSettingsLanguage(nextLang);
    if (appCtx?.setLang) {
      appCtx.setLang(nextLang);
    }
    triggerAutoSave("languageRegion", { language: nextLang }, "language");
  };

  const totalWeeklyHours = useMemo(() => {
    if (!settings?.availability) return 0;
    let count = 0;
    for (const b of settings.availability) {
      const start = parseInt(b.startTime.split(":")[0] ?? "", 10);
      const end = parseInt(b.endTime.split(":")[0] ?? "", 10);
      if (!isNaN(start) && !isNaN(end) && end > start) {
        count += end - start;
      } else if (!isNaN(start)) {
        count += 1;
      }
    }
    return count;
  }, [settings?.availability]);

  const sectionSummaries = useMemo<Record<SettingsTabId, string>>(() => {
    return {
      profile: settings?.profile?.displayName
        ? `${settings.profile.displayName} • ${settings.profile.email || "Verified"}`
        : t("profile.cardDescription"),
      study: `${totalWeeklyHours} hrs/week available`,
      pomodoro: "Focus, breaks, auto-start & sound alerts",
      privacy: `${activeLanguage === "ar" ? "العربية" : "English"} • ${
        settings?.privacy?.showOnLeaderboards
          ? "Visible on leaderboard"
          : "Hidden from leaderboard"
      }`,
    };
  }, [settings, totalWeeklyHours, activeLanguage, t]);

  const activeFormId = useMemo(() => {
    if (activeTab === "profile") return "profile-form";
    if (activeTab === "study") return "study-preferences-form";
    return undefined;
  }, [activeTab]);

  const renderActiveTabContent = () => {
    if (isLoading || !settings) {
      return <SettingsSkeletonLoader />;
    }

    if (error) {
      return (
        <div
          role="alert"
          className="rounded-[16px] border border-red-200 bg-white p-6 text-center"
        >
          <p className="text-sm font-semibold text-red-700">{error}</p>
          <button
            type="button"
            onClick={refresh}
            className="mt-3 rounded-[12px] bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Retry
          </button>
        </div>
      );
    }

    switch (activeTab) {
      case "profile":
        return (
          <div className="space-y-6">
            <ProfileSection
              profile={effectiveProfile ?? settings.profile}
              isRtl={isRtl}
              onSaveProfile={handleSaveProfile}
              onUploadAvatar={handleUploadAvatar}
              onRemoveAvatar={handleRemoveAvatar}
              onDirtyChange={setSectionDirty}
              onShowToast={pushToast}
            />
            <SecuritySection
              onDirtyChange={setSectionDirty}
              onShowToast={pushToast}
              onPasswordChanged={handlePasswordChanged}
            />
          </div>
        );

      case "study":
        return (
          <div className="space-y-6">
            <StudyPreferencesSection
              studyPreferences={settings.studyPreferences}
              availability={settings.availability}
              timeFormat={settings.languageRegion.timeFormat}
              firstDayOfWeek={settings.languageRegion.firstDayOfWeek}
              onSaveStudyPreferences={handleSaveStudyPreferences}
              onDirtyChange={setSectionDirty}
              onShowToast={pushToast}
            />
            <CoursesSection
              courses={courses}
              onUpdateExamDate={async (courseId, examDate) => {
                await updateCourseExamDate(courseId, examDate);
              }}
              onLeaveChallenge={leaveCourseChallenge}
              onShowToast={pushToast}
            />
          </div>
        );

      case "pomodoro":
        return (
          <PomodoroSettingsSection
            onDirtyChange={setSectionDirty}
            onShowToast={pushToast}
            onSavePomodoro={handleSavePomodoro}
          />
        );

      case "privacy":
        return (
          <div className="space-y-6">
            <PrivacySection
              privacy={settings.privacy}
              darkModeEnabled={isDarkMode}
              onToggleDarkMode={handleToggleDarkMode}
              themeMode={activeThemeMode}
              onChangeThemeMode={handleChangeThemeMode}
              onAutoSavePrivacy={handleAutoSavePrivacy}
            />
            <LanguageSection
              languageRegion={{
                ...settings.languageRegion,
                language: activeLanguage,
              }}
              isRtl={isRtl}
              onChangeLanguage={handleLanguageChange}
              onAutoSaveLanguageRegion={handleAutoSaveLanguageRegion}
            />
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="sg-settings-root">
      <SettingsLayout
        activeTab={activeTab}
        dirtyTabs={dirtyTabs}
        onSelectTab={handleSelectTab}
        isRtl={isRtl}
        isMobileListView={isMobileListView}
        onNavigateToSection={handleMobileNavigateToSection}
        onNavigateBack={handleMobileNavigateBack}
        sectionSummaries={sectionSummaries}
        activeFormId={activeFormId}
      >
        {renderActiveTabContent()}
      </SettingsLayout>

      <ConfirmModal
        isOpen={pendingTabTarget !== null}
        title={t("unsavedModal.title")}
        description={t("unsavedModal.description")}
        confirmLabel={t("unsavedModal.discard")}
        cancelLabel={t("unsavedModal.stay")}
        variant="warning"
        onConfirm={handleConfirmDiscardTabChanges}
        onCancel={() => setPendingTabTarget(null)}
      />

      <ConfirmModal
        isOpen={pendingBackModal}
        title={t("unsavedModal.title")}
        description={t("unsavedModal.description")}
        confirmLabel={t("unsavedModal.discard")}
        cancelLabel={t("unsavedModal.stay")}
        variant="warning"
        onConfirm={handleConfirmDiscardBack}
        onCancel={() => setPendingBackModal(false)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export function SettingsPage(props: SettingsPageProps = {}) {
  return (
    <I18nextProvider i18n={settingsI18n}>
      <SettingsPageContent {...props} />
    </I18nextProvider>
  );
}

export default SettingsPage;
