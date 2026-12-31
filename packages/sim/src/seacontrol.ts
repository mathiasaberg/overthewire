/**
 * Flottan, steg 3: sjöherravälde, sjövägar och konvojer (abstrakt).
 *
 * Räknas om en gång per dag (computeSeaControl) och sparas i state.seaControl:
 * - **Närvaro** (ytstridskraft) per havszon och nation: (sjöanfall + sjöförsvar) / 2 × styrka
 *   för flottor i zonen (inte ubåtar, transporter, flottor på reträtt eller med uppdraget
 *   "i hamn"). Flottor i hamn med uppdraget patrull eller eskort ger hälften av sin kraft till
 *   alla zoner inom PROJECTION_KM sjöväg från hamnen – en flotta i hamn binder havet omkring.
 * - **Kontroll mot en nation:** zonen är stängd för en nation när dess fienders närvaro är minst
 *   CONTROL_MIN och större än den egna sidans (nationen och dess allierade).
 * - **Räder** per zon: konvojanfall × styrka för flottor i zonen med uppdraget räd.
 * - **Eskort** per zon: (ubåtsanfall + sjöanfall / 2) × styrka för flottor med uppdraget eskort,
 *   hälften för patrull.
 *
 * Sjövägar (seaRoute) går mellan zonerna vid två nationers kuster och undviker zoner som är
 * stängda för någon av dem; finns ingen är nationen blockerad till sjöss. Varje zon längs
 * vägen med fientliga rädare (minus egen eskort) tar en andel av lasten (RAID_LOSS per poäng,
 * högst 50 % per zon). Det ersätter den gamla blockaden (krig med en "sjömakt").
 *
 * **Kontraband** (contrabandClosed): handelsfartyg till eller från en krigförande nation visiteras
 * och stoppas av fiendens örlogsfartyg. Varje flotta når havet kring sin bas, svagare med avståndet
 * (state.navalReach, räknas om varje vecka). Där fiendernas samlade räckvidd är större än den egna
 * sidans släpps ingen last fram, utom i en neutral motparts egna kustvatten. Regeln gäller alla
 * lika: den som behärskar havet stryper fiendens handel, och den som tappar det blir själv strypt.
 */
import { canalNeighbors, canalSig, straitClosed } from "./canals.js";
import { admiralEscort, admiralRaid } from "./admirals.js";
import { atWar } from "./diplomacy.js";
import { allied } from "./factions.js";
import { reachDistances, canDock, isSeaZone, seaDistanceKm, shipTypeOf } from "./naval.js";
import { techFactor } from "./research.js";
import type { Fleet, GameState, NationTag, ProvinceId, SeaControl } from "./state.js";

export const PROJECTION_KM = 900;
export const PORT_PROJECTION = 0.5;
export const CONTROL_MIN = 10;
/** Förlust per rädpoäng och zon (andel av lasten), och tak per zon. */
export const RAID_LOSS = 0.004;
export const RAID_LOSS_MAX = 0.5;

/** Kontrabandkontroll: flottans styrka halveras vid detta avstånd från basen (km). */
export const REACH_HALF_KM = 2000;
/** Så ofta räknas flottornas räckvidd om (timmar). */
const REACH_INTERVAL = 7 * 24;

const add = (rec: Record<NationTag, number>, tag: NationTag, v: number) => {
  if (v > 0) rec[tag] = Math.round(((rec[tag] ?? 0) + v) * 10) / 10;
};

/** Flottans ytstridskraft. */
export const surfacePower = (state: GameState, f: Fleet): number => surface(state, f);

function surface(state: GameState, f: Fleet): number {
  let p = 0;
  for (const s of f.ships) {
    const t = shipTypeOf(state, s);
    if (!t || t.role === "submarine" || t.role === "transport") continue;
    p += ((t.seaAttack + t.seaDefense) / 2) * (s.strength / 100);
  }
  return p;
}

function raidPower(state: GameState, f: Fleet): number {
  return f.ships.reduce((n, s) => n + (shipTypeOf(state, s)?.convoyAttack ?? 0) * (s.strength / 100), 0) * admiralRaid(state, f);
}

function escortPower(state: GameState, f: Fleet): number {
  return f.ships.reduce((n, s) => {
    const t = shipTypeOf(state, s);
    return n + (t ? (t.subAttack + t.seaAttack / 2) * (s.strength / 100) : 0);
  }, 0) * admiralEscort(state, f);
}

