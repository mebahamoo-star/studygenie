import { useCallback, useEffect, useRef, useState } from "react";

const MUTE_STORAGE_KEY = "sg-quiz-sound-muted";
const MUTE_SYNC_EVENT = "sg-quiz-sound-mute-changed";

export type QuizSoundName =
  | "click"
  | "tick"
  | "go"
  | "correct"
  | "wrong"
  | "warning"
  | "streak"
  | "victory";

function readInitialMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function useSound() {
  const [muted, setMuted] = useState<boolean>(readInitialMuted);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
    } catch {
      // ignore storage errors
    }
  }, [muted]);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const next = (e as CustomEvent<boolean>).detail;
      if (typeof next === "boolean") {
        setMuted(next);
      }
    };
    window.addEventListener(MUTE_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(MUTE_SYNC_EVENT, handleSync);
  }, []);

  const getContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === "suspended") {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  const playTone = useCallback(
    (
      ctx: AudioContext,
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType = "sine",
      peakGain = 0.12
    ) => {
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    },
    []
  );

  const play = useCallback(
    (name: QuizSoundName) => {
      if (muted) return;
      const ctx = getContext();
      if (!ctx) return;

      switch (name) {
        case "click":
          playTone(ctx, 640, 0, 0.06, "sine", 0.07);
          break;
        case "tick":
          playTone(ctx, 520, 0, 0.09, "triangle", 0.11);
          break;
        case "go":
          playTone(ctx, 523.25, 0, 0.16, "triangle", 0.12);
          playTone(ctx, 659.25, 0.06, 0.18, "triangle", 0.12);
          playTone(ctx, 783.99, 0.12, 0.28, "sine", 0.14);
          break;
        case "correct":
          playTone(ctx, 587.33, 0, 0.14, "sine", 0.12);
          playTone(ctx, 880, 0.08, 0.24, "sine", 0.14);
          break;
        case "wrong":
          playTone(ctx, 260, 0, 0.14, "triangle", 0.1);
          playTone(ctx, 195, 0.09, 0.2, "triangle", 0.09);
          break;
        case "warning":
          playTone(ctx, 880, 0, 0.08, "sine", 0.09);
          break;
        case "streak":
          playTone(ctx, 523.25, 0, 0.11, "sine", 0.1);
          playTone(ctx, 659.25, 0.07, 0.11, "sine", 0.11);
          playTone(ctx, 783.99, 0.14, 0.12, "sine", 0.12);
          playTone(ctx, 1046.5, 0.21, 0.24, "sine", 0.14);
          break;
        case "victory":
          playTone(ctx, 523.25, 0, 0.16, "triangle", 0.11);
          playTone(ctx, 659.25, 0.11, 0.16, "triangle", 0.11);
          playTone(ctx, 783.99, 0.22, 0.18, "triangle", 0.12);
          playTone(ctx, 1046.5, 0.34, 0.42, "sine", 0.15);
          break;
      }
    },
    [muted, getContext, playTone]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, String(next));
        window.dispatchEvent(new CustomEvent(MUTE_SYNC_EVENT, { detail: next }));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return { muted, toggleMute, play };
}
