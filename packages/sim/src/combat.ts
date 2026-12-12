/**
 * Strid. Avgörs timvis per provins.
 *
 * - Anfallare: enheter vars nästa steg är provinsen och som är i krig med någon som står där.
 * - Försvarare: enheter i provinsen som är i krig med någon av anfallarna.
 * - Skada beror på anfall/försvar × styrka × organisation, terräng och lite slump.
 *   Skadan tas mest på organisationen och lite på styrkan.
 * - Försvarare med slut på organisation retirerar till en egen grannprovins. Finns ingen
 *   sådan är de inringade och förintas. Anfallare med slut på organisation avbryter anfallet.
 */
import { atWar, hasAccess } from "./diplomacy.js";
import { nextRandom } from "./rng.js";
import { supplyCombatFactor } from "./supply.js";
import { unitTypeOf } from "./research.js";
import type { Battle, GameState, ProvinceId, Terrain, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Försvarsbonus i terrängen. */
export const TERRAIN_DEFENSE: Record<Terrain, number> = {
  plains: 1,
  forest: 1.25,
  hills: 1.3,
  marsh: 1.3,
  urban: 1.35,
  mountain: 1.6,
  desert: 1.0,
  jungle: 1.4,
};

// Kalibrerat så att 1 mot 1 tar ett par dygn och en kraftig övermakt vinner på ungefär ett halvt dygn.
/** Anfall över en stor flod: anfallskraften multipliceras med detta. */
export const RIVER_ATTACK_FACTOR = 0.6;

const ATTACK_K = 0.18; // skada per anfallspoäng och timme
const DEFENSE_K = 0.13; // skada per försvarspoäng och timme
const ORG_LOSS = 1.0; // organisationsförlust per skadepoäng
const STR_LOSS = 0.2; // styrkeförlust per skadepoäng

function sortedIds(record: Record<string, unknown>) {
  return Object.keys(record).sort();
}

export function power(state: GameState, u: Unit, stat: "attack" | "defense") {
  const t = unitTypeOf(state, u.owner, u.type);
  const quality = state.nations[u.owner]?.quality ?? 1;
  return t[stat] * (u.strength / 100) * (0.4 + 0.6 * (u.org / t.maxOrg)) * supplyCombatFactor(state, u) * quality;
}

/** Hittar alla pågående strider utifrån enheternas lägen och vägar. */
export function findBattles(state: GameState): Record<ProvinceId, Battle> {
  const byLocation = new Map<ProvinceId, Unit[]>();
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const list = byLocation.get(u.location) ?? [];
    list.push(u);
    byLocation.set(u.location, list);
  }
  const battles: Record<ProvinceId, Battle> = {};
  for (const id of sortedIds(state.units)) {
    const a = state.units[id]!;
    const target = a.path[0];
    if (target === undefined || a.org <= 0) continue;
    const present = byLocation.get(target) ?? [];
    const enemies = present.filter((d) => atWar(state, a.owner, d.owner));
    if (enemies.length === 0) continue;
    const b = (battles[target] ??= {
      province: target,
      attackers: [],
      defenders: [],
      startedTick: state.battles[target]?.startedTick ?? state.tick,
    });
    b.attackers.push(a.id);
    for (const d of enemies) if (!b.defenders.includes(d.id)) b.defenders.push(d.id);
  }
  for (const b of Object.values(battles)) {
    b.attackers.sort();
    b.defenders.sort();
  }
  return battles;
}

function distribute(state: GameState, ids: UnitId[], damage: number) {
  const units = ids.map((id) => state.units[id]!).filter(Boolean);
  const total = units.reduce((s, u) => s + u.strength, 0);
  if (total <= 0) return;
  for (const u of units) {
    const share = damage * (u.strength / total);
    u.org = Math.max(0, u.org - share * ORG_LOSS);
    u.strength = Math.max(0, u.strength - share * STR_LOSS);
  }
}

/** Väljer reträttprovins: egen, utan fiender, helst utan pågående strid. */
function retreatTarget(state: GameState, unit: Unit, battles: Record<ProvinceId, Battle>): ProvinceId | null {
  const here = state.provinces[unit.location]!;
  const hostileAt = (pid: ProvinceId) =>
    Object.values(state.units).some((o) => o.location === pid && atWar(state, unit.owner, o.owner));
  const candidates = [...here.neighbors]
    .sort()
    .filter((pid) => {
      const p = state.provinces[pid];
      return p && (p.controller === unit.owner || hasAccess(state, unit.owner, p.controller)) && !hostileAt(pid);
    });
  if (candidates.length === 0) return null;
  const calm = candidates.filter((pid) => !battles[pid]);
  const pool = calm.length > 0 ? calm : candidates;
  return pool[Math.floor(nextRandom(state) * pool.length)]!;
}

