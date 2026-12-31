/**
 * Flottan, steg 1: havsgrafen, flottor, förflyttning med räckvidd, order och nya fartyg.
 *
 * - Havsgrafen har två slags noder: havszoner (grannar = andra zoner och kustprovinser) och
 *   hamnar (provinser med marinbas; grannar = sina havszoner). Flottor kan bara gå in i
 *   marinbaser som de själva eller en allierad (med passage) kontrollerar.
 * - Räckvidden räknas som sjöväg från flottans bas; ingen nod längre bort än flottans kortaste
 *   räckvidd får ingå i vägen. När flottan går in i en annan bas blir den nya basen.
 * - Farten är den långsammaste flottiljens. Olja: full förbrukning under gång, halv till sjöss
 *   stillastående, ingen i hamn (räknas in i nationens oljebehov i production.ts).
 * - Sjöslag, konvojer, transporter och marin AI kommer i senare steg (plan/design-flotta-flyg.md).
 */
import { CANALS, canalNeighbors, canalOpen, straitClosed, type Passage } from "./canals.js";
import { hasAccess } from "./diplomacy.js";
import { allied } from "./factions.js";
import { inSeaBattle } from "./seabattle.js";
import { fleetCapacity, troopsLanding } from "./landing.js";
import { shipStats } from "./research.js";
import type { Fleet, FleetMission, GameState, NationTag, ProvinceId, Ship, ShipType } from "./state.js";

const MISSIONS: FleetMission[] = ["patrol", "raid", "escort", "port"];

interface Pos {
  x: number;
  y: number;
  lat?: number;
  lon?: number;
}

/** Position för en nod i havsgrafen (havszon eller hamnprovins). */
export function seaNodePos(state: GameState, id: ProvinceId): Pos | undefined {
  return state.seaZones?.[id] ?? state.provinces[id];
}

export function isSeaZone(state: GameState, id: ProvinceId): boolean {
  return !!state.seaZones?.[id];
}

