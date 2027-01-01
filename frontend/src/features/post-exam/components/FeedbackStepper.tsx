import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Lock, X } from "lucide-react";
import { useMediaQuery } from "@/features/settings/hooks/useMediaQuery";
import {
  MOBILE_BREAKPOINT_QUERY,
  type ExamDifficulty,
  type ExamFeedbackPayload,
  type PostExamEnrollment,
} from "../constants/postExamConstants";
import { feedbackSchema } from "../schemas/feedbackSchema";
import { useExamFeedback } from "../hooks/useExamFeedback";
import { DifficultyCard } from "./DifficultyCard";
import { TopicChecklist } from "./TopicChecklist";

export interface FeedbackStepperProps {
  isOpen: boolean;
  enrollment: PostExamEnrollment | null;
  initialDifficulty?: ExamDifficulty;
  onSubmitOverride?: (payload: ExamFeedbackPayload) => Promise<void>;
  onSubmitted: () => void;
  onSkip: () => void;
}

const TOTAL_STEPS = 2;

export function FeedbackStepper({
  isOpen,
  enrollment,
  initialDifficulty,
  onSubmitOverride,
  onSubmitted,
  onSkip,
}: FeedbackStepperProps) {
  const { t, i18n } = useTranslation();
  const isMobile = useMediaQuery(MOBILE_BREAKPOINT_QUERY);
  const { submitFeedback, isSubmitting, submitError, clearError } =
    useExamFeedback();

  const [step, setStep] = useState<1 | 2>(1);
  const [difficulty, setDifficulty] = useState<ExamDifficulty | undefined>(
    initialDifficulty
  );
  const [hardTopicIds, setHardTopicIds] = useState<number[]>([]);
  const [testedTopicIds, setTestedTopicIds] = useState<number[]>([]);
  const [difficultyError, setDifficultyError] = useState<string | null>(null);
  const [overrideSubmitting, setOverrideSubmitting] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  // Sync initialDifficulty on open, and reset state when closing
  useEffect(() => {
    if (isOpen) {
      setDifficulty(initialDifficulty);
      setOverrideError(null);
      clearError();
    } else {
      setStep(1);
      setDifficulty(undefined);
      setHardTopicIds([]);
      setTestedTopicIds([]);
      setDifficultyError(null);
      setOverrideError(null);
      clearError();
    }
  }, [isOpen, initialDifficulty, clearError]);

  if (!isOpen || !enrollment) return null;

  const isArabic = i18n.language === "ar";
  const courseDisplayName =
    isArabic && enrollment.courseNameAr
      ? enrollment.courseNameAr
      : enrollment.courseName;
  const effectiveSubmitting = isSubmitting || overrideSubmitting;
  const effectiveError = overrideError ?? submitError;

  const handleToggleId = (
    field: "hardTopicIds" | "testedTopicIds",
    topicId: number
  ) => {
    if (field === "hardTopicIds") {
      setHardTopicIds((prev) =>
        prev.includes(topicId)
          ? prev.filter((id) => id !== topicId)
          : [...prev, topicId]
      );
    } else {
      setTestedTopicIds((prev) =>
        prev.includes(topicId)
          ? prev.filter((id) => id !== topicId)
          : [...prev, topicId]
      );
    }
  };

  const handleNextStep = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!difficulty) {
      setDifficultyError("postExam.feedback.errors.difficultyRequired");
      return;
    }
    setDifficultyError(null);
    setStep(2);
  };

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (step === 1) {
      handleNextStep();
      return;
    }

    const parsed = feedbackSchema.safeParse({
      difficulty,
      hardTopicIds,
      testedTopicIds,
    });
    if (!parsed.success) {
      setDifficultyError("postExam.feedback.errors.difficultyRequired");
      setStep(1);
      return;
    }

    const payload: ExamFeedbackPayload = {
      courseId: enrollment.courseId,
      courseName: enrollment.courseName,
      difficulty: parsed.data.difficulty,
      hardTopicIds: parsed.data.hardTopicIds,
      testedTopicIds: parsed.data.testedTopicIds,
    };

    if (onSubmitOverride) {
      setOverrideSubmitting(true);
      setOverrideError(null);
      try {
        await onSubmitOverride(payload);
        onSubmitted();
      } catch (err: any) {
        setOverrideError(
          err?.message || "postExam.feedback.errors.submitFailed"
        );
      } finally {
        setOverrideSubmitting(false);
      }
      return;
    }

    const ok = await submitFeedback(enrollment.id, payload);
    if (ok) {
      onSubmitted();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-exam-feedback-title"
      className="fixed inset-0 z-50 flex justify-center bg-slate-900/55 backdrop-blur-[2px] p-0 sm:items-center sm:p-4"
    >
      <div
        className={`relative flex w-full flex-col bg-white text-slate-900 shadow-2xl border border-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700 ${
          isMobile
            ? "mt-auto max-h-[92vh] rounded-t-[20px] rounded-b-none"
            : "max-w-xl rounded-[16px]"
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0 text-start">
            <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">
              {t("postExam.feedback.stepIndicator", {
                step,
                total: TOTAL_STEPS,
              })}
            </span>
            <h2
              id="post-exam-feedback-title"
              className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-100"
            >
              {step === 1
                ? t("postExam.feedback.step1Title")
                : t("postExam.feedback.step2Title")}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              {step === 1
                ? t("postExam.feedback.step1Subtitle", {
                    course: courseDisplayName,
                  })
                : t("postExam.feedback.step2Subtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={onSkip}
            aria-label={t("postExam.feedback.closeLabel")}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[12px] text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 dark:focus-visible:ring-offset-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form
          id="post-exam-feedback-form"
          onSubmit={handleFormSubmit}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
            {step === 1 ? (
              <div className="space-y-2">
                <DifficultyCard
                  value={difficulty}
                  hasError={!!difficultyError}
                  onChange={(val) => {
                    setDifficulty(val);
                    setDifficultyError(null);
                    setOverrideError(null);
                    clearError();
                  }}
                />
                {difficultyError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 text-start"
                  >
                    {t(difficultyError)}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span>
                    {t("postExam.feedback.selectedCounts", {
                      hardCount: hardTopicIds.length,
                      testedCount: testedTopicIds.length,
                    })}
                  </span>
                </div>
                <TopicChecklist
                  topics={enrollment.topics}
                  hardTopicIds={hardTopicIds}
                  testedTopicIds={testedTopicIds}
                  onToggleHard={(id) => handleToggleId("hardTopicIds", id)}
                  onToggleTested={(id) => handleToggleId("testedTopicIds", id)}
                />
              </div>
            )}

            {effectiveError && (
              <div
                role="alert"
                className="rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200 text-start"
              >
                {effectiveError.startsWith("postExam.")
                  ? t(effectiveError)
                  : effectiveError}
              </div>
            )}

            {/* Privacy assurance note */}
            <p className="flex items-start gap-2 rounded-[12px] bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/70 dark:text-slate-300 text-start">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              <span>{t("postExam.feedback.privacyNote")}</span>
            </p>
          </div>

          {/* Sticky bottom action bar */}
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={onSkip}
              disabled={effectiveSubmitting}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 dark:focus-visible:ring-offset-slate-900"
            >
              {t("postExam.feedback.skipButton")}
            </button>

            <div className="flex items-center gap-2 ms-auto">
              {step === 2 && (
                <button
                  key="step-2-back-btn"
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={effectiveSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:focus-visible:ring-offset-slate-900"
                >
                  {t("postExam.feedback.backButton")}
                </button>
              )}

              {step === 1 ? (
                <button
                  key="step-1-next-btn"
                  type="button"
                  onClick={handleNextStep}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-indigo-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus-visible:ring-offset-slate-900"
                >
                  {t("postExam.feedback.nextButton")}
                </button>
              ) : (
                <button
                  key="step-2-submit-btn"
                  type="submit"
                  disabled={effectiveSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-indigo-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus-visible:ring-offset-slate-900"
                >
                  {effectiveSubmitting
                    ? t("postExam.feedback.submittingButton")
                    : t("postExam.feedback.submitButton")}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
