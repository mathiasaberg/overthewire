export const HOURS_PER_DAY = 24;

export interface GameDate {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
  hour: number; // 0–23
}

/** Räknar ut speldatum från startdatum + antal ticks (timmar). Ren UTC-aritmetik. */
export function dateAt(startDate: string, tick: number): GameDate {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start)) throw new Error(`Ogiltigt startdatum: ${startDate}`);
  const d = new Date(start + tick * 3_600_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
  };
}

export function formatDate(date: GameDate): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.year}-${pad(date.month)}-${pad(date.day)} ${pad(date.hour)}:00`;
}

/** Hastighetsnivåer: millisekunder realtid per tick. Justeras efter speltester. */
export const SPEED_MS_PER_TICK: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 250, // ~6 s per speldag
  2: 125, // ~3 s per speldag
  3: 60, // ~1,4 s per speldag
  4: 30, // ~0,7 s per speldag
  5: 10, // så fort servern hinner (~0,24 s per speldag)
};

export type Speed = keyof typeof SPEED_MS_PER_TICK;
