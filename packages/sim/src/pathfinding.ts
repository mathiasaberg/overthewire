import { isMud, MUD_MOBILE, riversFrozen, weatherMoveFactor } from "./weather.js";
import { canEnter, hasAccess, isHostile } from "./diplomacy.js";
import { oilEffect } from "./resources.js";
import { statsOf } from "./research.js";
import type { GameState, Province, ProvinceId, Terrain, Unit } from "./state.js";

/** Hur mycket långsammare man tar sig fram i terrängen (1 = slätt). */
export const TERRAIN_MOVE: Record<Terrain, number> = {
  plains: 1,
  urban: 1,
  forest: 1.4,
  hills: 1.4,
  marsh: 1.8,
  mountain: 2.2,
  desert: 1.3,
  jungle: 2.0,
};

/** Infrastruktur 0–1 → faktor på restiden (dålig infra = långsammare). */
function infraFactor(infra: number) {
  return 1.4 - 0.6 * infra; // 1.4 (ingen) – 0.8 (full)
}

/**
 * Avstånd mellan två provinsers mittpunkter. Med geografiska koordinater (världskartan)
 * räknas storcirkelavstånd; annars kartavstånd gånger skala (regionkartor med jämn skala).
 */
export function distanceKm(state: GameState, a: Province, b: Province): number {
  if (a.lat !== undefined && b.lat !== undefined && a.lon !== undefined && b.lon !== undefined) {
    const r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return Math.hypot(a.x - b.x, a.y - b.y) * state.kmPerPixel;
}

/** Timmar för en enhet av given hastighet att förflytta sig från `from` in i `to`. */
/** Att ta sig över en stor flod tar längre tid. */
export const RIVER_MOVE_FACTOR = 1.25;

export function moveHours(state: GameState, speedKmh: number, from: Province, to: Province): number {
  // Frusna floder är inget hinder; väder och mark gör marschen långsammare (weather.ts).
  const river = from.rivers?.includes(to.id) && !riversFrozen(state, to) ? RIVER_MOVE_FACTOR : 1;
  const hours =
    (distanceKm(state, from, to) / speedKmh) * TERRAIN_MOVE[to.terrain] * infraFactor(to.infra * (1 - 0.5 * (to.bombed ?? 0))) * river * weatherMoveFactor(state, to);
  return Math.max(1, Math.ceil(hours));
}

/** Att marschera in i fiendeland (säkra, ockupera) tar längre tid än i eget land. */
export const HOSTILE_MOVE_FACTOR = 1.5;

/** Restid för en viss enhet mellan två grannprovinser, med hänsyn till fiendeland. */
export function stepHours(state: GameState, unit: Unit, from: Province, to: Province): number | null {
  const type = state.unitTypes[unit.type] ? statsOf(state, unit) : undefined;
  if (!type) return null;
  // Utan olja går motoriserade förband och pansar långsammare (ned till halva farten).
  // Motoriserat och pansar (de som drar olja) fastnar mer i leran.
  const mud = (type.oilUse ?? 0) > 0 && isMud(state, to) ? MUD_MOBILE : 1;
  const base = moveHours(state, (type.speed * oilEffect(state, unit, 0.5)) / mud, from, to);
  return isHostile(state, unit.owner, to) ? Math.ceil(base * HOSTILE_MOVE_FACTOR) : base;
}

/** Restid för enhetens nästa steg (för förloppsstaplar m.m.). */
/** Timmar längs en väg från enhetens plats (minus det som redan avverkats av första steget). */
export function pathHours(state: GameState, unit: Unit, path: ProvinceId[]): number {
  let h = 0;
  let from = state.provinces[unit.location];
  for (const pid of path) {
    const to = state.provinces[pid];
    if (!from || !to) break;
    h += stepHours(state, unit, from, to) ?? 0;
    from = to;
  }
  return Math.max(0, h - (path[0] === unit.path[0] ? unit.progress : 0));
}

export function nextStepHours(state: GameState, unit: Unit): number | null {
  const next = unit.path[0];
  if (next === undefined) return null;
  const from = state.provinces[unit.location];
  const to = state.provinces[next];
  if (!from || !to) return null;
  return stepHours(state, unit, from, to);
}

/** Extra kostnad (timmar) för att gå genom fientliga provinser, så att vägar genom eget land föredras. */
const HOSTILE_PENALTY = 48;

/**
 * A* på provinsgrafen för en viss enhet. Returnerar vägen exklusive startprovinsen,
 * eller null om ingen väg finns. Vägen får gå genom egna provinser och genom provinser
 * som kontrolleras av fiender (varje sådant steg blir ett anfall eller en ockupation).
 */
export function findPath(
  state: GameState,
  unit: Unit,
  to: ProvinceId,
  opts: { friendlyOnly?: boolean } = {},
): ProvinceId[] | null {
  const from = unit.location;
  if (from === to) return [];
  const goal = state.provinces[to];
  const type = state.unitTypes[unit.type] ? statsOf(state, unit) : undefined;
  if (!goal || !state.provinces[from] || !type || !canEnter(state, unit.owner, goal)) return null;

  // Tillåten heuristik: fågelvägen i bästa möjliga terräng och infrastruktur.
  const h = (id: ProvinceId) => (distanceKm(state, state.provinces[id]!, goal) / type.speed) * 0.8;

  const g = new Map<ProvinceId, number>([[from, 0]]);
  const cameFrom = new Map<ProvinceId, ProvinceId>();
  // Enkel öppen lista; provinsgrafen är liten nog. Byts mot binär heap vid behov.
  const open = new Set<ProvinceId>([from]);

  while (open.size > 0) {
    let current: ProvinceId | undefined;
    let best = Infinity;
    for (const id of open) {
      const f = g.get(id)! + h(id);
      // Tie-break på id för determinism.
      if (f < best || (f === best && current !== undefined && id < current)) {
        best = f;
        current = id;
      }
    }
    if (current === undefined) break;
    if (current === to) {
      const path: ProvinceId[] = [];
      let c: ProvinceId | undefined = to;
      while (c !== undefined && c !== from) {
        path.unshift(c);
        c = cameFrom.get(c);
      }
      return path;
    }
    open.delete(current);
    const cur = state.provinces[current]!;
    for (const nId of cur.neighbors) {
      const n = state.provinces[nId];
      if (!n || !canEnter(state, unit.owner, n)) continue;
      // Endast eget land på vägen (målet får ändå vara fientligt).
      if (opts.friendlyOnly && nId !== to && n.controller !== unit.owner && !hasAccess(state, unit.owner, n.controller)) continue;
      const step = moveHours(state, type.speed, cur, n) + (isHostile(state, unit.owner, n) ? HOSTILE_PENALTY : 0);
      const tentative = g.get(current)! + step;
      if (tentative < (g.get(nId) ?? Infinity)) {
        g.set(nId, tentative);
        cameFrom.set(nId, current);
        open.add(nId);
      }
    }
  }
  return null;
}
