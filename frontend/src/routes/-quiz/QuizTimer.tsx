import { useReducedMotion } from "framer-motion";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export interface QuizTimerProps {
  timeLeft: number;
  totalTime: number;
}

export function QuizTimer({ timeLeft, totalTime }: QuizTimerProps) {
  const prefersReduced = useReducedMotion();
  const safeTotal = Math.max(1, totalTime);
  const clampedLeft = Math.max(0, timeLeft);
  const ratio = Math.max(0, Math.min(1, clampedLeft / safeTotal));
  const isDanger = clampedLeft <= Math.min(30, Math.max(10, Math.round(safeTotal * 0.1)));
  const displayTime =
    safeTotal >= 60
      ? `${Math.floor(clampedLeft / 60)}:${String(clampedLeft % 60).padStart(2, "0")}`
      : `${clampedLeft}s`;

  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - ratio);

  return (
    <div
      data-testid="quiz-timer"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold transition-colors",
        isDanger
          ? "border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-400"
          : "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
        isDanger && !prefersReduced && "animate-pulse"
      )}
    >
      <div className="relative grid h-7 w-7 place-items-center">
        <svg className="h-7 w-7 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            className="opacity-20"
          />
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        <Clock className="absolute h-3 w-3" aria-hidden="true" />
      </div>
      <span className="tabular-nums text-sm">{displayTime}</span>
    </div>
  );
}
