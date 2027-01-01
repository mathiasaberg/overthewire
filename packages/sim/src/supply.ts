/**
 * Försörjning (förenklad, inspirerad av HoI2 men inte en kopia).
 *
 * För varje nation räknas en försörjningsnivå 0–1 per provins den kontrollerar:
 *  - "Hemland" = egna provinser (ägda och kontrollerade) som hänger ihop med huvudstaden.
 *    Är huvudstaden förlorad räknas allt eget land som hemland, men med sänkt nivå.
 *  - Egna områden som är avskilda från huvudstaden men har kust (t.ex. Ostpreussen 1939)
 *    försörjs över havet, med något lägre nivå.
 *  - Ockuperade kustprovinser och flodhamnar (och kust hos länder med passage) fungerar som hamnar med
 *    ännu något lägre nivå, om nationen själv har kust.
 *  - Från hemlandet sprids försörjning genom provinser nationen kontrollerar (även ockuperat
 *    land). Nivån sjunker med antal steg från hemlandet – långa framstötar tappar fart.
 *  - Provinser som inte går att nå från hemlandet eller havet (inringade) får 0.
 *
 *  - Områden utan landväg till ett hemland bär bara så många divisioner som hamnarna räcker till;
 *    därutöver delar alla på försörjningen (overseas.ts, räknas om en gång per dag).
 *
 * Effekter (i tick.ts och combat.ts):
 *  - organisation återhämtas i takt med försörjningen; utan försörjning sjunker den,
 *  - styrka fylls bara på med god försörjning och minskar utan försörjning,
 *  - stridskraften sjunker med dålig försörjning.
 */
import { GAUGE_SUPPLY, gaugeMismatch } from "./railway.js";
import { provinceSupplyFactor } from "./dissent.js";
import { accessHosts, atWar } from "./diplomacy.js";
import { overseasArea, overseasFactor } from "./overseas.js";
import { oilEffect } from "./resources.js";
import { closedZonesSig, reachableSea } from "./seacontrol.js";
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";

/** Nivå som funktion av antal steg från hemlandet. */
const LEVEL_BY_HOPS = [1, 1, 1, 0.85, 0.7, 0.55, 0.4];
const FAR_LEVEL = 0.3;
/** Försörjning för divisioner som landstiger (från fartygen). */
export const LANDING_SUPPLY = 0.5;
/** Timmar efter ett fallskärmshopp då divisionen har minst LANDING_SUPPLY i försörjning. */
export const AIRDROP_SUPPLY_HOURS = 72;
/** Tak för försörjningen om huvudstaden är förlorad. */
const NO_CAPITAL_CAP = 0.6;

/**
 * Senast beräknade indata per nation, så att en nations försörjning bara räknas om när
 * dess territorium, huvudstad, krig eller passage ändrats.
 */
const supplySigs = new WeakMap<GameState, Map<NationTag, string>>();
/** Provinsmängden är fast under ett parti: sorterade id:n cachas. */
const sortedIdsCache = new WeakMap<Record<ProvinceId, unknown>, ProvinceId[]>();

