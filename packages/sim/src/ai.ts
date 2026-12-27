/**
 * Enkel AI för nationer utan mänsklig spelare.
 *
 * Körs var 6:e speltimme och ger bara order till enheter som står still (inte i strid,
 * inte på väg). Tre steg, i prioritetsordning:
 *
 *  1. Avbryt hopplösa anfall (låg organisation).
 *  2. Anfall: för varje fientlig grannprovins – samla lediga enheter runt den och anfall
 *     om anfallskraften klart överstiger försvaret. Tomma provinser tas med en enhet.
 *  3. Försvar: flytta resterande enheter till den frontprovins som är mest hotad
 *     (fientlig anfallskraft intill minus eget försvar), med avdrag för avstånd.
 *
 * Fraktionskrig: allierades frontprovinser (mot gemensamma fiender) räknas också, med lägre vikt
 * än de egna, och enheter kan anfalla från allierat land. En nation utan egen front (t.ex. Italien
 * mot Sovjet) skickar då trupper till den allierade fronten.
 *
 * Försörjning: avskurna enheter försöker först bryta sig ut mot närmaste försörjda provins,
 * och tomma provinser tas bara när den egna försörjningen är god (annars konsoliderar AI:n).
 *
 * Allt är deterministiskt: sorterad iteration och ingen slump.
 */
import { masterOf, puppetsOf } from "./puppets.js";
import { militaryAI } from "./cooperation.js";
import { freeTransports, isAirborne } from "./paradrop.js";
import { crossesRiver, power, RIVER_ATTACK_FACTOR } from "./combat.js";
import { atWar, hasAccess, isHostile } from "./diplomacy.js";
import { allied } from "./factions.js";
import { statsOf } from "./research.js";
import { distanceKm, findPath } from "./pathfinding.js";
import { supplyAt } from "./supply.js";
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";
import { TERRAIN_DEFENSE } from "./combat.js";

/** Hur ofta AI:n tänker (speltimmar). */
export const AI_INTERVAL = 6;
/** Anfallskraft som krävs i förhållande till försvaret. */
const ATTACK_RATIO = 1.15;
/** Under denna andel av max-organisation anfaller enheten inte. */
const READY_ORG = 0.6;
/** Under denna andel avbryts ett pågående anfall. */
const GIVE_UP_ORG = 0.25;
/** AI anfaller bara från provinser med minst så här god försörjning. */
const ATTACK_MIN_SUPPLY = 0.4;
/** Under denna försörjning drar AI:n tillbaka lediga enheter mot bättre försörjning. */
const PULL_BACK_SUPPLY = 0.25;
/** Hur mycket trupper hos neutrala grannar vid gränsen väger jämfört med fiendens. */
const NEUTRAL_THREAT = 0.5;
/** Andel av hotet mot en frontprovins som måste stå kvar som försvar när andra enheter anfaller. */
const GARRISON_SHARE = 0.5;
/** Hur mycket en allierads hotade frontprovins väger jämfört med en egen. */
const ALLY_FRONT_WEIGHT = 0.5;

export function runAI(state: GameState) {
  if (state.tick % AI_INTERVAL !== 0) return;
  let shared: Shared | null = null;
  for (const tag of Object.keys(state.nations).sort()) {
    if (!militaryAI(state, tag)) continue;
    if (!state.wars.some(([a, b]) => a === tag || b === tag)) continue;
    shared ??= prepare(state);
    planNation(state, tag, shared);
  }
}

/** Uppgifter som är gemensamma för alla nationer i en AI-körning. */
interface Shared {
  /** Provinser per kontrollant, i id-ordning. */
  byController: Map<NationTag, ProvinceId[]>;
  /** Enheter per provins, i id-ordning. */
  unitsAt: Map<ProvinceId, Unit[]>;
  /** Enheter per ägare, i id-ordning. */
  unitsOf: Map<NationTag, Unit[]>;
  /** Enheter som deltar i en strid. */
  fighting: Set<string>;
}

