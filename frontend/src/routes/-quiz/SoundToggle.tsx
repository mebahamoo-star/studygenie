import { Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SoundToggleProps {
  muted: boolean;
  onToggle: () => void;
  className?: string;
}

export function SoundToggle({ muted, onToggle, className }: SoundToggleProps) {
  const label = muted ? "Unmute sounds" : "Mute sounds";

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-full border border-indigo-500/25 bg-indigo-500/10 text-indigo-600 transition hover:bg-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400",
        className
      )}
    >
      {muted ? (
        <VolumeX className="h-4 w-4 text-rose-500" aria-hidden="true" />
      ) : (
        <Volume2 className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