export function computeSupply(state: GameState) {
  // Alla nationer (även utan enheter): försörjningsnätet avgör också råvarornas förbindelse.
  const nations = new Set<NationTag>([...state.humanNations, ...Object.keys(state.nations)]);
  // Var varje nations förband står: för hamnkapaciteten.
  const unitsIn = new Map<NationTag, Set<ProvinceId>>();
  for (const u of Object.values(state.units)) {
    nations.add(u.owner);
    (unitsIn.get(u.owner) ?? unitsIn.set(u.owner, new Set()).get(u.owner)!).add(u.location);
  }
  const day = Math.floor(state.tick / 24);
  const tags = [...nations].filter((t) => !state.capitulated.includes(t)).sort();

  let ids = sortedIdsCache.get(state.provinces);
  if (!ids || ids.length !== Object.keys(state.provinces).length) {
    ids = Object.keys(state.provinces).sort();
    sortedIdsCache.set(state.provinces, ids);
  }
  // Provinser grupperade per kontrollant (i id-ordning), plus en kontrollsumma per kontrollant
  // över dess provinser (index, ägd/ockuperad, kust) – billigare än att jämföra listor.
  const byController = new Map<NationTag, ProvinceId[]>();
  const hashA = new Map<NationTag, number>();
  const hashB = new Map<NationTag, number>();
  for (let i = 0; i < ids.length; i++) {
    const pid = ids[i]!;
    const p = state.provinces[pid]!;
    const c = p.controller;
    const list = byController.get(c);
    if (list) list.push(pid);
    else byController.set(c, [pid]);
    const v = i * 4 + (p.owner === c ? 1 : 0) + (p.coastal || p.port ? 2 : 0);
    hashA.set(c, (Math.imul(hashA.get(c) ?? 17, 31) + v) | 0);
    hashB.set(c, (Math.imul(hashB.get(c) ?? 7, 1000003) ^ v) | 0);
  }
  const territorySig = (tag: NationTag) =>
    `${byController.get(tag)?.length ?? 0}:${hashA.get(tag) ?? 0}:${hashB.get(tag) ?? 0}`;

  let sigs = supplySigs.get(state);
  if (!sigs || state.supply === undefined) supplySigs.set(state, (sigs = new Map()));
  const result: Record<NationTag, Record<ProvinceId, number>> = {};
  for (const tag of tags) {
    const hosts = accessHosts(state, tag);
    const wars = state.wars.filter(([a, b]) => a === tag || b === tag).map((w) => w.join("-")).join(",");
    const sig =
      (state.nations[tag]?.capital ?? "") +
      "|" +
      wars +
      "|" +
      territorySig(tag) +
      "|" +
      hosts.map((h) => h + ":" + territorySig(h)).join("|") +
      "|" +
      closedZonesSig(state, tag) +
      "|" +
      (overseasTags.get(state)?.has(tag) ? day : Math.floor(day / 7));
    const prev = state.supply?.[tag];
    if (prev && sigs.get(tag) === sig) {
      result[tag] = prev;
      continue;
    }
    sigs.set(tag, sig);
    result[tag] = limitByPorts(state, tag, nationSupply(state, tag, byController), unitsIn.get(tag));
  }
  state.supply = result;
}

/** Nationer med förband på andra sidan havet: deras hamnkapacitet räknas om varje dag, andras varje vecka. */
const overseasTags = new WeakMap<GameState, Set<NationTag>>();

/** Sänker nivån i områden på andra sidan havet där fler divisioner står än hamnarna försörjer. */
function limitByPorts(state: GameState, tag: NationTag, levels: Record<ProvinceId, number>, at: Set<ProvinceId> | undefined): Record<ProvinceId, number> {
  let tags = overseasTags.get(state);
  if (!tags) overseasTags.set(state, (tags = new Set()));
  tags.delete(tag);
  if (!at) return levels;
  const seen = new Set<ProvinceId>();
  const home = state.nations[tag]?.capital;
  for (const id of [...at].sort()) {
    if (seen.has(id) || !(levels[id]! > 0)) continue;
    const area = overseasArea(state, tag, id);
    if (!area) continue;
    for (const p of area.provinces) seen.add(p);
    if (home) tags.add(tag);
    const f = overseasFactor(area);
    if (f < 1) for (const p of area.provinces) if (levels[p] !== undefined) levels[p] = Math.round(levels[p]! * f * 100) / 100;
  }
  return levels;
}

