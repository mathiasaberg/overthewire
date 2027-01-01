/**
 * Flottan, steg 4: trupptransporter och landstigning.
 *
 * - **Lastning** (embark): divisioner i en hamn där en egen flotta med transporter ligger går
 *   ombord, en division per transportflottilj (kapaciteten). Ombord finns de i fleet.cargo och
 *   inte i state.units – de strider inte, förbrukar inget och syns som en siffra på countern.
 *   Från en havszon går det också att hämta divisioner på en vänlig kust utan hamn (evakuering).
 * - **Lossning** (disembark): i hamnen, eller från en havszon till en angränsande kustprovins.
 *   - Egen, allierad eller med passage: divisionerna går iland (organisationen ×0,7 från havet).
 *   - Fientlig men tom: landstigningen tar provinsen direkt (organisationen ×0,5).
 *   - Fientlig med försvarare: divisionerna ligger kvar i havszonen och anfaller kusten
 *     (Unit.landing). Striden är en vanlig strid med straff för anfall från havet
 *     (AMPHIBIOUS_FACTOR, mindre för bergsdivisioner) och stöd av kustbombardemang från egna
 *     fartyg i zonen (se combat.ts). Vinner de går de iland; stannar anfallet går de ombord
 *     igen om flottan är kvar, annars går de förlorade.
 * - **Landstigningsfarkoster** (landingCraft): utan användbar hamn går bara ett visst antal
 *   divisioner per vecka iland, olika för varje nation efter dess landstigningsteknik. Resten av
 *   lasten stannar ombord tills farkoster är lediga. I en egen hamn lossas allt på en gång.
 * - **Sprängda hamnar** (wreckPort): den som förlorar en marinbas spränger kajer och kranar, och
 *   erövraren kan använda den först efter PORT_WRECK_DAYS. Under krigets första månad hinner
 *   försvararen inte (Norge 1940, Filippinerna 1941).
 * - En transportflotta som förlorar fartyg i sjöslag förlorar lasten som inte längre får plats.
 *   Medan trupper landstiger kan flottan inte segla iväg.
 */
import { admiralLanding } from "./admirals.js";
import { stormAt } from "./weather.js";
import { atWar, hasAccess } from "./diplomacy.js";
import { allied } from "./factions.js";
import { inBattle } from "./combat.js";
import { canDock, isSeaZone, shipTypeOf } from "./naval.js";
import { techFactor, techMods } from "./research.js";
import { captureIfHostile, type SimEvent } from "./tick.js";
import type { Fleet, GameState, NationTag, Province, ProvinceId, Unit, UnitId } from "./state.js";

/** Anfallarnas eld vid landstigning (bergsdivisioner, vana vid svår terräng, något bättre). */
export const AMPHIBIOUS_FACTOR = 0.5;
export const AMPHIBIOUS_FACTOR_MOUNTAIN = 0.65;
/** Organisation kvar efter landstigning på vänlig respektive tom fientlig kust. */
const LAND_ORG_FRIENDLY = 0.7;
const LAND_ORG_HOSTILE = 0.5;
/** Lastning från en strand utan hamn: organisation och styrka som följer med. */
const BEACH_ORG = 0.5;
const BEACH_STRENGTH = 0.9;
/** Landstigningsfarkoster utan teknik (divisioner per CRAFT_DAYS), och hur länge en landsatt division binder dem. */
export const BASE_LANDING_CRAFT = 3;
export const CRAFT_DAYS = 7;
/** En erövrad marinbas är obrukbar så här länge (Cherbourg 1944: omkring sex veckor), utom i krigets början. */
export const PORT_WRECK_DAYS = 42;
export const PORT_SURPRISE_DAYS = 30;

/** Nationens landstigningsfarkoster: totalt, lediga nu och när nästa blir ledig (tick). */
export function landingCraft(state: GameState, tag: NationTag): { total: number; free: number; next?: number } {
  const total = BASE_LANDING_CRAFT + (state.research?.[tag]?.done.length ? techMods(state, tag).landingCraft : 0);
  const used = (state.economy?.[tag]?.landingUse ?? []).filter((t) => t > state.tick);
  return { total, free: Math.max(0, total - used.length), ...(used.length ? { next: Math.min(...used) } : {}) };
}

