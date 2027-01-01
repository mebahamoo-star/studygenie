import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COURSE_TYPE_OPTIONS, normalizeCourseType } from "@/lib/course-type";
import { browseService, type DraftCourse, type DraftParseJob } from "@/lib/api/services";
import type { Course, CourseType } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const MAX_FILE_BYTES = 80 * 1024 * 1024; // 80 MB
const SUPPORTED_EXT_RE = /\.(pdf|pptx|ppt|ppsx|pps|potx|pptm|doc|docx|txt|md|csv)$/i;

export interface AddCourseWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collegeCatalog: Course[];
  enrolledCourses: Course[];
  onEnrollExisting: (course: Course) => Promise<void> | void;
  onCourseConfirmed: (course: Course, openMakePlan?: boolean) => void;
}

export function isSupportedWizardFile(file: File): boolean {
  return Boolean(
    SUPPORTED_EXT_RE.test(file.name) ||
      file.type === "application/pdf" ||
      file.type.includes("presentation") ||
      file.type.includes("powerpoint") ||
      file.type.includes("word") ||
      file.type.includes("text"),
  );
}

export function AddCourseWizard({
  open,
  onOpenChange,
  collegeCatalog,
  enrolledCourses,
  onEnrollExisting,
  onCourseConfirmed,
}: AddCourseWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [courseType, setCourseType] = useState<CourseType>("THEORY");
  const [draft, setDraft] = useState<DraftCourse | null>(null);
  const [resumableDraft, setResumableDraft] = useState<DraftCourse | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingStep, setSavingStep] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  const [similarCourses, setSimilarCourses] = useState<Course[]>([]);
  const [jobs, setJobs] = useState<DraftParseJob[]>([]);
  const [localUploadErrors, setLocalUploadErrors] = useState<{ id: string; fileName: string; error: string }[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [suggestedType, setSuggestedType] = useState<CourseType | null>(null);

  const [draftTopics, setDraftTopics] = useState<any[]>([]);
  const [editingTopicId, setEditingTopicId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [confirmedCourse, setConfirmedCourse] = useState<Course | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const availableCatalog = useMemo(
    () =>
      collegeCatalog.filter(
        (cc) => !enrolledCourses.some((my) => my.name.toLowerCase() === cc.name.toLowerCase()),
      ),
    [collegeCatalog, enrolledCourses],
  );

  // Check for an unfinished draft when opening
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStepError(null);
    setConfirmedCourse(null);
    setConfirmCloseOpen(false);
    setLoadingDraft(true);
    browseService
      .getCurrentDraft()
      .then((found) => {
        if (!active) return;
        setResumableDraft(found);
      })
      .catch(() => {
        if (active) setResumableDraft(null);
      })
      .finally(() => {
        if (active) setLoadingDraft(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Debounced similar-name check in Step 1
  useEffect(() => {
    if (!open || step !== 1) return;
    const q = name.trim();
    if (q.length < 2) {
      setSimilarCourses([]);
      return;
    }
    const timer = setTimeout(() => {
      browseService
        .findSimilarCourses(q)
        .then((matches) => setSimilarCourses(matches))
        .catch(() => setSimilarCourses([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [open, step, name]);

  // Poll active jobs in Step 2
  useEffect(() => {
    if (!open || !draft?.id) return;
    const activeJobs = jobs.filter(
      (j) => j.status === "QUEUED" || j.status === "UPLOADING" || j.status === "ANALYZING",
    );
    if (activeJobs.length === 0) return;

    const timer = setInterval(() => {
      activeJobs.forEach((job) => {
        browseService
          .getDraftJobStatus(draft.id, job.id)
          .then((updated) => {
            setJobs((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            if (updated.status === "READY" && updated.suggestedCourseType && !suggestedType) {
              setSuggestedType(normalizeCourseType(updated.suggestedCourseType));
            }
          })
          .catch(() => {});
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [open, draft?.id, jobs, suggestedType]);

  const resetWizardState = useCallback(() => {
    setStep(1);
    setName("");
    setCode("");
    setCourseType("THEORY");
    setDraft(null);
    setResumableDraft(null);
    setJobs([]);
    setLocalUploadErrors([]);
    setDraftTopics([]);
    setStepError(null);
    setSuggestedType(null);
    setConfirmedCourse(null);
    setConfirmCloseOpen(false);
  }, []);

  const handleResumeDraft = () => {
    if (!resumableDraft) return;
    setDraft(resumableDraft);
    setName(resumableDraft.name);
    setCode(resumableDraft.code || "");
    setCourseType(normalizeCourseType(resumableDraft.courseType));
    setJobs(resumableDraft.jobs || []);
    setDraftTopics(resumableDraft.topics || []);
    const readyJob = (resumableDraft.jobs || []).find((j) => j.status === "READY");
    if (readyJob?.suggestedCourseType) {
      setSuggestedType(normalizeCourseType(readyJob.suggestedCourseType));
    }
    setResumableDraft(null);
    setStep((resumableDraft.topics || []).length > 0 ? 3 : 2);
  };

  const handleDiscardResumableDraft = async () => {
    if (!resumableDraft) return;
    setSavingStep(true);
    try {
      await browseService.cancelDraft(resumableDraft.id);
      setResumableDraft(null);
      toast.info("Unfinished draft deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete draft.");
    } finally {
      setSavingStep(false);
    }
  };

  const handleStep1Next = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setStepError("Course name is required.");
      return;
    }
    setSavingStep(true);
    setStepError(null);
    try {
      const saved = await browseService.createOrUpdateDraft({
        name: trimmed,
        code: code.trim() || undefined,
        courseType,
      });
      setDraft(saved);
      setJobs(saved.jobs || []);
      setDraftTopics(saved.topics || []);
      setResumableDraft(null);
      setStep(2);
    } catch (err: any) {
      setStepError(err?.message || "Could not create draft course.");
    } finally {
      setSavingStep(false);
    }
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (!draft?.id) return;
    const list = Array.from(files);
    for (const file of list) {
      if (!isSupportedWizardFile(file)) {
        setLocalUploadErrors((prev) => [
          ...prev,
          { id: `${file.name}-${Date.now()}`, fileName: file.name, error: "Unsupported file type." },
        ]);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setLocalUploadErrors((prev) => [
          ...prev,
          { id: `${file.name}-${Date.now()}`, fileName: file.name, error: "File exceeds 80 MB limit." },
        ]);
        continue;
      }

      const tempId = -Date.now() - Math.floor(Math.random() * 1000);
      setJobs((prev) => [
        ...prev.filter((j) => j.fileName.toLowerCase() !== file.name.toLowerCase()),
        {
          id: tempId,
          courseId: draft.id,
          fileName: file.name,
          status: "UPLOADING",
          progress: 5,
          topicCount: 0,
          fileStored: false,
        },
      ]);

      try {
        const queued = await browseService.uploadDraftFile(draft.id, file);
        setJobs((prev) => prev.map((j) => (j.id === tempId ? queued : j)));
      } catch (err: any) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === tempId
              ? { ...j, status: "FAILED", progress: 0, errorMessage: err?.message || "Upload failed" }
              : j,
          ),
        );
      }
    }
  };

  const handleRetryJob = async (job: DraftParseJob) => {
    if (!draft?.id) return;
    try {
      const updated = await browseService.retryDraftJob(draft.id, job.id);
      setJobs((prev) => prev.map((j) => (j.id === job.id ? updated : j)));
    } catch (err: any) {
      toast.error(err?.message || "Could not retry file.");
    }
  };

  const handleRemoveJob = async (job: DraftParseJob) => {
    if (!draft?.id) return;
    if (job.id < 0) {
      setJobs((prev) => prev.filter((j) => j.id !== job.id));
      return;
    }
    try {
      await browseService.deleteDraftFile(draft.id, job.id);
      setJobs((prev) => prev.filter((j) => j.id !== job.id));
    } catch (err: any) {
      toast.error(err?.message || "Could not remove file.");
    }
  };

  const hasReadyFile = jobs.some((j) => j.status === "READY");

  const handleStep2Next = async () => {
    if (!draft?.id || !hasReadyFile) return;
    setSavingStep(true);
    try {
      const latest = await browseService.getCurrentDraft();
      if (latest) {
        setDraft(latest);
        setDraftTopics(latest.topics || []);
      }
      setStep(3);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load extracted topics.");
    } finally {
      setSavingStep(false);
    }
  };

  const handleSaveTopicRename = async (topicId: number) => {
    if (!draft?.id) return;
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      toast.error("Topic title cannot be empty.");
      return;
    }
    try {
      const updated = await browseService.renameDraftTopic(draft.id, topicId, trimmed);
      setDraftTopics((prev) =>
        prev.map((t) => (t.id === topicId ? { ...t, chapterTitle: updated.chapterTitle, title: updated.chapterTitle } : t)),
      );
      setEditingTopicId(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to rename topic.");
    }
  };

  const handleDeleteDraftTopic = async (topicId: number) => {
    if (!draft?.id) return;
    try {
      await browseService.deleteDraftTopic(draft.id, topicId);
      setDraftTopics((prev) => prev.filter((t) => t.id !== topicId));
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete topic.");
    }
  };

  const handleConfirmCourse = async () => {
    if (!draft?.id) return;
    setSavingStep(true);
    setStepError(null);
    try {
      const created = await browseService.confirmDraft(draft.id, {
        name: name.trim(),
        code: code.trim() || undefined,
        courseType,
      });
      setConfirmedCourse(created);
      onCourseConfirmed(created, false);
      toast.success(`"${created.name}" added to My Courses!`);
    } catch (err: any) {
      setStepError(err?.message || "Could not confirm course.");
    } finally {
      setSavingStep(false);
    }
  };

  const handleRequestClose = (nextOpen: boolean) => {
    if (nextOpen) {
      onOpenChange(true);
      return;
    }
    if (confirmedCourse || !draft) {
      resetWizardState();
      onOpenChange(false);
      return;
    }
    setConfirmCloseOpen(true);
  };

  const totalHours = useMemo(
    () =>
      draftTopics.reduce((sum, t) => sum + (Number(t.estimatedHours) > 0 ? Number(t.estimatedHours) : 1.5), 0),
    [draftTopics],
  );

  return (
    <Dialog open={open} onOpenChange={handleRequestClose}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:max-w-none max-sm:rounded-none rounded-2xl">
        {/* Fixed Header */}
        <DialogHeader className="border-b border-border/70 px-5 py-4 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2 font-display text-lg">
              <span className="grid h-7 w-7 place-items-center rounded-xl bg-primary/15 text-primary">
                <Sparkles className="h-4 w-4" />
              </span>
              Add Course
            </DialogTitle>
          </div>

          {/* 3-Step Stepper */}
          {!confirmedCourse && (
            <nav aria-label="Course creation steps" className="mt-3 grid grid-cols-3 gap-2">
              {[
                { num: 1 as const, label: "Details" },
                { num: 2 as const, label: "Upload chapters" },
                { num: 3 as const, label: "Review and add" },
              ].map((s) => {
                const isActive = step === s.num;
                const isDone = step > s.num;
                return (
                  <div
                    key={s.num}
                    className={cn(
                      "flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition motion-reduce:transition-none",
                      isActive
                        ? "border-primary bg-primary/10 text-primary"
                        : isDone
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-border/60 bg-muted/20 text-muted-foreground",
                    )}
                  >
                    <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-current/15 text-[10px] font-bold">
                      {isDone ? <Check className="h-3 w-3" /> : s.num}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </div>
                );
              })}
            </nav>
          )}
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {confirmCloseOpen && (
            <div
              role="alertdialog"
              aria-label="Keep unfinished draft"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2.5"
            >
              <p className="font-semibold text-foreground">
                Save your progress as a draft and close? You can resume it anytime when reopening Add Course.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    resetWizardState();
                    onOpenChange(false);
                  }}
                >
                  Keep draft & close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={async () => {
                    if (draft?.id) {
                      await browseService.cancelDraft(draft.id).catch(() => {});
                    }
                    resetWizardState();
                    onOpenChange(false);
                  }}
                >
                  Discard draft
                </Button>
                <Button type="button" size="sm" variant="default" onClick={() => setConfirmCloseOpen(false)}>
                  Keep editing
                </Button>
              </div>
            </div>
          )}

          {loadingDraft ? (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> Checking unfinished drafts...
            </div>
          ) : confirmedCourse ? (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center space-y-4">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h3 className="font-display text-lg font-bold text-foreground">
                  {confirmedCourse.name} is ready!
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Your chapters are saved and you're enrolled. Create a study plan now or explore your course.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  variant="magic"
                  onClick={() => {
                    const target = confirmedCourse;
                    resetWizardState();
                    onOpenChange(false);
                    onCourseConfirmed(target, true);
                  }}
                >
                  Create your study plan
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetWizardState();
                    onOpenChange(false);
                  }}
                >
                  Open course
                </Button>
              </div>
            </div>
          ) : (
            <>
              {resumableDraft && step === 1 && (
                <div
                  data-testid="resume-draft-banner"
                  className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-primary">You have an unfinished course: </span>
                    <span className="font-semibold text-foreground">{resumableDraft.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="sm" variant="default" className="h-7 text-xs" onClick={handleResumeDraft}>
                      Continue
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-destructive"
                      disabled={savingStep}
                      onClick={handleDiscardResumableDraft}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              )}

              {stepError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{stepError}</span>
                </div>
              )}

              {/* STEP 1: DETAILS */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="grid gap-1.5">
                    <Label htmlFor="wiz-c-name">Course name</Label>
                    <Input
                      id="wiz-c-name"
                      placeholder="e.g. Software Engineering"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-10 rounded-xl"
                      autoFocus
                    />
                  </div>

                  {similarCourses.length > 0 && (
                    <div
                      data-testid="similar-courses-banner"
                      className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs"
                    >
                      <p className="font-semibold text-foreground">
                        Did you mean {similarCourses.map((c) => c.name).join(" / ")}?
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {similarCourses.map((sc) => (
                          <Button
                            key={sc.id}
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            onClick={async () => {
                              await onEnrollExisting(sc);
                              resetWizardState();
                              onOpenChange(false);
                            }}
                          >
                            <Plus className="h-3 w-3" /> Join {sc.name}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid gap-1.5">
                    <Label htmlFor="wiz-c-code">Course code (optional)</Label>
                    <Input
                      id="wiz-c-code"
                      placeholder="e.g. CS 380"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="h-10 rounded-xl"
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <Label>Course Type</Label>
                    <div className="grid grid-cols-3 gap-2">
                      {COURSE_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setCourseType(opt.value)}
                          className={cn(
                            "flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition",
                            courseType === opt.value
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-background hover:bg-muted text-foreground",
                          )}
                        >
                          <span className="text-xs font-bold">{opt.label}</span>
                          <span className="text-[10px] text-muted-foreground leading-tight">{opt.splitLabel}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {availableCatalog.length > 0 && (
                    <div className="grid gap-1.5 rounded-xl border border-primary/20 bg-primary/5 p-3">
                      <Label className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <Shield className="h-3.5 w-3.5" />
                        Available in your College (1-Click Enroll):
                      </Label>
                      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto pt-1">
                        {availableCatalog.map((cc) => (
                          <button
                            key={cc.id || cc.name}
                            type="button"
                            onClick={async () => {
                              await onEnrollExisting(cc);
                              resetWizardState();
                              onOpenChange(false);
                            }}
                            className="rounded-lg border border-primary/30 bg-background px-2.5 py-1 text-xs font-semibold text-foreground transition hover:border-primary hover:bg-primary/10 flex items-center gap-1"
                          >
                            <Plus className="h-3 w-3 text-primary" />
                            {cc.code && cc.code.toUpperCase() !== "CUSTOM" ? `${cc.code} · ` : ""}
                            {cc.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: UPLOAD CHAPTERS */}
              {step === 2 && (
                <div className="space-y-4">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Drop syllabus or chapter files here or click to browse"
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      if (e.dataTransfer.files?.length) {
                        void handleFilesSelected(e.dataTransfer.files);
                      }
                    }}
                    className={cn(
                      "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition",
                      dragOver ? "border-primary bg-primary/10" : "border-border hover:border-primary/60 hover:bg-muted/30",
                    )}
                  >
                    <Upload className="h-7 w-7 text-primary" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Drop chapter files here or click to browse
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        PDF, PPT/PPTX/PPTM (macros removed), DOC/DOCX, or TXT · Max 80 MB per file
                      </p>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.ppt,.pptx,.pps,.ppsx,.potx,.pptm,.doc,.docx,.txt,.md,.csv"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void handleFilesSelected(e.target.files);
                          e.target.value = "";
                        }
                      }}
                    />
                  </div>

                  {localUploadErrors.map((le) => (
                    <div
                      key={le.id}
                      className="flex items-center justify-between rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      <span>
                        <strong>{le.fileName}:</strong> {le.error}
                      </span>
                      <button
                        type="button"
                        aria-label="Dismiss error"
                        onClick={() => setLocalUploadErrors((p) => p.filter((x) => x.id !== le.id))}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}

                  {jobs.length > 0 && (
                    <div className="space-y-2" data-testid="draft-jobs-list">
                      {jobs.map((job) => (
                        <div
                          key={job.id}
                          className="rounded-xl border border-border/80 bg-card p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="h-4 w-4 text-primary shrink-0" />
                              <span className="truncate font-semibold text-foreground">{job.fileName}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {job.status === "READY" && (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                  Ready · {job.topicCount} topics
                                </span>
                              )}
                              {job.status === "FAILED" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-6 gap-1 px-2 text-[11px]"
                                  onClick={() => handleRetryJob(job)}
                                >
                                  <RotateCcw className="h-3 w-3" /> Retry
                                </Button>
                              )}
                              {(job.status === "QUEUED" || job.status === "UPLOADING" || job.status === "ANALYZING") && (
                                <span className="flex items-center gap-1 text-[11px] font-semibold text-primary">
                                  <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />
                                  {job.status === "UPLOADING"
                                    ? "Uploading"
                                    : job.status === "QUEUED"
                                      ? "Queued"
                                      : `Analyzing ${job.progress}%`}
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label={`Remove ${job.fileName}`}
                                onClick={() => handleRemoveJob(job)}
                                className="rounded-md p-1 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {(job.status === "ANALYZING" || job.status === "QUEUED" || job.status === "UPLOADING") && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                                style={{ width: `${Math.max(10, job.progress)}%` }}
                              />
                            </div>
                          )}

                          {job.errorMessage && (
                            <p
                              className={cn(
                                "text-[11px]",
                                job.status === "FAILED" ? "text-destructive" : "text-amber-600 dark:text-amber-400",
                              )}
                            >
                              {job.errorMessage}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {suggestedType && (
                    <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2 text-xs">
                      <p className="font-semibold text-primary">
                        Genie suggested course type: <span className="underline">{suggestedType}</span>
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {COURSE_TYPE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setCourseType(opt.value)}
                            className={cn(
                              "rounded-lg border px-2 py-1 text-[11px] font-semibold transition",
                              courseType === opt.value
                                ? "border-primary bg-primary text-primary-foreground"
                                : "bg-background text-foreground",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: REVIEW AND ADD */}
              {step === 3 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-muted/30 p-3 text-center text-xs">
                    <div>
                      <div className="font-display text-base font-bold text-foreground">{jobs.filter((j) => j.status === "READY").length}</div>
                      <div className="text-[11px] text-muted-foreground">Files</div>
                    </div>
                    <div>
                      <div className="font-display text-base font-bold text-foreground">{draftTopics.length}</div>
                      <div className="text-[11px] text-muted-foreground">Topics</div>
                    </div>
                    <div>
                      <div className="font-display text-base font-bold text-foreground">{totalHours.toFixed(1)}h</div>
                      <div className="text-[11px] text-muted-foreground">Est. review</div>
                    </div>
                  </div>

                  {draftTopics.length === 0 ? (
                    <div className="rounded-xl border border-dashed py-6 text-center text-xs text-muted-foreground">
                      No topics remaining. Go back to upload or re-analyze a file.
                    </div>
                  ) : (
                    <div className="space-y-2" data-testid="draft-topics-list">
                      {draftTopics.map((t, idx) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-card px-3 py-2 text-xs"
                        >
                          {editingTopicId === t.id ? (
                            <div className="flex flex-1 items-center gap-2">
                              <Input
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                className="h-8 text-xs"
                                aria-label="Edit topic title"
                              />
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 text-xs"
                                onClick={() => handleSaveTopicRename(t.id)}
                              >
                                Save
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 text-xs"
                                onClick={() => setEditingTopicId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 flex-1">
                                <span className="font-semibold text-foreground">
                                  {idx + 1}. {t.chapterTitle || t.title}
                                </span>
                                <span className="ml-2 text-[11px] text-muted-foreground">
                                  {Number(t.estimatedHours || 1.5).toFixed(1)}h
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Rename ${t.chapterTitle || t.title}`}
                                  onClick={() => {
                                    setEditingTopicId(t.id);
                                    setEditingTitle(t.chapterTitle || t.title || "");
                                  }}
                                  className="rounded-md p-1 text-muted-foreground hover:text-primary"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${t.chapterTitle || t.title}`}
                                  onClick={() => handleDeleteDraftTopic(t.id)}
                                  className="rounded-md p-1 text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Fixed Footer */}
        {!confirmedCourse && (
          <div className="flex items-center justify-between gap-2 border-t border-border/70 px-5 py-3.5 shrink-0 bg-background">
            {step > 1 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                disabled={savingStep}
              >
                Back
              </Button>
            ) : (
              <div />
            )}

            {step === 1 && (
              <Button
                type="button"
                variant="magic"
                disabled={!name.trim() || savingStep}
                onClick={handleStep1Next}
              >
                {savingStep ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Next
              </Button>
            )}
            {step === 2 && (
              <Button
                type="button"
                variant="magic"
                disabled={!hasReadyFile || savingStep}
                onClick={handleStep2Next}
              >
                {savingStep ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Next
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="magic"
                disabled={draftTopics.length === 0 || savingStep}
                onClick={handleConfirmCourse}
              >
                {savingStep ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Add to My Courses
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
