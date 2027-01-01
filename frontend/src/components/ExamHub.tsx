import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Card } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { daysUntil, deleteExam, type Exam } from "@/lib/exam";
import { CountingNumber } from "@/components/animate-ui/texts/counting-number";

export function getExamUrgency(rawDays: number): "past" | "red" | "orange" | "purple" {
  if (rawDays < 0) return "past";
  if (rawDays < 3) return "red";
  if (rawDays < 7) return "orange";
  return "purple";
}

function getUrgency(rawDays: number): "past" | "red" | "orange" | "purple" {
  return getExamUrgency(rawDays);
}

function getReminderMessage(rawDays: number): string {
  const days = Math.abs(rawDays);
  if (rawDays < 0) {
    return days === 1
      ? "This exam took place yesterday. Hope it went great! 🎉"
      : `This exam took place ${days} days ago. Hope it went great! 🎉`;
  }
  if (rawDays === 0) {
    return "Today is exam day! Take a deep breath and give it your best. 🌟";
  }
  if (days === 1) {
    return "Exam is tomorrow! Review key points and get a good night's rest. 🌙";
  }
  if (days <= 3) {
    return "Final stretch! Focus on high-yield topics and stay calm. 🎯";
  }
  if (days <= 7) {
    return "1 week left! Steady daily review will keep you prepared. ⏱️";
  }
  return "Plenty of time ahead — pace yourself and stay consistent. 📚";
}

