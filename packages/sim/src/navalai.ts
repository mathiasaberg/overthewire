/**
 * Flottan, steg 5: marin AI. Körs en gång per dag för nationer utan spelare.
 *
 * - **Ubåtar** (flottor med bara ubåtar): i krig rädar de fiendens sjöhandel – de söker zonen
 *   inom räckhåll med mest fientlig last (handelsvägarnas zoner viktade med mängd), där
 *   fienden inte har överlägsen ytflotta. I fred ligger de i hamn.
 * - **Ytflottan** ligger i baserna på patrull och binder havet omkring (se seacontrol.ts).
 *   Är en fiendeflotta till sjöss inom SORTIE_KM från basen (hemmavattnen) och klart svagare
 *   (egen kraft ≥ SORTIE_ODDS × fiendens) går den ut och anfaller, och går hem igen när zonen
 *   är tom.
 * - **Eskort:** förlorar nationen last till rädare tar den flotta som är bäst på ubåtsjakt
 *   (utom den starkaste ytflottan) eskortuppdrag i zonen med störst rädhot mot egna vägar.
 * - **Reparation:** skadade flottor (snittstyrka under REPAIR_BELOW) går hem och ligger kvar
 *   tills de är lagade. Transporter ligger i hamn.
 * - **Nybyggen:** andelen IC väljs i aiproduction.ts, typen här (aiShipType): transporter vid
 *   liten lastförmåga, sjömakterna mot en sammansättning (FLEET_MIX), andra ubåtar och jagare.
 *   Kräver minst MIN_IC_FOR_SHIPS.
 */
import { militaryAI } from "./cooperation.js";
import { escortNeed, oilCrisis, seaOpFleets } from "./amphibai.js";
import { fleetCapacity } from "./landing.js";
import { atWar } from "./diplomacy.js";
import { baseDistances, reachDistances, canDock, findSeaPath, fleetRange, isSeaZone, mergeFleets, moveFleet, nearestBase, REBASE_RANGE, setFleetMission, shipTypeOf } from "./naval.js";
import { buildBlocker, economyOf } from "./production.js";
import { CONTROL_MIN, seaRoute } from "./seacontrol.js";
import { inSeaBattle } from "./seabattle.js";
import type { Fleet, GameState, NationTag, ProvinceId } from "./state.js";

export const SORTIE_KM = 900;
export const SORTIE_ODDS = 1.5;
export const REPAIR_BELOW = 60;
const READY_AT = 90;
export const MIN_IC_FOR_SHIPS = 40;
const NAVAL_AI_HOUR = 5;
/** Stridsgrupper: fartyg i samma hamn slås ihop till så här stora flottor; större än SMALL rörs inte. */
const GROUP_SIZE = 8;
const GROUP_SMALL = 4;
/** Högst denna andel av ytflottorna på eskort, och trupptransporternas vikt mot handeln. */
const ESCORT_SHARE = 0.5;
const TROOP_ESCORT_WEIGHT = 50;
/** Lastförmåga (divisioner) som en sjömakt i oljekris bygger upp för fälttåget mot oljefälten. */
const CAMPAIGN_LIFT = 12;
/** Under så här många divisioners lastförmåga bygger AI:n transporter först. */
const MIN_LIFT = 3;
/**
 * En sjömakt i krig vill kunna skeppa så här stor andel av sin armé (överskeppning och
 * landstigning). Förr bara MIN_LIFT: USA hade 1943 lastförmåga för två divisioner och 220 hemma.
 * Historiskt landsteg de allierade med åtta divisioner den första dagen i Normandie och skeppade
 * hela arméer över Atlanten.
 */
const NAVAL_POWER_LIFT_SHARE = 0.2;

