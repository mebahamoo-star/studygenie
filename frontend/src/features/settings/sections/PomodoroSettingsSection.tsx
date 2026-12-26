import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bell,
  Loader2,
  RotateCcw,
  Save,
  Timer,
  Volume2,
} from "lucide-react";
import { SettingsCard } from "../components/SettingsCard";
import { SettingRow } from "../components/SettingRow";
import { NumericStepper } from "../components/NumericStepper";
import { ToggleSwitch } from "../components/ToggleSwitch";
import {
  DEFAULT_POMODORO_SETTINGS,
  POMODORO_LIMITS,
  usePomodoroSettings,
  type PomodoroSettings,
} from "../hooks/usePomodoroSettings";
import type { SectionId } from "../constants/settingsConstants";
import { cn } from "@/lib/utils";

const FOCUS_PRESETS = [15, 25, 45, 60, 90] as const;

export interface PomodoroSettingsSectionProps {
  onDirtyChange: (section: SectionId, isDirty: boolean) => void;
  onShowToast: (type: "success" | "error", message: string) => void;
  onSavePomodoro?: ((settings: PomodoroSettings) => Promise<void>) | undefined;
}

export function PomodoroSettingsSection({
  onDirtyChange,
  onShowToast,
  onSavePomodoro,
}: PomodoroSettingsSectionProps) {
  const { settings, saveSettings } = usePomodoroSettings();
  const [draft, setDraft] = useState<PomodoroSettings>(settings);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const errors = useMemo(() => {
    const errs: Partial<Record<keyof PomodoroSettings, string>> = {};
    if (
      !Number.isInteger(draft.focusMinutes) ||
      draft.focusMinutes < POMODORO_LIMITS.FOCUS_MIN ||
      draft.focusMinutes > POMODORO_LIMITS.FOCUS_MAX
    ) {
      errs.focusMinutes = `Must be an integer between ${POMODORO_LIMITS.FOCUS_MIN} and ${POMODORO_LIMITS.FOCUS_MAX}`;
    }
    if (
      !Number.isInteger(draft.shortBreakMinutes) ||
      draft.shortBreakMinutes < POMODORO_LIMITS.SHORT_BREAK_MIN ||
      draft.shortBreakMinutes > POMODORO_LIMITS.SHORT_BREAK_MAX
    ) {
      errs.shortBreakMinutes = `Must be an integer between ${POMODORO_LIMITS.SHORT_BREAK_MIN} and ${POMODORO_LIMITS.SHORT_BREAK_MAX}`;
    }
    if (
      !Number.isInteger(draft.longBreakMinutes) ||
      draft.longBreakMinutes < POMODORO_LIMITS.LONG_BREAK_MIN ||
      draft.longBreakMinutes > POMODORO_LIMITS.LONG_BREAK_MAX
    ) {
      errs.longBreakMinutes = `Must be an integer between ${POMODORO_LIMITS.LONG_BREAK_MIN} and ${POMODORO_LIMITS.LONG_BREAK_MAX}`;
    }
    if (
      !Number.isInteger(draft.sessionsBeforeLongBreak) ||
      draft.sessionsBeforeLongBreak < POMODORO_LIMITS.SESSIONS_MIN ||
      draft.sessionsBeforeLongBreak > POMODORO_LIMITS.SESSIONS_MAX
    ) {
      errs.sessionsBeforeLongBreak = `Must be an integer between ${POMODORO_LIMITS.SESSIONS_MIN} and ${POMODORO_LIMITS.SESSIONS_MAX}`;
    }
    return errs;
  }, [draft]);

  const hasErrors = Object.keys(errors).length > 0;

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings]
  );

  useEffect(() => {
    onDirtyChange("pomodoro", isDirty);
    return () => onDirtyChange("pomodoro", false);
  }, [isDirty, onDirtyChange]);

  const handleToggleBrowserNotifications = async (enabled: boolean) => {
    if (enabled && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        try {
          const permission = await Notification.requestPermission();
          if (permission !== "granted") {
            onShowToast("error", "Browser notification permission was not granted.");
            setDraft((prev) => ({ ...prev, browserNotifications: false }));
            return;
          }
        } catch {
          onShowToast("error", "Could not request notification permission.");
          return;
        }
      } else if (Notification.permission === "denied") {
        onShowToast(
          "error",
          "Browser notifications are blocked in your browser settings."
        );
        return;
      }
    }
    setDraft((prev) => ({ ...prev, browserNotifications: enabled }));
  };

  const handleSave = async () => {
    if (hasErrors || !isDirty || isSaving) return;
    setIsSaving(true);
    try {
      if (onSavePomodoro) {
        await onSavePomodoro(draft);
      }
      const saved = saveSettings(draft);
      setDraft(saved);
      onDirtyChange("pomodoro", false);
      onShowToast("success", "Pomodoro settings saved ✅");
    } catch (err: any) {
      onShowToast("error", err?.message || "Failed to save Pomodoro settings");
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_POMODORO_SETTINGS);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/pomodoro"
          className="inline-flex items-center gap-1.5 rounded-[12px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted"
        >
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
          <span>Back to Pomodoro</span>
        </Link>
      </div>

      <SettingsCard
        title="Pomodoro Timer"
        description="Customize focus rounds, break durations, automation, and alerts."
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 rounded-[12px] border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset to defaults</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={!isDirty || hasErrors || isSaving}
              className="inline-flex items-center gap-2 rounded-[12px] bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isSaving ? "Saving..." : "Save changes"}</span>
            </button>
          </div>
        }
      >
        {/* Live Preview */}
        <div className="py-4">
          <div className="flex items-center gap-2.5 rounded-[12px] border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 text-xs font-medium text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
            <Timer className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>
              <strong>{draft.focusMinutes} min</strong> focus →{" "}
              <strong>{draft.shortBreakMinutes} min</strong> break (long break of{" "}
              <strong>{draft.longBreakMinutes} min</strong> after every{" "}
              <strong>{draft.sessionsBeforeLongBreak}</strong> sessions)
            </span>
          </div>
        </div>

        {/* Focus Duration */}
        <SettingRow
          id="pomo-focus-duration"
          label="Focus duration"
          helperText="Length of each deep-work focus session (1–120 min)."
          error={errors.focusMinutes}
        >
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <NumericStepper
              id="pomo-focus-duration"
              ariaLabel="Focus duration in minutes"
              value={draft.focusMinutes}
              min={POMODORO_LIMITS.FOCUS_MIN}
              max={POMODORO_LIMITS.FOCUS_MAX}
              step={1}
              unit="min"
              onChange={(val) =>
                setDraft((prev) => ({ ...prev, focusMinutes: val }))
              }
            />
            <div className="flex flex-wrap gap-1.5">
              {FOCUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, focusMinutes: preset }))
                  }
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                    draft.focusMinutes === preset
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-indigo-400 dark:border-border dark:bg-card dark:text-muted-foreground"
                  )}
                >
                  {preset}m
                </button>
              ))}
            </div>
          </div>
        </SettingRow>

        {/* Short Break */}
        <SettingRow
          id="pomo-short-break"
          label="Short break"
          helperText="Rest duration between focus rounds (1–30 min)."
          error={errors.shortBreakMinutes}
        >
          <NumericStepper
            id="pomo-short-break"
            ariaLabel="Short break duration in minutes"
            value={draft.shortBreakMinutes}
            min={POMODORO_LIMITS.SHORT_BREAK_MIN}
            max={POMODORO_LIMITS.SHORT_BREAK_MAX}
            step={1}
            unit="min"
            onChange={(val) =>
              setDraft((prev) => ({ ...prev, shortBreakMinutes: val }))
            }
          />
        </SettingRow>

        {/* Long Break */}
        <SettingRow
          id="pomo-long-break"
          label="Long break"
          helperText="Extended milestone rest duration (5–60 min)."
          error={errors.longBreakMinutes}
        >
          <NumericStepper
            id="pomo-long-break"
            ariaLabel="Long break duration in minutes"
            value={draft.longBreakMinutes}
            min={POMODORO_LIMITS.LONG_BREAK_MIN}
            max={POMODORO_LIMITS.LONG_BREAK_MAX}
            step={1}
            unit="min"
            onChange={(val) =>
              setDraft((prev) => ({ ...prev, longBreakMinutes: val }))
            }
          />
        </SettingRow>

        {/* Sessions Before Long Break */}
        <SettingRow
          id="pomo-sessions-count"
          label="Sessions before long break"
          helperText="Number of focus rounds before unlocking a long break (2–8)."
          error={errors.sessionsBeforeLongBreak}
        >
          <NumericStepper
            id="pomo-sessions-count"
            ariaLabel="Sessions before long break"
            value={draft.sessionsBeforeLongBreak}
            min={POMODORO_LIMITS.SESSIONS_MIN}
            max={POMODORO_LIMITS.SESSIONS_MAX}
            step={1}
            unit="sessions"
            onChange={(val) =>
              setDraft((prev) => ({ ...prev, sessionsBeforeLongBreak: val }))
            }
          />
        </SettingRow>

        {/* Auto-start breaks */}
        <SettingRow
          id="pomo-auto-break"
          label="Auto-start breaks"
          helperText="Automatically begin the break timer when a focus round finishes."
        >
          <ToggleSwitch
            id="pomo-auto-break"
            ariaLabel="Auto-start breaks"
            checked={draft.autoStartBreaks}
            onChange={(checked) =>
              setDraft((prev) => ({ ...prev, autoStartBreaks: checked }))
            }
          />
        </SettingRow>

        {/* Auto-start next focus */}
        <SettingRow
          id="pomo-auto-focus"
          label="Auto-start next focus session"
          helperText="Automatically start the next focus round after a break ends."
        >
          <ToggleSwitch
            id="pomo-auto-focus"
            ariaLabel="Auto-start next focus session"
            checked={draft.autoStartNextFocus}
            onChange={(checked) =>
              setDraft((prev) => ({ ...prev, autoStartNextFocus: checked }))
            }
          />
        </SettingRow>

        {/* Sound & Volume */}
        <SettingRow
          id="pomo-sound"
          label="Sound when session ends"
          helperText="Play an audio chime when a focus round or break completes."
        >
          <div className="flex flex-col items-start gap-2.5 sm:items-end">
            <ToggleSwitch
              id="pomo-sound"
              ariaLabel="Sound when session ends"
              checked={draft.soundEnabled}
              onChange={(checked) =>
                setDraft((prev) => ({ ...prev, soundEnabled: checked }))
              }
            />
            {draft.soundEnabled && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-muted-foreground">
                <Volume2 className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draft.soundVolume}
                  aria-label="Pomodoro sound volume"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      soundVolume: Number(e.target.value),
                    }))
                  }
                  className="h-1.5 w-28 accent-indigo-600 cursor-pointer"
                />
                <span className="w-8 text-right tabular-nums font-semibold">
                  {draft.soundVolume}%
                </span>
              </div>
            )}
          </div>
        </SettingRow>

        {/* Browser notifications */}
        <SettingRow
          id="pomo-browser-notif"
          label="Browser notification when session ends"
          helperText="Show a desktop notification when a focus or break timer finishes."
        >
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <ToggleSwitch
              id="pomo-browser-notif"
              ariaLabel="Browser notification when session ends"
              checked={draft.browserNotifications}
              onChange={handleToggleBrowserNotifications}
            />
          </div>
        </SettingRow>
      </SettingsCard>
    </div>
  );
}
