/**
 * Relationer, aggressivitet och diplomatiska poäng (plan/design-diplomati-2.md § 1).
 *
 * - Relation −200 … +200 per par av länder (lika åt båda hållen). Utgångsläget räknas ur fraktioner,
 *   lutning, pakter, garantier och krig; varje dag dras den mot ett grundvärde (allierade +100,
 *   samma lutning +50, annars 0; fiender i krig −200), och aggressiva länder tappar mot alla utanför
 *   sin fraktion. Händelser (krigsförklaringar, annekteringar, svar på förslag …) ändrar den direkt.
 * - Aggressivitet (belligerence) 0–100 per nation: stiger med krigsförklaringar, annekteringar,
 *   krav på land och uppsagda pakter, och sjunker 0,1 per dag.
 * - Diplomatiska poäng: 0,5 + IC/100 per dag (tak 100); handlingar kostar poäng. Efter en handling
 *   mot ett land måste man vänta en vecka innan man kontaktar det igen.
 */
import { campDrift, diploCostFactor } from "./policy.js";
import { atWar } from "./diplomacy.js";
import type { GameState, NationTag } from "./state.js";
import { HOURS_PER_DAY } from "./time.js";

export const RELATION_MIN = -200;
export const RELATION_MAX = 200;
/** Diplomatiska poäng: grund och per IC, per dag; tak. */
export const DIPLO_POINTS_BASE = 0.5;
export const DIPLO_POINTS_PER_IC = 0.01;
export const DIPLO_POINTS_MAX = 100;
/** Poäng vid spelets början. */
export const DIPLO_POINTS_START = 40;
/** Väntan innan man kontaktar samma land igen. */
export const DIPLO_COOLDOWN_HOURS = 7 * HOURS_PER_DAY;

/** Vad handlingarna kostar i diplomatiska poäng. */
export const DIPLO_COST = {
  influence: 15,
  access: 10,
  pact: 20,
  guarantee: 15,
  invite: 30,
  join: 30,
  alliance: 30,
  demand: 40,
  blueprint: 10,
} as const;
export type DiploCostKind = keyof typeof DIPLO_COST;

/** Aggressivitetens förändring. */
export const BELLIGERENCE = {
  warNoCause: 20,
  warWithCause: 5,
  annex: 15,
  demandAccepted: 10,
  pactCancelled: 5,
  liberate: -10,
  releasePuppet: -5,
  decayPerDay: 0.1,
} as const;

const key = (a: NationTag, b: NationTag) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const clampRel = (v: number) => Math.round(Math.max(RELATION_MIN, Math.min(RELATION_MAX, v)) * 10) / 10;

function factionIdOf(state: GameState, tag: NationTag): string | undefined {
  return state.factions?.find((f) => f.members.includes(tag))?.id;
}

/** Fraktionen som nationen tillhör eller lutar åt. */
function sideOf(state: GameState, tag: NationTag): string | undefined {
  return factionIdOf(state, tag) ?? state.lean?.[tag];
}

/** Är någon i fraktionen `fa` i krig med någon i fraktionen `fb`? */
function factionsAtWar(state: GameState, fa: string, fb: string): boolean {
  const a = state.factions?.find((f) => f.id === fa)?.members ?? [];
  const b = state.factions?.find((f) => f.id === fb)?.members ?? [];
  return a.some((x) => b.some((y) => atWar(state, x, y)));
}

/** Relationens utgångsläge ur läget i dag (för nya spel och när relationen saknas). */
export function baseRelation(state: GameState, a: NationTag, b: NationTag): number {
  if (atWar(state, a, b)) return -150;
  const fa = factionIdOf(state, a), fb = factionIdOf(state, b);
  let r = 0;
  if (fa && fa === fb) r = 150;
  else {
    const sa = sideOf(state, a), sb = sideOf(state, b);
    if (sa && sa === sb) r = 60;
    else if (sa && sb && factionsAtWar(state, sa, sb)) r = -60;
  }
  const [x, y] = a < b ? [a, b] : [b, a];
  if (state.pacts?.some((p) => p.a === x && p.b === y)) r += 30;
  if (state.guarantees?.some(([g, t]) => (g === a && t === b) || (g === b && t === a))) r += 50;
  return clampRel(r);
}

/** Grundvärdet som relationen dras mot varje dag. */
function driftTarget(state: GameState, a: NationTag, b: NationTag): number {
  if (atWar(state, a, b)) return RELATION_MIN;
  const fa = factionIdOf(state, a);
  if (fa && fa === factionIdOf(state, b)) return 100;
  const sa = sideOf(state, a), sb = sideOf(state, b);
  if (sa && sa === sb) return 50;
  // Annars drar ideologin: samma läger närmar sig, fientliga läger glider isär.
  return campDrift(state, a, b);
}

/** Relationen mellan a och b (−200 … +200). */
export function relationOf(state: GameState, a: NationTag, b: NationTag): number {
  if (a === b) return RELATION_MAX;
  const v = state.relations?.[key(a, b)];
  return v ?? baseRelation(state, a, b);
}

