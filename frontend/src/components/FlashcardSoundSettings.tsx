import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play, SlidersHorizontal, Volume2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type SpeechSpeed = "slow" | "normal" | "fast";
export type SoundPack = "soft" | "game" | "magic" | "none";
export type FlashcardEffectName = "flip" | "correct" | "wrong" | "streak" | "victory";

export interface FlashcardSoundConfig {
  voiceArURI: string;
  voiceEnURI: string;
  speed: SpeechSpeed;
  voiceVolume: number;
  soundPack: SoundPack;
  effectsVolume: number;
}

const STORAGE_KEY = "sg-flashcards-sound-settings";

const DEFAULT_CONFIG: FlashcardSoundConfig = {
  voiceArURI: "",
  voiceEnURI: "",
  speed: "normal",
  voiceVolume: 0.9,
  soundPack: "soft",
  effectsVolume: 0.7,
};

const SPEED_RATE: Record<SpeechSpeed, number> = {
  slow: 0.8,
  normal: 1.0,
  fast: 1.25,
};

function loadConfig(): FlashcardSoundConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      voiceArURI: typeof parsed.voiceArURI === "string" ? parsed.voiceArURI : "",
      voiceEnURI: typeof parsed.voiceEnURI === "string" ? parsed.voiceEnURI : "",
      speed: parsed.speed === "slow" || parsed.speed === "fast" ? parsed.speed : "normal",
      voiceVolume:
        typeof parsed.voiceVolume === "number" && parsed.voiceVolume >= 0 && parsed.voiceVolume <= 1
          ? parsed.voiceVolume
          : DEFAULT_CONFIG.voiceVolume,
      soundPack:
        parsed.soundPack === "soft" ||
        parsed.soundPack === "game" ||
        parsed.soundPack === "magic" ||
        parsed.soundPack === "none"
          ? parsed.soundPack
          : DEFAULT_CONFIG.soundPack,
      effectsVolume:
        typeof parsed.effectsVolume === "number" && parsed.effectsVolume >= 0 && parsed.effectsVolume <= 1
          ? parsed.effectsVolume
          : DEFAULT_CONFIG.effectsVolume,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function scoreVoice(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  let score = 0;
  if (name.includes("natural")) score += 4;
  if (name.includes("online")) score += 2;
  if (!v.localService) score += 1;
  return score;
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // markdown links [text](url) -> text
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, " ") // emojis & joiners
    .replace(/[`*_~#>|]/g, " ") // markdown formatting
    .replace(/[•·→←↔✨🎉🔥💪]/g, " ") // decorative symbols
    .replace(/\s+/g, " ")
    .trim();
}

export function useFlashcardAudio(muted: boolean) {
  const [config, setConfig] = useState<FlashcardSoundConfig>(loadConfig);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceWarning, setVoiceWarning] = useState<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage errors
    }
  }, [config]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list && list.length > 0) {
          setVoices(list);
        }
      } catch {
        // ignore
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", loadVoices);
    };
  }, []);

  const arVoices = useMemo(
    () =>
      voices
        .filter((v) => v.lang.toLowerCase().startsWith("ar"))
        .sort((a, b) => scoreVoice(b) - scoreVoice(a)),
    [voices]
  );

  const enVoices = useMemo(
    () =>
      voices
        .filter((v) => v.lang.toLowerCase().startsWith("en"))
        .sort((a, b) => scoreVoice(b) - scoreVoice(a)),
    [voices]
  );

  const resolvedArVoice = useMemo(() => {
    if (arVoices.length === 0) return null;
    if (config.voiceArURI) {
      const found = arVoices.find((v) => v.voiceURI === config.voiceArURI);
      if (found) return found;
    }
    return arVoices[0]!;
  }, [arVoices, config.voiceArURI]);

  const resolvedEnVoice = useMemo(() => {
    if (enVoices.length === 0) return null;
    if (config.voiceEnURI) {
      const found = enVoices.find((v) => v.voiceURI === config.voiceEnURI);
      if (found) return found;
    }
    return enVoices[0]!;
  }, [enVoices, config.voiceEnURI]);

  const updateConfig = useCallback((patch: Partial<FlashcardSoundConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const getContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
      type: OscillatorType,
      peakGain: number
    ) => {
      if (peakGain <= 0.0002) return;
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

  const playEffectWithPack = useCallback(
    (name: FlashcardEffectName, pack: SoundPack, ignoreDucking = false) => {
      if (muted || pack === "none") return;
      const ctx = getContext();
      if (!ctx) return;

      const duck = !ignoreDucking && isSpeaking ? 0.25 : 1;
      const vol = Math.max(0, Math.min(1, config.effectsVolume)) * duck;
      if (vol <= 0.01) return;

      if (pack === "soft") {
        switch (name) {
          case "flip":
            playTone(ctx, 520, 0, 0.06, "sine", 0.07 * vol);
            break;
          case "correct":
            playTone(ctx, 523.25, 0, 0.14, "sine", 0.11 * vol);
            playTone(ctx, 659.25, 0.08, 0.22, "sine", 0.12 * vol);
            break;
          case "wrong":
            playTone(ctx, 240, 0, 0.14, "sine", 0.09 * vol);
            playTone(ctx, 190, 0.09, 0.2, "sine", 0.08 * vol);
            break;
          case "streak":
            playTone(ctx, 523.25, 0, 0.12, "sine", 0.11 * vol);
            playTone(ctx, 659.25, 0.07, 0.14, "sine", 0.12 * vol);
            playTone(ctx, 783.99, 0.14, 0.24, "sine", 0.13 * vol);
            break;
          case "victory":
            [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
              playTone(ctx, f, i * 0.09, 0.28, "sine", 0.13 * vol)
            );
            break;
        }
      } else if (pack === "game") {
        switch (name) {
          case "flip":
            playTone(ctx, 700, 0, 0.05, "triangle", 0.09 * vol);
            break;
          case "correct":
            playTone(ctx, 587.33, 0, 0.1, "triangle", 0.13 * vol);
            playTone(ctx, 880, 0.07, 0.18, "triangle", 0.15 * vol);
            break;
          case "wrong":
            playTone(ctx, 260, 0, 0.12, "sawtooth", 0.07 * vol);
            playTone(ctx, 180, 0.09, 0.18, "sawtooth", 0.06 * vol);
            break;
          case "streak":
            [587.33, 739.99, 880, 1174.66].forEach((f, i) =>
              playTone(ctx, f, i * 0.06, 0.16, "triangle", 0.13 * vol)
            );
            break;
          case "victory":
            [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
              playTone(ctx, f, i * 0.08, 0.24, "triangle", 0.15 * vol)
            );
            break;
        }
      } else if (pack === "magic") {
        switch (name) {
          case "flip":
            playTone(ctx, 880, 0, 0.07, "sine", 0.06 * vol);
            playTone(ctx, 1174.66, 0.03, 0.08, "sine", 0.05 * vol);
            break;
          case "correct":
            playTone(ctx, 659.25, 0, 0.14, "sine", 0.11 * vol);
            playTone(ctx, 987.77, 0.06, 0.2, "sine", 0.12 * vol);
            playTone(ctx, 1318.51, 0.12, 0.26, "sine", 0.1 * vol);
            break;
          case "wrong":
            playTone(ctx, 311.13, 0, 0.14, "triangle", 0.09 * vol);
            playTone(ctx, 233.08, 0.09, 0.22, "triangle", 0.08 * vol);
            break;
          case "streak":
            [659.25, 830.61, 987.77, 1318.51].forEach((f, i) =>
              playTone(ctx, f, i * 0.06, 0.24, "sine", 0.11 * vol)
            );
            break;
          case "victory":
            [523.25, 659.25, 783.99, 987.77, 1318.51].forEach((f, i) =>
              playTone(ctx, f, i * 0.08, 0.34, "sine", 0.12 * vol)
            );
            break;
        }
      }
    },
    [muted, isSpeaking, config.effectsVolume, getContext, playTone]
  );

  const playEffect = useCallback(
    (name: FlashcardEffectName) => {
      playEffectWithPack(name, config.soundPack, false);
    },
    [playEffectWithPack, config.soundPack]
  );

  const previewPack = useCallback(
    (pack: SoundPack) => {
      playEffectWithPack("correct", pack, true);
    },
    [playEffectWithPack]
  );

  const cancelSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    (rawText?: string, forceLang?: "ar" | "en"): { ok: boolean; warning?: string } => {
      if (!rawText || typeof window === "undefined" || !("speechSynthesis" in window)) {
        return { ok: false };
      }
      const cleaned = cleanTextForSpeech(rawText);
      if (!cleaned) return { ok: false };

      const isAr = forceLang ? forceLang === "ar" : /[\u0600-\u06FF]/.test(cleaned);
      if (isAr && arVoices.length === 0) {
        const msg = "No Arabic voice is installed on this device.";
        setVoiceWarning(msg);
        return { ok: false, warning: msg };
      }

      setVoiceWarning(null);
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleaned);
        const voice = isAr ? resolvedArVoice : resolvedEnVoice;
        if (voice) {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        } else {
          utterance.lang = isAr ? "ar-SA" : "en-US";
        }
        utterance.rate = SPEED_RATE[config.speed];
        utterance.volume = Math.max(0, Math.min(1, config.voiceVolume));
        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utterance);
        return { ok: true };
      } catch {
        setIsSpeaking(false);
        return { ok: false };
      }
    },
    [arVoices.length, resolvedArVoice, resolvedEnVoice, config.speed, config.voiceVolume]
  );

  return {
    config,
    updateConfig,
    arVoices,
    enVoices,
    resolvedArVoice,
    resolvedEnVoice,
    isSpeaking,
    voiceWarning,
    playEffect,
    previewPack,
    speakText,
    cancelSpeech,
  };
}

export interface FlashcardSoundSettingsProps {
  activeLang: "ar" | "en";
  audio: ReturnType<typeof useFlashcardAudio>;
}

const SOUND_PACKS: { id: SoundPack; label: string }[] = [
  { id: "soft", label: "Soft" },
  { id: "game", label: "Game" },
  { id: "magic", label: "Magic" },
  { id: "none", label: "No effects" },
];

export function FlashcardSoundSettings({ activeLang, audio }: FlashcardSoundSettingsProps) {
  const {
    config,
    updateConfig,
    arVoices,
    enVoices,
    resolvedArVoice,
    resolvedEnVoice,
    voiceWarning,
    previewPack,
    speakText,
  } = audio;

  const isAr = activeLang === "ar";
  const currentVoices = isAr ? arVoices : enVoices;
  const selectedURI = isAr
    ? config.voiceArURI || resolvedArVoice?.voiceURI || ""
    : config.voiceEnURI || resolvedEnVoice?.voiceURI || "";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Sound settings"
          title="Sound settings"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-indigo-500/25 bg-indigo-500/10 text-indigo-600 transition hover:bg-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 space-y-4 p-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Reading Voice ({isAr ? "Arabic" : "English"})
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() =>
                speakText(
                  isAr
                    ? "مرحباً، هذا اختبار لصوت القراءة."
                    : "Hello, this is a voice clarity test.",
                  activeLang
                )
              }
            >
              <Volume2 className="h-3 w-3" /> Test voice
            </Button>
          </div>

          {currentVoices.length === 0 ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300">
              {isAr
                ? "No Arabic voice is installed on this device."
                : "No English voice is installed on this device."}
            </p>
          ) : (
            <select
              aria-label="Reading voice"
              value={selectedURI}
              onChange={(e) =>
                updateConfig(isAr ? { voiceArURI: e.target.value } : { voiceEnURI: e.target.value })
              }
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {currentVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )}

          {voiceWarning && (
            <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
              {voiceWarning}
            </p>
          )}

          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">Speed</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-0.5 text-xs font-semibold">
              {(["slow", "normal", "fast"] as SpeechSpeed[]).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => updateConfig({ speed: spd })}
                  className={cn(
                    "rounded-md py-1 capitalize transition",
                    config.speed === spd
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {spd}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span>Voice Volume</span>
              <span>{Math.round(config.voiceVolume * 100)}%</span>
            </div>
            <Slider
              value={[Math.round(config.voiceVolume * 100)]}
              min={0}
              max={100}
              step={5}
              onValueChange={(vals) => updateConfig({ voiceVolume: (vals[0] ?? 90) / 100 })}
            />
          </div>
        </div>

        <div className="border-t border-border/60 pt-3 space-y-2.5">
          <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Sound Effects
          </span>

          <div className="grid grid-cols-2 gap-1.5">
            {SOUND_PACKS.map((pack) => {
              const active = config.soundPack === pack.id;
              return (
                <div
                  key={pack.id}
                  className={cn(
                    "flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs font-semibold transition",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-foreground hover:bg-muted/40"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => updateConfig({ soundPack: pack.id })}
                    className="flex-1 text-left"
                  >
                    {pack.label}
                  </button>
                  {pack.id !== "none" && (
                    <button
                      type="button"
                      aria-label={`Preview ${pack.label} pack`}
                      title={`Preview ${pack.label}`}
                      onClick={() => previewPack(pack.id)}
                      className="ms-1 rounded p-0.5 text-muted-foreground hover:bg-primary/15 hover:text-primary"
                    >
                      <Play className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span>Effects Volume</span>
              <span>{Math.round(config.effectsVolume * 100)}%</span>
            </div>
            <Slider
              value={[Math.round(config.effectsVolume * 100)]}
              min={0}
              max={100}
              step={5}
              onValueChange={(vals) => updateConfig({ effectsVolume: (vals[0] ?? 70) / 100 })}
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
