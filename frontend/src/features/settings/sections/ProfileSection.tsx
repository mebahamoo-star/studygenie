import React, { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import {
  Camera,
  Crop,
  GraduationCap,
  Landmark,
  Loader2,
  Lock,
  Save,
  Trash2,
} from "lucide-react";
import { SettingsCard } from "../components/SettingsCard";
import { SettingRow } from "../components/SettingRow";
import {
  AvatarCropModal,
  type CroppedAvatarResult,
} from "../components/AvatarCropModal";
import { UserAvatar } from "@/components/UserAvatar";
import {
  createProfileSchema,
  type ProfileFormValues,
} from "../schemas/settingsSchemas";
import {
  MAX_AVATAR_SIZE_BYTES,
  UNIVERSITIES_CATALOG,
  type ProfileSettings,
  type SectionId,
} from "../constants/settingsConstants";
import type { NormalizedApiError } from "../api/axiosClient";

export interface ProfileSectionProps {
  profile: ProfileSettings;
  isRtl: boolean;
  onSaveProfile: (updated: ProfileSettings) => Promise<void>;
  onUploadAvatar?: (blob: Blob, fallbackDataUrl: string) => Promise<string | null>;
  onRemoveAvatar?: () => Promise<void>;
  onDirtyChange: (section: SectionId, isDirty: boolean) => void;
  onShowToast: (type: "success" | "error", message: string) => void;
}

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

export function ProfileSection({
  profile,
  isRtl,
  onSaveProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onDirtyChange,
  onShowToast,
}: ProfileSectionProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawUploadSrc, setRawUploadSrc] = useState<string | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [isAvatarBusy, setIsAvatarBusy] = useState(false);

  const schema = useMemo(() => createProfileSchema(t), [t]);

  const {
    handleSubmit,
    watch,
    setValue,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
    },
  });

  useEffect(() => {
    reset({
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
    });
  }, [profile.displayName, profile.avatarUrl, reset]);

  const currentAvatarUrl = watch("avatarUrl");
  const currentDisplayName = watch("displayName");

  const hasChanges = useMemo(() => {
    const trimmedCurrent = (currentDisplayName ?? "").trim();
    const trimmedSaved = (profile.displayName ?? "").trim();
    const nameChanged =
      trimmedCurrent.length > 0 && trimmedCurrent !== trimmedSaved;
    const avatarChanged = currentAvatarUrl !== profile.avatarUrl;
    return nameChanged || avatarChanged;
  }, [currentDisplayName, profile.displayName, currentAvatarUrl, profile.avatarUrl]);

  useEffect(() => {
    onDirtyChange("profile", hasChanges);
    return () => onDirtyChange("profile", false);
  }, [hasChanges, onDirtyChange]);

  const resolvedAcademicAffiliation = useMemo(() => {
    const uni = UNIVERSITIES_CATALOG.find((u) => u.id === profile.universityId);
    const col = uni?.colleges.find((c) => c.id === profile.collegeId);
    return {
      universityLabel: uni
        ? isRtl
          ? uni.nameAr
          : uni.nameEn
        : profile.universityId || "—",
      collegeLabel: col
        ? isRtl
          ? col.nameAr
          : col.nameEn
        : profile.collegeId || "—",
    };
  }, [profile.universityId, profile.collegeId, isRtl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type.toLowerCase())) {
      onShowToast(
        "error",
        isRtl
          ? "يرجى اختيار صورة بصيغة PNG أو JPG أو WebP فقط."
          : "Only PNG, JPG, and WebP images are allowed.",
      );
      return;
    }

    if (file.size > MAX_AVATAR_SIZE_BYTES) {
      onShowToast("error", t("validation.invalidSize"));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setRawUploadSrc(reader.result);
        setIsCropModalOpen(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyCroppedAvatar = async (result: CroppedAvatarResult) => {
    if (onUploadAvatar) {
      setIsAvatarBusy(true);
      try {
        const uploadedUrl = await onUploadAvatar(result.blob, result.dataUrl);
        const nextUrl = uploadedUrl ?? result.dataUrl;
        setValue("avatarUrl", nextUrl, {
          shouldDirty: false,
          shouldValidate: true,
        });
        setIsCropModalOpen(false);
        setRawUploadSrc(null);
        onShowToast(
          "success",
          isRtl ? "تم تحديث الصورة الشخصية ✅" : "Profile photo updated ✅",
        );
      } catch (err) {
        const apiErr = err as NormalizedApiError;
        onShowToast(
          "error",
          apiErr.message ||
            (isRtl ? "تعذر رفع الصورة الشخصية." : "Failed to upload profile photo."),
        );
      } finally {
        setIsAvatarBusy(false);
      }
      return;
    }

    setValue("avatarUrl", result.dataUrl, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setIsCropModalOpen(false);
  };

  const handleRemoveAvatar = async () => {
    if (onRemoveAvatar) {
      setIsAvatarBusy(true);
      try {
        await onRemoveAvatar();
        setValue("avatarUrl", null, {
          shouldDirty: false,
          shouldValidate: true,
        });
        setRawUploadSrc(null);
        onShowToast(
          "success",
          isRtl ? "تمت إزالة الصورة الشخصية" : "Profile photo removed",
        );
      } catch (err) {
        const apiErr = err as NormalizedApiError;
        onShowToast(
          "error",
          apiErr.message ||
            (isRtl ? "تعذر إزالة الصورة الشخصية." : "Failed to remove profile photo."),
        );
      } finally {
        setIsAvatarBusy(false);
      }
      return;
    }

    setValue("avatarUrl", null, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setRawUploadSrc(null);
  };

  const onSubmit = async (values: ProfileFormValues) => {
    const trimmedName = values.displayName.trim();
    try {
      await onSaveProfile({
        ...profile,
        displayName: trimmedName,
        universityId: profile.universityId,
        collegeId: profile.collegeId,
        avatarUrl: values.avatarUrl,
      });
      reset({
        displayName: trimmedName,
        avatarUrl: values.avatarUrl,
      });
      onDirtyChange("profile", false);
      onShowToast("success", "Profile updated ✅");
    } catch (err) {
      const apiErr = err as NormalizedApiError;
      if (apiErr.fieldErrors) {
        Object.entries(apiErr.fieldErrors).forEach(([field, msg]) => {
          setError(field as keyof ProfileFormValues, { message: msg });
        });
      }
      onShowToast("error", apiErr.message || t("toasts.saveError"));
    }
  };

  const initials = useMemo(() => {
    const parts = (currentDisplayName || "SG").trim().split(/\s+/);
    return parts
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  }, [currentDisplayName]);

  return (
    <form
      id="profile-form"
      onSubmit={handleSubmit(onSubmit)}
      className="space-y-6"
      noValidate
    >
      {/* Card 1: Personal Identity & Avatar */}
      <SettingsCard
        title={t("profile.cardTitle")}
        description={t("profile.cardDescription")}
        footer={
          <button
            type="submit"
            disabled={!hasChanges || isSubmitting}
            className="inline-flex items-center gap-2 rounded-[12px] bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isSubmitting ? t("page.saving") : t("page.saveChanges")}
            </span>
          </button>
        }
      >
        {/* Avatar Row */}
        <SettingRow
          label={t("profile.avatarLabel")}
          helperText={t("profile.avatarHelper")}
        >
          <div className="flex flex-wrap items-center gap-3">
            <UserAvatar
              avatarUrl={currentAvatarUrl}
              name={currentDisplayName}
              alt={currentDisplayName}
              className="h-14 w-14 border border-slate-200 dark:border-slate-700 text-base"
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
              aria-label={t("profile.uploadPhoto")}
            />

            <button
              type="button"
              disabled={isAvatarBusy || isSubmitting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-[12px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isAvatarBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{t("profile.uploadPhoto")}</span>
            </button>

            {currentAvatarUrl && (
              <>
                <button
                  type="button"
                  disabled={isAvatarBusy || isSubmitting}
                  onClick={() => {
                    setRawUploadSrc(currentAvatarUrl);
                    setIsCropModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[12px] border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("profile.cropPhoto")}</span>
                </button>

                <button
                  type="button"
                  disabled={isAvatarBusy || isSubmitting}
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1.5 rounded-[12px] border border-red-200 bg-red-50/50 px-3 py-2 text-xs font-medium text-red-700 transition-colors duration-150 hover:bg-red-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("profile.removePhoto")}</span>
                </button>
              </>
            )}
          </div>
        </SettingRow>

        {/* Display Name Row */}
        <SettingRow
          id="profile-display-name"
          label={t("profile.displayNameLabel")}
          helperText={t("profile.displayNameHelper")}
          error={errors.displayName?.message}
        >
          <input
            id="profile-display-name"
            type="text"
            value={currentDisplayName ?? ""}
            onChange={(e) =>
              setValue("displayName", e.target.value, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
            placeholder={t("profile.displayNamePlaceholder")}
            className="w-full rounded-[12px] border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-2xs transition-colors duration-150 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:w-80"
          />
        </SettingRow>

        {/* University Email Row */}
        <SettingRow
          id="profile-email-readonly"
          label={t("profile.emailLabel")}
          helperText={t("profile.emailHelper")}
        >
          <div className="flex w-full items-center justify-between gap-2 rounded-[12px] border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300 sm:w-80">
            <span className="truncate" title={profile.email}>
              {profile.email}
            </span>
            <Lock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          </div>
        </SettingRow>

        {/* University Row */}
        <SettingRow
          id="profile-university-readonly"
          label="University"
          helperText="Your university."
        >
          <div
            id="profile-university-readonly"
            title={resolvedAcademicAffiliation.universityLabel}
            className="flex w-full items-center gap-2.5 rounded-[12px] border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-200 sm:w-80"
          >
            <Landmark
              className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <span className="whitespace-normal break-words leading-snug">
              {resolvedAcademicAffiliation.universityLabel}
            </span>
          </div>
        </SettingRow>

        {/* College / Faculty Row */}
        <SettingRow
          id="profile-college-readonly"
          label="College / Faculty"
          helperText="Your college or faculty."
        >
          <div
            id="profile-college-readonly"
            title={resolvedAcademicAffiliation.collegeLabel}
            className="flex w-full items-center gap-2.5 rounded-[12px] border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-200 sm:w-80"
          >
            <GraduationCap
              className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <span className="whitespace-normal break-words leading-snug">
              {resolvedAcademicAffiliation.collegeLabel}
            </span>
          </div>
        </SettingRow>
      </SettingsCard>

      {/* Avatar Crop Modal */}
      <AvatarCropModal
        isOpen={isCropModalOpen}
        imageSrc={rawUploadSrc}
        isRtl={isRtl}
        isProcessing={isAvatarBusy}
        onApply={handleApplyCroppedAvatar}
        onClose={() => setIsCropModalOpen(false)}
      />
    </form>
  );
}
