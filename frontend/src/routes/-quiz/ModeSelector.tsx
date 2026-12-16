import { motion, useReducedMotion } from "framer-motion";
import { Check, Clock, Minus, Plus, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export type QuizMode = "timed" | "relax";
export type TimedDuration = number;

export const MIN_TIMED_MINUTES = 1;
export const MAX_TIMED_MINUTES = 30;
export const DEFAULT_TIMED_MINUTES = 10;

export function clampTimedMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_TIMED_MINUTES;
  return Math.max(MIN_TIMED_MINUTES, Math.min(MAX_TIMED_MINUTES, Math.round(minutes)));
}

export interface ModeSelectorProps {
  mode: QuizMode | null;
  duration: TimedDuration;
  onSelectMode: (mode: QuizMode) => void;
  onSelectDuration: (duration: TimedDuration) => void;
  onPlayClick?: () => void;
}

export function ModeSelector({
  mode,
  duration,
  onSelectMode,
  onSelectDuration,
  onPlayClick,
}: ModeSelectorProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {/* Timed Challenge Card */}
      <motion.div
        role="button"
        tabIndex={0}
        aria-pressed={mode === "timed"}
        onClick={() => {
          onPlayClick?.();
          onSelectMode("timed");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPlayClick?.();
            onSelectMode("timed");
          }
        }}
        whileHover={prefersReduced ? {} : { y: -2 }}
        whileTap={prefersReduced ? {} : { scale: 0.99 }}
        className={cn(
          "relative cursor-pointer rounded-2xl border-2 p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
          mode === "timed"
            ? "border-amber-500 bg-amber-500/10 shadow-[0_0_24px_rgba(245,158,11,0.22)] dark:bg-amber-500/15"
            : "border-border/70 bg-card/70 hover:border-amber-500/50 hover:bg-amber-500/5"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-base text-amber-600 dark:text-amber-400">
              ⏱️
            </span>
            <div>
              <div className="text-sm font-bold text-foreground leading-snug">Timed Challenge</div>
              <div className="text-[11px] text-muted-foreground leading-tight">
                Bonus XP for fast answers
              </div>
            </div>
          </div>

          {mode === "timed" && (
            <motion.span
              initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-amber-500 text-white shadow-sm"
            >
              <Check className="h-3 w-3 stroke-[3]" />
            </motion.span>
          )}
        </div>

        <div
          className="mt-2 space-y-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            <Clock className="h-3 w-3 shrink-0" />
            <span>Whole quiz time limit:</span>
          </div>

          <div className="flex items-center justify-between gap-1.5 rounded-lg border border-amber-500/25 bg-background/70 px-2 py-1">
            <button
              type="button"
              aria-label="Decrease time limit"
              disabled={duration <= MIN_TIMED_MINUTES}
              onClick={() => {
                onPlayClick?.();
                onSelectMode("timed");
                onSelectDuration(clampTimedMinutes(duration - 1));
              }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-border/70 bg-background text-foreground shadow-2xs transition hover:border-amber-500/60 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="h-3 w-3" />
            </button>

            <span className="text-base font-extrabold tabular-nums text-foreground leading-none">
              {duration} min
            </span>

            <button
              type="button"
              aria-label="Increase time limit"
              disabled={duration >= MAX_TIMED_MINUTES}
              onClick={() => {
                onPlayClick?.();
                onSelectMode("timed");
                onSelectDuration(clampTimedMinutes(duration + 1));
              }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-border/70 bg-background text-foreground shadow-2xs transition hover:border-amber-500/60 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <div className="space-y-0.5">
            <input
              type="range"
              min={MIN_TIMED_MINUTES}
              max={MAX_TIMED_MINUTES}
              value={duration}
              aria-label="Quiz minutes slider"
              onChange={(e) => {
                onSelectMode("timed");
                onSelectDuration(clampTimedMinutes(Number(e.target.value)));
              }}
              className="h-1 w-full cursor-pointer accent-amber-500"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground leading-none">
              <span>{MIN_TIMED_MINUTES} min</span>
              <span>{MAX_TIMED_MINUTES} min</span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Relax Mode Card */}
      <motion.div
        role="button"
        tabIndex={0}
        aria-pressed={mode === "relax"}
        onClick={() => {
          onPlayClick?.();
          onSelectMode("relax");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPlayClick?.();
            onSelectMode("relax");
          }
        }}
        whileHover={prefersReduced ? {} : { y: -2 }}
        whileTap={prefersReduced ? {} : { scale: 0.99 }}
        className={cn(
          "relative flex cursor-pointer flex-col justify-between rounded-2xl border-2 p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-teal-500",
          mode === "relax"
            ? "border-teal-500 bg-gradient-to-br from-teal-500/12 to-cyan-500/12 shadow-[0_0_24px_rgba(20,184,166,0.22)] dark:from-teal-500/20 dark:to-cyan-500/15"
            : "border-border/70 bg-card/70 hover:border-teal-500/50 hover:bg-teal-500/5"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-teal-500/15 text-base text-teal-600 dark:text-teal-400">
              🧘
            </span>
            <div>
              <div className="text-sm font-bold text-foreground leading-snug">Relax Mode</div>
              <div className="text-[11px] text-muted-foreground leading-tight">
                Take your time, just check what you remember.
              </div>
            </div>
          </div>

          {mode === "relax" && (
            <motion.span
              initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-gradient-to-r from-teal-500 to-cyan-500 text-white shadow-sm"
            >
              <Check className="h-3 w-3 stroke-[3]" />
            </motion.span>
          )}
        </div>

        <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-teal-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
          <Sparkles className="h-3 w-3 shrink-0" />
          <span>No rush, you&apos;ve got this 💙</span>
        </div>
      </motion.div>
    </div>
  );
}
