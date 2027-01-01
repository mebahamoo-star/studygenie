import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Save } from "lucide-react";
import { SettingsCard } from "../components/SettingsCard";
import { AvailabilityGrid } from "../components/AvailabilityGrid";
import {
  AVAILABILITY_DAYS,
  MAX_DAILY_AVAILABILITY_HOURS,
  type AvailabilityBlock,
  type DayOfWeekKey,
  type SectionId,
  type StudyPreferencesSettings,
} from "../constants/settingsConstants";

export interface StudyPreferencesSectionProps {
  studyPreferences: StudyPreferencesSettings;
  availability: AvailabilityBlock[];
  timeFormat: "12h" | "24h";
  firstDayOfWeek: "SUNDAY" | "SATURDAY" | "MONDAY";
  onSaveStudyPreferences: (
    prefs: StudyPreferencesSettings,
    slots: AvailabilityBlock[]
  ) => Promise<void>;
  onDirtyChange: (section: SectionId, isDirty: boolean) => void;
  onShowToast: (type: "success" | "error", message: string) => void;
}

function serializeBlocksSignature(blocks: AvailabilityBlock[]): string {
  return [...blocks]
    .map((b) => `${b.dayOfWeek}:${b.startTime}-${b.endTime}`)
    .sort()
    .join("|");
}

function findDayExceedingMax(blocks: AvailabilityBlock[]): DayOfWeekKey | null {
  const hoursByDay: Partial<Record<DayOfWeekKey, number>> = {};
  for (const b of blocks) {
    const start = parseInt(b.startTime.split(":")[0] ?? "", 10);
    const end = parseInt(b.endTime.split(":")[0] ?? "", 10);
    const duration =
      !isNaN(start) && !isNaN(end) && end > start ? end - start : 1;
    hoursByDay[b.dayOfWeek] = (hoursByDay[b.dayOfWeek] ?? 0) + duration;
  }
  for (const day of AVAILABILITY_DAYS) {
    if ((hoursByDay[day] ?? 0) > MAX_DAILY_AVAILABILITY_HOURS) {
      return day;
    }
  }
  return null;
}

/**
 * Shows weekly availability (used as the default schedule when generating plans).
 * Daily goal and survival mode controls are hidden until backend/AI consumers exist.
 */
export function StudyPreferencesSection({
  studyPreferences,
  availability,
  timeFormat,
  firstDayOfWeek,
  onSaveStudyPreferences,
  onDirtyChange,
  onShowToast,
}: StudyPreferencesSectionProps) {
  const { t } = useTranslation();
  const [draftAvailability, setDraftAvailability] =
    useState<AvailabilityBlock[]>(availability);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDraftAvailability(availability);
  }, [availability]);

  const isAvailabilityDirty = useMemo(() => {
    return (
      serializeBlocksSignature(draftAvailability) !==
      serializeBlocksSignature(availability)
    );
  }, [draftAvailability, availability]);

  useEffect(() => {
    onDirtyChange("studyPreferences", isAvailabilityDirty);
    return () => onDirtyChange("studyPreferences", false);
  }, [isAvailabilityDirty, onDirtyChange]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const invalidDay = findDayExceedingMax(draftAvailability);
    if (invalidDay) {
      onShowToast(
        "error",
        t("study.maxDailyHoursError", {
          day: t(`study.days.${invalidDay}`),
          max: MAX_DAILY_AVAILABILITY_HOURS,
        })
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSaveStudyPreferences(studyPreferences, draftAvailability);
      onDirtyChange("studyPreferences", false);
      onShowToast("success", t("toasts.studyPrefsSaved"));
    } catch (err: any) {
      onShowToast("error", err?.message || t("toasts.saveError"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      id="study-preferences-form"
      onSubmit={handleSubmit}
      className="space-y-6"
      noValidate
    >
      <SettingsCard
        title={t("study.availabilityCardTitle")}
        description={t("study.availabilityCardDescription")}
        footer={
          <button
            type="submit"
            disabled={!isAvailabilityDirty || isSaving}
            className="inline-flex items-center gap-2 rounded-[12px] bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{isSaving ? t("page.saving") : t("page.saveChanges")}</span>
          </button>
        }
      >
        <AvailabilityGrid
          value={draftAvailability}
          onChange={setDraftAvailability}
          timeFormat={timeFormat}
          firstDayOfWeek={firstDayOfWeek}
          onCopyMondayToast={() =>
            onShowToast("success", t("toasts.mondayCopied"))
          }
          onClearAllToast={() =>
            onShowToast("success", t("toasts.gridCleared"))
          }
        />
      </SettingsCard>
    </form>
  );
}
