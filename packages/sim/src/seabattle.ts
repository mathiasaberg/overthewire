/**
 * Flottan, steg 2: sjöslag.
 *
 * - **Upptäckt:** varje timme kan en flotta upptäcka en fientlig flotta i samma havszon, med
 *   chansen bästa upptäckt × fiendens snittsynlighet / 400 (högst 75 %). Ubåtar (synlighet 3)
 *   är svåra att hitta, slagskepp (30) lätta. Upptäcker en flotta som vill slåss börjar ett slag.
 * - **Vem vill slåss:** patrull och eskort alltid; räd bara mot svagare fiender (under halva
 *   den egna sjöanfallskraften); flottor med uppdraget "i hamn" och flottor på reträtt aldrig.
 * - **Strid timvis:** varje flottilj skjuter på en fiende vald efter synlighet (stora fartyg
 *   träffas oftare). Eld = sjöanfall (ubåtsanfall mot ubåtar) × styrka × beredskap × erfarenhet
 *   × slump 0,5–1,5. Skadan delas med målets sjöförsvar. Styrka 0 sänker flottiljen.
 * - **Reträtt:** en flotta vars organisation är under 15 % drar sig tillbaka mot sin bas och
 *   deltar inte i nya slag förrän den nått hamn. Slaget slutar när en sida saknar flottor kvar.
 * - **Utfall från hamn:** en flotta i vänlig hamn med uppdraget patrull (och minst halv
 *   organisation) som upptäcker en fientlig flotta i en havszon intill hamnen går ut och anfaller.
 *   Upptäckten räknas som till sjöss (kustbevakningen hjälper inte mer än fartygen själva).
 * - **Återhämtning:** organisation +2/h i vänlig hamn, +0,5/h till sjöss utanför strid.
 *   Reparation i vänlig marinbas: styrka +2 % + 0,3 % per basnivå och dag.
 */
import { NAVAL_STACK_DECAY, NAVAL_STACK_LIMIT, stackWeight } from "./combat.js";
import { admiralDetection, admiralFire, admiralNightAction, admiralOrgRecovery, admiralProtection } from "./admirals.js";
import { daylight, NIGHT_GUNS, NIGHT_SEA_DETECT, NIGHT_TORPEDO } from "./daylight.js";
import { surpriseFactor } from "./intel.js";
import { stormAt } from "./weather.js";
import { atWar } from "./diplomacy.js";
import { allied } from "./factions.js";
import { canDock, findSeaPath, isSeaZone, nearestBase, shipTypeOf } from "./naval.js";
import { nextRandom } from "./rng.js";
import { loseExcessCargo } from "./landing.js";
import type { Fleet, GameState, NationTag, ProvinceId, SeaBattle, Ship } from "./state.js";

/** Nämnaren i upptäcktschansen (upptäckt × synlighet / DETECT_DIVISOR). */
export const DETECT_DIVISOR = 400;
export const DETECT_MAX = 0.75;
/** Skada på styrka (procentenheter) och organisation per eldpoäng och försvarspoäng. */
export const SEA_STRENGTH_DAMAGE = 4;
export const SEA_ORG_DAMAGE = 2.5;
/** Under denna andel organisation drar sig flottan tillbaka. */
export const SEA_RETREAT_ORG = 0.15;
export const SHIP_ORG_PORT = 2;
export const SHIP_ORG_SEA = 0.5;
export const REPAIR_BASE = 2;
export const REPAIR_PER_LEVEL = 0.3;
/** Erfarenhet per timme i strid, och dess effekt (+50 % vid 100). */
const EXP_PER_HOUR = 0.5;
/**
 * Hangarfartygens flyg (inbyggt i fartyget): extra sjöanfall under sjöslagets första timmar,
 * innan kanonerna når fram. Används också som luftvärnstillskott och stöd vid landstigning.
 */
export const CARRIER_STRIKE = 10;
export const CARRIER_STRIKE_HOURS = 6;

export type SeaSide = "attackers" | "defenders";

export interface SeaBattleEvent {
  type: "seaBattleStarted" | "seaBattleEnded";
  zone: ProvinceId;
  attacker: NationTag;
  defender: NationTag;
  winner?: SeaSide | "none";
  sunk?: { attackers: number; defenders: number };
}

export type SeaEvent =
  | SeaBattleEvent
  | { type: "shipSunk"; owner: NationTag; name: string; shipType: string; zone: ProvinceId }
  | { type: "fleetRetreated"; fleetId: string; owner: NationTag; name: string; zone: ProvinceId };

const live = (f: Fleet) => f.ships.filter((s) => s.strength > 0);

function maxOrgOf(state: GameState, s: Ship): number {
  return shipTypeOf(state, s)?.maxOrg ?? 30;
}