/** Behövs landstigningsfarkoster för att lossa här (från havet, utan en hamn vi kan använda)? */
export function needsCraft(state: GameState, f: Fleet, province: ProvinceId): boolean {
  return isSeaZone(state, f.location) && !canDock(state, f.owner, province);
}

/** Försvararen spränger marinbasen när den faller i fiendens hand. */
export function wreckPort(state: GameState, p: Province, by: NationTag, previous: NationTag) {
  if (!p.navalBase) return;
  const start = state.warStart?.[by < previous ? `${by}-${previous}` : `${previous}-${by}`];
  if (start !== undefined && state.tick - start < PORT_SURPRISE_DAYS * 24) return;
  p.portWrecked = state.tick + PORT_WRECK_DAYS * 24;
}

/** Kustbombardemangets andel av fartygens värde (läggs till anfallarnas eld). */
export const SHORE_BOMBARD_FACTOR = 0.5;
/** Hangarfartygens flyg vid landstigning (som kustbombardemang, före SHORE_BOMBARD_FACTOR). */
export const CARRIER_SHORE = 6;

/** Antal divisioner flottan kan bära (transportflottiljer med styrka kvar). */
export function fleetCapacity(state: GameState, f: Fleet): number {
  let c = 0;
  for (const s of f.ships) if (s.strength > 0) c += shipTypeOf(state, s)?.capacity ?? 0;
  return c;
}

export function amphibiousFactor(state: GameState, u: Unit): number {
  // Landstigningsdoktriner (landing) gör anfallet från havet starkare (högst full eld).
  let base = state.unitTypes[u.type]?.symbol === "mountain" ? AMPHIBIOUS_FACTOR_MOUNTAIN : AMPHIBIOUS_FACTOR;
  // Amiral med landstigningsvana: en fjärdedel mindre straff (admirals.ts).
  if (admiralLanding(state, u.landing?.fleet)) base += (1 - base) * 0.25;
  return Math.min(1, base * techFactor(state, u.owner, "landing"));
}

/** Kustbombardemang för en anfallande sida från egna (och allierade) fartyg i zonerna anfallet kommer från. */
export function shoreBombardment(state: GameState, attackers: Unit[]): number {
  const zones = new Set(attackers.filter((u) => u.landing).map((u) => u.location));
  if (zones.size === 0) return 0;
  const side = attackers[0]!.owner;
  let sum = 0;
  for (const f of Object.values(state.fleets ?? {})) {
    if (!zones.has(f.location) || f.retreating || !(f.owner === side || allied(state, f.owner, side))) continue;
    for (const s of f.ships) {
      const t = shipTypeOf(state, s);
      // Hangarfartygens plan stöder landstigningen som kanonerna.
      sum += ((t?.shoreBombard ?? 0) + (t?.role === "carrier" ? CARRIER_SHORE : 0)) * (s.strength / 100);
    }
  }
  return sum * SHORE_BOMBARD_FACTOR;
}

/** Kustprovinser flottan kan lossa i härifrån: hamnen den ligger i, eller zonens kuster. */
export function landingTargets(state: GameState, f: Fleet): ProvinceId[] {
  if (!isSeaZone(state, f.location)) return [f.location];
  return [...(state.seaZones?.[f.location]?.coasts ?? [])].filter((p) => state.provinces[p]).sort();
}

function ownFleet(state: GameState, tag: NationTag, id: string): Fleet | string {
  const f = state.fleets?.[id];
  if (!f) return "Unknown fleet";
  if (f.owner !== tag) return "That fleet is not yours";
  return f;
}

/** Divisioner som går iland från flottan i zonen just nu. */
export function landingUnits(state: GameState, f: Fleet): Unit[] {
  return Object.values(state.units).filter((u) => u.landing?.fleet === f.id && u.location === f.location);
}

