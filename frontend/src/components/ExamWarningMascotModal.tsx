import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import { useOptionalApp } from "@/lib/app-state";

export interface ExamWarningMascotModalProps {
  /** Controls whether the floating mascot alert is visible. */
  open: boolean;
  /** Callback invoked when the alert requests to open or close. */
  onOpenChange: (open: boolean) => void;
  /** Optional course name to highlight in the warning pill. */
  courseName?: string;
  /** Optional remaining days until the exam. */
  daysRemaining?: number;
  /** Optional accessible heading label for screen readers. */
  title?: string;
  /** Optional custom warning pill message. */
  message?: string;
  /** Optional custom close button accessible label. */
  dismissLabel?: string;
}

/**
 * Frameless full-viewport floating mascot alert featuring `/assets/genie-late.webp`
 * directly centered over a subtle translucent backdrop. Click anywhere or press Escape to dismiss.
 */
export function ExamWarningMascotModal({
  open,
  onOpenChange,
  courseName,
  daysRemaining,
  title,
  message,
  dismissLabel,
}: ExamWarningMascotModalProps) {
  const lang = useOptionalApp()?.lang ?? "en";
  const isAr = lang === "ar";

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const pillText = (() => {
    if (message) return message;

    if (courseName) {
      const base = isAr
        ? `${courseName}: اقترب موعد الامتحان! الوقت ينفد!`
        : `${courseName}: Exam is approaching! Time is running out!`;
      if (typeof daysRemaining === "number") {
        return isAr
          ? `${base} (متبقي ${daysRemaining} يوم)`
          : `${base} (${daysRemaining}d left)`;
      }
      return base;
    }

    return isAr
      ? "اقترب موعد الامتحان! الوقت ينفد!"
      : "Exam is approaching! Time is running out!";
  })();

  const accessibleLabel =
    title ?? (isAr ? "تنبيه اقتراب موعد الامتحان" : "Exam approaching alert");

  const closeLabel =
    dismissLabel ?? (isAr ? "إغلاق التنبيه" : "Close alert");

  const overlay = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={accessibleLabel}
      dir={isAr ? "rtl" : "ltr"}
      onClick={() => onOpenChange(false)}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/30 backdrop-blur-[2px] cursor-pointer animate-in fade-in duration-200"
    >
      <button
        type="button"
        aria-label={closeLabel}
        onClick={(e) => {
          e.stopPropagation();
          onOpenChange(false);
        }}
        className="fixed top-5 right-5 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white/90 backdrop-blur-sm transition hover:bg-black/65 hover:text-white cursor-pointer"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>

      <img
        src="/assets/genie-late.webp"
        alt={
          isAr
            ? "الجني يحذرك من اقتراب موعد الامتحان"
            : "Urgent StudyGenie exam warning mascot"
        }
        draggable={false}
        className="w-64 h-64 sm:w-72 sm:h-72 object-contain select-none pointer-events-none"
      />

      <div className="inline-flex items-center gap-2 rounded-full bg-slate-900/90 px-4 py-2 text-xs sm:text-sm font-semibold text-white backdrop-blur-md animate-in zoom-in-95 duration-200">
        <AlertTriangle
          className="h-4 w-4 text-amber-400 shrink-0"
          aria-hidden="true"
        />
        <span>{pillText}</span>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(overlay, document.body);
  }

  return overlay;
}