export function setRelation(state: GameState, a: NationTag, b: NationTag, v: number) {
  if (a === b) return;
  (state.relations ??= {})[key(a, b)] = clampRel(v);
}

export function changeRelation(state: GameState, a: NationTag, b: NationTag, delta: number) {
  setRelation(state, a, b, relationOf(state, a, b) + delta);
}

/** Text för relationen (för spelaren). */
export function relationLabel(v: number): string {
  if (v <= -100) return "Hostile";
  if (v <= -30) return "Cold";
  if (v < 30) return "Neutral";
  if (v < 100) return "Friendly";
  return "Close";
}

export function belligerenceOf(state: GameState, tag: NationTag): number {
  return state.belligerence?.[tag] ?? 0;
}

export function changeBelligerence(state: GameState, tag: NationTag, delta: number) {
  const b = (state.belligerence ??= {});
  b[tag] = Math.round(Math.max(0, Math.min(100, (b[tag] ?? 0) + delta)) * 10) / 10;
}

export function diploPointsOf(state: GameState, tag: NationTag): number {
  return state.diploPoints?.[tag] ?? 0;
}

/** Poäng per dag för nationen. */
export function diploIncome(state: GameState, tag: NationTag): number {
  return DIPLO_POINTS_BASE + DIPLO_POINTS_PER_IC * (state.economy?.[tag]?.ic ?? 0);
}

/** Vad handlingen kostar landet (isolationism dyrare, interventionism billigare; policy.ts). */
export function diploCost(state: GameState, from: NationTag, kind: DiploCostKind): number {
  return Math.round(DIPLO_COST[kind] * diploCostFactor(state, from));
}

/** Varför handlingen inte går att betala eller måste vänta (engelska), eller null. */
export function diploCostBlocker(state: GameState, from: NationTag, to: NationTag | null, kind: DiploCostKind): string | null {
  if (!state.diploPoints) return null; // systemet avstängt (äldre sparfiler, testkartor)
  const cost = diploCost(state, from, kind);
  const have = diploPointsOf(state, from);
  if (have < cost) return `Needs ${cost} diplomatic points (you have ${Math.floor(have)})`;
  if (to) {
    const until = state.diploCooldown?.[`${from}|${to}`];
    if (until !== undefined && until > state.tick) {
      const days = Math.max(1, Math.ceil((until - state.tick) / HOURS_PER_DAY));
      return `Wait ${days} ${days === 1 ? "day" : "days"} before contacting ${state.nations[to]?.name ?? to} again`;
    }
  }
  return null;
}

/** Drar kostnaden och startar väntan mot landet. */
export function payDiplo(state: GameState, from: NationTag, to: NationTag | null, kind: DiploCostKind) {
  if (!state.diploPoints) return;
  state.diploPoints[from] = Math.round((diploPointsOf(state, from) - diploCost(state, from, kind)) * 10) / 10;
  if (to) (state.diploCooldown ??= {})[`${from}|${to}`] = state.tick + DIPLO_COOLDOWN_HOURS;
}

/** Sätter upp relationer, aggressivitet och poäng för ett nytt spel. */
export function initRelations(state: GameState) {
  const tags = Object.keys(state.nations).sort();
  state.relations = {};
  for (let i = 0; i < tags.length; i++) {
    for (let j = i + 1; j < tags.length; j++) {
      const r = baseRelation(state, tags[i]!, tags[j]!);
      state.relations[key(tags[i]!, tags[j]!)] = r;
    }
  }
  state.belligerence ??= {};
  state.diploPoints = Object.fromEntries(tags.map((t) => [t, DIPLO_POINTS_START]));
}

/** En gång per dag: poäng, aggressivitetens avklingande och relationernas drift. */
export function dailyRelations(state: GameState) {
  if (!state.relations) return;
  const tags = Object.keys(state.nations)
    .filter((t) => !state.capitulated.includes(t))
    .sort();
  if (state.diploPoints) {
    for (const t of tags) state.diploPoints[t] = Math.round(Math.min(DIPLO_POINTS_MAX, diploPointsOf(state, t) + diploIncome(state, t)) * 100) / 100;
  }
  for (const t of tags) if (belligerenceOf(state, t) > 0) changeBelligerence(state, t, -BELLIGERENCE.decayPerDay);
  for (let i = 0; i < tags.length; i++) {
    const a = tags[i]!;
    for (let j = i + 1; j < tags.length; j++) {
      const b = tags[j]!;
      const cur = relationOf(state, a, b);
      const target = driftTarget(state, a, b);
      let next = cur + Math.sign(target - cur) * Math.min(Math.abs(target - cur), target === RELATION_MIN ? 5 : 0.3);
      // Aggressiva länder tappar mot alla utanför sin fraktion.
      const fa = factionIdOf(state, a);
      const same = !!fa && fa === factionIdOf(state, b);
      if (!same) next -= (belligerenceOf(state, a) + belligerenceOf(state, b)) / 200;
      if (next !== cur) setRelation(state, a, b, next);
    }
  }
  if (state.diploCooldown) {
    for (const [k, until] of Object.entries(state.diploCooldown)) if (until <= state.tick) delete state.diploCooldown[k];
  }
}