/** Storcirkelavstånd (eller kartavstånd) mellan två noder i km. */
export function seaDistanceKm(state: GameState, a: Pos, b: Pos): number {
  if (a.lat !== undefined && b.lat !== undefined && a.lon !== undefined && b.lon !== undefined) {
    const r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return Math.hypot(a.x - b.x, a.y - b.y) * state.kmPerPixel;
}

/** Kan `tag` lägga till med en flotta i provinsen (en marinbas som den eller en allierad håller)? */
export function canDock(state: GameState, tag: NationTag, provinceId: ProvinceId): boolean {
  const p = state.provinces[provinceId];
  if (!p || !p.navalBase || (p.portWrecked ?? 0) > state.tick) return false;
  return p.controller === tag || allied(state, tag, p.controller) || hasAccess(state, tag, p.controller);
}

/** Grannar i havsgrafen. Hamnar tas med oavsett vem som håller dem; canDock avgör om man får gå in. */
function seaNeighbors(state: GameState, id: ProvinceId, tag?: NationTag, what?: Passage): ProvinceId[] {
  const z = state.seaZones?.[id];
  if (z) return [...z.neighbors.filter((n) => !straitClosed(state, id, n, tag, what)), ...canalNeighbors(state, id, tag, what), ...z.coasts.filter((c) => state.provinces[c]?.navalBase)];
  return state.provinces[id]?.seaZones ?? [];
}

export function shipTypeOf(state: GameState, ship: Ship): ShipType | undefined {
  // Med ägarens tekniker och fartygets modell (research.ts).
  return shipStats(state, ship);
}

/** Hur flottan räknas i sund och kanaler: bara ubåtar kan smyga igenom. */
export function passageOf(state: GameState, fleet: Fleet): Passage {
  return fleet.ships.length > 0 && fleet.ships.every((s) => shipTypeOf(state, s)?.role === "submarine") ? "submarine" : "warship";
}

/** Flottans fart (km/h): den långsammaste flottiljens. */
export function fleetSpeed(state: GameState, fleet: Fleet): number {
  let v = Infinity;
  for (const s of fleet.ships) v = Math.min(v, shipTypeOf(state, s)?.speed ?? Infinity);
  return Number.isFinite(v) ? v : 30;
}

/** Flottans räckvidd (km): den kortaste flottiljens. */
export function fleetRange(state: GameState, fleet: Fleet): number {
  let r = Infinity;
  for (const s of fleet.ships) r = Math.min(r, shipTypeOf(state, s)?.range ?? Infinity);
  return Number.isFinite(r) ? r : 0;
}

/**
 * Byte av bas: i marschfart, med påfyllning till sjöss från tankfartyg och ingen reserv för strid,
 * kommer en flotta längre än på uppdrag (jagarna från Atlanten till Stilla havet via Panama).
 */
export const REBASE_RANGE = 1.5;

/** Oljeförbrukning per dag: full under gång, halv till sjöss, ingen i hamn. */
export function fleetOilUse(state: GameState, fleet: Fleet): number {
  if (!isSeaZone(state, fleet.location) && fleet.path.length === 0) return 0;
  let use = 0;
  for (const s of fleet.ships) use += (shipTypeOf(state, s)?.oilUse ?? 0) * (s.strength / 100);
  return fleet.path.length > 0 ? use : use / 2;
}

/** Timmar mellan två grannoder för flottan. */
export function seaStepHours(state: GameState, fleet: Fleet, from: ProvinceId, to: ProvinceId): number {
  const a = seaNodePos(state, from), b = seaNodePos(state, to);
  if (!a || !b) return 1;
  return Math.max(1, Math.ceil(seaDistanceKm(state, a, b) / fleetSpeed(state, fleet)));
}

// Avstånd från en bas till alla noder (Dijkstra över havsgrafen), cachat per bas.
let distCache: { zones: unknown; byBase: Map<ProvinceId, Map<ProvinceId, number>> } | null = null;

/** Sjöavstånd (km) från en bas till varje nod som går att nå. */
export function baseDistances(state: GameState, base: ProvinceId): Map<ProvinceId, number> {
  if (!distCache || distCache.zones !== state.seaZones) distCache = { zones: state.seaZones, byBase: new Map() };
  const cached = distCache.byBase.get(base);
  if (cached) return cached;
  const dist = dijkstra(state, base, () => true);
  distCache.byBase.set(base, dist);
  return dist;
}

// Som baseDistances men med de kanaler och sund som är öppna för nationens örlogsfartyg.
let reachCache: { zones: unknown; byKey: Map<string, Map<ProvinceId, number>> } | null = null;
let sigCache: { provinces: unknown; tick: number; wars: number; sigs: Map<NationTag, string> } | null = null;
/** Sjöavstånd (km) från en bas till varje nod som nationens ytfartyg får gå till. */
export function reachDistances(state: GameState, base: ProvinceId, tag: NationTag): Map<ProvinceId, number> {
  if (!sigCache || sigCache.provinces !== state.provinces || sigCache.tick !== state.tick || sigCache.wars !== state.wars.length) sigCache = { provinces: state.provinces, tick: state.tick, wars: state.wars.length, sigs: new Map() };
  let sig = sigCache.sigs.get(tag);
  if (sig === undefined) sigCache.sigs.set(tag, (sig = CANALS.map((c) => (canalOpen(state, tag, c, "warship") ? 1 : 0)).join("")));
  if (!reachCache || reachCache.zones !== state.seaZones) reachCache = { zones: state.seaZones, byKey: new Map() };
  const key = `${base}|${sig}`;
  let dist = reachCache.byKey.get(key);
  if (!dist) reachCache.byKey.set(key, (dist = dijkstra(state, base, () => true, undefined, tag, "warship")));
  return dist;
}

function dijkstra(state: GameState, from: ProvinceId, allowed: (id: ProvinceId) => boolean, prev?: Map<ProvinceId, ProvinceId>, tag?: NationTag, what?: Passage) {
  const dist = new Map<ProvinceId, number>([[from, 0]]);
  const open = new Set<ProvinceId>([from]);
  while (open.size > 0) {
    let cur: ProvinceId | undefined;
    let best = Infinity;
    for (const id of open) {
      const d = dist.get(id)!;
      if (d < best || (d === best && cur !== undefined && id < cur)) {
        best = d;
        cur = id;
      }
    }
    if (cur === undefined) break;
    open.delete(cur);
    const a = seaNodePos(state, cur)!;
    // Hamnar är ändpunkter: man går inte igenom en hamn till en annan zon (utom från start).
    if (cur !== from && !isSeaZone(state, cur)) continue;
    for (const n of seaNeighbors(state, cur, tag, what)) {
      if (!allowed(n)) continue;
      const b = seaNodePos(state, n);
      if (!b) continue;
      const nd = best + seaDistanceKm(state, a, b);
      if (nd < (dist.get(n) ?? Infinity)) {
        dist.set(n, nd);
        prev?.set(n, cur);
        open.add(n);
      }
    }
  }
  return dist;
}

/** Varför flottan inte kan nå målet (engelska), eller null. */
export function seaPathBlocker(state: GameState, fleet: Fleet, to: ProvinceId): string | null {
  if (!isSeaZone(state, to)) {
    const p = state.provinces[to];
    if (!p) return "Unknown destination";
    if (!p.navalBase) return `${p.name} has no naval base`;
    if ((p.portWrecked ?? 0) > state.tick) return `The harbour of ${p.name} was wrecked; it opens in ${Math.ceil((p.portWrecked! - state.tick) / 24)} days`;
    if (!canDock(state, fleet.owner, to)) return `${p.name} is not a friendly naval base`;
  }
  const range = fleetRange(state, fleet);
  const fromBase = baseDistances(state, fleet.base).get(to);
  // Mål i en annan bas byter bas; mål till sjöss måste ligga inom räckvidd.
  if (isSeaZone(state, to) && (fromBase === undefined || fromBase > range)) return `Out of range (${Math.round(range)} km from ${state.provinces[fleet.base]?.name ?? "base"})`;
  return null;
}

/**
 * Kortaste sjöväg för flottan till en havszon eller vänlig marinbas, inom räckvidd från basen.
 * Returnerar vägen exklusive nuvarande plats, eller null.
 */
export function findSeaPath(state: GameState, fleet: Fleet, to: ProvinceId, avoid?: (zone: ProvinceId) => boolean): ProvinceId[] | null {
  if (fleet.location === to) return [];
  if (seaPathBlocker(state, fleet, to)) return null;
  const range = fleetRange(state, fleet) * (isSeaZone(state, to) ? 1 : REBASE_RANGE);
  const fromBase = baseDistances(state, fleet.base);
  const prev = new Map<ProvinceId, ProvinceId>();
  const allowed = (id: ProvinceId) =>
    isSeaZone(state, id) ? (fromBase.get(id) ?? Infinity) <= range && !avoid?.(id) : id === to && canDock(state, fleet.owner, id);
  const dist = dijkstra(state, fleet.location, allowed, prev, fleet.owner, passageOf(state, fleet));
  if (!dist.has(to)) return null;
  const path: ProvinceId[] = [];
  for (let c: ProvinceId | undefined = to; c !== undefined && c !== fleet.location; c = prev.get(c)) path.unshift(c);
  return path;
}

/** Varje timme: flottorna flyttar ett steg närmare när restiden för steget har gått. */
export function moveFleets(state: GameState) {
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    const next = f.path[0];
    if (next === undefined) continue;
    // I ett sjöslag står flottan still (den som drar sig tillbaka är inte längre med).
    if (inSeaBattle(state, f)) continue;
    // Målet kan ha blivit fientligt (hamnen tagen): stanna där flottan är.
    if (!isSeaZone(state, next) && !canDock(state, f.owner, next)) {
      f.path = [];
      f.progress = 0;
      continue;
    }
    // En kanal eller ett sund kan ha stängts sedan vägen lades.
    if (isSeaZone(state, next) && isSeaZone(state, f.location) && !seaNeighbors(state, f.location, f.owner, passageOf(state, f)).includes(next)) {
      f.path = [];
      f.progress = 0;
      continue;
    }
    f.progress += 1;
    if (f.progress < seaStepHours(state, f, f.location, next)) continue;
    f.location = next;
    f.path.shift();
    f.progress = 0;
    if (!isSeaZone(state, next)) f.base = next;
  }
}