/** Flottans organisation som andel av max. */
export function fleetOrg(state: GameState, f: Fleet): number {
  let o = 0, m = 0;
  for (const s of f.ships) {
    o += s.org;
    m += maxOrgOf(state, s);
  }
  return m > 0 ? o / m : 0;
}

/** Sjöanfallskraft (vid nuvarande styrka). */
export function fleetSeaAttack(state: GameState, f: Fleet): number {
  return f.ships.reduce((n, s) => n + (shipTypeOf(state, s)?.seaAttack ?? 0) * (s.strength / 100), 0);
}

/** Chansen per timme att flottan `a` upptäcker flottan `b`. */
export function detectChance(state: GameState, a: Fleet, b: Fleet): number {
  const ships = live(b);
  if (ships.length === 0) return 0;
  let det = 0;
  for (const s of live(a)) det = Math.max(det, shipTypeOf(state, s)?.detection ?? 0);
  const vis = ships.reduce((n, s) => n + (shipTypeOf(state, s)?.visibility ?? 10), 0) / ships.length;
  // Storm i zonen halverar upptäckten (weather.ts).
  // Mörker halverar också upptäckten (daylight.ts).
  const light = daylight(state, a.location);
  return Math.min(DETECT_MAX, ((det * vis) / DETECT_DIVISOR) * admiralDetection(state, a)) * (stormAt(state, a.location) ? 0.5 : 1) * (1 - (1 - NIGHT_SEA_DETECT) * (1 - light));
}

/** Vill flottan `a` ta strid med `b` när den upptäcker den? */
export function wantsBattle(state: GameState, a: Fleet, b: Fleet): boolean {
  if (a.retreating || a.mission === "port") return false;
  if (a.mission === "raid") return fleetSeaAttack(state, b) < fleetSeaAttack(state, a) * 0.5;
  return fleetSeaAttack(state, a) > 0;
}

/** Hör nationen till sidan som `lead` leder i ett slag mot `foe`? */
function onSide(state: GameState, tag: NationTag, lead: NationTag, foe: NationTag): boolean {
  return (tag === lead || allied(state, tag, lead)) && atWar(state, tag, foe);
}

/** Flottorna på varje sida i slaget just nu (i zonen, med fartyg kvar, inte på reträtt). */
export function seaBattleSides(state: GameState, b: SeaBattle): Record<SeaSide, Fleet[]> {
  const sides: Record<SeaSide, Fleet[]> = { attackers: [], defenders: [] };
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    if (f.location !== b.zone || f.retreating || live(f).length === 0) continue;
    if (onSide(state, f.owner, b.attacker, b.defender)) sides.attackers.push(f);
    else if (onSide(state, f.owner, b.defender, b.attacker)) sides.defenders.push(f);
  }
  return sides;
}

/** Är flottan med i ett pågående sjöslag? (Då står den still.) */
export function inSeaBattle(state: GameState, f: Fleet): boolean {
  const b = state.seaBattles?.[f.location];
  if (!b || f.retreating) return false;
  return onSide(state, f.owner, b.attacker, b.defender) || onSide(state, f.owner, b.defender, b.attacker);
}

/** Pick ett mål viktat efter synlighet. */
function pickTarget(state: GameState, targets: Ship[], weights: number[], total: number): Ship {
  let r = nextRandom(state) * total;
  for (let i = 0; i < targets.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return targets[i]!;
  }
  return targets[targets.length - 1]!;
}

