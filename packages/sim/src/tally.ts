/**
 * Räkning av förband: hur många av varje typ nationen började med, hur många den har producerat och
 * hur många den har kvar. Skillnaden är det som gått förlorat, upplösts eller lämnats över.
 */
import type { GameState, NationTag } from "./state.js";

export type ForceClass = "land" | "air" | "naval";
export interface ForceTally {
  type: string;
  cls: ForceClass;
  start: number;
  produced: number;
  now: number;
  /** Förlorade, upplösta eller överlämnade (start + producerade − kvar). */
  gone: number;
}

/** Nationens förband just nu per typ: divisioner (även på tåg och utlånade), flottiljer och fartyg. */
export function countForces(state: GameState, tag: NationTag): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (t: string) => (out[t] = (out[t] ?? 0) + 1);
  for (const u of Object.values(state.units)) if ((u.lentFrom ?? u.owner) === tag) add(u.type);
  for (const t of Object.values(state.railTransit ?? {})) if ((t.unit.lentFrom ?? t.unit.owner) === tag) add(t.unit.type);
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) add(w.type);
  for (const f of Object.values(state.fleets ?? {})) if (f.owner === tag) for (const s of f.ships) if (s.strength > 0) add(s.type);
  return out;
}

/** Noterar styrkorna vid start för alla nationer som saknar uppgiften. Anropas när läget skapas. */
export function initForceTally(state: GameState) {
  for (const [tag, e] of Object.entries(state.economy ?? {})) e.startForces ??= countForces(state, tag);
}

/** Ett förband har producerats. */
export function noteProduced(state: GameState, tag: NationTag, type: string) {
  const e = state.economy?.[tag];
  if (!e) return;
  const p = (e.produced ??= {});
  p[type] = (p[type] ?? 0) + 1;
}

const classOf = (state: GameState, type: string): ForceClass => (state.shipTypes?.[type] ? "naval" : state.airTypes?.[type] ? "air" : "land");

/** Räkningen per typ, i ordningen land, flyg, flotta och flest producerade först. */
export function forceTally(state: GameState, tag: NationTag): ForceTally[] {
  const e = state.economy?.[tag];
  const now = countForces(state, tag);
  const start = e?.startForces ?? {}, produced = e?.produced ?? {};
  const order: ForceClass[] = ["land", "air", "naval"];
  return [...new Set([...Object.keys(start), ...Object.keys(produced), ...Object.keys(now)])]
    .map((type) => {
      const s = start[type] ?? 0, p = produced[type] ?? 0, n = now[type] ?? 0;
      return { type, cls: classOf(state, type), start: s, produced: p, now: n, gone: Math.max(0, s + p - n) };
    })
    .sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls) || b.produced + b.start - a.produced - a.start || a.type.localeCompare(b.type));
}

/** Summan per slag. */
export function forceTotals(state: GameState, tag: NationTag): Record<ForceClass, Omit<ForceTally, "type" | "cls">> {
  const zero = () => ({ start: 0, produced: 0, now: 0, gone: 0 });
  const out = { land: zero(), air: zero(), naval: zero() };
  for (const r of forceTally(state, tag)) for (const k of ["start", "produced", "now", "gone"] as const) out[r.cls][k] += r[k];
  return out;
}
