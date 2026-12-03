import { motion, useReducedMotion } from "framer-motion";
import { Check, Clock, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export type QuizMode = "timed" | "relax";
export type TimedDuration = 15 | 30 | 60;

export interface ModeSelectorProps {
  mode: QuizMode;
  duration: TimedDuration;
  onSelectMode: (mode: QuizMode) => void;
  onSelectDuration: (duration: TimedDuration) => void;
  onPlayClick?: () => void;
}

const DURATIONS: TimedDuration[] = [15, 30, 60];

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

        <div className="mt-3 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span className="font-semibold">Time per question:</span>
        </div>

        <div
          className="mt-2 flex items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          {DURATIONS.map((sec) => {
            const active = duration === sec;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => {
                  onPlayClick?.();
                  onSelectMode("timed");
                  onSelectDuration(sec);
                }}
                className={cn(
                  "flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition",
                  active && mode === "timed"
                    ? "border-amber-500 bg-amber-500 text-white shadow-xs"
                    : "border-border/80 bg-background/80 text-foreground hover:border-amber-400"
                )}
              >
                {sec}s
              </button>
            );
          })}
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