/** Avgör en timme av alla strider. Muterar state och lägger till händelser. */
export function resolveBattles(state: GameState, events: SimEvent[]) {
  const battles = findBattles(state);

  for (const pid of sortedIds(state.battles)) {
    if (!battles[pid]) {
      // Striden tog slut mellan förra timmen och nu (t.ex. alla anfallare avbröt).
      events.push({ type: "battleEnded", province: pid, winner: "defenders" });
    }
  }
  for (const pid of sortedIds(battles)) {
    if (!state.battles[pid]) events.push({ type: "battleStarted", province: pid });
  }

  for (const pid of sortedIds(battles)) {
    const b = battles[pid]!;
    const province = state.provinces[pid]!;
    // En enhet kan vara med i två strider (försvarar sin provins och anfaller en annan);
    // har den förintats tidigare samma timme ska den inte räknas här.
    b.attackers = b.attackers.filter((id) => state.units[id]);
    b.defenders = b.defenders.filter((id) => state.units[id]);
    if (b.attackers.length === 0 || b.defenders.length === 0) {
      events.push({ type: "battleEnded", province: pid, winner: b.defenders.length ? "defenders" : "attackers" });
      delete battles[pid];
      continue;
    }
    const ap = b.attackers.reduce((s, id) => {
      const u = state.units[id]!;
      return s + power(state, u, "attack") * (crossesRiver(state, u.location, pid) ? RIVER_ATTACK_FACTOR : 1);
    }, 0);
    const dp =
      b.defenders.reduce((s, id) => s + power(state, state.units[id]!, "defense"), 0) *
      TERRAIN_DEFENSE[province.terrain];
    const r1 = 0.8 + 0.4 * nextRandom(state);
    const r2 = 0.8 + 0.4 * nextRandom(state);
    distribute(state, b.defenders, ap * ATTACK_K * r1);
    distribute(state, b.attackers, dp * DEFENSE_K * r2);

    // Förintade enheter.
    for (const id of [...b.attackers, ...b.defenders]) {
      const u = state.units[id];
      if (u && u.strength <= 0.5) {
        events.push({ type: "unitDestroyed", unitId: id, owner: u.owner, name: u.name, province: u.location });
        delete state.units[id];
      }
    }
    // Försvarare utan organisation retirerar (eller förintas om de är inringade).
    for (const id of b.defenders) {
      const u = state.units[id];
      if (!u || u.org > 0) continue;
      const to = retreatTarget(state, u, battles);
      if (to) {
        events.push({ type: "unitRetreated", unitId: id, from: u.location, to });
        u.location = to;
        u.path = [];
        u.progress = 0;
        u.retreatedAt = state.tick;
      } else {
        events.push({ type: "unitDestroyed", unitId: id, owner: u.owner, name: u.name, province: u.location, encircled: true });
        delete state.units[id];
      }
    }
    // Anfallare utan organisation avbryter anfallet.
    for (const id of b.attackers) {
      const u = state.units[id];
      if (!u || u.org > 0) continue;
      u.path = [];
      u.progress = 0;
      events.push({ type: "attackStalled", unitId: id, province: pid });
    }

    const defendersLeft = b.defenders.some((id) => state.units[id]?.location === pid);
    const attackersLeft = b.attackers.some((id) => state.units[id]?.path[0] === pid);
    if (!defendersLeft || !attackersLeft) {
      events.push({ type: "battleEnded", province: pid, winner: defendersLeft ? "defenders" : "attackers" });
      delete battles[pid];
    }
  }

  state.battles = battles;
}

/** Går gränsen mellan två grannprovinser över en stor flod? */
export function crossesRiver(state: GameState, from: ProvinceId, to: ProvinceId): boolean {
  return state.provinces[from]?.rivers?.includes(to) ?? false;
}

/** Är enheten inblandad i någon strid just nu? */
export function inBattle(state: GameState, id: UnitId): boolean {
  for (const b of Object.values(state.battles)) {
    if (b.attackers.includes(id) || b.defenders.includes(id)) return true;
  }
  return false;
}