/** Räknar om närvaro, räder och eskort per havszon. Körs dagligen. */
export function computeSeaControl(state: GameState) {
  const zones: SeaControl = {};
  const z = (id: ProvinceId) => (zones[id] ??= {});
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    if (f.retreating) continue;
    if (isSeaZone(state, f.location)) {
      if (f.mission !== "port") add((z(f.location).power ??= {}), f.owner, surface(state, f));
      if (f.mission === "raid") add((z(f.location).raid ??= {}), f.owner, raidPower(state, f));
      if (f.mission === "escort" || f.mission === "patrol")
        add((z(f.location).escort ??= {}), f.owner, escortPower(state, f) * (f.mission === "escort" ? 1 : 0.5));
    } else if ((f.mission === "patrol" || f.mission === "escort") && canDock(state, f.owner, f.location)) {
      // Flottan i hamn binder havet omkring.
      const p = surface(state, f) * PORT_PROJECTION;
      if (p <= 0) continue;
      for (const [zone, km] of reachDistances(state, f.location, f.owner)) {
        if (km <= PROJECTION_KM && isSeaZone(state, zone)) add((z(zone).power ??= {}), f.owner, p);
      }
    }
  }
  state.seaControl = zones;
  // Flottornas baser och styrka för kontrabandkontrollen: varje vecka, så att handeln inte
  // öppnas och stängs av enstaka seglatser.
  if (!state.navalReach || Math.floor(state.tick / REACH_INTERVAL) !== Math.floor((state.tick - 24) / REACH_INTERVAL)) {
    const reach: Record<NationTag, Record<ProvinceId, number>> = {};
    for (const id of Object.keys(state.fleets ?? {}).sort()) {
      const f = state.fleets![id]!;
      // En flotta som hålls kvar i hamn visiterar ingen.
      if (f.mission !== "port") add((reach[f.owner] ??= {}), f.base, surface(state, f));
    }
    state.navalReach = reach;
  }
}

/** Zoner där fiendernas flottor stoppar handeln till och från `tag` (tomt i fred). */
export function contrabandClosed(state: GameState, tag: NationTag): Set<ProvinceId> {
  const c = cached(state).contraband;
  let set = c.get(tag);
  if (set) return set;
  c.set(tag, (set = new Set()));
  const enemy = new Map<ProvinceId, number>(), own = new Map<ProvinceId, number>();
  for (const t of Object.keys(state.navalReach ?? {}).sort()) {
    const into = friendly(state, tag, t) ? own : atWar(state, tag, t) ? enemy : null;
    if (into) for (const [zone, v] of navyInfluence(state, t)) into.set(zone, (into.get(zone) ?? 0) + v);
  }
  for (const [zone, v] of enemy) if (v >= CONTROL_MIN && v > (own.get(zone) ?? 0)) set.add(zone);
  return set;
}

/** Nationens sjöstyrka per zon: varje bas flottor, svagare med sjövägens längd. */
function navyInfluence(state: GameState, tag: NationTag): Map<ProvinceId, number> {
  const c = cached(state).influence;
  let out = c.get(tag);
  if (out) return out;
  c.set(tag, (out = new Map()));
  for (const [base, power] of Object.entries(state.navalReach?.[tag] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const [zone, km] of reachDistances(state, base, tag)) {
      if (isSeaZone(state, zone)) out.set(zone, (out.get(zone) ?? 0) + power / (1 + km / REACH_HALF_KM));
    }
  }
  return out;
}

/** Är `a` på samma sida som `b` (samma nation eller allierade)? */
function friendly(state: GameState, a: NationTag, b: NationTag): boolean {
  return a === b || allied(state, a, b);
}

/** Fiendernas och den egna sidans närvaro i zonen, sett från `tag`. */
export function zoneBalance(state: GameState, zone: ProvinceId, tag: NationTag): { enemy: number; own: number } {
  let enemy = 0, own = 0;
  for (const [t, p] of Object.entries(state.seaControl?.[zone]?.power ?? {})) {
    if (friendly(state, tag, t)) own += p;
    else if (atWar(state, tag, t)) enemy += p;
  }
  return { enemy, own };
}

/** Är zonen stängd för `tag` (fienden har herraväldet)? */
export function zoneClosed(state: GameState, zone: ProvinceId, tag: NationTag): boolean {
  const { enemy, own } = zoneBalance(state, zone, tag);
  return enemy >= CONTROL_MIN && enemy > own;
}

