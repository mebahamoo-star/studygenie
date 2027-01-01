import { motion, AnimatePresence } from "framer-motion";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BadgeItem } from "@/lib/api/types";
import { getCategoryIcon, getTierStyle, inferBadgeLevel, inferBadgeTier } from "@/lib/badges";
import { cn } from "@/lib/utils";

interface BadgeCelebrationModalProps {
  badges: BadgeItem[];
  onDismiss: () => void;
}

export function BadgeCelebrationModal({ badges, onDismiss }: BadgeCelebrationModalProps) {
  if (!badges || badges.length === 0) return null;

  const badge = badges[0]!;
  const tier = inferBadgeTier(badge);
  const level = inferBadgeLevel(badge);
  const style = getTierStyle(tier);
  const Icon = getCategoryIcon(badge.category || badge.id);

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="New badge unlocked"
        data-testid="badge-celebration-modal"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.85, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 10 }}
          transition={{ type: "spring", stiffness: 320, damping: 24 }}
          className="relative w-full max-w-sm overflow-hidden rounded-3xl border bg-card p-6 text-center shadow-2xl"
        >
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close celebration"
            className="absolute right-4 top-4 rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="mx-auto mb-2 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            New Badge Unlocked!
          </div>

          <motion.div
            initial={{ rotate: -10, scale: 0.7 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.08 }}
            className={cn(
              "mx-auto my-4 grid h-24 w-24 place-items-center rounded-3xl",
              style.bgClass,
              style.textClass,
              style.ringClass
            )}
          >
            <Icon className="h-12 w-12" />
          </motion.div>

          <div className="mb-2 flex items-center justify-center gap-2">
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider", style.pillClass)}>
              Level {level} · {style.label}
            </span>
          </div>

          <h3 className="font-display text-2xl font-bold text-foreground">{badge.name}</h3>
          <p className="mt-1.5 text-sm text-muted-foreground">{badge.description}</p>

          {badges.length > 1 && (
            <p className="mt-3 text-xs font-semibold text-primary">
              +{badges.length - 1} more {badges.length - 1 === 1 ? "badge" : "badges"} unlocked!
            </p>
          )}

          <div className="mt-6">
            <Button onClick={onDismiss} className="w-full rounded-xl font-bold">
              {badges.length > 1 ? "Next Badge" : "Awesome!"}
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
