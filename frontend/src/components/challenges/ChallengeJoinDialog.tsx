import { useEffect, useState } from "react";
import { CalendarIcon, Flame, Info, Loader2, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { CommunityChallenge } from "@/lib/api/services";
import { toLocalDateStr } from "@/lib/courses-util";

export interface ChallengeJoinSubmit {
  examType: string;
  examDate: string;
  dailyHours: number;
  autoDailyTime: boolean;
  mode: "normal" | "survival";
  joinOnly: boolean;
}

export interface ChallengeJoinDialogProps {
  challenge: CommunityChallenge | null;
  initialExamType?: string;
  initialExamDate?: string;
  open: boolean;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (params: ChallengeJoinSubmit) => Promise<void> | void;
}

const EXAM_TYPES = ["First", "Second", "Mid", "Final"];

export function ChallengeJoinDialog({
  challenge,
  initialExamType,
  initialExamDate,
  open,
  submitting,
  onOpenChange,
  onSubmit,
}: ChallengeJoinDialogProps) {
  const todayStr = toLocalDateStr(new Date());
  const [examType, setExamType] = useState(initialExamType || challenge?.examType || "Final");
  const [examDate, setExamDate] = useState(initialExamDate || challenge?.examDate || todayStr);
  const [autoDailyTime, setAutoDailyTime] = useState(true);
  const [dailyHours, setDailyHours] = useState(2);
  const [mode, setMode] = useState<"normal" | "survival">("normal");
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    if (open && challenge) {
      setExamType(initialExamType || challenge.examType || "Final");
      const nextDate = initialExamDate || challenge.examDate || todayStr;
      setExamDate(nextDate);
      setAutoDailyTime(true);
      setDailyHours(2);
      setMode("normal");
      setDateError(null);
    }
  }, [open, challenge, initialExamType, initialExamDate, todayStr]);

  const validateAndSubmit = async (joinOnly: boolean) => {
    if (!examDate || examDate < todayStr) {
      setDateError("Exam date cannot be in the past.");
      return;
    }
    setDateError(null);
    await onSubmit({
      examType,
      examDate,
      dailyHours,
      autoDailyTime,
      mode,
      joinOnly,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(640px,94vw)] max-h-[90vh] flex flex-col p-0 overflow-hidden max-sm:w-screen max-sm:h-screen max-sm:max-h-screen max-sm:rounded-none">
        <DialogHeader className="border-b border-border/60 px-6 py-4 shrink-0">
          <DialogTitle className="font-display text-xl flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Join {challenge?.courseName}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Prefilled from your classmate&apos;s challenge. All chapters are included by default; customize your schedule or join now and plan later.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Exam Type */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Exam Type
            </Label>
            <div className="grid grid-cols-4 gap-2">
              {EXAM_TYPES.map((t) => {
                const active = examType.toLowerCase().includes(t.toLowerCase());
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setExamType(t)}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-xs font-semibold transition",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : "bg-card text-foreground hover:bg-accent"
                    )}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Exam Date */}
          <div className="space-y-2">
            <Label htmlFor="challenge-exam-date" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Exam Date
            </Label>
            <div className="relative">
              <CalendarIcon className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="challenge-exam-date"
                type="date"
                min={todayStr}
                value={examDate}
                onChange={(e) => {
                  setExamDate(e.target.value);
                  if (e.target.value >= todayStr) setDateError(null);
                }}
                className="h-10 rounded-xl pl-9"
              />
            </div>
            {dateError && (
              <p className="text-xs font-semibold text-destructive" role="alert">
                {dateError}
              </p>
            )}
          </div>

          {/* Daily Study Time */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Daily Study Time
              </Label>
              <button
                type="button"
                onClick={() => setAutoDailyTime((prev) => !prev)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition",
                  autoDailyTime
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-muted text-muted-foreground"
                )}
              >
                {autoDailyTime ? "Auto (Recommended)" : "Manual"}
              </button>
            </div>
            {autoDailyTime ? (
              <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
                <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                <span>
                  StudyGenie automatically balances your daily minutes across your remaining days and existing study plans.
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Input
                  type="number"
                  min={0.5}
                  max={8}
                  step={0.5}
                  value={dailyHours}
                  onChange={(e) => setDailyHours(Math.min(8, Math.max(0.5, Number(e.target.value) || 2)))}
                  className="h-10 w-28 rounded-xl"
                />
                <span className="text-xs text-muted-foreground">hours / day</span>
              </div>
            )}
          </div>

          {/* Study Mode */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Study Mode
            </Label>
            <div className="grid grid-cols-2 gap-2.5">
              {(["normal", "survival"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition",
                    mode === m
                      ? "border-primary bg-primary/10 text-foreground"
                      : "bg-card text-muted-foreground hover:bg-accent"
                  )}
                >
                  <div className="text-xs font-bold capitalize text-foreground">{m}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {m === "normal" ? "Balanced coverage & review" : "Prioritizes high-yield chapters"}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-border/60 px-6 py-4 shrink-0 gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => validateAndSubmit(true)}
          >
            Join only
          </Button>
          <Button
            type="button"
            variant="magic"
            className="gap-2 font-bold"
            disabled={submitting}
            onClick={() => validateAndSubmit(false)}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Joining...
              </>
            ) : (
              <>
                <Flame className="h-4 w-4" />
                Join and generate my plan
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
