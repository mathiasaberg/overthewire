/**
 * Järnvägen: strategisk omgruppering och spårvidd (design i plan/design-logistik.md).
 *
 * Strategisk omgruppering
 * - En division lastas på tåg (LOAD_HOURS), lämnar kartan och kommer fram till en provins som
 *   ägaren kontrollerar efter restiden plus avlastning (UNLOAD_HOURS). Under resan kan den inte
 *   anfallas och syns inte för andra; den kommer fram med lägre organisation och utan nedgrävning.
 * - Vägen går genom land som ägaren eller dess allierade kontrollerar. Farten är RAIL_KMH gånger
 *   infrastrukturen; fel spårvidd, bombskador och fiendens förbindelseanfall bromsar.
 * - Järnvägskapacitet: högst 2 + IC/20 divisioner lastar eller rullar samtidigt (en pågående
 *   evakuering av industri tar en plats). Övriga väntar i tur och ordning.
 *
 * Spårvidd
 * - Sovjet, Finland, Baltikum, Mongoliet och Tannu Tuva har bred spårvidd; Spanien och Portugal
 *   iberisk. I en provins med fel spårvidd för den som håller den går tågen med en femtedel av
 *   farten (erövrade lok och vagnar) och försörjningen blir sämre.
 * - Den som håller provinsen bygger om spåren på REGAUGE_DAYS dagar, men bara utifrån: provinsen
 *   måste gränsa till en provins med rätt spårvidd som samma nation (eller en allierad) håller.
 */
import { allied } from "./factions.js";
import { atWar } from "./diplomacy.js";
import { detach } from "./leaders.js";
import { distanceKm } from "./pathfinding.js";
import type { Gauge, GameState, NationTag, Province, ProvinceId, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Tågens marschfart i km/h vid full infrastruktur (uppehåll inräknade). */
export const RAIL_KMH = 20;
/** Lastning och avlastning av en division. */
export const LOAD_HOURS = 24;
export const UNLOAD_HOURS = 24;
/** Fartfaktor i provinser med fel spårvidd. */
export const GAUGE_MISMATCH_SPEED = 0.2;
/** Försörjningsfaktor i ockuperade provinser med fel spårvidd. */
export const GAUGE_SUPPLY = 0.8;
/** Dagar att bygga om spåren i en provins. */
export const REGAUGE_DAYS = 20;
/** Organisationen vid framkomst (andel av den vid avresan). */
export const RAIL_ORG_KEEP = 0.6;

// --- Spårvidd -------------------------------------------------------------------------------------

export function gaugeOf(state: GameState, tag: NationTag): Gauge {
  return state.nations[tag]?.gauge ?? "standard";
}

export function provinceGauge(p: Province): Gauge {
  return p.gauge ?? "standard";
}

/** Har provinsen fel spårvidd för nationen? */
export function gaugeMismatch(state: GameState, p: Province, tag: NationTag): boolean {
  return provinceGauge(p) !== gaugeOf(state, tag);
}

/** Spårbyte en gång per dag (utifrån, från provinser med rätt spårvidd). */
export function runRegauging(state: GameState) {
  const ids = Object.keys(state.provinces).sort();
  const next: NonNullable<GameState["regauge"]> = {};
  const done: ProvinceId[] = [];
  for (const id of ids) {
    const p = state.provinces[id]!;
    if (state.capitulated.includes(p.controller) || !state.nations[p.controller]) continue;
    const c = p.controller;
    if (!gaugeMismatch(state, p, c)) continue;
    const want = gaugeOf(state, c);
    const linked = p.neighbors.some((n) => {
      const q = state.provinces[n];
      return !!q && provinceGauge(q) === want && (q.controller === c || allied(state, q.controller, c));
    });
    const prev = state.regauge?.[id];
    let progress = prev && prev.by === c ? prev.progress : 0;
    if (linked) progress += 1 / REGAUGE_DAYS;
    if (progress >= 1 - 1e-9) done.push(id);
    else if (progress > 0) next[id] = { by: c, progress: Math.round(progress * 1000) / 1000 };
  }
  for (const id of done) {
    const p = state.provinces[id]!;
    const g = gaugeOf(state, p.controller);
    if (g === "standard") delete p.gauge;
    else p.gauge = g;
  }
  state.regauge = next;
}

// --- Restid och kapacitet -------------------------------------------------------------------------

/** Timmar för ett tåg genom provinsen `to` (från `from`) för nationen. */
function railHours(state: GameState, tag: NationTag, from: Province, to: Province): number {
  let speed = RAIL_KMH * (0.3 + 0.7 * Math.min(1, to.infra));
  if (gaugeMismatch(state, to, tag)) speed *= GAUGE_MISMATCH_SPEED;
  speed *= 1 - Math.min(0.9, to.bombed ?? 0);
  const inter = state.interdiction?.[to.id];
  if (inter) {
    let cut = 0;
    for (const t in inter) if (atWar(state, t, tag)) cut += inter[t]!;
    speed *= 1 - Math.min(0.8, cut);
  }
  return distanceKm(state, from, to) / Math.max(0.5, speed);
}

/** Kan nationens tåg gå genom provinsen? Egen eller allierad kontroll. */
function railPassable(state: GameState, tag: NationTag, p: Province): boolean {
  return (p.controller === tag || allied(state, tag, p.controller) || state.puppets?.[p.controller] === tag || state.puppets?.[tag] === p.controller);
}

/**
 * Snabbaste järnvägsvägen (Dijkstra på timmar) från `from` till `to` för nationen, eller null.
 * Timmarna är bara resan (utan lastning).
 */
export function railRoute(state: GameState, tag: NationTag, from: ProvinceId, to: ProvinceId): { hours: number; path: ProvinceId[] } | null {
  const start = state.provinces[from], goal = state.provinces[to];
  if (!start || !goal || !railPassable(state, tag, goal)) return null;
  if (from === to) return { hours: 0, path: [from] };
  const dist = new Map<ProvinceId, number>([[from, 0]]);
  const prev = new Map<ProvinceId, ProvinceId>();
  // Enkel binär hög över [timmar, id].
  const heap: [number, ProvinceId][] = [[0, from]];
  const push = (x: [number, ProvinceId]) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (heap[j]![0] < x[0] || (heap[j]![0] === x[0] && heap[j]![1] <= x[1])) break;
      heap[i] = heap[j]!;
      i = j;
    }
    heap[i] = x;
  };
  const pop = (): [number, ProvinceId] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        const less = (a: number, b: [number, ProvinceId]) => heap[a]![0] < b[0] || (heap[a]![0] === b[0] && heap[a]![1] < b[1]);
        let best: [number, ProvinceId] = last;
        if (l < heap.length && less(l, best)) { m = l; best = heap[l]!; }
        if (r < heap.length && less(r, best)) { m = r; best = heap[r]!; }
        if (m === i) break;
        heap[i] = heap[m]!;
        i = m;
      }
      heap[i] = last;
    }
    return top;
  };
  while (heap.length > 0) {
    const [d, id] = pop();
    if (d > (dist.get(id) ?? Infinity)) continue;
    if (id === to) break;
    const p = state.provinces[id]!;
    for (const n of p.neighbors) {
      const q = state.provinces[n];
      if (!q || !railPassable(state, tag, q)) continue;
      const nd = d + railHours(state, tag, p, q);
      if (nd < (dist.get(n) ?? Infinity)) {
        dist.set(n, nd);
        prev.set(n, id);
        push([nd, n]);
      }
    }
  }
  const hours = dist.get(to);
  if (hours === undefined) return null;
  const path: ProvinceId[] = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]!)!);
  return { hours: Math.ceil(hours), path };
}

