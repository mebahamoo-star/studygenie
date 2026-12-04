import { motion, useReducedMotion } from "framer-motion";
import { Check, Clock, Sparkles } from "lucide-react";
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
  mode: QuizMode;
  duration: TimedDuration;
  onSelectMode: (mode: QuizMode) => void;
  onSelectDuration: (duration: TimedDuration) => void;
  onPlayClick?: () => void;
}

const PRESET_MINUTES: number[] = [5, 10, 15, 30];

export function ModeSelector({
  mode,
  duration,
  onSelectMode,
  onSelectDuration,
  onPlayClick,
}: ModeSelectorProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
          "relative cursor-pointer rounded-2xl border-2 p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
          mode === "timed"
            ? "border-amber-500 bg-amber-500/10 shadow-[0_0_24px_rgba(245,158,11,0.22)] dark:bg-amber-500/15"
            : "border-border/70 bg-card/70 hover:border-amber-500/50 hover:bg-amber-500/5"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/15 text-lg text-amber-600 dark:text-amber-400">
              ⏱️
            </span>
            <div>
              <div className="font-bold text-foreground">Timed Challenge</div>
              <div className="text-xs text-muted-foreground">
                Bonus XP for fast answers
              </div>
            </div>
          </div>

          {mode === "timed" && (
            <motion.span
              initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-500 text-white shadow-sm"
            >
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </motion.span>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <span className="flex items-center gap-1.5 font-semibold">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Whole quiz time limit:</span>
          </span>
          <span className="text-[11px] font-medium text-muted-foreground">Max 30 min</span>
        </div>

        <div
          className="mt-2 space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-background/80 px-2.5 py-1.5">
            <button
              type="button"
              aria-label="Decrease quiz minutes"
              disabled={duration <= MIN_TIMED_MINUTES}
              onClick={() => {
                onPlayClick?.();
                onSelectMode("timed");
                onSelectDuration(clampTimedMinutes(duration - 1));
              }}
              className="grid h-7 w-7 place-items-center rounded-lg border border-border/70 bg-muted/60 text-sm font-bold text-foreground transition hover:border-amber-400 disabled:opacity-40"
            >
              -
            </button>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={MIN_TIMED_MINUTES}
                max={MAX_TIMED_MINUTES}
                value={duration}
                aria-label="Quiz time in minutes"
                onChange={(e) => {
                  onSelectMode("timed");
                  const parsed = Number(e.target.value);
                  if (!Number.isNaN(parsed)) {
                    onSelectDuration(clampTimedMinutes(parsed));
                  }
                }}
                className="w-12 rounded-md border border-border/60 bg-background px-1.5 py-0.5 text-center text-sm font-bold tabular-nums text-foreground focus:border-amber-500 focus:outline-none"
              />
              <span className="text-xs font-semibold text-muted-foreground">min</span>
            </div>

            <button
              type="button"
              aria-label="Increase quiz minutes"
              disabled={duration >= MAX_TIMED_MINUTES}
              onClick={() => {
                onPlayClick?.();
                onSelectMode("timed");
                onSelectDuration(clampTimedMinutes(duration + 1));
              }}
              className="grid h-7 w-7 place-items-center rounded-lg border border-border/70 bg-muted/60 text-sm font-bold text-foreground transition hover:border-amber-400 disabled:opacity-40"
            >
              +
            </button>
          </div>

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
            className="h-1.5 w-full cursor-pointer accent-amber-500"
          />

          <div className="flex items-center gap-1.5">
            {PRESET_MINUTES.map((mins) => {
              const active = duration === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    onPlayClick?.();
                    onSelectMode("timed");
                    onSelectDuration(mins);
                  }}
                  className={cn(
                    "flex-1 rounded-lg border px-2 py-1 text-xs font-bold transition",
                    active && mode === "timed"
                      ? "border-amber-500 bg-amber-500 text-white shadow-xs"
                      : "border-border/80 bg-background/80 text-foreground hover:border-amber-400"
                  )}
                >
                  {mins}m
                </button>
              );
            })}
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
          "relative flex cursor-pointer flex-col justify-between rounded-2xl border-2 p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-teal-500",
          mode === "relax"
            ? "border-teal-500 bg-gradient-to-br from-teal-500/12 to-cyan-500/12 shadow-[0_0_24px_rgba(20,184,166,0.22)] dark:from-teal-500/20 dark:to-cyan-500/15"
            : "border-border/70 bg-card/70 hover:border-teal-500/50 hover:bg-teal-500/5"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-500/15 text-lg text-teal-600 dark:text-teal-400">
              🧘
            </span>
            <div>
              <div className="font-bold text-foreground">Relax Mode</div>
              <div className="text-xs text-muted-foreground">
                Take your time, just check what you remember.
              </div>
            </div>
          </div>

          {mode === "relax" && (
            <motion.span
              initial={prefersReduced ? false : { scale: 0, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gradient-to-r from-teal-500 to-cyan-500 text-white shadow-sm"
            >
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </motion.span>
          )}
        </div>

        <div className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-teal-500/10 px-3 py-2 text-xs font-semibold text-teal-700 dark:text-teal-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>No rush, you&apos;ve got this 💙</span>
        </div>
      </motion.div>
    </div>
  );
}