/** Flottor som ligger i en hamn som inte längre är vänlig flyttas ut till närmaste havszon. */
export function evictFleets(state: GameState) {
  for (const f of Object.values(state.fleets ?? {})) {
    if (isSeaZone(state, f.location) || canDock(state, f.owner, f.location)) continue;
    const zone = state.provinces[f.location]?.seaZones?.[0];
    if (zone) f.location = zone;
    f.path = [];
    f.progress = 0;
    // Ny bas: närmaste vänliga marinbas, annars blir flottan kvar till sjöss utan bas.
    const base = nearestBase(state, f.owner, zone ?? f.location);
    if (base) f.base = base;
  }
}

/** Närmaste vänliga marinbas (sjöväg) från en nod. */
export function nearestBase(state: GameState, tag: NationTag, from: ProvinceId): ProvinceId | null {
  const dist = dijkstra(state, from, (id) => isSeaZone(state, id) || canDock(state, tag, id), undefined, tag);
  let best: ProvinceId | null = null;
  let bd = Infinity;
  for (const [id, d] of dist) {
    if (isSeaZone(state, id) || !canDock(state, tag, id)) continue;
    if (d < bd || (d === bd && best !== null && id < best)) {
      bd = d;
      best = id;
    }
  }
  return best;
}

// --- Order --------------------------------------------------------------------

function ownFleet(state: GameState, tag: NationTag, id: string): Fleet | string {
  const f = state.fleets?.[id];
  if (!f) return "Unknown fleet";
  if (f.owner !== tag) return "That fleet is not yours";
  return f;
}