/** Divisioner (och evakueringar) nationens järnvägar klarar samtidigt. */
export function railCapacity(state: GameState, tag: NationTag): number {
  const ic = state.economy?.[tag]?.ic ?? 0;
  return Math.max(2, Math.round(2 + ic / 20));
}

/** Platser som används: divisioner som lastar eller rullar, och evakueringar som pågår. */
export function railUsed(state: GameState, tag: NationTag, own?: readonly Unit[]): number {
  let n = 0;
  for (const u of own ?? Object.values(state.units)) if (u.owner === tag && u.rail?.departTick !== undefined) n++;
  for (const t of Object.values(state.railTransit ?? {})) if (t.unit.owner === tag) n++;
  for (const e of state.evacuations ?? []) if (e.owner === tag && e.remaining > 0) n++;
  return n;
}

/** Divisioner som väntar på tåg. */
export function railWaiting(state: GameState, tag: NationTag, own?: readonly Unit[]): number {
  let n = 0;
  for (const u of own ?? Object.values(state.units)) if (u.owner === tag && u.rail && u.rail.departTick === undefined) n++;
  return n;
}

function inBattle(state: GameState, id: UnitId): boolean {
  return Object.values(state.battles).some((b) => b.attackers.includes(id) || b.defenders.includes(id));
}

/** Uppskattad framkomst (tick) om divisionen lastar nu. */
export function railEta(state: GameState, u: Unit, to: ProvinceId): number | null {
  const r = railRoute(state, u.owner, u.location, to);
  return r ? state.tick + LOAD_HOURS + r.hours + UNLOAD_HOURS : null;
}

// --- Ordrar ---------------------------------------------------------------------------------------

