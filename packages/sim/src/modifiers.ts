/**
 * Tidsbegränsade nationsmodifierare från events (plan/design-events.md § 9 b: vägval kostar).
 *
 * Exempel: Röda armén efter utrensningarna (sämre strid och organisation som avtar mot 1941),
 * eller en utrensning av partiet och industrins ledare i stället (lägre IC och forskning).
 * Verkan: landCombat i stridsdugligheten (combat.ts), orgRecovery i organisationens återhämtning
 * (tick.ts), industry/research/manpower/buildCost i techFactor (research.ts) och consumerDemand i
 * konsumtionskravet (dissent.ts). Utgångna tas bort en gång per dag.
 */
import type { GameState, ModifierKey, NationModifier, NationTag } from "./state.js";
import { HOURS_PER_DAY } from "./time.js";

/** Verkan just nu (med avtagande), 0 när modifieraren gått ut. */
export function modifierAmount(state: GameState, m: NationModifier): number {
  if (state.tick >= m.until || state.tick < m.start) return 0;
  if (!m.fade) return m.amount;
  return m.amount * ((m.until - state.tick) / Math.max(1, m.until - m.start));
}

/** Summan för en nation och nyckel (andel, 0 = ingen verkan). */
export function modifierSum(state: GameState, tag: NationTag, key: ModifierKey): number {
  const list = state.modifiers;
  if (!list?.length) return 0;
  let sum = 0;
  for (const m of list) if (m.nation === tag && m.key === key) sum += modifierAmount(state, m);
  return sum;
}

/** Faktor (1 + summan, lägst 0,1) för multiplicerande nycklar. */
export function modifierFactor(state: GameState, tag: NationTag, key: ModifierKey): number {
  if (!state.modifiers?.length) return 1;
  return Math.max(0.1, 1 + modifierSum(state, tag, key));
}

export function addModifier(state: GameState, m: Omit<NationModifier, "start" | "until"> & { days: number }) {
  const { days, ...rest } = m;
  (state.modifiers ??= []).push({ ...rest, start: state.tick, until: state.tick + Math.round(days * HOURS_PER_DAY) });
}

/** Daglig städning: utgångna tas bort. */
export function expireModifiers(state: GameState) {
  if (state.modifiers?.length) state.modifiers = state.modifiers.filter((m) => state.tick < m.until);
}

/** Nationens aktiva modifierare (för gränssnittet). */
export function activeModifiers(state: GameState, tag: NationTag): NationModifier[] {
  return (state.modifiers ?? []).filter((m) => m.nation === tag && state.tick < m.until);
}

export const MODIFIER_TEXT: Record<ModifierKey, string> = {
  landCombat: "land combat",
  orgRecovery: "organisation recovery",
  industry: "industry",
  research: "research speed",
  manpower: "recruitment",
  buildCost: "production cost",
  consumerDemand: "consumer goods demand",
  warEconomy: "war economy in peace",
  warEconomyRate: "war economy conversion speed",
};
