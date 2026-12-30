/**
 * Uppgradering till nya generationer (forskning 2.0, se plan/design-forskning.md § 2).
 *
 * - När en modellteknik blir klar behåller befintliga divisioner och flygflottiljer sin gamla
 *   modell (research.ts: pinModels). Nya enheter får nationens senaste modell.
 * - Varje dag går upp till UPGRADE_SHARE av nationens IC till uppgraderingar – bara det som
 *   behövs; resten går till produktionen som vanligt.
 * - En division kostar UPGRADE_COST_LAND av sitt pris, en flygflottilj UPGRADE_COST_AIR (nya plan),
 *   gånger uppgraderingstekniker (upgrade_cost). Ingen enhet blir klar fortare än UPGRADE_MIN_DAYS.
 * - Divisioner uppgraderas inte i strid eller med under halv försörjning; flottiljer inte på
 *   uppdrag eller under ombasering. Äldst modell först.
 * - Klar: enheten får nationens senaste modell (model = undefined).
 * - Fartyg behåller sin modell (ombyggnad kan komma senare).
 */
import { DEPOT_FROM_UPGRADES } from "./depots.js";
import { inBattle } from "./combat.js";
import { buildCost } from "./production.js";
import { nationModel, techFactor } from "./research.js";
import { supplyAt } from "./supply.js";
import type { GameState, NationTag, Unit, Wing } from "./state.js";

export const UPGRADE_SHARE = 0.2;
export const UPGRADE_COST_LAND = 0.05;
export const UPGRADE_COST_AIR = 0.25;
export const UPGRADE_MIN_DAYS = 15;

type Upgradable = { kind: "unit"; x: Unit; cost: number; gap: number } | { kind: "wing"; x: Wing; cost: number; gap: number };

/** Enheter och flottiljer med egen (äldre) modell per nation, en gång per tick. */
const pinnedCache = new WeakMap<GameState, { tick: number; byTag: Map<NationTag, { units: Unit[]; wings: Wing[] }> }>();

function pinned(state: GameState, tag: NationTag): { units: Unit[]; wings: Wing[] } {
  let c = pinnedCache.get(state);
  if (!c || c.tick !== state.tick) {
    const byTag = new Map<NationTag, { units: Unit[]; wings: Wing[] }>();
    const get = (t: NationTag) => byTag.get(t) ?? (byTag.set(t, { units: [], wings: [] }), byTag.get(t)!);
    for (const id of Object.keys(state.units).sort()) {
      const u = state.units[id]!;
      if (u.model !== undefined) get(u.owner).units.push(u);
    }
    for (const id of Object.keys(state.wings ?? {}).sort()) {
      const w = state.wings![id]!;
      if (w.model !== undefined) get(w.owner).wings.push(w);
    }
    pinnedCache.set(state, (c = { tick: state.tick, byTag }));
  }
  return c.byTag.get(tag) ?? { units: [], wings: [] };
}

/** Enheter som väntar på uppgradering och vad var och en kostar totalt (IC-dagar). */
export function upgradeCandidates(state: GameState, tag: NationTag, readyOnly = true): Upgradable[] {
  const out: Upgradable[] = [];
  const mine = pinned(state, tag);
  if (mine.units.length === 0 && mine.wings.length === 0) return out;
  const factor = techFactor(state, tag, "upgradeCost");
  for (const u of mine.units) {
    if (u.model === undefined) continue;
    const level = nationModel(state, tag, u.type);
    if (u.model >= level) continue;
    if (readyOnly && (inBattle(state, u.id) || supplyAt(state, u) < 0.5 || u.landing)) continue;
    out.push({ kind: "unit", x: u, cost: buildCost(state, u.type, tag).cost * UPGRADE_COST_LAND * factor, gap: level - u.model });
  }
  for (const w of mine.wings) {
    if (w.model === undefined) continue;
    const level = nationModel(state, tag, w.type);
    if (w.model >= level) continue;
    if (readyOnly && (w.mission || w.rebase)) continue;
    out.push({ kind: "wing", x: w, cost: (state.airTypes?.[w.type]?.cost ?? 900) * UPGRADE_COST_AIR * factor, gap: level - w.model });
  }
  // Äldst modell (störst avstånd) först.
  return out.sort((a, b) => b.gap - a.gap);
}

/**
 * Dagens uppgraderingar för en nation. Tar högst UPGRADE_SHARE av IC ur `available` och
 * returnerar det som blir över. Sparar IC-åtgången och antalet som väntar i ekonomin.
 */
export function runUpgrades(state: GameState, tag: NationTag, ic: number, available: number): number {
  const econ = state.economy?.[tag];
  if (!econ) return available;
  const list = upgradeCandidates(state, tag);
  econ.upgradeWaiting = upgradeCandidates(state, tag, false).length;
  if (list.length === 0) {
    econ.upgradeIc = 0;
    return available;
  }
  // En AI i nödläge (aiproduction.ts) sätter upp nya divisioner i stället för att uppgradera.
  let budget = econ.aiEmergency && !state.humanNations.includes(tag) ? 0 : Math.max(0, Math.min(available, ic * UPGRADE_SHARE));
  let spent = 0;
  for (const c of list) {
    if (budget <= 1e-6) break;
    const done = c.x.upgrade ?? 0;
    const pay = Math.min(budget, c.cost / UPGRADE_MIN_DAYS, (1 - done) * c.cost);
    budget -= pay;
    spent += pay;
    const next = done + pay / Math.max(1e-6, c.cost);
    if (next >= 1 - 1e-6) {
      c.x.model = undefined;
      c.x.upgrade = undefined;
    } else c.x.upgrade = Math.round(next * 1000) / 1000;
  }
  econ.upgradeIc = Math.round(spent * 10) / 10;
  // De gamla vapnen går till mobiliseringsförråden (depots.ts).
  if (econ.depots !== undefined) econ.depots += spent * DEPOT_FROM_UPGRADES;
  return available - spent;
}