function nationSupply(
  state: GameState,
  tag: NationTag,
  byController: Map<NationTag, ProvinceId[]>,
): Record<ProvinceId, number> {
  const provinces = state.provinces;
  const mine = byController.get(tag) ?? [];
  const controlled = (pid: ProvinceId) => provinces[pid]?.controller === tag;
  // Provinser hos länder som gett militär passage: försörjning sprids genom dem.
  const hosts = accessHosts(state, tag);
  const hostSet = new Set(hosts);
  const passable = (pid: ProvinceId) => controlled(pid) || (hostSet.size > 0 && hostSet.has(provinces[pid]!.controller));
  const isHome = (pid: ProvinceId) => controlled(pid) && provinces[pid]!.owner === tag;
  const capital = state.nations[tag]?.capital;
  const capitalHeld = !!capital && isHome(capital);
  const homeIds = mine.filter(isHome);

  // 1. Hemland.
  const home = new Set<ProvinceId>();
  if (capitalHeld) {
    const queue = [capital!];
    home.add(capital!);
    for (let qi = 0; qi < queue.length; qi++) {
      for (const n of provinces[queue[qi]!]!.neighbors) {
        if (!home.has(n) && isHome(n)) {
          home.add(n);
          queue.push(n);
        }
      }
    }
  } else {
    for (const pid of homeIds) home.add(pid);
  }
  const cap = capital && !capitalHeld ? NO_CAPITAL_CAP : 1;

  // Havet som går att nå från hemlandets kust utan att passera zoner fienden behärskar.
  // Kustprovinser utan havszon (flodhamnar) räknas som nåbara.
  const sea = reachableSea(state, tag, [...home].filter((pid) => provinces[pid]!.coastal));
  const bySea = (pid: ProvinceId) => {
    const zs = provinces[pid]!.seaZones;
    return !zs || zs.length === 0 || zs.some((z) => sea.has(z));
  };

  // 1b. Avskilda egna områden med kust: försörjning över havet (startar som om de låg 3 steg bort).
  const seaSupplied = new Set<ProvinceId>();
  if (capitalHeld) {
    const seen = new Set<ProvinceId>(home);
    for (const start of homeIds) {
      if (seen.has(start)) continue;
      const comp: ProvinceId[] = [start];
      seen.add(start);
      for (let qi = 0; qi < comp.length; qi++) {
        for (const n of provinces[comp[qi]!]!.neighbors) {
          if (!seen.has(n) && isHome(n)) {
            seen.add(n);
            comp.push(n);
          }
        }
      }
      if (comp.some((pid) => (provinces[pid]!.coastal || provinces[pid]!.port) && bySea(pid))) for (const pid of comp) seaSupplied.add(pid);
    }
  }

  // 2. Spridning genom kontrollerade provinser (bredden först, i ordning efter avstånd).
  //    Sjöförsörjning läggs in när BFS:en når motsvarande avstånd, så att närmaste källa vinner:
  //    - avskilda egna kustområden (t.ex. Ostpreussen) som om de låg 3 steg bort,
  //    - hamnar: ockuperade kustprovinser och kust hos länder med passage, 4 steg bort,
  //      om nationen själv har kust (förenkling tills flottor finns, t.ex. Japan i Kina).
  const hops = new Map<ProvinceId, number>();
  const queue: ProvinceId[] = [];
  for (const pid of [...home].sort()) {
    hops.set(pid, 0);
    queue.push(pid);
  }
  const SEA_HOPS = 3;
  const seeds: { hop: number; ids: ProvinceId[] }[] = [];
  if (seaSupplied.size > 0) seeds.push({ hop: SEA_HOPS, ids: [...seaSupplied].sort() });
  if (capitalHeld && homeIds.some((pid) => provinces[pid]!.coastal || provinces[pid]!.port)) {
    const ports = [...mine, ...hosts.flatMap((h) => byController.get(h) ?? [])]
      .filter((pid) => (provinces[pid]!.coastal || provinces[pid]!.port) && !home.has(pid) && bySea(pid))
      .sort();
    if (ports.length > 0) seeds.push({ hop: SEA_HOPS + 1, ids: ports });
  }
  let qi = 0;
  while (qi < queue.length || seeds.length > 0) {
    if (seeds.length > 0 && (qi >= queue.length || hops.get(queue[qi]!)! >= seeds[0]!.hop)) {
      const { hop, ids } = seeds.shift()!;
      for (const pid of ids) {
        if (!hops.has(pid)) {
          hops.set(pid, hop);
          queue.push(pid);
        }
      }
      continue;
    }
    const cur = queue[qi++]!;
    const d = hops.get(cur)!;
    for (const n of provinces[cur]!.neighbors) {
      if (hops.has(n) || !passable(n)) continue;
      hops.set(n, d + 1);
      queue.push(n);
    }
  }

  const levels: Record<ProvinceId, number> = {};
  const all = hosts.length ? [...mine, ...hosts.flatMap((h) => byController.get(h) ?? [])].sort() : mine;
  for (const pid of all) {
    const d = hops.get(pid);
    const level = d === undefined ? 0 : (LEVEL_BY_HOPS[d] ?? FAR_LEVEL);
    levels[pid] = Math.round(Math.min(level, cap) * 100) / 100;
  }
  return levels;
}

