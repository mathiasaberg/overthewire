/**
 * Flyget, steg 5: fallskärmsjägare (se plan/design-flotta-flyg.md § 2).
 *
 * - En **fallskärmsdivision** (enhetstyp med `airborne`) som står på en flygbas där nationen har
 *   ett ledigt **transportplan** (flottilj med rollen transport, utan annan last) kan släppas i en
 *   landprovins inom transportplanets räckvidd. En flottilj bär en division.
 * - Målet får inte ha fiendetrupper (fallskärmsjägare tar odefenderade provinser bakom fronten,
 *   broar, flygfält och knutpunkter); egna eller allierades trupper får stå där.
 * - Flygtiden är avstånd ÷ fart + 1 timme (som ombasering). Under tiden står divisionen kvar på
 *   basen och kan inte ges andra order; *halt* avbryter.
 * - **Vid ankomsten:** har fienden hunnit dit avbryts hoppet (divisionen stannar på basen och
 *   transportplanen förlorar organisation). Annars landar divisionen med högst DROP_ORG av sin
 *   organisation och tar provinsen om den är fientlig. Fiendens luftvärn och jakt med
 *   avvärjning eller luftöverlägsenhet över målet skadar transportplanen och divisionen.
 * - Transportplanen förlorar DROP_WING_ORG organisation per hopp och flyger tillbaka till basen.
 * - De första AIRDROP_SUPPLY_HOURS timmarna efter hoppet försörjs divisionen från luften (minst
 *   halv försörjning, se supply.ts) – sedan måste marktrupperna ha nått fram.
 */
import { militaryAI } from "./cooperation.js";
import { atWar, canEnter } from "./diplomacy.js";
import { airDistanceKm, airTypeOf, flightHours, wingRange } from "./air.js";
import { inBattle } from "./combat.js";
import { isSeaZone } from "./naval.js";
import { nextRandom } from "./rng.js";
import { captureIfHostile, type SimEvent } from "./tick.js";
import type { GameState, NationTag, ProvinceId, Unit, Wing } from "./state.js";

/** Divisionens organisation efter hoppet (andel av max). */
export const DROP_ORG = 0.5;
/** Organisation som transportplanen förlorar per hopp. */
export const DROP_WING_ORG = 9;
/** Minsta organisation (andel) för divisionen och transportplanen inför ett hopp. */
export const DROP_READY = 0.5;
/** Skada på transportplanen per luftvärnsnivå (styrka, före slump), och på divisionen ×2. */
const DROP_AA = 0.8;
/** Skada per fientlig jaktflottilj över målet (styrka, före slump). */
const DROP_FIGHTER = 4;

export type ParadropEvent =
  | { type: "airdropLanded"; unitId: string; owner: NationTag; name: string; province: ProvinceId }
  | { type: "airdropAborted"; unitId: string; owner: NationTag; name: string; province: ProvinceId };

export function isAirborne(state: GameState, u: Unit): boolean {
  return !!state.unitTypes[u.type]?.airborne;
}

/** Transportplan på divisionens bas som inte redan bär någon. */
export function freeTransports(state: GameState, u: Unit): Wing[] {
  const busy = new Set(Object.values(state.units).flatMap((x) => (x.airdrop ? [x.airdrop.wing] : [])));
  return Object.keys(state.wings ?? {})
    .sort()
    .map((id) => state.wings![id]!)
    .filter((w) => {
      const t = airTypeOf(state, w);
      return w.owner === u.owner && t?.role === "transport" && w.base === u.location && !w.rebase && !busy.has(w.id) && w.org >= t.maxOrg * DROP_READY && w.strength >= 50;
    });
}

/** Varför divisionen inte kan hoppa mot målet, eller null. */
export function paradropBlocker(state: GameState, u: Unit, target: ProvinceId): string | null {
  if (!isAirborne(state, u)) return "Only paratrooper divisions can be dropped";
  if (u.airdrop) return "The division is already on its way";
  if (u.landing) return "The division is at sea";
  if (!state.provinces[u.location]?.airBase) return "The division must be at an air base";
  if (inBattle(state, u.id)) return "The division is in battle";
  const max = state.unitTypes[u.type]?.maxOrg ?? 60;
  if (u.org < max * DROP_READY) return "The division must recover its organisation first";
  const wings = freeTransports(state, u);
  if (wings.length === 0) return "No transport planes ready at this air base";
  const p = state.provinces[target];
  if (!p || isSeaZone(state, target)) return "Choose a land province";
  if (target === u.location) return "Choose another province";
  if (!canEnter(state, u.owner, p)) return `We cannot enter ${p.name}`;
  if (Object.values(state.units).some((x) => x.location === target && !x.landing && atWar(state, u.owner, x.owner))) return `There are enemy troops in ${p.name}`;
  const km = airDistanceKm(state, u.location, target);
  const range = Math.max(...wings.map((w) => wingRange(state, w)));
  if (km > range) return `${p.name} is ${Math.round(km)} km away; the transport planes reach ${Math.round(range)} km`;
  return null;
}

