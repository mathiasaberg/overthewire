/**
 * Amiraler (plan/design-befal.md § 1 Sjö).
 *
 * - En amiral leder en flotta (`Fleet.admiral`). Befälsgräns i fartyg/flottiljer: eskader 6,
 *   flotta 12, flottbefälhavare 30; över gränsen späds bonusen ut (gräns ÷ antal).
 * - Skicklighet: +5 % sjöeld och skydd per nivå i sjöslag.
 * - Egenskaper: se NAVAL_TRAIT_INFO.
 * - Tjänstetid, befordringar och gradnamn som för generalerna (leaders.ts; `service: "navy"`).
 * - AI-nationer sätter de skickligaste amiralerna på de största flottorna en gång i månaden.
 */
import { leaderAvailable, leaderRank, leaderUnavailableReason } from "./leaders.js";
import { militaryAI } from "./cooperation.js";
import type { Fleet, GameState, Leader, LeaderTrait, NationTag } from "./state.js";
import type { SimEvent } from "./tick.js";

export const FLEET_COMMAND_LIMIT: Record<Leader["rank"], number> = { 0: 3, 1: 6, 2: 12, 3: 30 };
export const ADMIRAL_RANK_NAMES: Record<Leader["rank"], string> = { 0: "Flotilla commander", 1: "Squadron commander", 2: "Fleet commander", 3: "Commander-in-chief" };
export const ADMIRAL_SKILL_BONUS = 0.05;
/** Hur ofta AI:n fördelar sina amiraler (timmar). */
export const AI_ADMIRAL_INTERVAL = 30 * 24;

export const NAVAL_TRAITS: LeaderTrait[] = ["carrier_admiral", "gunnery", "night_action", "sea_wolf", "escort_commander", "spotter", "amphibious", "organiser"];

export function isAdmiral(l: Leader): boolean {
  return l.service === "navy";
}

/** Amiralen som leder flottan, om någon (och han kan tjänstgöra). */
export function admiralOf(state: GameState, f: Fleet): Leader | undefined {
  const l = f.admiral ? state.leaders?.[f.admiral] : undefined;
  return l && l.nation === f.owner ? l : undefined;
}

/** Hur stor del av amiralens bonus som når flottan (1 inom befälsgränsen). */
export function fleetCommandFactor(state: GameState, f: Fleet): number {
  const l = admiralOf(state, f);
  if (!l) return 0;
  const n = f.ships.length;
  const limit = FLEET_COMMAND_LIMIT[leaderRank(state, l)];
  return n <= limit ? 1 : limit / n;
}

function has(state: GameState, f: Fleet, t: LeaderTrait): number {
  const l = admiralOf(state, f);
  return l && l.traits.includes(t) ? fleetCommandFactor(state, f) : 0;
}

/** Eld i sjöslag för ett fartyg av rollen (skicklighet, artilleri, ubåtar, hangarfartygens flyg). */
export function admiralFire(state: GameState, f: Fleet, role: string, carrierStrike: boolean): number {
  const l = admiralOf(state, f);
  if (!l) return 1;
  const k = fleetCommandFactor(state, f);
  let b = ADMIRAL_SKILL_BONUS * l.skill * k;
  if (role === "capital" || role === "cruiser") b += 0.1 * has(state, f, "gunnery");
  if (role === "submarine") b += 0.15 * has(state, f, "sea_wolf");
  if (carrierStrike && role === "carrier") b += 0.2 * has(state, f, "carrier_admiral");
  return 1 + b;
}

/** Skydd i sjöslag (skicklighet). */
export function admiralProtection(state: GameState, f: Fleet): number {
  const l = admiralOf(state, f);
  return l ? 1 + ADMIRAL_SKILL_BONUS * l.skill * fleetCommandFactor(state, f) : 1;
}

/** Nattstrid: kanonerna utan nattstraff och kryssarna med torpedbonus. */
export function admiralNightAction(state: GameState, f: Fleet): boolean {
  return has(state, f, "night_action") > 0;
}

