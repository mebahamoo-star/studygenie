import React, { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Camera,
  Crop,
  GraduationCap,
  Landmark,
  Loader2,
  Lock,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { SettingsCard } from "../components/SettingsCard";
import { SettingRow } from "../components/SettingRow";
import {
  AvatarCropModal,
  type CroppedAvatarResult,
} from "../components/AvatarCropModal";
import { UserAvatar } from "@/components/UserAvatar";
import { getStoredUser } from "@/lib/api/client";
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
  const [pendingProfileValues, setPendingProfileValues] =
    useState<ProfileFormValues | null>(null);
  const [isConfirmSaving, setIsConfirmSaving] = useState(false);
  const [fullNameUpdatedAt, setFullNameUpdatedAt] = useState<string | null>(
    () => getStoredUser()?.fullNameUpdatedAt ?? null,
  );

  useEffect(() => {
    setFullNameUpdatedAt(getStoredUser()?.fullNameUpdatedAt ?? null);
  }, [profile.displayName]);

  useEffect(() => {
    const onUserSync = () => {
      setFullNameUpdatedAt(getStoredUser()?.fullNameUpdatedAt ?? null);
    };
    window.addEventListener("sg-user-sync", onUserSync);
    return () => window.removeEventListener("sg-user-sync", onUserSync);
  }, []);

  const usernameCooldown = useMemo(() => {
    if (!fullNameUpdatedAt) {
      return { isLocked: false, remainingDays: 0, nextDateLabel: "" };
    }
    const updatedMs = new Date(fullNameUpdatedAt).getTime();
    if (Number.isNaN(updatedMs)) {
      return { isLocked: false, remainingDays: 0, nextDateLabel: "" };
    }
    const cooldownMs = 14 * 24 * 60 * 60 * 1000;
    const nextAllowedMs = updatedMs + cooldownMs;
    const diffMs = nextAllowedMs - Date.now();
    if (diffMs <= 0) {
      return { isLocked: false, remainingDays: 0, nextDateLabel: "" };
    }
    const remainingDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    const nextDateLabel = new Date(nextAllowedMs).toLocaleDateString(
      isRtl ? "ar-SA" : "en-US",
      { year: "numeric", month: "short", day: "numeric" },
    );
    return { isLocked: true, remainingDays, nextDateLabel };
  }, [fullNameUpdatedAt, isRtl]);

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
      college: profile.collegeId ?? getStoredUser()?.college ?? "",
    },
  });

  useEffect(() => {
    reset({
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      college: profile.collegeId ?? getStoredUser()?.college ?? "",
    });
  }, [profile.displayName, profile.avatarUrl, profile.collegeId, reset]);

  const currentAvatarUrl = watch("avatarUrl");
  const currentDisplayName = watch("displayName");
  const currentCollege = watch("college");

  const hasChanges = useMemo(() => {
    const trimmedCurrent = (currentDisplayName ?? "").trim();
    const trimmedSaved = (profile.displayName ?? "").trim();
    const nameChanged =
      trimmedCurrent.length > 0 && trimmedCurrent !== trimmedSaved;
    const avatarChanged = currentAvatarUrl !== profile.avatarUrl;
    const savedCollege = (profile.collegeId ?? getStoredUser()?.college ?? "").trim();
    const collegeChanged = (currentCollege ?? "").trim() !== savedCollege;
    return nameChanged || avatarChanged || collegeChanged;
  }, [currentDisplayName, profile.displayName, currentAvatarUrl, profile.avatarUrl, currentCollege, profile.collegeId]);

  useEffect(() => {
    onDirtyChange("profile", hasChanges);
    return () => onDirtyChange("profile", false);
  }, [hasChanges, onDirtyChange]);

  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    const bump = () => setAuthTick((t) => t + 1);
    window.addEventListener("storage", bump);
    window.addEventListener("sg-auth-updated", bump);
    return () => {
      window.removeEventListener("storage", bump);
      window.removeEventListener("sg-auth-updated", bump);
    };
  }, []);

  const resolvedAcademicAffiliation = useMemo(() => {
    const storedUser = getStoredUser();
    const storedUniName = storedUser?.universityName;
    const storedColName = storedUser?.college;
    const allCols = UNIVERSITIES_CATALOG.flatMap((u) => u.colleges);
    const uni =
      (storedUniName
        ? UNIVERSITIES_CATALOG.find(
            (u) =>
              u.nameEn.toLowerCase() === storedUniName.trim().toLowerCase() ||
              u.nameEn.toLowerCase().includes(storedUniName.trim().toLowerCase()) ||
              storedUniName.trim().toLowerCase().includes(u.nameEn.toLowerCase()) ||
              u.nameAr === storedUniName.trim()
          )
        : undefined) || UNIVERSITIES_CATALOG.find((u) => u.id === profile.universityId);
    const col =
      (storedColName
        ? (uni?.colleges || allCols).find(
            (c) =>
              c.nameEn.toLowerCase() === storedColName.trim().toLowerCase() ||
              c.nameAr === storedColName.trim() ||
              (storedColName.toLowerCase().includes("information technology") && c.id.endsWith("_it"))
          )
        : undefined) ||
      uni?.colleges.find((c) => c.id === profile.collegeId) ||
      allCols.find((c) => c.id === profile.collegeId);
    return {
      universityLabel: uni
        ? isRtl
          ? uni.nameAr
          : uni.nameEn
        : storedUniName || profile.universityId || "—",
      collegeLabel: storedColName
        ? col
          ? isRtl
            ? col.nameAr
            : col.nameEn
          : storedColName
        : col
          ? isRtl
            ? col.nameAr
            : col.nameEn
          : profile.collegeId || "—",
    };
  }, [profile.universityId, profile.collegeId, isRtl, authTick]);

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

  const executeSaveProfile = async (values: ProfileFormValues) => {
    const trimmedName = values.displayName.trim();
    const trimmedCollege = (values.college ?? "").trim();
    try {
      await onSaveProfile({
        ...profile,
        displayName: trimmedName,
        universityId: profile.universityId,
        collegeId: trimmedCollege,
        avatarUrl: values.avatarUrl,
      });
      reset({
        displayName: trimmedName,
        avatarUrl: values.avatarUrl,
        college: trimmedCollege,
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

  const onSubmit = async (values: ProfileFormValues) => {
    const trimmedName = values.displayName.trim();
    const nameChanged = trimmedName !== (profile.displayName ?? "").trim();
    if (nameChanged) {
      setPendingProfileValues(values);
      return;
    }
    await executeSaveProfile(values);
  };

  const handleConfirmUsernameChange = async () => {
    if (!pendingProfileValues || isConfirmSaving) return;
    setIsConfirmSaving(true);
    try {
      await executeSaveProfile(pendingProfileValues);
      setPendingProfileValues(null);
    } finally {
      setIsConfirmSaving(false);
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
            disabled={usernameCooldown.isLocked || isSubmitting}
            value={currentDisplayName ?? ""}
            onChange={(e) =>
              setValue("displayName", e.target.value, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
            placeholder={t("profile.displayNamePlaceholder")}
            className="w-full rounded-[12px] border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-2xs transition-colors duration-150 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400 sm:w-80"
          />
          {usernameCooldown.isLocked && (
            <div className="mt-2.5 flex w-full items-start gap-2 rounded-[10px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200 sm:w-80">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isRtl
                  ? `تم قفل تغيير اسم المستخدم لمدة أسبوعين. يمكنك تغييره مجدداً خلال ${usernameCooldown.remainingDays} يوم (${usernameCooldown.nextDateLabel}).`
                  : `Username changes are locked for 2 weeks. You can change it again in ${usernameCooldown.remainingDays} day(s) (on ${usernameCooldown.nextDateLabel}).`}
              </span>
            </div>
          )}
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

        {/* College / Faculty Row (Optional) */}
        <SettingRow
          id="profile-college"
          label="College / Faculty"
          helperText="Optional. Shown on your public profile."
          error={errors.college?.message}
        >
          <div className="relative w-full sm:w-80">
            <GraduationCap
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <input
              id="profile-college"
              type="text"
              disabled={isSubmitting}
              value={currentCollege ?? ""}
              onChange={(e) =>
                setValue("college", e.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              placeholder={
                isRtl
                  ? "مثال: كلية الهندسة (اختياري)"
                  : "e.g. Faculty of Engineering (Optional)"
              }
              maxLength={150}
              className="w-full rounded-[12px] border border-slate-200 bg-white py-2.5 pe-3.5 ps-10 text-sm text-slate-900 shadow-2xs transition-colors duration-150 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400"
            />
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

      {/* Modern In-App Username Change Warning Modal */}
      {pendingProfileValues && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="username-warning-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/70 dark:text-amber-400">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="username-warning-title"
                    className="text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    {isRtl ? "تأكيد تغيير اسم المستخدم" : "Confirm Username Change"}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isRtl ? "قفل لمدة أسبوعين (14 يوماً)" : "2-week (14-day) cooldown"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isConfirmSaving}
                onClick={() => setPendingProfileValues(null)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label={t("page.cancel")}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {isRtl
                  ? "بعد تغيير اسم المستخدم، لن تتمكن من تغييره مرة أخرى إلا بعد مرور أسبوعين (14 يوماً)."
                  : "Once you change your username, you won't be able to change it again for 2 weeks (14 days)."}
              </p>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                <span className="truncate text-slate-500 line-through dark:text-slate-400">
                  {profile.displayName}
                </span>
                <span className="shrink-0 text-slate-400">→</span>
                <span className="truncate font-semibold text-indigo-600 dark:text-indigo-400">
                  {pendingProfileValues.displayName.trim()}
                </span>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isConfirmSaving}
                onClick={() => setPendingProfileValues(null)}
                className="rounded-[12px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t("page.cancel")}
              </button>
              <button
                type="button"
                disabled={isConfirmSaving}
                onClick={handleConfirmUsernameChange}
                className="inline-flex items-center gap-1.5 rounded-[12px] bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
              >
                {isConfirmSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isConfirmSaving
                    ? t("page.saving")
                    : isRtl
                      ? "تأكيد التغيير"
                      : "Confirm & Change"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
