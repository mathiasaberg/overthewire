/**
 * Ockupationspolitiken: hur en nation styr ockuperat land och annekterat land med ett annat folk.
 * Ett vägval för hela nationen, för spelare och AI lika, som kan ändras var OCCUPATION_MIN_DAYS dag.
 *
 * - **Cooperation:** liten andel av industrin, lugnt land och fler frivilliga.
 * - **Administration:** mellanläget.
 * - **Exploitation:** mest industri, och tvångsarbetare i fabrikerna frigör egna män till fronten.
 *   Motståndet växer fort, också i annekterat land, och sänker både utbytet och försörjningen tills
 *   garnisoner håller det nere. Demokratier kan inte välja det.
 */
import { isDemocracy } from "./policy.js";
import type { GameState, NationTag, OccupationPolicy, Province } from "./state.js";

export interface OccupationInfo {
  name: string;
  text: string;
  /** Andel av industrin i ockuperat respektive annekterat land. */
  occupied: number;
  annexed: number;
  /** Faktor på motståndets tillväxt, och daglig tillväxt i annekterat land. */
  resistance: number;
  annexedResistance: number;
  /** Frivilliga ur annekterat land, mot en kolonis andel. */
  volunteers: number;
  /** Fler egna rekryter när de främmande områdena är lika folkrika som det egna landet. */
  labour: number;
}
export const OCCUPATION_POLICIES: Record<OccupationPolicy, OccupationInfo> = {
  cooperation: { name: "Cooperation", text: "Local government stays in place: little industry, little resistance and more volunteers", occupied: 0.2, annexed: 0.4, resistance: 0.4, annexedResistance: 0, volunteers: 2, labour: 0 },
  administration: { name: "Military administration", text: "Order is kept and factories work on contract", occupied: 0.3, annexed: 0.5, resistance: 1, annexedResistance: 0, volunteers: 1, labour: 0 },
  exploitation: { name: "Exploitation", text: "Factories are stripped and workers deported: most industry and more men free for the front, but partisans grow everywhere", occupied: 0.45, annexed: 0.65, resistance: 2, annexedResistance: 0.05, volunteers: 0.5, labour: 0.2 },
};
export const OCCUPATION_ORDER: OccupationPolicy[] = ["cooperation", "administration", "exploitation"];
export const OCCUPATION_MIN_DAYS = 90;
/** AI: en diktatur i ett storkrig går över till utsugning när krigsekonomin nått hit (Sauckel, våren 1942). */
const AI_EXPLOIT_WAR_ECONOMY = 0.72;

export const occupationOf = (state: GameState, tag: NationTag): OccupationPolicy => state.economy?.[tag]?.occupation ?? "administration";
export const occupationInfo = (state: GameState, tag: NationTag): OccupationInfo => OCCUPATION_POLICIES[occupationOf(state, tag)];

/** Annekterat land med ett annat folk. */
export const isAnnexed = (p: Pick<Province, "owner" | "controller" | "core" | "colonial">) => p.owner === p.controller && p.core !== undefined && p.core !== p.owner && !p.colonial;

/** Andel av provinsens industri som kontrollanten får. */
export function industryShare(state: GameState, p: Province): number {
  if (p.owner !== p.controller) return occupationInfo(state, p.controller).occupied;
  return p.core !== undefined && p.core !== p.owner ? occupationInfo(state, p.controller).annexed : 1;
}

export function occupationBlocker(state: GameState, tag: NationTag, policy: OccupationPolicy): string | null {
  const e = state.economy?.[tag];
  if (!e) return "Your nation has no economy";
  if (!OCCUPATION_POLICIES[policy]) return "Unknown occupation policy";
  if (policy === occupationOf(state, tag)) return "This is the present policy";
  if (policy === "exploitation" && isDemocracy(state, tag)) return "A democracy cannot choose this";
  const left = e.occupationSince === undefined ? 0 : OCCUPATION_MIN_DAYS - (state.tick - e.occupationSince) / 24;
  if (left > 0) return `The policy can be changed again in ${Math.ceil(left)} days`;
  return null;
}

export function setOccupation(state: GameState, tag: NationTag, policy: OccupationPolicy): string | null {
  const err = occupationBlocker(state, tag, policy);
  if (err) return err;
  const e = state.economy![tag]!;
  e.occupation = policy;
  e.occupationSince = state.tick;
  return null;
}

/** AI:ns val, en gång i månaden. */
export function aiOccupation(state: GameState, tag: NationTag, majorWar: boolean) {
  const e = state.economy?.[tag];
  if (!e || Math.floor(state.tick / 24) % 30 !== 0 || isDemocracy(state, tag)) return;
  const want: OccupationPolicy = majorWar && (e.warEconomy ?? 0) >= AI_EXPLOIT_WAR_ECONOMY ? "exploitation" : "administration";
  if (want !== occupationOf(state, tag)) setOccupation(state, tag, want);
}