/** Nationen som har herraväldet i zonen (störst närvaro, minst CONTROL_MIN), eller null. */
export function zoneController(state: GameState, zone: ProvinceId): NationTag | null {
  let best: NationTag | null = null, bp = CONTROL_MIN - 1e-9;
  for (const [t, p] of Object.entries(state.seaControl?.[zone]?.power ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (p > bp) {
      bp = p;
      best = t;
    }
  }
  return best;
}

// Cache per dagsberäkning (nytt seaControl-objekt) och krigsläge (krig och fraktioner).
interface Cache {
  key: unknown;
  wars: unknown;
  factions: unknown;
  warCount: number;
  coast: Map<NationTag, Set<ProvinceId>>;
  closed: Map<NationTag, Set<ProvinceId>>;
  routes: Map<string, ProvinceId[] | null>;
  sigs: Map<NationTag, string>;
  contraband: Map<NationTag, Set<ProvinceId>>;
  influence: Map<NationTag, Map<ProvinceId, number>>;
}
let cache: Cache | null = null;
function cached(state: GameState): Cache {
  if (!cache || cache.key !== state.seaControl || cache.wars !== state.wars || cache.warCount !== state.wars.length || cache.factions !== state.factions) {
    cache = { key: state.seaControl, wars: state.wars, warCount: state.wars.length, factions: state.factions, coast: new Map(), closed: new Map(), routes: new Map(), sigs: new Map(), contraband: new Map(), influence: new Map() };
  }
  return cache;
}

/** Zonerna som är stängda för nationen (bara zoner med närvaro kan vara det). */
export function closedZones(state: GameState, tag: NationTag): Set<ProvinceId> {
  const c = cached(state).closed;
  let set = c.get(tag);
  if (set) return set;
  set = new Set();
  for (const zid of Object.keys(state.seaControl ?? {})) if (zoneClosed(state, zid, tag)) set.add(zid);
  c.set(tag, set);
  return set;
}

// Grannar med avstånd per havszon (fast under ett parti).
let edgeCache: { zones: unknown; edges: Map<ProvinceId, [ProvinceId, number][]> } | null = null;
function zoneEdges(state: GameState): Map<ProvinceId, [ProvinceId, number][]> {
  if (edgeCache && edgeCache.zones === state.seaZones) return edgeCache.edges;
  const edges = new Map<ProvinceId, [ProvinceId, number][]>();
  for (const [id, z] of Object.entries(state.seaZones ?? {})) {
    edges.set(
      id,
      z.neighbors.filter((n) => state.seaZones![n]).map((n) => [n, seaDistanceKm(state, z, state.seaZones![n]!)] as [ProvinceId, number]),
    );
  }
  edgeCache = { zones: state.seaZones, edges };
  return edges;
}

// Kustprovinser med havszoner (fast under ett parti).
let coastCache: { provinces: unknown; list: GameState["provinces"][string][] } | null = null;
function coastalProvinces(state: GameState) {
  if (coastCache && coastCache.provinces === state.provinces) return coastCache.list;
  const list = Object.keys(state.provinces)
    .sort()
    .map((id) => state.provinces[id]!)
    .filter((p) => p.seaZones?.length);
  coastCache = { provinces: state.provinces, list };
  return list;
}

/** Havszonerna vid nationens kust (kontrollerade kustprovinser). */
export function coastZones(state: GameState, tag: NationTag): Set<ProvinceId> {
  const c = cached(state).coast;
  const hit = c.get(tag);
  if (hit) return hit;
  const out = new Set<ProvinceId>();
  c.set(tag, out);
  for (const p of coastalProvinces(state)) {
    if (p.controller !== tag) continue;
    for (const zid of p.seaZones!) out.add(zid);
  }
  return out;
}

/** Kan nationen nå havet alls (finns en kustzon som inte är stängd)? */
export function blockaded(state: GameState, tag: NationTag): boolean {
  const zones = coastZones(state, tag);
  if (zones.size === 0) return false;
  const closed = closedZones(state, tag);
  for (const zid of zones) if (!closed.has(zid)) return false;
  return true;
}

/**
 * Sjöväg mellan två nationers kuster: kortaste väg genom havszoner som inte är stängda för
 * någon av dem. Returnerar zonerna längs vägen, eller null om ingen finns. Med `contraband`
 * (standard) stoppas lasten också där fienden visiterar handeln (contrabandClosed).
 */
export function seaRoute(state: GameState, a: NationTag, b: NationTag, contraband = true): ProvinceId[] | null {
  if (!state.seaZones) return null;
  const routes = cached(state).routes;
  const key = `${a}>${b}${contraband ? "" : "*"}`;
  if (routes.has(key)) return routes.get(key)!;
  const r = findSeaRoute(state, a, b, contraband);
  routes.set(key, r);
  return r;
}

function findSeaRoute(state: GameState, a: NationTag, b: NationTag, contraband: boolean): ProvinceId[] | null {
  if (!state.seaZones) return null;
  const from = coastZones(state, a), to = coastZones(state, b);
  if (from.size === 0 || to.size === 0) return null;
  const ca = closedZones(state, a), cb = closedZones(state, b);
  const none = new Set<ProvinceId>();
  const xa = contraband ? contrabandClosed(state, a) : none, xb = contraband ? contrabandClosed(state, b) : none;
  // I en neutral motparts egna kustvatten får krigsfartygen inte visitera.
  const neutral = (t: NationTag) => !state.wars.some(([x, y]) => x === t || y === t);
  const na = neutral(a), nb = neutral(b);
  const open = (z: ProvinceId) => !ca.has(z) && !cb.has(z) && (!xa.has(z) || (nb && to.has(z))) && (!xb.has(z) || (na && from.has(z)));
  const edges = zoneEdges(state);
  const dist = new Map<ProvinceId, number>();
  const prev = new Map<ProvinceId, ProvinceId>();
  // Dijkstra med binär hög (avstånd, zon).
  const heap: [number, ProvinceId][] = [];
  const push = (d: number, id: ProvinceId) => {
    heap.push([d, id]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] < d || (heap[p]![0] === d && heap[p]![1] <= id)) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const less = (x: number, y: number) => heap[x]![0] < heap[y]![0] || (heap[x]![0] === heap[y]![0] && heap[x]![1] < heap[y]![1]);
  const pop = (): [number, ProvinceId] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(l, m)) m = l;
        if (r < heap.length && less(r, m)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  for (const zid of [...from].sort()) {
    if (!open(zid)) continue;
    dist.set(zid, 0);
    push(0, zid);
  }
  const done = new Set<ProvinceId>();
  while (heap.length) {
    const [d, cur] = pop();
    if (done.has(cur)) continue;
    done.add(cur);
    if (to.has(cur)) {
      const path = [cur];
      for (let p = prev.get(cur); p !== undefined; p = prev.get(p)) path.unshift(p);
      return path;
    }
    // Kanalerna är öppna för lasten när båda parter får gå igenom.
    const canals = canalNeighbors(state, cur, a, "merchant").filter((n) => canalNeighbors(state, cur, b, "merchant").includes(n)).map((n) => [n, seaDistanceKm(state, state.seaZones![cur]!, state.seaZones![n]!)] as [ProvinceId, number]);
    for (const [n, km] of [...(edges.get(cur) ?? []), ...canals]) {
      if (done.has(n) || !open(n) || straitClosed(state, cur, n, a, "merchant") || straitClosed(state, cur, n, b, "merchant")) continue;
      const nd = d + km;
      if (nd < (dist.get(n) ?? Infinity)) {
        dist.set(n, nd);
        prev.set(n, cur);
        push(nd, n);
      }
    }
  }
  return null;
}

/** Andel av lasten som går förlorad längs vägen till `receiver` (fientliga rädare minus egen eskort). */
export function routeLoss(state: GameState, route: ProvinceId[], receiver: NationTag): number {
  let kept = 1;
  for (const zid of route) {
    const c = state.seaControl?.[zid];
    if (!c?.raid) continue;
    let raid = 0, escort = 0;
    for (const [t, r] of Object.entries(c.raid)) if (atWar(state, receiver, t)) raid += r;
    if (raid <= 0) continue;
    for (const [t, e] of Object.entries(c.escort ?? {})) if (friendly(state, receiver, t)) escort += e;
    // Konvojskydd (convoy_defense: konvojsystem, HF/DF, kodknäckning) minskar förlusterna.
    const defence = Math.min(0.9, (techFactor(state, receiver, "convoyDefense") - 1));
    kept *= 1 - Math.min(RAID_LOSS_MAX, Math.max(0, raid - escort) * RAID_LOSS * (1 - defence));
  }
  return 1 - kept;
}

/** Zonerna där `tag` har fiender som ensamma skulle stänga vägen (för försörjningens signatur). */
export function closedZonesSig(state: GameState, tag: NationTag): string {
  const sigs = cached(state).sigs;
  const hit = sigs.get(tag);
  if (hit !== undefined) return hit;
  const sig = `${[...closedZones(state, tag)].sort().join(",")}/${canalSig(state, tag)}`;
  sigs.set(tag, sig);
  return sig;
}

/** Havszoner som nationen når från hemlandets kust utan att passera stängda zoner. */
export function reachableSea(state: GameState, tag: NationTag, homeCoast: ProvinceId[]): Set<ProvinceId> {
  const closed = closedZones(state, tag);
  const seen = new Set<ProvinceId>();
  const queue: ProvinceId[] = [];
  for (const pid of homeCoast) {
    for (const zid of state.provinces[pid]?.seaZones ?? []) {
      if (seen.has(zid) || closed.has(zid)) continue;
      seen.add(zid);
      queue.push(zid);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    for (const n of [...(state.seaZones?.[queue[i]!]?.neighbors ?? []).filter((n) => !straitClosed(state, queue[i]!, n, tag, "merchant")), ...canalNeighbors(state, queue[i]!, tag, "merchant")]) {
      if (seen.has(n) || closed.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}
