import { useCallback, useEffect, useState } from "react";
import type { ServerPomodoroSettings } from "../constants/settingsConstants";

export const POMODORO_SETTINGS_STORAGE_KEY = "pomodoroSettings";
const POMODORO_SETTINGS_EVENT = "sg-pomodoro-settings-updated";

export const POMODORO_LIMITS = {
  FOCUS_MIN: 1,
  FOCUS_MAX: 120,
  SHORT_BREAK_MIN: 1,
  SHORT_BREAK_MAX: 30,
  LONG_BREAK_MIN: 5,
  LONG_BREAK_MAX: 60,
  SESSIONS_MIN: 2,
  SESSIONS_MAX: 8,
  VOLUME_MIN: 0,
  VOLUME_MAX: 100,
} as const;

export interface PomodoroSettings extends ServerPomodoroSettings {
  browserNotifications: boolean;
}

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  autoStartBreaks: false,
  autoStartNextFocus: false,
  soundEnabled: true,
  soundVolume: 70,
  browserNotifications: false,
};

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function clampPomodoroSettings(
  raw: Partial<PomodoroSettings> | null | undefined
): PomodoroSettings {
  return {
    focusMinutes: clampInt(
      raw?.focusMinutes,
      POMODORO_LIMITS.FOCUS_MIN,
      POMODORO_LIMITS.FOCUS_MAX,
      DEFAULT_POMODORO_SETTINGS.focusMinutes
    ),
    shortBreakMinutes: clampInt(
      raw?.shortBreakMinutes,
      POMODORO_LIMITS.SHORT_BREAK_MIN,
      POMODORO_LIMITS.SHORT_BREAK_MAX,
      DEFAULT_POMODORO_SETTINGS.shortBreakMinutes
    ),
    longBreakMinutes: clampInt(
      raw?.longBreakMinutes,
      POMODORO_LIMITS.LONG_BREAK_MIN,
      POMODORO_LIMITS.LONG_BREAK_MAX,
      DEFAULT_POMODORO_SETTINGS.longBreakMinutes
    ),
    sessionsBeforeLongBreak: clampInt(
      raw?.sessionsBeforeLongBreak,
      POMODORO_LIMITS.SESSIONS_MIN,
      POMODORO_LIMITS.SESSIONS_MAX,
      DEFAULT_POMODORO_SETTINGS.sessionsBeforeLongBreak
    ),
    autoStartBreaks:
      typeof raw?.autoStartBreaks === "boolean"
        ? raw.autoStartBreaks
        : DEFAULT_POMODORO_SETTINGS.autoStartBreaks,
    autoStartNextFocus:
      typeof raw?.autoStartNextFocus === "boolean"
        ? raw.autoStartNextFocus
        : DEFAULT_POMODORO_SETTINGS.autoStartNextFocus,
    soundEnabled:
      typeof raw?.soundEnabled === "boolean"
        ? raw.soundEnabled
        : DEFAULT_POMODORO_SETTINGS.soundEnabled,
    soundVolume: clampInt(
      raw?.soundVolume,
      POMODORO_LIMITS.VOLUME_MIN,
      POMODORO_LIMITS.VOLUME_MAX,
      DEFAULT_POMODORO_SETTINGS.soundVolume
    ),
    browserNotifications:
      typeof raw?.browserNotifications === "boolean"
        ? raw.browserNotifications
        : DEFAULT_POMODORO_SETTINGS.browserNotifications,
  };
}

export function toServerPomodoroPayload(
  settings: PomodoroSettings
): ServerPomodoroSettings {
  return {
    focusMinutes: settings.focusMinutes,
    shortBreakMinutes: settings.shortBreakMinutes,
    longBreakMinutes: settings.longBreakMinutes,
    sessionsBeforeLongBreak: settings.sessionsBeforeLongBreak,
    autoStartBreaks: settings.autoStartBreaks,
    autoStartNextFocus: settings.autoStartNextFocus,
    soundEnabled: settings.soundEnabled,
    soundVolume: settings.soundVolume,
  };
}

export function readPomodoroSettings(): PomodoroSettings {
  if (typeof window === "undefined") return DEFAULT_POMODORO_SETTINGS;
  try {
    const raw = localStorage.getItem(POMODORO_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_POMODORO_SETTINGS;
    return clampPomodoroSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_POMODORO_SETTINGS;
  }
}

export function writePomodoroSettings(
  next: PomodoroSettings
): PomodoroSettings {
  const sanitized = clampPomodoroSettings(next);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(
        POMODORO_SETTINGS_STORAGE_KEY,
        JSON.stringify(sanitized)
      );
      window.dispatchEvent(
        new CustomEvent<PomodoroSettings>(POMODORO_SETTINGS_EVENT, {
          detail: sanitized,
        })
      );
    } catch {
      // ignore storage errors
    }
  }
  return sanitized;
}

/**
 * Updates the localStorage cache with server-persisted Pomodoro settings
 * while preserving this device's local `browserNotifications` preference.
 */
export function cacheServerPomodoroSettings(
  serverPomodoro: ServerPomodoroSettings
): PomodoroSettings {
  const currentLocal = readPomodoroSettings();
  return writePomodoroSettings({
    ...serverPomodoro,
    browserNotifications: currentLocal.browserNotifications,
  });
}

export function usePomodoroSettings() {
  const [settings, setSettings] = useState<PomodoroSettings>(
    readPomodoroSettings
  );

  useEffect(() => {
    const handleCustom = (e: Event) => {
      const detail = (e as CustomEvent<PomodoroSettings>).detail;
      if (detail) {
        setSettings(clampPomodoroSettings(detail));
      } else {
        setSettings(readPomodoroSettings());
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === POMODORO_SETTINGS_STORAGE_KEY) {
        setSettings(readPomodoroSettings());
      }
    };

    window.addEventListener(POMODORO_SETTINGS_EVENT, handleCustom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(POMODORO_SETTINGS_EVENT, handleCustom);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const saveSettings = useCallback((next: PomodoroSettings) => {
    const saved = writePomodoroSettings(next);
    setSettings(saved);
    return saved;
  }, []);

  const resetSettings = useCallback(() => {
    const saved = writePomodoroSettings(DEFAULT_POMODORO_SETTINGS);
    setSettings(saved);
    return saved;
  }, []);

  return { settings, saveSettings, resetSettings };
}