/** Ombasering: längre bort än så från varje viktig fiendes huvudbas gör en flotta ingen nytta (km sjöväg). */
const OUT_OF_WAR_KM = 5000;
/** Andel av ytflottorna som stannar i hemmahamnarna. */
const HOME_FLEET_SHARE = 0.25;
/** Främre bas: så här långt från fiendens huvudbas, längre när vår samlade styrka där är underlägsen. */
const FORWARD_MIN_KM = 500;
const FORWARD_WEAK_KM = 4000;
const FORWARD_ODDS = 1.2;
const FORWARD_BASE_LEVEL = 3;
const REBASE_DAY = 2;
/** Täckningsstyrkan vid en landstigning ska vara så här många gånger starkare än fienden i zonen. */
const COVER_ODDS = 1.5;
/** En fiende med mindre industri och flotta än så är ingen egen sjökrigsskådeplats. */
const THEATRE_IC = 40;

const ships = (f: Fleet) => f.ships.filter((s) => s.strength > 0);
const roleOf = (state: GameState, f: Fleet) => new Set(ships(f).map((s) => shipTypeOf(state, s)?.role));
const isSubFleet = (state: GameState, f: Fleet) => {
  const r = roleOf(state, f);
  return r.size === 1 && r.has("submarine");
};
const isTransportFleet = (state: GameState, f: Fleet) => {
  const r = roleOf(state, f);
  return r.size === 1 && r.has("transport");
};
const avgStrength = (f: Fleet) => (f.ships.length ? f.ships.reduce((n, s) => n + s.strength, 0) / f.ships.length : 0);

function surfacePower(state: GameState, f: Fleet): number {
  let p = 0;
  for (const s of ships(f)) {
    const t = shipTypeOf(state, s);
    if (!t || t.role === "submarine" || t.role === "transport") continue;
    p += ((t.seaAttack + t.seaDefense) / 2) * (s.strength / 100);
  }
  return p;
}

function escortValue(state: GameState, f: Fleet): number {
  return ships(f).reduce((n, s) => n + (shipTypeOf(state, s)?.subAttack ?? 0) * (s.strength / 100), 0);
}

/** Zoner inom flottans räckhåll från basen. */
function inRange(state: GameState, f: Fleet): Map<ProvinceId, number> {
  const range = fleetRange(state, f);
  const out = new Map<ProvinceId, number>();
  for (const [z, km] of reachDistances(state, f.base, f.owner)) if (km <= range && isSeaZone(state, z)) out.set(z, km);
  return out;
}

/** Ger order och sätter uppdrag; tyst om ordern inte går (t.ex. ingen väg). */
function send(state: GameState, f: Fleet, to: ProvinceId, mission: Fleet["mission"]) {
  if (f.mission !== mission) setFleetMission(state, f.owner, f.id, mission);
  if (f.location === to || f.path[f.path.length - 1] === to) return;
  moveFleet(state, f.owner, f.id, to);
}

function goHome(state: GameState, f: Fleet, mission: Fleet["mission"] = "patrol") {
  send(state, f, f.base, mission);
}

/** Fientlig last per zon för `tag`: handelsvägar där mottagaren är fiende, viktade med mängden. */
function enemyTraffic(state: GameState, tag: NationTag): Map<ProvinceId, number> {
  const out = new Map<ProvinceId, number>();
  for (const t of state.trades ?? []) {
    if (t.route !== "sea" || !atWar(state, tag, t.importer)) continue;
    for (const z of seaRoute(state, t.exporter, t.importer) ?? []) out.set(z, (out.get(z) ?? 0) + t.amount);
  }
  return out;
}

/** Fiendens ytstridskraft i zonen (närvaro, inklusive flottor i hamn som binder havet). */
function enemyPower(state: GameState, tag: NationTag, zone: ProvinceId): number {
  let p = 0;
  for (const [t, v] of Object.entries(state.seaControl?.[zone]?.power ?? {})) if (atWar(state, tag, t)) p += v;
  return p;
}