export function moveFleet(state: GameState, tag: NationTag, fleetId: string, to: ProvinceId): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  if (troopsLanding(state, f)) return "Troops are landing from this fleet";
  const blocked = seaPathBlocker(state, f, to);
  if (blocked) return blocked;
  const path = findSeaPath(state, f, to);
  if (!path) return "No sea route within range";
  // Börjar man om från samma nod behålls inte förloppet mot ett annat mål.
  if (f.path[0] !== path[0]) f.progress = 0;
  f.path = path;
  return null;
}

export function haltFleet(state: GameState, tag: NationTag, fleetId: string): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  f.path = [];
  f.progress = 0;
  return null;
}

export function setFleetMission(state: GameState, tag: NationTag, fleetId: string, mission: FleetMission): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  if (!MISSIONS.includes(mission)) return "Unknown mission";
  f.mission = mission;
  return null;
}

export function renameFleet(state: GameState, tag: NationTag, fleetId: string, name: string): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  const n = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!n) return "The fleet needs a name";
  f.name = n;
  return null;
}

/** Slår ihop flottan `fromId` med `intoId` (samma plats, ingen av dem till sjöss på väg). */
export function mergeFleets(state: GameState, tag: NationTag, fromId: string, intoId: string): string | null {
  const a = ownFleet(state, tag, fromId);
  if (typeof a === "string") return a;
  const b = ownFleet(state, tag, intoId);
  if (typeof b === "string") return b;
  if (a.id === b.id) return "Pick another fleet";
  if (a.location !== b.location) return "The fleets must be in the same place";
  b.ships.push(...a.ships);
  if (a.cargo?.length) b.cargo = [...(b.cargo ?? []), ...a.cargo];
  b.path = [];
  b.progress = 0;
  delete state.fleets![a.id];
  return null;
}

/** Delar av flottiljer till en ny flotta på samma plats. */
export function splitFleet(state: GameState, tag: NationTag, fleetId: string, shipIds: string[], name?: string): string | null {
  const f = ownFleet(state, tag, fleetId);
  if (typeof f === "string") return f;
  const moving = f.ships.filter((s) => shipIds.includes(s.id));
  if (moving.length === 0) return "No ships selected";
  if (moving.length === f.ships.length) return "Leave at least one ship in the fleet";
  if (f.cargo?.length && fleetCapacity(state, { ...f, ships: f.ships.filter((s) => !shipIds.includes(s.id)) }) < f.cargo.length) {
    return "Unload the troops before detaching their transports";
  }
  f.ships = f.ships.filter((s) => !shipIds.includes(s.id));
  const nf = newFleet(state, tag, name?.trim() || `${f.name} (detached)`, f.location, f.base, moving);
  nf.mission = f.mission;
  return null;
}

/** Skapar en flotta. */
export function newFleet(state: GameState, tag: NationTag, name: string, location: ProvinceId, base: ProvinceId, ships: Ship[]): Fleet {
  state.fleets ??= {};
  state.nextFleetSeq ??= 1;
  const id = `f${String(state.nextFleetSeq++).padStart(3, "0")}`;
  const fleet: Fleet = { id, owner: tag, name, location, base, path: [], progress: 0, mission: "patrol", ships };
  state.fleets[id] = fleet;
  return fleet;
}

/** Marinbasen där nya fartyg sjösätts: nationens största egna bas (vid lika: närmast huvudstaden). */
export function shipyard(state: GameState, tag: NationTag): ProvinceId | null {
  const cap = state.nations[tag]?.capital ? state.provinces[state.nations[tag]!.capital!] : undefined;
  let best: ProvinceId | null = null;
  let score = -Infinity;
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (!p.navalBase || p.owner !== tag || p.controller !== tag) continue;
    const s = p.navalBase * 10000 - (cap ? seaDistanceKm(state, p, cap) : 0);
    if (s > score) {
      score = s;
      best = id;
    }
  }
  return best;
}

/** En ny flottilj av typen, som egen flotta i varvet. */
export function launchShip(state: GameState, tag: NationTag, typeId: string, built: Record<string, number>): Fleet | null {
  const t = state.shipTypes?.[typeId];
  const yard = shipyard(state, tag);
  if (!t || !yard) return null;
  if (built[typeId] === undefined) {
    built[typeId] = Object.values(state.fleets ?? {}).reduce((n, f) => n + f.ships.filter((s) => f.owner === tag && s.type === typeId).length, 0);
  }
  const n = (built[typeId] = built[typeId]! + 1);
  state.nextFleetSeq ??= 1;
  const ship: Ship = { id: `s${tag}${typeId}${n}`, type: typeId, name: `${t.name} ${n}`, strength: 100, org: t.maxOrg * 0.5 };
  return newFleet(state, tag, ship.name, yard, yard, [ship]);
}
