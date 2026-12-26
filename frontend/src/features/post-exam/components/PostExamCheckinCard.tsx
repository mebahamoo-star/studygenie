import React, { useCallback, useEffect, useMemo, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { Calendar, CheckCircle2, Feather, Flame, Gauge, X } from "lucide-react";
import { toast } from "sonner";
import { useOptionalApp } from "@/lib/app-state";
import { getStoredAccessToken } from "@/lib/api/client";
import postExamI18n, { syncPostExamLanguage } from "../i18n";
import { postExamApi } from "../api/postExamApi";
import type {
  ExamDifficulty,
  ExamFeedbackPayload,
  PendingExamCheckin,
  PostExamEnrollment,
} from "../constants/postExamConstants";
import { FeedbackStepper } from "./FeedbackStepper";

type CardPhase = "ASK" | "THANK_YOU" | "HIDDEN";

const DIFFICULTY_OPTIONS: Array<{
  value: ExamDifficulty;
  icon: React.ComponentType<{ className?: string }>;
  buttonClass: string;
}> = [
  {
    value: "EASY",
    icon: Feather,
    buttonClass:
      "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/20",
  },
  {
    value: "MEDIUM",
    icon: Gauge,
    buttonClass:
      "border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/20",
  },
  {
    value: "HARD",
    icon: Flame,
    buttonClass:
      "border-rose-200 bg-rose-50/70 text-rose-800 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20",
  },
];

function PostExamCheckinCardInner() {
  const { t, i18n } = useTranslation();
  const appCtx = useOptionalApp();
  const isAuthenticated = Boolean(appCtx?.user) || Boolean(getStoredAccessToken());

  const [pending, setPending] = useState<PendingExamCheckin | null>(null);
  const [phase, setPhase] = useState<CardPhase>("HIDDEN");
  const [chosenDifficulty, setChosenDifficulty] = useState<
    ExamDifficulty | undefined
  >(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isStepperOpen, setIsStepperOpen] = useState(false);

  useEffect(() => {
    if (appCtx?.lang === "ar" || appCtx?.lang === "en") {
      syncPostExamLanguage(appCtx.lang);
    }
  }, [appCtx?.lang]);

  const loadPending = useCallback(async () => {
    if (!isAuthenticated) {
      setPending(null);
      setPhase("HIDDEN");
      return;
    }
    try {
      const result = await postExamApi.getPendingCheckin();
      if (result) {
        setPending(result);
        setChosenDifficulty(undefined);
        setErrorMessage(null);
        setPhase("ASK");
      } else {
        setPending(null);
        setPhase("HIDDEN");
      }
    } catch {
      // Fail quietly so dashboard stays usable
      setPending(null);
      setPhase("HIDDEN");
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleSessionCleared = () => {
      setPending(null);
      setPhase("HIDDEN");
      setIsStepperOpen(false);
    };
    const handleUserSync = () => {
      void loadPending();
    };
    window.addEventListener("sg-session-cleared", handleSessionCleared);
    window.addEventListener("sg-user-sync", handleUserSync);
    return () => {
      window.removeEventListener("sg-session-cleared", handleSessionCleared);
      window.removeEventListener("sg-user-sync", handleUserSync);
    };
  }, [loadPending]);

  const enrollmentForStepper = useMemo<PostExamEnrollment | null>(() => {
    if (!pending) return null;
    return {
      id: `enroll_exam_${pending.examId}`,
      courseId: pending.courseId ?? 0,
      courseName: pending.courseName,
      courseCode: pending.courseCode ?? "",
      status: "COMPLETED",
      examDate: pending.examDate,
      celebrationSeen: true,
      feedbackSubmitted: true,
      earnedGeniePoints: 0,
      totalStudyHours: 0,
      finalRank: null,
      freedWeeklyHours: 0,
      topics: pending.topics,
    };
  }, [pending]);

  const handleSelectDifficulty = async (difficulty: ExamDifficulty) => {
    if (!pending || isSaving) return;
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await postExamApi.submitExamCheckin(pending.examId, { difficulty });
      setChosenDifficulty(difficulty);
      setPhase("THANK_YOU");
    } catch {
      setErrorMessage(t("postExam.checkin.saveError"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDismiss = async () => {
    if (!pending) {
      setPhase("HIDDEN");
      return;
    }
    const examId = pending.examId;
    const alreadySaved = phase === "THANK_YOU";
    setPhase("HIDDEN");
    setIsStepperOpen(false);
    if (!alreadySaved) {
      try {
        await postExamApi.dismissExamCheckin(examId);
      } catch {
        // Keep hidden in this view; server still guards permanence on retry
      }
    }
  };

  const handleStepperOverrideSubmit = async (payload: ExamFeedbackPayload) => {
    if (!pending) return;
    await postExamApi.submitExamCheckin(pending.examId, {
      difficulty: payload.difficulty,
      hardTopicIds: payload.hardTopicIds,
      testedTopicIds: payload.testedTopicIds,
    });
  };

  const handleStepperSubmitted = () => {
    setIsStepperOpen(false);
    setPhase("HIDDEN");
    toast.success(t("postExam.feedback.submittedToast"));
  };

  if (!pending || phase === "HIDDEN") {
    return null;
  }

  const promptText = pending.examType
    ? t("postExam.checkin.promptWithType", {
        course: pending.courseName,
        type: pending.examType,
      })
    : t("postExam.checkin.prompt", { course: pending.courseName });

  return (
    <>
      <section
        dir={i18n.language === "ar" ? "rtl" : "ltr"}
        data-testid="post-exam-checkin-card"
        aria-label={promptText}
        className="lg:col-span-12 min-w-0 max-w-full rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-soft sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2 text-start">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                {t("postExam.checkin.eyebrow")}
              </span>
              {pending.examDate && (
                <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  {pending.examDate}
                </span>
              )}
            </div>

            {phase === "ASK" ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-base font-semibold text-foreground sm:text-lg">
                  {promptText}
                </h2>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {DIFFICULTY_OPTIONS.map(({ value, icon: Icon, buttonClass }) => (
                    <button
                      key={value}
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSelectDifficulty(value)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${buttonClass}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t(`postExam.feedback.difficulties.${value}.label`)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="font-display text-base font-semibold text-foreground">
                      {t("postExam.checkin.thankYouTitle")}
                    </h2>
                    <p className="text-xs text-muted-foreground sm:text-sm">
                      {t("postExam.checkin.thankYouBody", {
                        difficulty: chosenDifficulty
                          ? t(
                              `postExam.feedback.difficulties.${chosenDifficulty}.label`
                            )
                          : "",
                        course: pending.courseName,
                      })}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsStepperOpen(true)}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t("postExam.checkin.addDetails")}
                </button>
              </div>
            )}

            {errorMessage && (
              <p
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {errorMessage}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleDismiss()}
            aria-label={t("postExam.checkin.closeLabel")}
            className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      <FeedbackStepper
        isOpen={isStepperOpen}
        enrollment={enrollmentForStepper}
        initialDifficulty={chosenDifficulty}
        onSubmitOverride={handleStepperOverrideSubmit}
        onSubmitted={handleStepperSubmitted}
        onSkip={() => setIsStepperOpen(false)}
      />
    </>
  );
}

export function PostExamCheckinCard() {
  return (
    <I18nextProvider i18n={postExamI18n}>
      <PostExamCheckinCardInner />
    </I18nextProvider>
  );
}