function prepare(state: GameState): Shared {
  const byController = new Map<NationTag, ProvinceId[]>();
  for (const pid of Object.keys(state.provinces).sort()) {
    const c = state.provinces[pid]!.controller;
    const list = byController.get(c);
    if (list) list.push(pid);
    else byController.set(c, [pid]);
  }
  const unitsAt = new Map<ProvinceId, Unit[]>();
  const unitsOf = new Map<NationTag, Unit[]>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    const a = unitsAt.get(u.location);
    if (a) a.push(u);
    else unitsAt.set(u.location, [u]);
    const o = unitsOf.get(u.owner);
    if (o) o.push(u);
    else unitsOf.set(u.owner, [u]);
  }
  const fighting = new Set<string>();
  for (const b of Object.values(state.battles)) for (const id of [...b.attackers, ...b.defenders]) fighting.add(id);
  // Divisioner som väntar på eller lastar på tåg (nya divisioner på väg till fronten) får inga order.
  for (const u of Object.values(state.units)) if (u.rail) fighting.add(u.id);
  return { byController, unitsAt, unitsOf, fighting };
}

function orgRatio(state: GameState, u: Unit) {
  return u.org / (state.unitTypes[u.type] ? statsOf(state, u).maxOrg : 1);
}

function planNation(state: GameState, tag: NationTag, shared: Shared) {
  const units = shared.unitsOf.get(tag) ?? [];
  if (units.length === 0) return;
  const unitsAt = shared.unitsAt;
  const enemyUnitsAt = (pid: ProvinceId) => (unitsAt.get(pid) ?? []).filter((u) => atWar(state, tag, u.owner));

  // 1. Avbryt hopplösa anfall och marscher in i fiendeland utan försörjning.
  for (const u of units) {
    const target = u.path[0];
    const intoHostile = target !== undefined && isHostile(state, tag, state.provinces[target]!);
    if (
      (target && enemyUnitsAt(target).length > 0 && orgRatio(state, u) < GIVE_UP_ORG) ||
      (intoHostile && supplyAt(state, u) < PULL_BACK_SUPPLY)
    ) {
      u.path = [];
      u.progress = 0;
    }
  }

  // Fallskärmsjägare på en flygbas med transportplan hålls i reserv för hopp (se paradrop.ts).
  const paraReserve = (u: Unit) => !!u.airdrop || (isAirborne(state, u) && !!state.provinces[u.location]?.airBase && freeTransports(state, u).length > 0);
  const idle = new Set(units.filter((u) => u.path.length === 0 && !shared.fighting.has(u.id) && !paraReserve(u)).map((u) => u.id));

  // 1b. Avskurna eller dåligt försörjda enheter: bryt ut/dra tillbaka mot närmaste provins med god försörjning.
  const mySupply = state.supply?.[tag] ?? {};
  let supplied: ProvinceId[] | null = null;
  for (const u of units) {
    const s = supplyAt(state, u);
    if (!idle.has(u.id) || s >= PULL_BACK_SUPPLY) continue;
    let best: ProvinceId | null = null;
    let bestDist = Infinity;
    supplied ??= Object.keys(mySupply).sort();
    for (const pid of supplied) {
      if ((mySupply[pid] ?? 0) < Math.max(0.7, s + 0.2)) continue;
      const d = distanceKm(state, state.provinces[u.location]!, state.provinces[pid]!);
      if (d < bestDist) {
        bestDist = d;
        best = pid;
      }
    }
    if (best) order(state, u, best, idle);
  }

  // Frontprovinser: egna provinser med fientliga grannar.
  const own = shared.byController.get(tag) ?? [];
  const borders = (pid: ProvinceId) => state.provinces[pid]!.neighbors.some((n) => isHostile(state, tag, state.provinces[n]!));
  const front = own.filter(borders);
  // Allierades frontprovinser mot våra fiender (bara allierade vi har passage hos, dvs. inte i krig med).
  // Lydstater och herren räknas som allierade (t.ex. Japan vid Manchukuos front mot Kina).
  const allies = [
    ...new Set([
      ...(state.factions ?? []).flatMap((f) => (f.members.includes(tag) ? f.members : [])),
      ...puppetsOf(state, tag),
      ...(masterOf(state, tag) ? [masterOf(state, tag)!] : []),
    ]),
  ]
    .filter((m) => m !== tag && !state.capitulated.includes(m) && hasAccess(state, tag, m))
    .sort();
  const allyFront = allies.flatMap((m) => (shared.byController.get(m) ?? []).filter(borders)).sort();
  const isAllyFront = new Set(allyFront);
  const friendly = (owner: NationTag) => owner === tag || allied(state, owner, tag);

  // Hot mot varje frontprovins = fientlig anfallskraft i grannprovinserna.
  const threat = new Map<ProvinceId, number>();
  for (const pid of [...front, ...allyFront]) {
    let t = 0;
    for (const n of state.provinces[pid]!.neighbors) for (const e of enemyUnitsAt(n)) t += power(state, e, "attack");
    threat.set(pid, t);
  }
  // Bevakning: trupper hos neutrala grannar vid gränsen räknas som ett svagare hot, så att AI:n
  // inte blottar gränsen mot en möjlig fiende (t.ex. västgränsen under fälttåget i Polen).
  const watch: ProvinceId[] = [];
  for (const pid of own) {
    let t = 0;
    for (const n of state.provinces[pid]!.neighbors) {
      for (const e of unitsAt.get(n) ?? []) {
        if (e.owner !== tag && !atWar(state, tag, e.owner)) t += power(state, e, "attack");
      }
    }
    if (t <= 0) continue;
    if (!threat.has(pid)) watch.push(pid);
    threat.set(pid, (threat.get(pid) ?? 0) + t * NEUTRAL_THREAT);
  }
  const guarded = [...front, ...watch, ...allyFront].sort();

  // 2. Anfall.
  const targets = new Set<ProvinceId>();
  // Historisk återhållsamhet: inga anfall mot fiender i aiHold.
  const held = new Map(
    state.settings.historicalAI ? (state.aiHold ?? []).filter((h) => h.nation === tag).map((h) => [h.against, h] as const) : [],
  );
  for (const pid of [...front, ...allyFront]) {
    for (const n of state.provinces[pid]!.neighbors) {
      const np = state.provinces[n]!;
      if (!isHostile(state, tag, np)) continue;
      const hold = held.get(np.controller);
      // Defensiv återhållsamhet: bara eget eller allierat land tas tillbaka.
      if (hold && !(hold.defensive && np.owner !== np.controller && friendly(np.owner))) continue;
      targets.add(n);
    }
  }
  // Prioritet: egna ockuperade provinser först, sedan svagast försvarade.
  const defenseOf = (pid: ProvinceId) =>
    enemyUnitsAt(pid).reduce((s, e) => s + power(state, e, "defense"), 0) * TERRAIN_DEFENSE[state.provinces[pid]!.terrain];
  const orderedTargets = [...targets].sort((a, b) => {
    const pa = state.provinces[a]!, pb = state.provinces[b]!;
    const la = pa.owner === tag ? 0 : 1, lb = pb.owner === tag ? 0 : 1;
    return la - lb || defenseOf(a) - defenseOf(b) || a.localeCompare(b);
  });

  // Försvar som står kvar i varje egen provins (minskar när enheter ges anfallsorder).
  const garrison = new Map<ProvinceId, number>();
  for (const u of units) {
    if (u.path.length === 0) garrison.set(u.location, (garrison.get(u.location) ?? 0) + power(state, u, "defense"));
  }
  for (const target of orderedTargets) {
    const def = defenseOf(target);
    // Lediga, stridsdugliga enheter i grannprovinserna, starkast först.
    const candidates = state.provinces[target]!.neighbors
      .filter((n) => {
        const c = state.provinces[n]?.controller;
        return c === tag || (!!c && isAllyFront.has(n));
      })
      .flatMap((n) => unitsAt.get(n) ?? [])
      .filter((u) => u.owner === tag && idle.has(u.id) && orgRatio(state, u) >= READY_ORG && supplyAt(state, u) >= ATTACK_MIN_SUPPLY)
      .sort((a, b) => power(state, b, "attack") - power(state, a, "attack") || a.id.localeCompare(b.id));
    const atkOf = (u: Unit) => power(state, u, "attack") * (crossesRiver(state, u.location, target) ? RIVER_ATTACK_FACTOR : 1);
    if (candidates.length === 0) continue;

    if (def === 0) {
      // Tom provins: skicka den snabbaste enheten från en provins som inte lämnas tom under hot.
      const pick = [...candidates]
        .sort((a, b) => statsOf(state, b).speed - statsOf(state, a).speed || a.id.localeCompare(b.id))
        .find((u) => {
          // Rusa inte längre in om försörjningen redan är tunn.
          if (supplyAt(state, u) < 0.85) return false;
          const others = (unitsAt.get(u.location) ?? []).filter((o) => o.owner === tag && o.id !== u.id);
          return others.length > 0 || (threat.get(u.location) ?? 0) === 0;
        });
      if (pick) order(state, pick, target, idle);
      continue;
    }

    const chosen: Unit[] = [];
    const leaving = new Map<ProvinceId, number>();
    let atk = 0;
    for (const u of candidates) {
      if (atk >= def * ATTACK_RATIO) break;
      // Lämna kvar en garnison: provinsen ska behålla en del av sitt försvar mot hotet.
      const t = threat.get(u.location) ?? 0;
      if (t > 0) {
        const left = (garrison.get(u.location) ?? 0) - (leaving.get(u.location) ?? 0) - power(state, u, "defense");
        if (left < t * GARRISON_SHARE) continue;
      }
      chosen.push(u);
      leaving.set(u.location, (leaving.get(u.location) ?? 0) + power(state, u, "defense"));
      atk += atkOf(u);
    }
    if (atk >= def * ATTACK_RATIO) {
      for (const u of chosen) {
        order(state, u, target, idle);
        garrison.set(u.location, (garrison.get(u.location) ?? 0) - power(state, u, "defense"));
      }
    }
  }

  // 3. Försvar: fördela kvarvarande enheter till de mest hotade frontprovinserna.
  if (guarded.length === 0) return;
  const defense = new Map<ProvinceId, number>();
  for (const u of units) {
    const dest = u.path.length > 0 ? u.path[u.path.length - 1]! : u.location;
    if (threat.has(dest) && !isHostile(state, tag, state.provinces[dest]!)) {
      defense.set(dest, (defense.get(dest) ?? 0) + power(state, u, "defense"));
    }
  }
  // Allierades egna förband försvarar också sina frontprovinser.
  for (const pid of allyFront) {
    for (const u of unitsAt.get(pid) ?? []) {
      if (u.owner !== tag && friendly(u.owner)) defense.set(pid, (defense.get(pid) ?? 0) + power(state, u, "defense"));
    }
  }
  // Avstånd i steg genom eget och allierat land, per startprovins (enheter i samma provins delar).
  const distCache = new Map<ProvinceId, Map<ProvinceId, number>>();
  for (const id of [...idle].sort()) {
    const u = state.units[id]!;
    // Står enheten redan i en frontprovins som behöver den, stannar den.
    const hereNeed = (threat.get(u.location) ?? 0) - (defense.get(u.location) ?? 0) + power(state, u, "defense");
    if (threat.has(u.location) && hereNeed > 0) continue;

    let dist = distCache.get(u.location);
    if (!dist) distCache.set(u.location, (dist = hopDistances(state, tag, u.location)));
    let best: ProvinceId | null = null;
    let bestScore = 0;
    for (const pid of guarded) {
      const d = dist.get(pid);
      if (d === undefined || pid === u.location) continue;
      const need = ((threat.get(pid) ?? 0) - (defense.get(pid) ?? 0)) * (isAllyFront.has(pid) ? ALLY_FRONT_WEIGHT : 1);
      // Utan hot alls: dra ändå mot fronten (svagt), så att reserver inte blir kvar i baklandet.
      const score = (need > 0 ? need : threat.size > 0 && !threat.has(u.location) ? 0.1 : 0) / (1 + d);
      if (score > bestScore) {
        bestScore = score;
        best = pid;
      }
    }
    if (best && order(state, u, best, idle)) {
      defense.set(best, (defense.get(best) ?? 0) + power(state, u, "defense"));
      if (threat.has(u.location)) defense.set(u.location, (defense.get(u.location) ?? 0) - power(state, u, "defense"));
    }
  }
}

/**
 * Ger en order. AI:n rör sig bara genom eget land; anfall är alltid ett steg in i en grannprovins.
 * (Långa marscher genom fiendeland leder annars rakt in i inringningar.)
 */
function order(state: GameState, u: Unit, target: ProvinceId, idle: Set<string>): boolean {
  const here = state.provinces[u.location]!;
  const path = here.neighbors.includes(target) ? [target] : findPath(state, u, target, { friendlyOnly: true });
  if (!path || path.length === 0) return false;
  u.path = path;
  u.progress = 0;
  idle.delete(u.id);
  return true;
}

/** Antal steg till varje egen provins (BFS genom eget land). */
function hopDistances(state: GameState, tag: NationTag, from: ProvinceId): Map<ProvinceId, number> {
  const dist = new Map<ProvinceId, number>([[from, 0]]);
  const queue = [from];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    for (const n of state.provinces[cur]!.neighbors) {
      const c = state.provinces[n]?.controller;
      if (dist.has(n) || !c || (c !== tag && !hasAccess(state, tag, c))) continue;
      dist.set(n, dist.get(cur)! + 1);
      queue.push(n);
    }
  }
  return dist;
}