/** Lastning: divisionerna i hamnen går ombord. */
export function embark(state: GameState, tag: NationTag, fleetId: string, unitIds: UnitId[]): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  // Från en havszon hämtas divisioner på en vänlig kust utan hamn (Dunkirk, Guadalcanal): den
  // tunga utrustningen lämnas till stor del kvar, så de tappar organisation och lite styrka.
  const beach = isSeaZone(state, f.location);
  if (beach && f.path.length > 0) return "Stop the fleet first";
  if (beach && stormAt(state, f.location)) return "A storm prevents loading from the beach";
  if (inSeaBattleLike(state, f)) return "The fleet is in battle";
  const units = [...new Set(unitIds)].map((id) => state.units[id]);
  if (units.length === 0 || units.some((u) => !u)) return "Unknown division";
  for (const u of units as Unit[]) {
    if (u.owner !== tag) return "That division is not yours";
    if (beach) {
      const p = state.provinces[u.location];
      if (!p || !state.seaZones?.[f.location]?.coasts.includes(u.location)) return `${u.name} is not on this coast`;
      if (atWar(state, tag, p.controller)) return `${p.name} is in enemy hands`;
      if (u.landing) return `${u.name} is landing`;
    } else if (u.location !== f.location) return `${u.name} is not in ${state.provinces[f.location]?.name ?? "port"}`;
    if (inBattle(state, u.id)) return `${u.name} is in battle`;
  }
  const room = fleetCapacity(state, f) - (f.cargo?.length ?? 0);
  if (room <= 0) return fleetCapacity(state, f) === 0 ? "The fleet has no transports" : "The transports are full";
  if (units.length > room) return `Room for ${room} more division${room === 1 ? "" : "s"}`;
  f.cargo ??= [];
  for (const u of units as Unit[]) {
    u.path = [];
    u.progress = 0;
    u.entrench = 0;
    if (beach) {
      u.org *= BEACH_ORG;
      u.strength *= BEACH_STRENGTH;
    }
    delete state.units[u.id];
    f.cargo.push(u);
  }
  f.cargo.sort((a, b) => (a.id < b.id ? -1 : 1));
  return null;
}

function inSeaBattleLike(state: GameState, f: Fleet): boolean {
  return !!state.seaBattles?.[f.location] && !f.retreating;
}

/** Varför flottan inte kan lossa i provinsen, eller null. */
export function disembarkBlocker(state: GameState, f: Fleet, province: ProvinceId): string | null {
  if (!f.cargo?.length) return "There are no troops aboard";
  if (f.path.length > 0) return "Stop the fleet first";
  if (inSeaBattleLike(state, f)) return "The fleet is in battle";
  const p = state.provinces[province];
  if (!p) return "Unknown province";
  if (!landingTargets(state, f).includes(province)) return `${p.name} is not on this coast`;
  const c = p.controller;
  const friendly = c === f.owner || allied(state, f.owner, c) || hasAccess(state, f.owner, c);
  if (!friendly && !atWar(state, f.owner, c)) return `We are not at war with ${state.nations[c]?.name ?? c}`;
  // Storm i havszonen: ingen landstigning mot fientlig kust (lossning i vänlig hamn går).
  if (!friendly && stormAt(state, f.location)) return "A storm prevents landings";
  if (needsCraft(state, f, province)) {
    const craft = landingCraft(state, f.owner);
    if (craft.free === 0) return `All our landing craft are in use (${craft.total} divisions a week without a port); the next is free in ${Math.max(1, Math.ceil(((craft.next ?? state.tick) - state.tick) / 24))} days`;
  }
  return null;
}

