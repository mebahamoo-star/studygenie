export const DEFAULT_CHALLENGE_TIMEZONE = "Asia/Amman";

export function resolveChallengeTimezone(preferredTz?: string | null): string {
  const candidates = [
    preferredTz,
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
    DEFAULT_CHALLENGE_TIMEZONE,
  ];
  for (const candidate of candidates) {
    if (!candidate || !candidate.trim()) continue;
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: candidate.trim() }).format(new Date());
      return candidate.trim();
    } catch {
      // try next fallback
    }
  }
  return DEFAULT_CHALLENGE_TIMEZONE;
}

export function getLocalTodayDateString(preferredTz?: string | null, now: Date = new Date()): string {
  const tz = resolveChallengeTimezone(preferredTz);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return now.toISOString().slice(0, 10);
}

export function getDaysLeftInTimezone(
  dateStr?: string | null,
  preferredTz?: string | null,
  now: Date = new Date(),
): number {
  if (!dateStr) return 999;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return 999;
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const todayStr = getLocalTodayDateString(preferredTz, now);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export function formatDaysLeftLabel(
  dateStr?: string | null,
  preferredTz?: string | null,
  now: Date = new Date(),
): { text: string; days: number } {
  if (!dateStr) return { text: "Upcoming", days: 999 };
  const days = getDaysLeftInTimezone(dateStr, preferredTz, now);
  if (days === 999) return { text: "Upcoming", days: 999 };
  if (days === 0) return { text: "Today", days: 0 };
  if (days === 1) return { text: "Tomorrow", days: 1 };
  if (days < 0) return { text: `${Math.abs(days)}d ago`, days };
  return { text: `${days}d left`, days };
}
