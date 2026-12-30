/**
 * Vapenförråden (plan/design-kvalitet.md): en värnpliktsarmé har utrustning i mobiliseringsförråd för
 * divisioner som sätts upp först i krig. Sovjet satte upp hundratals divisioner hösten 1941 ur dem.
 *
 * - Förrådet (econ.depots, IC-dagar) betalar upp till DEPOT_PART av priset för infanteri, milis,
 *   kavalleri och brigader. Resten är ny tillverkning, och männen och officerarna betalas fullt.
 * - Det öppnas bara i ett stort krig: fienden har tillsammans minst hälften av den egna industrin
 *   eller står på eget kärnland. Högst 1/DEPOT_DAYS av det ursprungliga förrådet lämnas ut per dag.
 * - Uppgraderade förband lämnar in sina gamla vapen (DEPOT_FROM_UPGRADES av kostnaden).
 */
import type { GameState, NationTag } from "./state.js";

export const DEPOT_PART = 0.75;
export const DEPOT_DAYS = 90;
export const DEPOT_MIN_DAILY = 10;
export const DEPOT_FROM_UPGRADES = 0.3;

/** Är nationen i ett krig som kräver full mobilisering? */
export function majorWar(state: GameState, tag: NationTag): boolean {
  const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
  if (!enemies.size) return false;
  let ic = 0;
  for (const e of enemies) ic += state.economy?.[e]?.ic ?? 0;
  if (ic >= 0.5 * (state.economy?.[tag]?.ic ?? 0)) return true;
  return Object.values(state.provinces).some((p) => p.owner === tag && !p.colonial && enemies.has(p.controller));
}

/** IC-dagar som förråden kan lämna ut i dag. */
export function depotAllowance(state: GameState, tag: NationTag): number {
  const d = state.economy?.[tag]?.depots ?? 0;
  return d > 0 && majorWar(state, tag) ? Math.min(d, Math.max(DEPOT_MIN_DAILY, d / DEPOT_DAYS)) : 0;
}