/** Order: släpp fallskärmsdivisionen över provinsen. */
export function paradrop(state: GameState, tag: NationTag, unitId: string, target: ProvinceId): string | null {
  const u = state.units[unitId];
  if (!u) return "Unknown unit";
  if (u.owner !== tag) return "That unit is not yours";
  const err = paradropBlocker(state, u, target);
  if (err) return err;
  const km = airDistanceKm(state, u.location, target);
  const wing = freeTransports(state, u).find((w) => wingRange(state, w) >= km)!;
  u.path = [];
  u.progress = 0;
  u.airdrop = { wing: wing.id, target, arriveTick: state.tick + flightHours(state, wing, u.location, target) };
  return null;
}

/** Varje timme: hopp som når fram. */
export function runParadrops(state: GameState, events: SimEvent[]) {
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    const d = u.airdrop;
    if (!d || state.tick < d.arriveTick) continue;
    u.airdrop = undefined;
    const wing = state.wings?.[d.wing];
    const p = state.provinces[d.target];
    if (!wing || !p) continue;
    wing.org = Math.max(0, wing.org - DROP_WING_ORG);
    if (Object.values(state.units).some((x) => x.location === d.target && !x.landing && atWar(state, u.owner, x.owner)) || !canEnter(state, u.owner, p)) {
      events.push({ type: "airdropAborted", unitId: id, owner: u.owner, name: u.name, province: d.target });
      continue;
    }
    // Luftvärn och fientlig jakt över målet.
    const aa = atWar(state, u.owner, p.controller) ? (p.aa ?? 0) : 0;
    let fighters = 0;
    for (const w of Object.values(state.wings ?? {})) {
      const m = w.mission;
      if (!m || !atWar(state, u.owner, w.owner) || (m.type !== "intercept" && m.type !== "air_superiority")) continue;
      if (m.target === d.target || state.provinces[m.target]?.neighbors.includes(d.target)) fighters++;
    }
    const roll = 0.5 + nextRandom(state);
    const hit = (aa * DROP_AA + fighters * DROP_FIGHTER) * roll;
    if (hit > 0) {
      wing.strength = Math.max(1, wing.strength - hit);
      u.strength = Math.max(1, u.strength - hit * 2);
    }
    const max = state.unitTypes[u.type]?.maxOrg ?? 60;
    u.org = Math.min(u.org, max * DROP_ORG);
    u.location = d.target;
    u.droppedAt = state.tick;
    u.path = [];
    u.progress = 0;
    events.push({ type: "airdropLanded", unitId: id, owner: u.owner, name: u.name, province: d.target });
    captureIfHostile(state, u.owner, p, events);
  }
}

const PARA_AI_HOUR = 8;

/**
 * AI: en gång om dagen släpper nationer utan spelare sina fallskärmsdivisioner som står redo på
 * en flygbas med transportplan. Målet är en fientlig provins utan fiendetrupper som gränsar till
 * en provins där egna trupper står (så att undsättningen kommer snart); värdet är segerpoäng och
 * industri, och nära provinser föredras.
 */
export function runParadropAI(state: GameState) {
  if (state.tick % 24 !== PARA_AI_HOUR) return;
  const ids = Object.keys(state.units).sort();
  for (const id of ids) {
    const u = state.units[id]!;
    if (!militaryAI(state, u.owner) || !isAirborne(state, u) || u.airdrop || u.path.length > 0) continue;
    if (!state.wars.some(([a, b]) => a === u.owner || b === u.owner)) continue;
    if (!state.provinces[u.location]?.airBase || freeTransports(state, u).length === 0) continue;
    const ownAt = new Set(Object.values(state.units).filter((x) => x.owner === u.owner && x.id !== u.id).map((x) => x.location));
    let best: ProvinceId | null = null, bv = 0;
    for (const pid of Object.keys(state.provinces).sort()) {
      const p = state.provinces[pid]!;
      if (!atWar(state, u.owner, p.controller) || !p.neighbors.some((n) => ownAt.has(n))) continue;
      const km = airDistanceKm(state, u.location, pid);
      if (km > 1500) continue;
      const v = (1 + (p.victoryPoints ?? 0) * 2 + (p.industry ?? 0)) / (1 + km / 500);
      if (v <= bv || paradropBlocker(state, u, pid)) continue;
      bv = v;
      best = pid;
    }
    if (best) paradrop(state, u.owner, id, best);
  }
}