/** Fiendeflottor till sjöss (inte på reträtt) med ytstridskraft. */
function enemyFleetsAtSea(state: GameState, tag: NationTag): Fleet[] {
  return Object.values(state.fleets ?? {}).filter(
    (f) => isSeaZone(state, f.location) && !f.retreating && atWar(state, tag, f.owner) && ships(f).length > 0,
  );
}

/** På väg till en ny bas (planRebasing); sådana flottor får inga andra order. */
const rebasing = (state: GameState, f: Fleet) => {
  const end = f.path[f.path.length - 1];
  return end !== undefined && !isSeaZone(state, end) && end !== f.base;
};

/**
 * Sjömakternas tyngdpunkt: en gång i veckan flyttas ytflottor som ligger utanför kriget till de
 * hav där fiendens flottor finns, i proportion till fiendens styrka. USA:s flotta gick till Stilla
 * havet 1942, och den brittiska följde efter när Tyskland var slaget 1945. Förr låg hela den
 * amerikanska flottan kvar i Washington. Är vi svagare där väljs en bas längre bort (Pearl Harbor).
 */
function planRebasing(state: GameState, tag: NationTag, surface: Fleet[]) {
  if (!state.navalPowers?.includes(tag) || Math.floor(state.tick / 24) % 7 !== REBASE_DAY) return;
  // Fiendernas huvudbaser: den med mest ytstyrka, annars marinbasen närmast huvudstaden.
  const theatres: { main: ProvinceId; power: number }[] = [];
  for (const e of [...new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])))].sort()) {
    const at = new Map<ProvinceId, number>();
    for (const f of Object.values(state.fleets ?? {})) if (f.owner === e && surfacePower(state, f) > 0) at.set(f.base, (at.get(f.base) ?? 0) + surfacePower(state, f));
    const power = [...at.values()].reduce((a, b) => a + b, 0);
    if ((state.economy?.[e]?.ic ?? 0) < THEATRE_IC) continue;
    const main = [...at].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? (state.nations[e]?.capital ? nearestBase(state, e, state.nations[e]!.capital) : null);
    if (main) theatres.push({ main, power: Math.max(1, power) });
  }
  if (theatres.length === 0) return;
  const near = (base: ProvinceId, main: ProvinceId) => baseDistances(state, main).get(base) ?? Infinity;
  const ours = theatres.map((t) => surface.filter((f) => near(f.base, t.main) <= OUT_OF_WAR_KM).reduce((n, f) => n + surfacePower(state, f), 0));
  const idle = surface.filter((f) => f.path.length === 0 && !isSeaZone(state, f.location) && theatres.every((t) => near(f.base, t.main) > OUT_OF_WAR_KM));
  const ports = Object.keys(state.provinces).filter((id) => (state.provinces[id]!.navalBase ?? 0) >= FORWARD_BASE_LEVEL && canDock(state, tag, id)).sort();
  const total = idle.reduce((n, f) => n + surfacePower(state, f), 0);
  const foe = theatres.reduce((n, t) => n + t.power, 0);
  // De starkaste flottorna går, resten stannar hemma.
  const go = idle.slice(0, Math.max(0, idle.length - Math.ceil(surface.length * HOME_FLEET_SHARE)));
  for (const f of go) {
    // Skådeplatsen där vi har minst i förhållande till fienden.
    let ti = 0;
    for (let i = 1; i < theatres.length; i++) if (ours[i]! / theatres[i]!.power < ours[ti]! / theatres[ti]!.power) ti = i;
    const t = theatres[ti]!;
    const strong = ours[ti]! + (total * t.power) / foe >= FORWARD_ODDS * t.power;
    const min = strong ? FORWARD_MIN_KM : FORWARD_WEAK_KM;
    const here = near(f.base, t.main);
    const goals = ports.filter((p) => near(p, t.main) >= min && near(p, t.main) < here - 1000).sort((a, b) => near(a, t.main) - near(b, t.main) || a.localeCompare(b));
    ours[ti]! += surfacePower(state, f);
    const step = nextPort(state, f, goals.slice(0, 6), ports);
    if (step) send(state, f, step, "patrol");
  }
}