/** Lossning eller landstigning. */
export function disembark(state: GameState, tag: NationTag, fleetId: string, province: ProvinceId, events: SimEvent[]): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  const blocked = disembarkBlocker(state, f, province);
  if (blocked) return blocked;
  const p = state.provinces[province]!;
  let troops = f.cargo!;
  f.cargo = undefined;
  if (needsCraft(state, f, province)) {
    const free = landingCraft(state, tag).free;
    if (troops.length > free) {
      f.cargo = troops.slice(free);
      troops = troops.slice(0, free);
    }
    const econ = state.economy?.[tag];
    if (econ) econ.landingUse = [...(econ.landingUse ?? []).filter((t) => t > state.tick), ...troops.map(() => state.tick + CRAFT_DAYS * 24)];
  }
  const hostile = atWar(state, tag, p.controller);
  const defended = Object.values(state.units).some((u) => u.location === province && atWar(state, tag, u.owner));
  if (hostile && defended) {
    // Anfall från havet: divisionerna ligger i zonen och anfaller kusten.
    for (const u of troops) {
      u.location = f.location;
      u.path = [province];
      u.progress = 0;
      u.landing = { fleet: f.id };
      u.landedAt = state.tick;
      state.units[u.id] = u;
    }
    return null;
  }
  for (const u of troops) {
    const maxOrg = state.unitTypes[u.type]?.maxOrg ?? u.org;
    const inPort = !isSeaZone(state, f.location);
    u.org = Math.min(u.org, maxOrg) * (inPort ? 1 : hostile ? LAND_ORG_HOSTILE : LAND_ORG_FRIENDLY);
    u.location = province;
    u.path = [];
    u.progress = 0;
    if (hostile) u.landedAt = state.tick;
    state.units[u.id] = u;
  }
  if (hostile) captureIfHostile(state, tag, p, events);
  return null;
}

/** Så länge efter landstigningen räknas en utplånad division till en misslyckad landstigning. */
const LANDING_FAILURE_DAYS = 90;
/** Märker händelsen för en division som gått under i eller strax efter en landstigning. */
export const landingLoss = (state: GameState, u: Unit): { landing?: true } =>
  u.landedAt !== undefined && state.tick - u.landedAt < LANDING_FAILURE_DAYS * 24 ? { landing: true } : {};

/**
 * Varje timme, före förflyttningen: divisioner som landstiger går iland när kusten är fri,
 * och går ombord igen (eller går förlorade) när anfallet stannat.
 */
export function processLandings(state: GameState, events: SimEvent[]) {
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id];
    if (!u?.landing) continue;
    const target = u.path[0];
    const fleet = state.fleets?.[u.landing.fleet];
    if (target === undefined) {
      // Anfallet har stannat: tillbaka ombord om flottan är kvar och har plats.
      delete state.units[id];
      u.landing = undefined;
      if (fleet && fleet.location === u.location && (fleet.cargo?.length ?? 0) < fleetCapacity(state, fleet)) {
        (fleet.cargo ??= []).push(u);
      } else {
        events.push({ type: "unitDestroyed", unitId: id, owner: u.owner, name: u.name, province: u.location, landing: true });
      }
      continue;
    }
    const enemies = Object.values(state.units).some((o) => o.location === target && !o.landing && atWar(state, u.owner, o.owner));
    if (enemies) continue;
    const p = state.provinces[target];
    if (!p) continue;
    const from = u.location;
    u.location = target;
    u.path = [];
    u.progress = 0;
    u.landing = undefined;
    events.push({ type: "unitMoved", unitId: id, from, to: target });
    captureIfHostile(state, u.owner, p, events);
  }
}

/** Efter förluster i sjöslag: last som inte längre får plats går förlorad. */
export function loseExcessCargo(state: GameState, f: Fleet, events: { push(e: SimEvent): unknown }, sunk = false) {
  if (!f.cargo?.length) return;
  const keep = sunk ? 0 : fleetCapacity(state, f);
  while (f.cargo.length > keep) {
    const u = f.cargo.pop()!;
    events.push({ type: "unitDestroyed", unitId: u.id, owner: u.owner, name: u.name, province: f.location });
  }
  if (f.cargo.length === 0) f.cargo = undefined;
}

/** Landstiger trupper från flottan just nu (då kan den inte segla iväg)? */
export function troopsLanding(state: GameState, f: Fleet): boolean {
  return landingUnits(state, f).length > 0;
}