/** En timmes eld från `shooters` mot `targets`; skadan samlas i `dmg` och läggs på efteråt. */
function fire(state: GameState, shooters: Fleet[], targets: Fleet[], dmg: Map<Ship, { str: number; org: number }>, carrierAir = false): number {
  const ships = targets.flatMap(live);
  if (ships.length === 0) return 0;
  const fleetOf = new Map<Ship, Fleet>();
  for (const t of targets) for (const s of live(t)) fleetOf.set(s, t);
  const weights = ships.map((s) => Math.max(1, shipTypeOf(state, s)?.visibility ?? 10));
  const total = weights.reduce((a, b) => a + b, 0);
  let sum = 0;
  // Kryptoövertag ger överraskning (intel.ts).
  const surprise = surpriseFactor(state, shooters[0]?.owner, targets[0]?.owner);
  // Natt: torpeder (jagare, ubåtar) bättre, kanoner sämre.
  const dark = 1 - (shooters[0] ? daylight(state, shooters[0].location) : 1);
  // Stapling: de första NAVAL_STACK_LIMIT fartygen på sidan skjuter fullt, resten allt mindre.
  let k = 0;
  for (const f of shooters) {
    const nightAction = dark > 0 && admiralNightAction(state, f);
    for (const s of live(f)) {
      const t = shipTypeOf(state, s);
      if (!t) continue;
      const target = pickTarget(state, ships, weights, total);
      const tt = shipTypeOf(state, target);
      if (!tt) continue;
      const base = (tt.role === "submarine" ? t.subAttack : t.seaAttack) + (carrierAir && t.role === "carrier" && tt.role !== "submarine" ? CARRIER_STRIKE : 0);
      if (base <= 0) continue;
      const ready = 0.4 + (0.6 * s.org) / t.maxOrg;
      const exp = 1 + (s.experience ?? 0) / 200;
      // Amiral med nattstrid: inga sämre kanoner, och kryssarna får torpedbonusen.
      const torpedo = t.role === "screen" || t.role === "submarine" || (nightAction && t.role === "cruiser");
      const nightMod = torpedo ? NIGHT_TORPEDO : nightAction ? 1 : NIGHT_GUNS;
      const night = dark > 0 ? 1 + (nightMod - 1) * dark : 1;
      const admiral = admiralFire(state, f, t.role, carrierAir);
      const shot = base * (s.strength / 100) * ready * exp * surprise * night * admiral * (0.5 + nextRandom(state)) * stackWeight(k++, NAVAL_STACK_LIMIT, NAVAL_STACK_DECAY);
      sum += shot;
      const tf = fleetOf.get(target);
      const def = Math.max(1, tt.seaDefense) * (tf ? admiralProtection(state, tf) : 1);
      const d = dmg.get(target) ?? { str: 0, org: 0 };
      d.str += (shot * SEA_STRENGTH_DAMAGE) / def;
      d.org += (shot * SEA_ORG_DAMAGE) / def;
      dmg.set(target, d);
    }
  }
  return sum;
}

/** Skickar flottan hem mot basen (eller närmaste vänliga bas). */
function retreat(state: GameState, f: Fleet) {
  f.retreating = true;
  f.progress = 0;
  let path = findSeaPath(state, f, f.base);
  if (!path) {
    const base = nearestBase(state, f.owner, f.location);
    if (base) {
      f.base = base;
      path = findSeaPath(state, f, base);
    }
  }
  f.path = path ?? [];
}

/** Startar slag där en flotta upptäcker en fiende den vill slåss med. */
function detect(state: GameState, events: { push(e: SeaEvent): unknown }) {
  const byZone = new Map<ProvinceId, Fleet[]>();
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    if (!isSeaZone(state, f.location) || f.retreating || live(f).length === 0) continue;
    if (state.seaBattles?.[f.location]) continue;
    const list = byZone.get(f.location);
    if (list) list.push(f);
    else byZone.set(f.location, [f]);
  }
  for (const [zone, fleets] of [...byZone].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (fleets.length < 2) continue;
    search: for (const a of fleets) {
      for (const b of fleets) {
        if (a === b || !atWar(state, a.owner, b.owner) || !wantsBattle(state, a, b)) continue;
        if (nextRandom(state) >= detectChance(state, a, b)) continue;
        state.seaBattles ??= {};
        state.seaBattles[zone] = {
          zone,
          attacker: a.owner,
          defender: b.owner,
          startedTick: state.tick,
          sunk: { attackers: [], defenders: [] },
          fire: { attackers: 0, defenders: 0 },
        };
        events.push({ type: "seaBattleStarted", zone, attacker: a.owner, defender: b.owner });
        break search;
      }
    }
  }
}

/** Lägsta organisation (andel) för att gå ut från hamn mot en upptäckt fiende. */
export const PORT_SORTIE_ORG = 0.5;

/**
 * Patrullerande flottor i hamn går ut mot fiender de upptäcker i havszonerna intill hamnen.
 * Flottan får en väg till zonen; slaget börjar när den är där och upptäcker fienden igen.
 */
const coastZones = new WeakMap<object, Map<ProvinceId, ProvinceId[]>>();
/** Havszonerna intill varje kustprovins (cachat per uppsättning havszoner). */
function zonesByCoast(state: GameState): Map<ProvinceId, ProvinceId[]> {
  const zones = state.seaZones ?? {};
  let m = coastZones.get(zones);
  if (!m) {
    m = new Map();
    for (const z of Object.keys(zones).sort()) for (const c of zones[z]!.coasts) (m.get(c) ?? m.set(c, []).get(c)!).push(z);
    coastZones.set(zones, m);
  }
  return m;
}

