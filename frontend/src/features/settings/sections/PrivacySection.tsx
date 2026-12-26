import React from "react";
import { useTranslation } from "react-i18next";
import { Sun, Moon, Clock } from "lucide-react";
import type { ThemeMode } from "@/lib/app-state";
import { SettingsCard } from "../components/SettingsCard";
import { SettingRow } from "../components/SettingRow";
import { ToggleSwitch } from "../components/ToggleSwitch";
import type { PrivacyGamificationSettings } from "../constants/settingsConstants";

export interface PrivacySectionProps {
  privacy: PrivacyGamificationSettings;
  darkModeEnabled?: boolean | undefined;
  onToggleDarkMode?: (() => void) | undefined;
  themeMode?: ThemeMode | undefined;
  onChangeThemeMode?: ((mode: ThemeMode) => void) | undefined;
  onAutoSavePrivacy: (
    partial: Partial<PrivacyGamificationSettings>,
    fieldKey: string
  ) => void;
}

/**
 * Shows only active privacy & appearance controls:
 * leaderboard visibility (backed by students.show_in_community_lists) and theme mode.
 * Alias, sound, animation, and Genie mascot reaction toggles are hidden until consumed.
 */
export function PrivacySection({
  privacy,
  darkModeEnabled = false,
  onToggleDarkMode,
  themeMode,
  onChangeThemeMode,
  onAutoSavePrivacy,
}: PrivacySectionProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      {/* 1. Leaderboards & Privacy Card */}
      <SettingsCard
        title={t("privacy.leaderboardCardTitle")}
        description={t("privacy.leaderboardCardDescription")}
      >
        <SettingRow
          id="privacy-show-leaderboard"
          label={t("privacy.showLeaderboardLabel")}
          helperText={t("privacy.showLeaderboardHelper")}
        >
          <ToggleSwitch
            id="privacy-show-leaderboard"
            checked={privacy.showOnLeaderboards}
            onChange={(val) =>
              onAutoSavePrivacy(
                { showOnLeaderboards: val },
                "showOnLeaderboards"
              )
            }
            ariaLabel={t("privacy.showLeaderboardLabel")}
          />
        </SettingRow>
      </SettingsCard>

      {/* 2. Appearance Card */}
      <SettingsCard
        title={t("privacy.experienceCardTitle")}
        description={t("privacy.experienceCardDescription")}
      >
        <SettingRow
          id="privacy-dark-mode-toggle"
          label={t("privacy.darkModeLabel")}
          helperText={
            themeMode === "auto"
              ? t("privacy.darkModeAutoHelper")
              : t("privacy.darkModeHelper")
          }
        >
          {onChangeThemeMode ? (
            <div
              role="radiogroup"
              aria-label={t("privacy.darkModeLabel")}
              className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800/80"
            >
              {(
                [
                  { id: "light", label: t("privacy.themeModeLight"), Icon: Sun },
                  { id: "dark", label: t("privacy.themeModeDark"), Icon: Moon },
                  { id: "auto", label: t("privacy.themeModeAuto"), Icon: Clock },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active =
                  (themeMode ?? (darkModeEnabled ? "dark" : "light")) === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeThemeMode(id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <ToggleSwitch
              id="privacy-dark-mode-toggle"
              checked={darkModeEnabled}
              onChange={() => onToggleDarkMode?.()}
              ariaLabel={t("privacy.darkModeLabel")}
            />
          )}
        </SettingRow>
      </SettingsCard>
    </div>
  );
}
