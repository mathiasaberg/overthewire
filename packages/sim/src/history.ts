/**
 * Statistik över tid: en mätpunkt var HISTORY_DAYS dag för stormakterna och de spelade nationerna.
 * Används bara av statistikfönstret; inget i simuleringen läser den.
 */
import { allied } from "./factions.js";
import type { GameState, NationTag } from "./state.js";
import { forceTotals } from "./tally.js";

export const HISTORY_DAYS = 10;
/** Nationerna som alltid mäts. Övriga mäts medan en människa spelar dem. */
export const HISTORY_NATIONS: NationTag[] = ["USA", "ENG", "ITA", "JAP", "FRA", "CHI", "GER", "SOV"];

export const HISTORY_METRICS = {
  ic: "Industry",
  divisions: "Divisions",
  lost: "Divisions lost",
  manpower: "Manpower",
  aircraft: "Air wings",
  ships: "Ships",
} as const;
export type HistoryMetric = keyof typeof HISTORY_METRICS;
/** Värdena per nation; främmande nationers hemliga tal saknas i spelarens vy. */
export type HistoryValues = { ic: number } & Partial<Record<HistoryMetric, number>>;
export interface HistoryPoint {
  tick: number;
  nations: Record<NationTag, HistoryValues>;
}

/** Nationens värden just nu (arbetskraft i tusental, `lost` sedan spelets start). */
export function historyValues(state: GameState, tag: NationTag): HistoryValues | null {
  const e = state.economy?.[tag];
  if (!e || state.capitulated.includes(tag)) return null;
  const f = forceTotals(state, tag);
  return { ic: Math.round(e.ic), divisions: f.land.now, lost: f.land.gone, manpower: Math.round(e.manpower ?? 0), aircraft: f.air.now, ships: f.naval.now };
}

/** Anropas en gång per dag. Ett äldre spel börjar mätas när det laddas. */
export function recordHistory(state: GameState) {
  const day = Math.floor(state.tick / 24);
  const h = (state.history ??= []);
  if (h.length && day % HISTORY_DAYS !== 0) return;
  const point: HistoryPoint = { tick: state.tick, nations: {} };
  for (const tag of new Set([...HISTORY_NATIONS, ...state.humanNations])) {
    const v = historyValues(state, tag);
    if (v) point.nations[tag] = v;
  }
  h.push(point);
}

/** Det som vyn får se av en mätpunkt: allt om sig själv och allierade, annars bara industrin. */
export function historyView(state: GameState, viewer: NationTag, p: HistoryPoint): HistoryPoint {
  return {
    tick: p.tick,
    nations: Object.fromEntries(Object.entries(p.nations).map(([tag, v]) => [tag, tag === viewer || allied(state, viewer, tag) ? v : { ic: v.ic }])),
  };
}