/** Försörjningsnivå 0–1 där enheten står (0 om den står på mark nationen inte kontrollerar). */
export function supplyAt(state: GameState, unit: Unit): number {
  // Landstigning: försörjs från fartygen, halvt.
  if (unit.landing) return LANDING_SUPPLY;
  // Fallskärmsjägare försörjs från luften de första dygnen efter hoppet.
  const airSupplied = unit.droppedAt !== undefined && state.tick - unit.droppedAt < AIRDROP_SUPPLY_HOURS;
  let level = state.supply?.[unit.owner]?.[unit.location] ?? 0;
  if (airSupplied) level = Math.max(level, LANDING_SUPPLY);
  if (level <= 0) return 0;
  // Flyget: förbindelseanfall och bombskadad infrastruktur där enheten står.
  const cut = airSupplyCut(state, unit);
  if (cut > 0) level = Math.round(level * (1 - cut) * 100) / 100;
  // Fel spårvidd i ockuperat land: tågen går inte fram förrän spåren byggts om.
  const here = state.provinces[unit.location];
  if (here && here.controller === unit.owner && here.owner !== unit.owner && gaugeMismatch(state, here, unit.owner)) level = Math.round(level * GAUGE_SUPPLY * 100) / 100;
  // Oroligheter och partisaner i provinsen (dissent.ts).
  if (here && (here.unrest || here.resistance)) level = Math.round(level * provinceSupplyFactor(here) * 100) / 100;
  // Räcker inte nationens förnödenhetslager når bara en del fram (lägst 25 %: enheterna
  // lever på det de har och det som finns på plats).
  const f = state.economy?.[unit.owner]?.supplyFactor ?? 1;
  const s = f >= 1 ? level : level * (STOCKOUT_FLOOR + (1 - STOCKOUT_FLOOR) * f);
  // Motoriserade förband och pansar utan olja.
  const oil = oilEffect(state, unit, OIL_SUPPLY_FLOOR);
  return s === level && oil === 1 ? level : Math.round(s * oil * 100) / 100;
}

/** Högsta andel av försörjningen som flyget kan slå ut på en plats. */
export const MAX_AIR_SUPPLY_CUT = 0.5;
/** Bombskada (0–0,9) gånger detta tas från försörjningen i provinsen. */
const BOMBED_SUPPLY = 0.3;

/** Andel av försörjningen som fiendens förbindelseanfall och bombskador tar där enheten står. */
export function airSupplyCut(state: GameState, unit: Unit): number {
  const p = state.provinces[unit.location];
  let cut = (p?.bombed ?? 0) * BOMBED_SUPPLY;
  const inter = state.interdiction?.[unit.location];
  if (inter) for (const tag in inter) if (atWar(state, tag, unit.owner)) cut += inter[tag]!;
  return Math.min(MAX_AIR_SUPPLY_CUT, cut);
}

/** Faktor på försörjningen för oljeberoende förband när oljan är helt slut. */
export const OIL_SUPPLY_FLOOR = 0.4;
/** Försörjning (andel) som når fram när nationens lager är helt tomt. */
export const STOCKOUT_FLOOR = 0.25;

const CARRIED_AMMO_HOURS = 120;
/**
 * Ytterligare faktor för den som anfaller: ett anfall kräver ammunition och bränsle framme, ett
 * försvar klarar sig längre på det som finns. Med supplyCombatFactor blir anfallet 0,1 + 0,9 ×
 * försörjningen (36 % försörjning ger drygt 40 % av anfallskraften). Landstigningar har sin egen faktor.
 */
export function supplyAttackFactor(state: GameState, unit: Unit): number {
  if (unit.landing) return 1;
  const s = supplyAt(state, unit);
  // Nyss avskurna har sin medförda ammunition kvar (utbrytning).
  if (s <= 0 && state.tick - (unit.cutSince ?? state.tick) < CARRIED_AMMO_HOURS) return 1;
  return (0.1 + 0.9 * s) / (0.5 + 0.5 * s);
}

/** Stridskraftsfaktor av försörjning: full försörjning 1, ingen försörjning 0,5. */
export function supplyCombatFactor(state: GameState, unit: Unit): number {
  return 0.5 + 0.5 * supplyAt(state, unit);
}