/** Nästa hamn på vägen till något av målen (i prioritetsordning), med hopp inom flottans räckvidd. */
function nextPort(state: GameState, f: Fleet, goals: ProvinceId[], ports: ProvinceId[]): ProvinceId | null {
  const range = fleetRange(state, f) * REBASE_RANGE * 0.95;
  const km = (a: ProvinceId, b: ProvinceId) => Math.min(Infinity, ...(state.provinces[b]?.seaZones ?? []).map((z) => reachDistances(state, a, f.owner).get(z) ?? Infinity));
  const first = new Map<ProvinceId, ProvinceId | null>([[f.location, null]]);
  let ring: ProvinceId[] = [f.location];
  while (ring.length) {
    const next: ProvinceId[] = [];
    for (const from of ring) {
      for (const p of ports) {
        if (first.has(p) || km(from, p) > range) continue;
        if (from === f.location && !findSeaPath(state, f, p)) continue;
        first.set(p, from === f.location ? p : first.get(from)!);
        next.push(p);
      }
    }
    ring = next;
  }
  for (const g of goals) if (first.get(g)) return first.get(g)!;
  return null;
}

function planNavy(state: GameState, tag: NationTag) {
  const fleets = Object.keys(state.fleets ?? {})
    .sort()
    .map((id) => state.fleets![id]!)
    .filter((f) => f.owner === tag);
  if (fleets.length === 0) return;
  const atWarNow = state.wars.some(([a, b]) => a === tag || b === tag);

  // Transporter i hamn; skadade flottor hem för reparation. Flottor i en sjöoperation styrs av den.
  const active: Fleet[] = [];
  const inOps = seaOpFleets(state);
  // Lediga transportflottor i samma hamn slås ihop, så att lastförmågan räcker till en operation
  // (nybyggda transporter blir annars var sin flotta med plats för en division).
  const idleTransports = new Map<ProvinceId, Fleet>();
  for (const f of fleets) {
    if (!isTransportFleet(state, f) || isSeaZone(state, f.location) || inOps.has(f.id) || (f.cargo?.length ?? 0) > 0 || f.path.length > 0) continue;
    const into = idleTransports.get(f.location);
    if (!into) idleTransports.set(f.location, f);
    else mergeFleets(state, tag, f.id, into.id);
  }
  // Nybyggda krigsfartyg i samma hamn bildar stridsgrupper (förr förblev varje fartyg en egen
  // flotta: USA hade 177 flottor 1945, och ingen av dem rådde på en ubåtsflottilj).
  const groups = new Map<string, Fleet>();
  for (const f of fleets) {
    if (!state.fleets?.[f.id] || isTransportFleet(state, f) || isSeaZone(state, f.location) || inOps.has(f.id) || f.retreating || (f.cargo?.length ?? 0) > 0 || f.path.length > 0) continue;
    if (f.ships.length > GROUP_SMALL) continue;
    const key = `${f.location}:${isSubFleet(state, f)}`;
    const into = groups.get(key);
    if (into && into.ships.length + f.ships.length <= GROUP_SIZE) mergeFleets(state, tag, f.id, into.id);
    else groups.set(key, f);
  }
  for (const f of fleets) {
    if (!state.fleets?.[f.id]) continue;
    if (inSeaBattle(state, f) || f.retreating || (f.cargo?.length ?? 0) > 0 || inOps.has(f.id)) continue;
    if (isTransportFleet(state, f)) {
      if (isSeaZone(state, f.location)) goHome(state, f, "port");
      else if (f.mission !== "port") setFleetMission(state, tag, f.id, "port");
      continue;
    }
    if (rebasing(state, f)) continue;
    const s = avgStrength(f);
    const inPort = !isSeaZone(state, f.location);
    if (s < REPAIR_BELOW || (inPort && f.location === f.base && s < READY_AT && atWarNow)) {
      if (!inPort) goHome(state, f, "port");
      else if (f.mission !== "port") setFleetMission(state, tag, f.id, "port");
      continue;
    }
    active.push(f);
  }

  if (!atWarNow) {
    // Fred: allt hem, ubåtar i hamn, ytflottan på patrull i basen.
    for (const f of active) goHome(state, f, isSubFleet(state, f) ? "port" : "patrol");
    return;
  }

  // Ubåtar: räd där fiendens last är störst och fiendens ytflotta svag.
  const traffic = enemyTraffic(state, tag);
  const taken = new Map<ProvinceId, number>();
  for (const f of active.filter((x) => isSubFleet(state, x))) {
    let best: ProvinceId | null = null, bv = 0;
    for (const [z, km] of inRange(state, f)) {
      const v = traffic.get(z) ?? 0;
      if (v <= 0 || enemyPower(state, tag, z) > CONTROL_MIN * 3) continue;
      // Spridning: varje flotta som redan rädar zonen halverar dess värde; närmare är bättre.
      const score = (v / (1 + km / 2000)) * 0.5 ** (taken.get(z) ?? 0);
      if (score > bv) {
        bv = score;
        best = z;
      }
    }
    if (best) {
      taken.set(best, (taken.get(best) ?? 0) + 1);
      send(state, f, best, "raid");
    } else goHome(state, f, "port");
  }

  const surface = active.filter((x) => !isSubFleet(state, x)).sort((a, b) => surfacePower(state, b) - surfacePower(state, a));

  planRebasing(state, tag, surface);
  for (let i = surface.length - 1; i >= 0; i--) if (rebasing(state, surface[i]!)) surface.splice(i, 1);

  // Täckning av landstigningar: de starkaste flottorna inom räckhåll går till zonen tills de är
  // klart starkare än fienden där.
  for (const op of state.seaOps ?? []) {
    if (op.nation !== tag || op.kind !== "invade" || !op.zone) continue;
    // Eskorten samlas först i lastningshamnen och går med i landstigningsflottan (amphibai.ts).
    const convoy = state.fleets?.[op.fleet];
    if (convoy && op.stage === "gather") {
      let lack = escortNeed(state, op, convoy) - surfacePower(state, convoy);
      for (let i = 0; i < surface.length && lack > 0; ) {
        const f = surface[i]!;
        const km = reachDistances(state, op.port, f.owner).get(f.base) ?? (f.base === op.port ? 0 : Infinity);
        if (km > fleetRange(state, f) || (f.location !== op.port && !findSeaPath(state, f, op.port))) {
          i++;
          continue;
        }
        lack -= surfacePower(state, f);
        send(state, f, op.port, "patrol");
        surface.splice(i, 1);
      }
    }
    const need = COVER_ODDS * enemyPower(state, tag, op.zone);
    let have = 0;
    for (let i = 0; i < surface.length && have < need; ) {
      const f = surface[i]!;
      if (!inRange(state, f).has(op.zone)) {
        i++;
        continue;
      }
      have += surfacePower(state, f);
      send(state, f, op.zone, "patrol");
      surface.splice(i, 1);
    }
  }

  // Eskort: om egna sjövägar har förluster, flottan bäst på ubåtsjakt (inte den starkaste) skyddar.
  const threat = new Map<ProvinceId, number>();
  for (const t of state.trades ?? []) {
    if (t.importer !== tag || t.route !== "sea" || !t.lost) continue;
    const route = seaRoute(state, t.exporter, t.importer) ?? [];
    for (const z of route) {
      let raid = 0;
      for (const [o, r] of Object.entries(state.seaControl?.[z]?.raid ?? {})) if (atWar(state, tag, o)) raid += r;
      if (raid > 0) threat.set(z, (threat.get(z) ?? 0) + raid * t.amount);
    }
  }
  // Trupptransporterna: zoner längs vägen med fiendens ubåtar väger tyngst.
  const hunters = new Map<ProvinceId, number>();
  for (const f of Object.values(state.fleets ?? {})) if (atWar(state, tag, f.owner) && isSeaZone(state, f.location) && isSubFleet(state, f)) hunters.set(f.location, (hunters.get(f.location) ?? 0) + f.ships.length);
  for (const op of state.seaOps ?? []) {
    const f = op.nation === tag ? state.fleets?.[op.fleet] : undefined;
    if (!f) continue;
    const ahead = f.path.length ? [f.location, ...f.path] : isSeaZone(state, f.location) ? [f.location] : (findSeaPath(state, f, op.zone ?? op.target) ?? []);
    for (const z of ahead) if (isSeaZone(state, z) && hunters.has(z)) threat.set(z, (threat.get(z) ?? 0) + TROOP_ESCORT_WEIGHT * hunters.get(z)! * Math.max(1, op.units.length));
  }
  const escorts = new Set<string>();
  if (threat.size > 0) {
    const maxEscorts = Math.max(1, Math.floor(surface.length * ESCORT_SHARE));
    const candidates = surface.slice(1).filter((f) => escortValue(state, f) > 0);
    candidates.sort((a, b) => escortValue(state, b) - escortValue(state, a));
    for (const f of candidates) {
      const reach = inRange(state, f);
      const zone = [...threat].filter(([z]) => reach.has(z)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
      if (!zone) continue;
      escorts.add(f.id);
      send(state, f, zone, "escort");
      // Nästa grupp tar en annan zon om hotet där är minst hälften så stort.
      threat.set(zone, threat.get(zone)! / 2);
      if (escorts.size >= maxEscorts) break;
    }
  }

  // Ytflottan: anfall mot klart svagare fiender till sjöss inom räckhåll, annars hem på patrull.
  const targets = enemyFleetsAtSea(state, tag);
  const engaged = new Set<string>();
  for (const f of surface) {
    if (escorts.has(f.id)) continue;
    const power = surfacePower(state, f);
    const reach = inRange(state, f);
    let best: Fleet | null = null, bd = Infinity;
    for (const e of targets) {
      if (engaged.has(e.id)) continue;
      const km = reach.get(e.location);
      if (km === undefined || km > SORTIE_KM) continue;
      // Hela fiendesidans kraft i zonen räknas: flottorna där och de som binder zonen från hamn.
      let atSea = 0;
      for (const o of targets) if (o.location === e.location) atSea += surfacePower(state, o);
      const foe = Math.max(atSea, enemyPower(state, tag, e.location));
      if (power < Math.max(SORTIE_ODDS * foe, 1)) continue;
      if (km < bd) {
        bd = km;
        best = e;
      }
    }
    if (best) {
      engaged.add(best.id);
      send(state, f, best.location, "patrol");
    } else goHome(state, f, "patrol");
  }
}

/** Önskad sammansättning (andel av fartygen) för en sjömakt, i fred och krig. */
const FLEET_MIX: Record<"peace" | "war", Record<string, number>> = {
  peace: { capital: 0.15, carrier: 0.1, cruiser: 0.25, screen: 0.35, submarine: 0.15 },
  war: { capital: 0.08, carrier: 0.1, cruiser: 0.22, screen: 0.4, submarine: 0.2 },
};

/**
 * Typ för nästa fartyg (aiproduction.ts). Transporter först när lastförmågan är liten (sjö-
 * operationerna i amphibai.ts). En sjömakt bygger mot sammansättningen i FLEET_MIX (hangarfartyg
 * bara om den redan har sådana); andra bygger ubåtar mot fiendens sjöhandel och annars jagare.
 */
export function aiShipType(state: GameState, tag: NationTag, war: boolean): string | null {
  if (!state.shipTypes) return null;
  const can = (t: string) => !!state.shipTypes?.[t] && buildBlocker(state, tag, t) === null;
  const mine = Object.values(state.fleets ?? {}).filter((f) => f.owner === tag);
  const types: string[] = mine.flatMap((f) => f.ships.filter((sh) => sh.strength > 0).map((sh) => sh.type));
  const queuedTypes = economyOf(state, tag).queue.filter((q) => state.shipTypes?.[q.type]).map((q) => q.type);
  const perTransport = state.shipTypes.transport?.capacity ?? 1;
  const lift = mine.reduce((n, f) => n + fleetCapacity(state, f), 0) + queuedTypes.filter((t) => t === "transport").length * perTransport;
  const divisions = state.navalPowers?.includes(tag) ? Object.values(state.units).filter((u) => u.owner === tag).length : 0;
  const wantLift = Math.max(MIN_LIFT, oilCrisis(state, tag) ? CAMPAIGN_LIFT : 0, Math.round(divisions * NAVAL_POWER_LIFT_SHARE));
  if (war && lift < wantLift && can("transport")) return "transport";
  const all = [...types, ...queuedTypes];
  const role = (t: string) => state.shipTypes?.[t]?.role;
  if (!state.navalPowers?.includes(tag)) {
    const enemies = state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : []));
    const enemyTrade = (state.trades ?? []).some((t) => t.route === "sea" && enemies.includes(t.importer));
    const subs = all.filter((t) => role(t) === "submarine").length;
    // Mot fiendens sjöhandel: fyra ubåtar av fem fartyg (Tyskland byggde nästan inget annat).
    return [enemyTrade && subs < 4 * (all.length - subs + 1) ? "submarine" : null, "destroyer", "submarine"].find((t) => t && can(t)) ?? null;
  }
  const warships = all.filter((t) => role(t) !== "transport");
  const count = (r: string) => warships.filter((t) => role(t) === r).length;
  const mix = { ...FLEET_MIX[war ? "war" : "peace"] };
  // Fiendens ubåtar kräver fler eskorter; är fiendens ytflotta liten räcker det med färre stora skepp.
  if (war) {
    const foes = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
    let subs = 0, surface = 0, ownSurface = 0;
    for (const f of Object.values(state.fleets ?? {})) {
      for (const sh of f.ships) {
        const r = role(sh.type);
        if (f.owner === tag && r !== "submarine" && r !== "transport") ownSurface++;
        else if (foes.has(f.owner)) r === "submarine" ? subs++ : r !== "transport" && surface++;
      }
    }
    mix.screen! += Math.min(0.2, (0.2 * subs) / Math.max(1, warships.length));
    const need = Math.max(0.5, Math.min(1.5, surface / Math.max(1, ownSurface)));
    mix.capital! *= need;
    mix.carrier! *= Math.max(1, need);
  }
  const roles = Object.keys(mix)
    .filter((r) => r !== "carrier" || count("carrier") > 0)
    .sort((a, b) => count(a) / (warships.length + 1) - mix[a]! - (count(b) / (warships.length + 1) - mix[b]!));
  const byRole: Record<string, string[]> = {
    capital: ["battleship", "battlecruiser"],
    carrier: ["carrier"],
    cruiser: all.filter((t) => t === "light_cruiser").length <= all.filter((t) => t === "heavy_cruiser").length ? ["light_cruiser", "heavy_cruiser"] : ["heavy_cruiser", "light_cruiser"],
    screen: ["destroyer"],
    submarine: ["submarine"],
  };
  for (const r of roles) {
    const t = byRole[r]!.find(can);
    if (t) return t;
  }
  return null;
}

/** Varje dag: AI-nationernas flottor (nybyggena väljs i aiproduction.ts). */
export function runNavalAI(state: GameState) {
  if (!state.fleets || state.tick % 24 !== NAVAL_AI_HOUR) return;
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.humanNations.includes(tag) || state.capitulated.includes(tag)) continue;
    // Under en spelares militära kontroll: AI:n bygger fartyg men styr inte flottan.
    if (militaryAI(state, tag)) planNavy(state, tag);
  }
}

