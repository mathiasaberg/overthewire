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
 * - **Nybyggen:** i krig med en kuststat och med varv lägger AI:n ett fartyg i taget i kön
 *   (ubåt om nationen redan har ubåtar och fienden har sjöhandel, annars jagare) om
 *   industrin räcker till (minst MIN_IC_FOR_SHIPS).
 */
import { militaryAI } from "./cooperation.js";
import { seaOpFleets } from "./amphibai.js";
import { fleetCapacity } from "./landing.js";
import { atWar } from "./diplomacy.js";
import { baseDistances, fleetRange, isSeaZone, moveFleet, setFleetMission, shipTypeOf, shipyard } from "./naval.js";
import { queueProduction, economyOf } from "./production.js";
import { CONTROL_MIN, seaRoute } from "./seacontrol.js";
import { inSeaBattle } from "./seabattle.js";
import type { Fleet, GameState, NationTag, ProvinceId } from "./state.js";

export const SORTIE_KM = 900;
export const SORTIE_ODDS = 1.5;
export const REPAIR_BELOW = 60;
const READY_AT = 90;
export const MIN_IC_FOR_SHIPS = 40;
const NAVAL_AI_HOUR = 5;
/** Under så här många divisioners lastförmåga bygger AI:n transporter först. */
const MIN_LIFT = 3;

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
  for (const [z, km] of baseDistances(state, f.base)) if (km <= range && isSeaZone(state, z)) out.set(z, km);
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
  for (const f of fleets) {
    if (inSeaBattle(state, f) || f.retreating || (f.cargo?.length ?? 0) > 0 || inOps.has(f.id)) continue;
    if (isTransportFleet(state, f)) {
      if (isSeaZone(state, f.location)) goHome(state, f, "port");
      else if (f.mission !== "port") setFleetMission(state, tag, f.id, "port");
      continue;
    }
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

  // Eskort: om egna sjövägar har förluster, flottan bäst på ubåtsjakt (inte den starkaste) skyddar.
  let escort: Fleet | null = null;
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
  if (threat.size > 0) {
    const candidates = surface.slice(1).filter((f) => escortValue(state, f) > 0);
    candidates.sort((a, b) => escortValue(state, b) - escortValue(state, a));
    for (const f of candidates) {
      const reach = inRange(state, f);
      const zone = [...threat].filter(([z]) => reach.has(z)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
      if (!zone) continue;
      escort = f;
      send(state, f, zone, "escort");
      break;
    }
  }

  // Ytflottan: anfall mot klart svagare fiender till sjöss inom räckhåll, annars hem på patrull.
  const targets = enemyFleetsAtSea(state, tag);
  const engaged = new Set<string>();
  for (const f of surface) {
    if (f === escort) continue;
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

/** Ett fartyg i taget i kön när nationen är i krig med en kuststat och har varv och industri. */
function planShips(state: GameState, tag: NationTag) {
  const econ = economyOf(state, tag);
  if ((econ.ic ?? 0) < MIN_IC_FOR_SHIPS || !shipyard(state, tag)) return;
  const enemies = state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : []));
  const coastal = enemies.some((e) => Object.values(state.provinces).some((p) => p.controller === e && p.navalBase));
  if (!coastal) return;
  if (econ.queue.some((q) => state.shipTypes?.[q.type])) return;
  const hasSubs = Object.values(state.fleets ?? {}).some((f) => f.owner === tag && isSubFleet(state, f));
  const enemyTrade = (state.trades ?? []).some((t) => t.route === "sea" && enemies.includes(t.importer));
  // Transporter först om lastförmågan är liten (sjöoperationerna i amphibai.ts behöver dem).
  const lift = Object.values(state.fleets ?? {}).filter((f) => f.owner === tag).reduce((n, f) => n + fleetCapacity(state, f), 0);
  const type = lift < MIN_LIFT && state.shipTypes?.transport ? "transport" : hasSubs && enemyTrade ? "submarine" : "destroyer";
  if (state.shipTypes?.[type]) queueProduction(state, tag, type, 1);
}

/** Varje dag: AI-nationernas flottor. Nybyggen en gång i veckan. */
export function runNavalAI(state: GameState) {
  if (!state.fleets || state.tick % 24 !== NAVAL_AI_HOUR) return;
  const weekly = Math.floor(state.tick / 24) % 7 === 0;
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.humanNations.includes(tag) || state.capitulated.includes(tag)) continue;
    // Under en spelares militära kontroll: AI:n bygger fartyg men styr inte flottan.
    if (militaryAI(state, tag)) planNavy(state, tag);
    if (weekly && state.wars.some(([a, b]) => a === tag || b === tag)) planShips(state, tag);
  }
}