function sortie(state: GameState) {
  const ids = Object.keys(state.fleets ?? {}).sort();
  const docked = ids.map((id) => state.fleets![id]!).filter((f) => f.mission === "patrol" && !f.retreating && f.path.length === 0 && !isSeaZone(state, f.location));
  if (docked.length === 0) return;
  const atSea = new Map<ProvinceId, Fleet[]>();
  for (const id of ids) {
    const e = state.fleets![id]!;
    if (e.retreating || !isSeaZone(state, e.location) || live(e).length === 0) continue;
    (atSea.get(e.location) ?? atSea.set(e.location, []).get(e.location)!).push(e);
  }
  if (atSea.size === 0) return;
  const byCoast = zonesByCoast(state);
  for (const f of docked) {
    const zones = byCoast.get(f.location);
    if (!zones || live(f).length === 0) continue;
    if (fleetSeaAttack(state, f) <= 0 || fleetOrg(state, f) < PORT_SORTIE_ORG) continue;
    for (const z of zones) {
      const foe = (atSea.get(z) ?? []).find((e) => atWar(state, f.owner, e.owner) && wantsBattle(state, f, e) && nextRandom(state) < detectChance(state, f, e));
      if (!foe) continue;
      const path = findSeaPath(state, f, z);
      if (!path) continue;
      f.path = path;
      f.progress = 0;
      break;
    }
  }
}

/** Varje timme: upptäckt, strid, sänkningar, reträtter och slagens slut. */
export function resolveSeaBattles(state: GameState, events: { push(e: SeaEvent): unknown }) {
  if (!state.fleets) return;
  sortie(state);
  detect(state, events);
  for (const zone of Object.keys(state.seaBattles ?? {}).sort()) {
    const b = state.seaBattles![zone]!;
    const sides = seaBattleSides(state, b);
    if (sides.attackers.length > 0 && sides.defenders.length > 0) {
      const dmg = new Map<Ship, { str: number; org: number }>();
      // Hangarfartygens plan står på däck i storm (weather.ts).
      const carrierAir = state.tick - b.startedTick < CARRIER_STRIKE_HOURS && !stormAt(state, zone) && daylight(state, zone) > 0.5;
      b.fire.attackers = fire(state, sides.attackers, sides.defenders, dmg, carrierAir);
      b.fire.defenders = fire(state, sides.defenders, sides.attackers, dmg, carrierAir);
      for (const side of ["attackers", "defenders"] as const) {
        for (const f of sides[side]) {
          for (const s of f.ships) {
            const d = dmg.get(s);
            s.experience = Math.min(100, (s.experience ?? 0) + EXP_PER_HOUR);
            if (!d) continue;
            s.strength = Math.max(0, s.strength - d.str);
            s.org = Math.max(0, s.org - d.org);
            if (s.strength <= 0.5) {
              s.strength = 0;
              b.sunk[side].push(s.name);
              events.push({ type: "shipSunk", owner: f.owner, name: s.name, shipType: s.type, zone });
            }
          }
          f.ships = f.ships.filter((s) => s.strength > 0);
          // Sänkta transporter tar med sig lasten som inte längre får plats.
          loseExcessCargo(state, f, events as { push(e: never): unknown }, f.ships.length === 0);
          if (f.ships.length === 0) delete state.fleets![f.id];
          else if (fleetOrg(state, f) < SEA_RETREAT_ORG) {
            retreat(state, f);
            events.push({ type: "fleetRetreated", fleetId: f.id, owner: f.owner, name: f.name, zone });
          }
        }
      }
    }
    const after = seaBattleSides(state, b);
    if (after.attackers.length > 0 && after.defenders.length > 0) continue;
    const winner: SeaSide | "none" = after.attackers.length > 0 ? "attackers" : after.defenders.length > 0 ? "defenders" : "none";
    events.push({
      type: "seaBattleEnded",
      zone,
      attacker: b.attacker,
      defender: b.defender,
      winner,
      sunk: { attackers: b.sunk.attackers.length, defenders: b.sunk.defenders.length },
    });
    delete state.seaBattles![zone];
  }
}

/** Är flottan i en vänlig hamn? */
function inFriendlyPort(state: GameState, f: Fleet): boolean {
  return !isSeaZone(state, f.location) && canDock(state, f.owner, f.location);
}

/** Varje timme: organisationen återhämtar sig utanför strid. Reträtten upphör i hamn. */
export function recoverShips(state: GameState) {
  for (const f of Object.values(state.fleets ?? {})) {
    const port = inFriendlyPort(state, f);
    if (port || f.path.length === 0) f.retreating = undefined;
    if (inSeaBattle(state, f)) continue;
    const rate = (port ? SHIP_ORG_PORT : SHIP_ORG_SEA) * admiralOrgRecovery(state, f);
    for (const s of f.ships) s.org = Math.min(maxOrgOf(state, s), s.org + rate);
  }
}

/** Varje dag: reparation i vänlig marinbas. */
export function repairShips(state: GameState) {
  for (const f of Object.values(state.fleets ?? {})) {
    if (!inFriendlyPort(state, f)) continue;
    const level = state.provinces[f.location]?.navalBase ?? 0;
    const rate = REPAIR_BASE + REPAIR_PER_LEVEL * level;
    for (const s of f.ships) s.strength = Math.min(100, s.strength + rate);
  }
}
