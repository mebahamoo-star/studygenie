import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ClipboardCheck, Layers, Lock, Timer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useIsNative } from "@/hooks/useIsNative";
import { hasUserEnrolledCourses } from "@/lib/courses-util";
import appI18n from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface StudyTileConfig {
  to: "/flashcards" | "/quiz" | "/pomodoro";
  labelKey: "nav.flashcards" | "nav.quiz" | "nav.pomodoro";
  icon: typeof Layers;
  requiresCourse: boolean;
  iconBgClass: string;
  iconTextClass: string;
}

const STUDY_TILES: readonly StudyTileConfig[] = [
  {
    to: "/flashcards",
    labelKey: "nav.flashcards",
    icon: Layers,
    requiresCourse: true,
    iconBgClass: "bg-violet-500/12 dark:bg-violet-500/20",
    iconTextClass: "text-violet-600 dark:text-violet-400",
  },
  {
    to: "/quiz",
    labelKey: "nav.quiz",
    icon: ClipboardCheck,
    requiresCourse: true,
    iconBgClass: "bg-sky-500/12 dark:bg-sky-500/20",
    iconTextClass: "text-sky-600 dark:text-sky-400",
  },
  {
    to: "/pomodoro",
    labelKey: "nav.pomodoro",
    icon: Timer,
    requiresCourse: false,
    iconBgClass: "bg-amber-500/12 dark:bg-amber-500/20",
    iconTextClass: "text-amber-600 dark:text-amber-400",
  },
];

/**
 * Native-only row of three large study tool tiles at the top of /plan
 * (Flashcards, Quiz, Pomodoro), replacing the sidebar submenu on mobile.
 * Returns null on web (including mobile web) and during SSR/hydration.
 */
export function StudyToolTiles() {
  const isNative = useIsNative();
  const { t } = useTranslation("translation", { i18n: appI18n });
  const [hasEnrolledCourses, setHasEnrolledCourses] = useState<boolean>(() =>
    typeof window === "undefined" ? false : hasUserEnrolledCourses()
  );

  useEffect(() => {
    if (!isNative) return;
    const sync = () => setHasEnrolledCourses(hasUserEnrolledCourses());
    sync();
    window.addEventListener("sg-courses-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("sg-courses-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, [isNative]);

  if (!isNative) return null;

  const isAnyLocked = !hasEnrolledCourses;
  const lockedMessage = t("studyTiles.lockedHint");

  return (
    <section
      aria-label={t("studyTiles.label")}
      data-testid="study-tool-tiles"
      className="w-full space-y-2"
    >
      <div className="grid grid-cols-3 gap-2.5">
        {STUDY_TILES.map((tile) => {
          const locked = tile.requiresCourse && !hasEnrolledCourses;
          const Icon = tile.icon;
          const label = t(tile.labelKey);

          const tileClass = cn(
            "relative flex min-h-[84px] w-full flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3 text-center shadow-soft transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            locked
              ? "border-border/60 bg-muted/50 text-muted-foreground opacity-75 dark:bg-muted/30"
              : "border-border/80 bg-card text-foreground active:scale-[0.97] hover:border-primary/40"
          );

          const content = (
            <>
              {locked && (
                <Lock
                  aria-hidden="true"
                  className="absolute top-2 end-2 h-3.5 w-3.5 text-muted-foreground/80"
                />
              )}
              <span
                className={cn(
                  "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
                  locked
                    ? "bg-muted text-muted-foreground dark:bg-muted/60"
                    : cn(tile.iconBgClass, tile.iconTextClass)
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="max-w-full text-xs font-semibold leading-tight">
                {label}
              </span>
            </>
          );

          if (locked) {
            return (
              <button
                key={tile.to}
                type="button"
                aria-disabled="true"
                aria-label={`${label} — ${lockedMessage}`}
                data-testid={`study-tile-${tile.to.slice(1)}`}
                data-locked="true"
                onClick={() => toast.info(lockedMessage)}
                className={tileClass}
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={tile.to}
              to={tile.to}
              preload="intent"
              data-testid={`study-tile-${tile.to.slice(1)}`}
              data-locked="false"
              className={tileClass}
            >
              {content}
            </Link>
          );
        })}
      </div>

      {isAnyLocked && (
        <p
          role="note"
          data-testid="study-tiles-locked-hint"
          className="flex items-center gap-1.5 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground dark:bg-muted/25"
        >
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{lockedMessage}</span>
        </p>
      )}
    </section>
  );
}