export function railBlocker(state: GameState, issuer: NationTag, unitId: UnitId, to: ProvinceId): string | null {
  const u = state.units[unitId];
  if (!u || u.owner !== issuer) return "That division is not yours";
  if (u.landing || u.airdrop) return `${u.name} is in transit`;
  if (inBattle(state, unitId)) return `${u.name} is in combat`;
  const dest = state.provinces[to];
  if (!dest) return "Unknown province";
  if (dest.controller !== issuer) return "Strategic redeployment must end in a province you control";
  if (to === u.location) return "Already there";
  const here = state.provinces[u.location];
  if (!here || !railPassable(state, issuer, here)) return "The division must start on friendly ground";
  if (!railRoute(state, issuer, u.location, to)) return "No rail link through friendly territory";
  return null;
}

/** Order: strategisk omgruppering. Divisionen väntar på tåg, lastar och rullar sedan iväg. */
export function orderRail(state: GameState, issuer: NationTag, unitId: UnitId, to: ProvinceId): string | null {
  const err = railBlocker(state, issuer, unitId, to);
  if (err) return err;
  const u = state.units[unitId]!;
  u.path = [];
  u.progress = 0;
  delete u.waitUntil;
  u.rail = { to, queued: state.tick };
  return null;
}

// --- Varje timme ----------------------------------------------------------------------------------

/** Avgångar, köer och framkomster. Anropas varje tick. */
export function runRailways(state: GameState, events: SimEvent[]) {
  const railing = Object.keys(state.units).filter((id) => state.units[id]!.rail).sort();
  const transit = state.railTransit;
  if (railing.length === 0 && (!transit || Object.keys(transit).length === 0)) return;

  // 1. Avgång för dem som lastat klart.
  for (const id of railing) {
    const u = state.units[id]!;
    const r = u.rail!;
    if (r.departTick === undefined || state.tick < r.departTick) continue;
    const route = inBattle(state, id) ? null : railRoute(state, u.owner, u.location, r.to);
    if (!route || state.provinces[r.to]?.controller !== u.owner) {
      delete u.rail;
      events.push({ type: "railCancelled", unitId: id, owner: u.owner, name: u.name, to: r.to });
      continue;
    }
    detach(state, [id]);
    delete u.rail;
    delete state.units[id];
    (state.railTransit ??= {})[id] = { unit: u, from: u.location, to: r.to, departTick: state.tick, arriveTick: state.tick + route.hours + UNLOAD_HOURS };
  }

  // 2. Framkomst (före kön, så att platserna blir lediga samma timme).
  if (state.railTransit) {
    for (const id of Object.keys(state.railTransit).sort()) {
      const t = state.railTransit[id]!;
      if (state.tick < t.arriveTick) continue;
      delete state.railTransit[id];
      const u = t.unit;
      if (state.capitulated.includes(u.owner)) continue;
      let dest = state.provinces[t.to]?.controller === u.owner ? t.to : null;
      if (!dest) {
        // Målet har fallit: närmaste egna provins.
        const goal = state.provinces[t.to]!;
        let best: ProvinceId | null = null, bd = Infinity;
        for (const pid of Object.keys(state.provinces).sort()) {
          const p = state.provinces[pid]!;
          if (p.controller !== u.owner) continue;
          const d = distanceKm(state, goal, p);
          if (d < bd) { bd = d; best = pid; }
        }
        dest = best;
      }
      if (!dest) continue;
      u.location = dest;
      u.path = [];
      u.progress = 0;
      u.org = Math.round(u.org * RAIL_ORG_KEEP * 10) / 10;
      u.entrench = 0;
      state.units[id] = u;
      events.push({ type: "railArrived", unitId: id, owner: u.owner, name: u.name, province: dest });
    }
  }

  // 3. Kön: väntande börjar lasta när det finns plats, i turordning.
  const waiting = railing
    .map((id) => state.units[id])
    .filter((u): u is Unit => !!u?.rail && u.rail.departTick === undefined)
    .sort((a, b) => a.rail!.queued - b.rail!.queued || a.id.localeCompare(b.id));
  const used = new Map<NationTag, number>();
  for (const u of waiting) {
    if (!used.has(u.owner)) used.set(u.owner, railUsed(state, u.owner));
    if (used.get(u.owner)! >= railCapacity(state, u.owner)) continue;
    u.rail!.departTick = state.tick + LOAD_HOURS;
    used.set(u.owner, used.get(u.owner)! + 1);
  }
}

/** En nation utplånas: dess divisioner på järnvägen försvinner. */
export function railOnEliminated(state: GameState, tag: NationTag) {
  if (!state.railTransit) return;
  for (const id of Object.keys(state.railTransit)) if (state.railTransit[id]!.unit.owner === tag) delete state.railTransit[id];
}