export function admiralDetection(state: GameState, f: Fleet): number {
  return 1 + 0.2 * has(state, f, "spotter");
}
export function admiralRaid(state: GameState, f: Fleet): number {
  return 1 + 0.15 * has(state, f, "sea_wolf");
}
export function admiralEscort(state: GameState, f: Fleet): number {
  return 1 + 0.2 * has(state, f, "escort_commander");
}
export function admiralOrgRecovery(state: GameState, f: Fleet): number {
  return 1 + 0.25 * has(state, f, "organiser");
}
/** Landstigning från flottan: en fjärdedel mindre straff. */
export function admiralLanding(state: GameState, fleetId: string | undefined): number {
  const f = fleetId ? state.fleets?.[fleetId] : undefined;
  return f && has(state, f, "amphibious") > 0 ? 1 : 0;
}

/** Flottan amiralen leder, om någon. */
export function admiralFleet(state: GameState, leaderId: string): Fleet | undefined {
  return Object.values(state.fleets ?? {}).find((f) => f.admiral === leaderId);
}

/** Nationens tillgängliga amiraler, högst grad och skicklighet först. */
export function availableAdmirals(state: GameState, tag: NationTag): Leader[] {
  return Object.values(state.leaders ?? {})
    .filter((l) => l.nation === tag && isAdmiral(l) && leaderAvailable(state, l))
    .sort((a, b) => leaderRank(state, b) - leaderRank(state, a) || b.skill - a.skill || a.name.localeCompare(b.name));
}

/** Order: sätt (eller ta bort) flottans amiral. En amiral som leder en annan flotta flyttas. */
export function setFleetAdmiral(state: GameState, issuer: NationTag, fleetId: string, leaderId: string | null): string | null {
  const f = state.fleets?.[fleetId];
  if (!f || f.owner !== issuer) return "That fleet is not yours";
  if (leaderId === null) {
    delete f.admiral;
    return null;
  }
  const l = state.leaders?.[leaderId];
  if (!l || l.nation !== issuer || !isAdmiral(l)) return "Unknown admiral";
  if (!leaderAvailable(state, l)) return `${l.name} is not available (${leaderUnavailableReason(state, l)})`;
  for (const other of Object.values(state.fleets ?? {})) if (other.admiral === leaderId) delete other.admiral;
  f.admiral = leaderId;
  return null;
}

/** Dagligt: amiraler som lämnat tjänsten lämnar flottan; sänkta flottor släpper sin amiral. */
export function maintainAdmirals(state: GameState, events: SimEvent[]) {
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    const l = f.admiral ? state.leaders?.[f.admiral] : undefined;
    if (f.admiral && (!l || !leaderAvailable(state, l))) {
      delete f.admiral;
      if (l) events.push({ type: "leaderLost", nation: f.owner, leader: l.id, army: f.id, reason: leaderUnavailableReason(state, l) ?? "" });
    }
  }
}

/** AI: de skickligaste amiralerna på de största flottorna, en gång i månaden. */
export function runAIAdmirals(state: GameState) {
  if (!state.leaders || !state.fleets || (state.tick - 1) % AI_ADMIRAL_INTERVAL !== 0) return;
  const byNation = new Map<NationTag, Fleet[]>();
  for (const id of Object.keys(state.fleets).sort()) {
    const f = state.fleets[id]!;
    if (!militaryAI(state, f.owner)) continue;
    let l = byNation.get(f.owner);
    if (!l) byNation.set(f.owner, (l = []));
    l.push(f);
  }
  for (const [tag, fleets] of [...byNation.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const admirals = availableAdmirals(state, tag).sort((a, b) => b.skill - a.skill || leaderRank(state, b) - leaderRank(state, a) || a.id.localeCompare(b.id));
    // Bara flottor med stridsfartyg (inte rena transportflottor) och störst först.
    const order = fleets.filter((f) => f.ships.length > 0 && f.mission !== "port").concat(fleets.filter((f) => f.ships.length > 0 && f.mission === "port"));
    order.sort((a, b) => b.ships.length - a.ships.length || a.id.localeCompare(b.id));
    for (const f of fleets) delete f.admiral;
    order.forEach((f, i) => {
      const l = admirals[i];
      if (l) f.admiral = l.id;
    });
  }
}
