import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { Card } from "@/components/AppShell";
import { getCourseTheme } from "./courseTheme";
import { SoundToggle } from "./SoundToggle";
import type { QuizSoundName } from "./useSound";
import { cn } from "@/lib/utils";

export interface QuizCountdownProps {
  courseName: string;
  muted: boolean;
  onToggleMute: () => void;
  onPlaySound: (name: QuizSoundName) => void;
  onComplete: () => void;
}

const STEPS: Array<string> = ["3", "2", "1", "GO!"];

export function QuizCountdown({
  courseName,
  muted,
  onToggleMute,
  onPlaySound,
  onComplete,
}: QuizCountdownProps) {
  const prefersReduced = useReducedMotion();
  const [stepIndex, setStepIndex] = useState(0);
  const theme = useMemo(() => getCourseTheme(courseName), [courseName]);

  useEffect(() => {
    const current = STEPS[stepIndex];
    if (current === "GO!") {
      onPlaySound("go");
    } else {
      onPlaySound("tick");
    }

    const timer = window.setTimeout(() => {
      if (stepIndex >= STEPS.length - 1) {
        onComplete();
      } else {
        setStepIndex((prev) => prev + 1);
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [stepIndex, onPlaySound, onComplete]);

  const label = STEPS[stepIndex] ?? "GO!";
  const isGo = label === "GO!";

  return (
    <div className="mx-auto max-w-2xl" data-testid="quiz-countdown">
      <Card className="relative flex min-h-[380px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-border/70 p-8 text-center shadow-soft">
        <SoundToggle
          muted={muted}
          onToggle={onToggleMute}
          className="absolute end-4 top-4 z-20"
        />
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute h-56 w-56 rounded-full blur-3xl opacity-70",
            theme.glowBg
          )}
        />

        <div
          className={cn(
            "relative z-10 mb-6 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-bold",
            theme.border,
            theme.badgeBg
          )}
        >
          <bdi>{courseName}</bdi> · Let&apos;s go!
        </div>

        {/* Pulsing outer ring */}
        <div
          className={cn(
            "relative z-10 grid h-40 w-40 place-items-center rounded-full border-4",
            theme.border,
            theme.glowBg,
            !prefersReduced && "animate-pulse"
          )}
        >
          {!prefersReduced && (
            <>
              <Sparkles
                className="absolute -left-5 -top-3 h-6 w-6 text-amber-400 animate-bounce"
                aria-hidden="true"
              />
              <Sparkles
                className="absolute -bottom-3 -right-5 h-6 w-6 text-purple-400 animate-bounce"
                aria-hidden="true"
              />
            </>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={label}
              initial={
                prefersReduced ? { opacity: 1 } : { scale: 0.45, opacity: 0 }
              }
              animate={
                prefersReduced ? { opacity: 1 } : { scale: 1, opacity: 1 }
              }
              exit={
                prefersReduced ? { opacity: 0 } : { scale: 1.35, opacity: 0 }
              }
              transition={{ duration: 0.32, ease: "easeOut" }}
              className={
                isGo
                  ? cn(
                      "bg-gradient-to-r bg-clip-text font-display text-5xl font-extrabold text-transparent",
                      theme.gradientText
                    )
                  : "font-display text-6xl font-extrabold text-foreground"
              }
            >
              {label}
            </motion.div>
          </AnimatePresence>
        </div>

        <p className="relative z-10 mt-6 text-sm font-medium text-muted-foreground">
          {isGo ? "Let's do this!" : "Get ready..."}
        </p>
      </Card>
    </div>
  );
}