export function ExamsSection({
  exams,
  onRemove,
  resolveCourseName,
}: {
  exams: Exam[];
  onRemove?: () => void;
  resolveCourseName?: (nameOrCode: string) => string;
}) {
  const [tab, setTab] = useState<"upcoming" | "passed">("upcoming");
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);

  const displayName = (course: string) =>
    resolveCourseName ? resolveCourseName(course) : course;

  const { upcoming, passed } = useMemo(() => {
    const up: Exam[] = [];
    const pa: Exam[] = [];
    exams.forEach((ex) => {
      if (daysUntil(ex.date) >= 0) {
        up.push(ex);
      } else {
        pa.push(ex);
      }
    });
    up.sort((a, b) => daysUntil(a.date) - daysUntil(b.date));
    pa.sort((a, b) => daysUntil(b.date) - daysUntil(a.date));
    return { upcoming: up, passed: pa };
  }, [exams]);

  const activeList = tab === "upcoming" ? upcoming : passed;

  const handleConfirmDelete = () => {
    if (!examToDelete) return;
    if (examToDelete.id) {
      deleteExam(examToDelete.id);
    } else {
      deleteExam(examToDelete.course);
    }
    toast.success("Exam reminder removed");
    if (selectedExam && (selectedExam.id === examToDelete.id || selectedExam === examToDelete)) {
      setSelectedExam(null);
    }
    setExamToDelete(null);
    onRemove?.();
  };

  return (
    <section className="lg:col-span-3 min-w-0 max-w-full flex flex-col gap-3">
      {/* Section Header: Tabs + Add Exam */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as "upcoming" | "passed")}
          className="w-auto"
        >
          <TabsList className="h-9 rounded-xl bg-muted/70 p-1">
            <TabsTrigger value="upcoming" className="rounded-lg px-3 text-xs font-semibold">
              Upcoming ({upcoming.length})
            </TabsTrigger>
            <TabsTrigger value="passed" className="rounded-lg px-3 text-xs font-semibold">
              Passed ({passed.length})
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Button variant="outline" size="sm" asChild className="gap-1.5 h-9 rounded-xl font-semibold">
          <Link to="/exam-checkin">
            <Plus className="h-3.5 w-3.5" /> Add Exam
          </Link>
        </Button>
      </div>

      {/* Horizontal scrollable exam cards */}
      {activeList.length > 0 ? (
        <div className="flex items-stretch gap-3 overflow-x-auto pb-2 snap-x snap-mandatory w-full max-w-full min-w-0">
          {activeList.map((ex, idx) => {
            const rawDays = daysUntil(ex.date);
            const isPast = rawDays < 0;
            const isToday = rawDays === 0;
            const days = Math.abs(rawDays);
            const urgency = getUrgency(rawDays);
            const courseLabel = displayName(ex.course);

            const cardBorderBg =
              urgency === "past"
                ? "border-border/80 bg-card/90 hover:border-border"
                : urgency === "red"
                  ? "border-red-500/35 bg-gradient-to-br from-card via-card to-red-500/5 hover:border-red-500/60"
                  : urgency === "orange"
                    ? "border-amber-500/35 bg-gradient-to-br from-card via-card to-amber-500/5 hover:border-amber-500/60"
                    : "border-primary/35 bg-gradient-to-br from-card via-card to-primary/5 hover:border-primary/60";

            const pillClass =
              urgency === "past"
                ? "bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30"
                : urgency === "red"
                  ? "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30"
                  : urgency === "orange"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                    : "bg-primary/15 text-primary border-primary/30";

            const daysText = isPast
              ? days === 1
                ? "1 day ago"
                : `${days} days ago`
              : isToday
                ? "Today"
                : days === 1
                  ? "1 day left"
                  : `${days} days left`;

            return (
              <div
                key={ex.id || `${ex.course}-${ex.type}-${ex.date}-${idx}`}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedExam(ex)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedExam(ex);
                  }
                }}
                className={cn(
                  "group relative flex min-w-[230px] sm:min-w-[250px] max-w-[280px] shrink-0 snap-start flex-col justify-between gap-3 rounded-2xl border p-4 text-left shadow-soft transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  cardBorderBg
                )}
              >
                {/* Top row: Exam type + ⋯ menu */}
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                    {ex.type}
                  </span>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${courseLabel} ${ex.type}`}
                        onClick={(e) => e.stopPropagation()}
                        className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenuItem asChild>
                        <Link to="/exam-checkin" className="cursor-pointer">
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setExamToDelete(ex)}
                        className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Middle: Course Name */}
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-foreground line-clamp-2 leading-snug group-hover:text-primary transition-colors">
                    {courseLabel}
                  </h3>
                </div>

                {/* Bottom: Days left badge */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums",
                      pillClass
                    )}
                  >
                    {isPast ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Bell className={cn("h-3 w-3", isToday && "animate-pulse")} />
                    )}
                    <span>{daysText}</span>
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                    Details →
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="border-dashed bg-card/60 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
                <Calendar className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold">
                  {tab === "upcoming" ? "No upcoming exams scheduled" : "No passed exams yet"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {tab === "upcoming"
                    ? "Add your exam dates to get countdowns, study plans, and spaced review kits."
                    : "Completed exams will appear here once their date passes."}
                </p>
              </div>
            </div>
            {tab === "upcoming" && (
              <Button variant="magic" size="sm" asChild className="gap-1.5 rounded-xl shrink-0">
                <Link to="/exam-checkin">
                  <Plus className="h-4 w-4" /> Add Exam
                </Link>
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Exam Details Modal */}
      <Dialog open={!!selectedExam} onOpenChange={(open) => !open && setSelectedExam(null)}>
        <DialogContent className="sm:max-w-md">
          {selectedExam && (() => {
            const rawDays = daysUntil(selectedExam.date);
            const isPast = rawDays < 0;
            const isToday = rawDays === 0;
            const days = Math.abs(rawDays);
            const urgency = getUrgency(rawDays);
            const courseLabel = displayName(selectedExam.course);
            const formattedDate = new Date(selectedExam.date + "T00:00:00").toLocaleDateString(
              undefined,
              {
                weekday: "long",
                month: "short",
                day: "numeric",
                year: "numeric",
              }
            );
            const badgeClass =
              urgency === "past"
                ? "bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30"
                : urgency === "red"
                  ? "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30"
                  : urgency === "orange"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                    : "bg-primary/15 text-primary border-primary/30";

            return (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                      {selectedExam.type}
                    </span>
                    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold", badgeClass)}>
                      {isPast
                        ? days === 1
                          ? "1 day ago"
                          : `${days} days ago`
                        : isToday
                          ? "Exam Today"
                          : days === 1
                            ? "1 day left"
                            : `${days} days left`}
                    </span>
                  </div>
                  <DialogTitle className="font-display text-xl font-bold">
                    {courseLabel}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    Exam details for {courseLabel}
                  </DialogDescription>
                </DialogHeader>

                <div className="mt-2 space-y-3 text-sm">
                  <div className="flex items-center gap-2.5 text-foreground/90">
                    <Calendar className="h-4 w-4 shrink-0 text-primary" />
                    <span className="font-medium">{formattedDate}</span>
                  </div>

                  {selectedExam.professor && (
                    <div className="flex items-center gap-2.5 text-muted-foreground">
                      <User className="h-4 w-4 shrink-0 text-primary" />
                      <span>Prof. {selectedExam.professor}</span>
                    </div>
                  )}

                  {selectedExam.uploaderName && selectedExam.uploaderName !== "You" && (
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                        <User className="h-3.5 w-3.5" />
                        Uploaded by {selectedExam.uploaderName}
                      </span>
                    </div>
                  )}

                  <div className="flex items-start gap-2 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
                    <Sparkles className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                    <span>{getReminderMessage(rawDays)}</span>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <Button variant="outline" size="sm" asChild className="rounded-xl">
                      <Link to="/exam-checkin">
                        <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                      </Link>
                    </Button>
                    <Button variant="magic" size="sm" asChild className="rounded-xl">
                      <Link to="/courses">
                        <BookOpen className="mr-1.5 h-3.5 w-3.5" /> View Course
                      </Link>
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!examToDelete} onOpenChange={(open) => !open && setExamToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Exam Reminder?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-semibold text-foreground">
                {examToDelete ? `${displayName(examToDelete.course)} (${examToDelete.type})` : "this exam"}
              </span>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export function ExamHub({
  exam,
  onRemove,
}: {
  exam: Exam;
  onRemove?: () => void;
}) {
  const rawDays = daysUntil(exam.date);
  const isPast = rawDays < 0;
  const isToday = rawDays === 0;
  const days = Math.abs(rawDays);
  const urgencyStatus = getUrgency(rawDays);

  const hubBadgeClass =
    urgencyStatus === "past"
      ? "bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30"
      : urgencyStatus === "red"
        ? "bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30"
        : urgencyStatus === "orange"
          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30"
          : "bg-primary/15 text-primary border border-primary/30";

  const hubCountdownBg =
    urgencyStatus === "past"
      ? "bg-gradient-to-br from-slate-600 to-zinc-700 shadow-slate-500/20"
      : urgencyStatus === "red"
        ? "bg-gradient-to-br from-red-500 to-rose-600 shadow-red-500/25"
        : urgencyStatus === "orange"
          ? "bg-gradient-to-br from-amber-500 to-orange-600 shadow-amber-500/25"
          : "bg-gradient-magic shadow-glow";

  const handleRemoveExam = () => {
    if (exam.id) {
      deleteExam(exam.id);
    } else {
      deleteExam(exam.course);
    }
    toast.success("Exam reminder removed");
    onRemove?.();
  };

  const formattedDate = new Date(exam.date + "T00:00:00").toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const reminderMessage = getReminderMessage(rawDays);

  return (
    <Card
      className={cn(
        "relative overflow-hidden bg-gradient-to-br from-card via-card p-4 sm:p-6 shadow-soft lg:col-span-3 transition-colors border min-w-0 max-w-full w-full",
        urgencyStatus === "past"
          ? "border-border/80 to-muted/15"
          : urgencyStatus === "red"
            ? "border-red-500/30 to-red-500/5"
            : urgencyStatus === "orange"
              ? "border-amber-500/30 to-amber-500/5"
              : "border-primary/30 to-primary/5"
      )}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between min-w-0 max-w-full w-full">
        <div className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1">
          <div className="grid h-11 w-11 sm:h-12 sm:w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Calendar className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider", hubBadgeClass)}>
                {isPast ? (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-slate-400" /> Past Exam
                  </>
                ) : isToday ? (
                  <>
                    <Bell className="h-3 w-3 animate-pulse" /> Exam Today
                  </>
                ) : (
                  <>
                    <Bell className="h-3 w-3" /> Upcoming Exam Reminder
                  </>
                )}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {exam.type}
              </span>
            </div>
            <h2 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
              {exam.course}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-muted-foreground">
              <span className="flex items-center gap-1 font-medium text-foreground/80">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                {formattedDate}
              </span>
              {exam.professor && (
                <>
                  <span>·</span>
                  <span>Prof. {exam.professor}</span>
                </>
              )}
              {exam.uploaderName && exam.uploaderName !== "You" && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-primary/90 font-semibold bg-primary/10 px-2 py-0.5 rounded-md text-xs">
                    <User className="h-3 w-3" /> Uploaded by {exam.uploaderName}
                  </span>
                </>
              )}
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-xs sm:text-sm font-medium text-foreground/80 break-words">
              <Sparkles className="h-4 w-4 shrink-0 text-primary mt-0.5" />
              <span>{reminderMessage}</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 border-t pt-3 sm:border-0 sm:pt-0 sm:flex-col sm:items-end">
          <div className={cn("rounded-2xl px-5 py-3 text-center text-white shadow-glow", hubCountdownBg)}>
            <div className="font-display text-3xl font-extrabold leading-none">
              <CountingNumber key={exam.id || exam.course} number={days} fromNumber={0} className="tabular-nums" />
            </div>
            <div className="mt-0.5 text-[10px] font-bold tracking-wider opacity-90 uppercase">
              {isPast
                ? (days === 1 ? "Day Ago" : "Days Ago")
                : (days === 1 ? "Day Left" : "Days Left")}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" asChild className="h-8 px-2.5 text-xs text-primary hover:text-primary font-semibold">
              <Link to="/courses" title="View associated course syllabus and chapters">
                <BookOpen className="mr-1 h-3.5 w-3.5" /> Course
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground">
              <Link to="/exam-checkin" title="Edit or add exams">
                <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRemoveExam}
              className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              title="Dismiss reminder"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function UpcomingExamsCard({
  exams,
  onRemove,
  resolveCourseName,
}: {
  exams: Exam[];
  onRemove?: () => void;
  resolveCourseName?: (nameOrCode: string) => string;
}) {
  const [allOpen, setAllOpen] = useState(false);

  const displayName = (course: string) =>
    resolveCourseName ? resolveCourseName(course) : course;

  const { groupedTop3, totalCount } = useMemo(() => {
    const upcoming = exams
      .filter((ex) => ex.date && daysUntil(ex.date) >= 0)
      .sort((a, b) => daysUntil(a.date) - daysUntil(b.date));

    const map = new Map<string, { courseName: string; nearest: Exam; items: Exam[] }>();
    for (const ex of upcoming) {
      const name = displayName(ex.course);
      const key = name.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { courseName: name, nearest: ex, items: [ex] });
      } else {
        existing.items.push(ex);
      }
    }

    const groups = Array.from(map.values()).sort(
      (a, b) => daysUntil(a.nearest.date) - daysUntil(b.nearest.date),
    );
    return {
      groupedTop3: groups.slice(0, 3),
      totalCount: exams.length,
    };
  }, [exams, resolveCourseName]);

  return (
    <>
      <Card className="min-w-0 max-w-full p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="h-4 w-4 text-primary shrink-0" />
            <h2 className="font-display text-base font-bold truncate">Upcoming exams</h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs font-semibold text-primary">
              <Link to="/exam-checkin">
                <Plus className="mr-1 h-3 w-3" /> Add
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs font-semibold rounded-lg"
              onClick={() => setAllOpen(true)}
            >
              View all ({totalCount})
            </Button>
          </div>
        </div>

        {groupedTop3.length === 0 ? (
          <div className="rounded-xl border border-dashed py-5 px-3 text-center text-xs text-muted-foreground">
            No upcoming exams scheduled.{" "}
            <Link to="/exam-checkin" className="font-semibold text-primary hover:underline">
              Add Exam
            </Link>
          </div>
        ) : (
          <div className="space-y-2" data-testid="upcoming-exams-grouped">
            {groupedTop3.map((g) => {
              const rawDays = daysUntil(g.nearest.date);
              const urgency = getExamUrgency(rawDays);
              const badgeClasses =
                urgency === "red"
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : urgency === "orange"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    : "border-primary/30 bg-primary/10 text-primary";
              const dayText =
                rawDays === 0 ? "Today" : rawDays === 1 ? "Tomorrow" : `${rawDays}d left`;

              return (
                <div
                  key={g.courseName}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {g.courseName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                      {g.items.map((item, idx) => (
                        <span key={item.id ?? `${item.type}-${idx}`} className="rounded bg-muted px-1.5 py-0.5 font-medium">
                          {item.type || "Exam"}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span
                    data-urgency={urgency}
                    className={cn(
                      "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
                      badgeClasses,
                    )}
                  >
                    {dayText}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Dialog open={allOpen} onOpenChange={setAllOpen}>
        <DialogContent className="w-[min(860px,95vw)] max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>All Exams</DialogTitle>
            <DialogDescription>Upcoming and passed exams across your courses.</DialogDescription>
          </DialogHeader>
          <ExamsSection
            exams={exams}
            {...(resolveCourseName ? { resolveCourseName } : {})}
            {...(onRemove ? { onRemove } : {})}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
