/**
 * AI steg 3 (plan/design-ai.md): sjötransporter och landstigning.
 *
 * En gång per dag planerar varje AI-nation i krig med transportflottor *sjöoperationer*
 * (state.seaOps), en per transportflotta:
 *
 * - **Överskeppning** (ferry): divisioner som saknar landväg till fronten (öar, hemlandet för en
 *   ö-nation) skeppas till den egna eller allierade hamn som ligger närmast fronten. En del stannar
 *   hemma när huvudstaden ligger på samma ö (HOME_GUARD).
 * - **Landstigning** (invade): en fientlig kustprovins som inte kan nås över land, är svagt
 *   försvarad och har värde (segerpoäng, huvudstad, marinbas), i en havszon där fienden inte har
 *   sjöherravälde. Divisionerna samlas i en egen hamn, lastas och går iland via landing.ts.
 *
 * Operationens steg: samla (flottan till hamnen, divisionerna marscherar dit), lasta (högst
 * GATHER_DAYS dagars väntan), segla, lossa/landstiga, hem. Divisioner i en operation får inga
 * andra order av land-AI:n (ai.ts). Operationen avbryts om flottan försvinner eller tar för lång tid.
 */
import { atWar, hasAccess } from "./diplomacy.js";
import { isHostile } from "./diplomacy.js";
import { overseasArea, portLoad, type OverseasArea } from "./overseas.js";
import { disembark, embark, fleetCapacity, landingCraft, landingUnits, AMPHIBIOUS_FACTOR } from "./landing.js";
import { airDistanceKm } from "./air.js";
import { reachDistances, canDock, findSeaPath, fleetRange, isSeaZone, mergeFleets, moveFleet, nearestBase, setFleetMission, shipTypeOf, splitFleet } from "./naval.js";
import { findPath } from "./pathfinding.js";
import { frontDistances } from "./production.js";
import { surfacePower, zoneBalance } from "./seacontrol.js";
import { power } from "./combat.js";
import { TERRAIN_DEFENSE } from "./combat.js";
import { isDemocracy } from "./policy.js";
import { militaryAI } from "./cooperation.js";
import { masterOf } from "./puppets.js";
import { orderRail } from "./railway.js";
import { ownNeed, resourceBalance } from "./trade.js";
import type { Fleet, GameState, NationTag, Province, ProvinceId, SeaOp, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Timme på dygnet då sjöoperationerna planeras (efter flott-AI:n kl. 5). */
const AMPHIB_HOUR = 7;
/** Längsta väntan i hamnen på divisionerna innan flottan går med det som kommit. */
const GATHER_DAYS = 12;
/** En transportflotta utan uppdrag letar igen efter så här många dagar (planeringen är dyr). */
const RETRY_DAYS = 3;
/** En operation som inte är klar efter så här många dagar avbryts. */
const MAX_OP_DAYS = 60;
/** Andel av divisionerna på hemön som stannar hemma när huvudstaden ligger på en ö (Storbritannien,
 * Japan). BEF 1939–40 var ungefär en fjärdedel av den brittiska armén i Storbritannien. */
const HOME_GUARD = 0.75;
/** Hemmaförsvaret när ingen fiende står inom HOME_THREAT_KM från huvudstaden (USA 1942). */
const HOME_GUARD_SAFE = 0.2;
const HOME_THREAT_KM = 1200;
/** Ett örike (hemlandet högst så här många provinser) i krig med en sjömakt håller kvar denna andel av armén. */
const ISLAND_HOME_MAX = 90;
const ISLAND_GUARD = 0.15;
/** Landstigning: andel av fiendens förband i grannprovinserna som räknas in i försvaret. */
const NEAR_ENEMY = 0.5;
/** Landstigning i en stormakts hemland (IC över detta) räknar med reserver bakom kusten. */
const HOMELAND_IC = 40;
const HOMELAND_RESERVE = 20;
/** Landstigning: minst så här många divisioner (eller hela lastförmågan om den är mindre). */
const MIN_INVADE = 3;
/** Landstigning: högst så här långt från en egen hamn (km). */
const MAX_INVADE_KM = 1500;
/** Mot fiendens avlägsna öar och kolonier når en sjömakt längre (Salomonöarna, Marianerna). */
const MAX_ISLAND_KM = 5200;
/** Uppmarschhamnens värde halveras på detta avstånd från fiendens huvudstad. */
const CAPITAL_PULL_KM = 2000;
/**
 * Demokratierna landstiger först när de är säkra på att bli kvar (Normandie 1944, inte 1942): det
 * som kan sättas iland på två veckor ska hålla mot fiendens reserver inom RESERVE_HOPS steg och en
 * del av dem längre bort (de kommer med tåg). Mot fastlandet krävs en uppmarschhamn i närheten.
 */
const RESERVE_HOPS = 6;
const ASSURED_RATIO = 1.3;
const DISTANT_RESERVES = 0.1;
const FOLLOW_UP_WAVES = 2;
/** Mot reserver större än så här (ungefär fem divisioner) krävs en hamn vid målet, och ett brohuvud i taget. */
const SERIOUS_RESERVES = 25;
/** Flottor inom detta avstånd (km sjöväg) kan täcka en landstigning; så mycket starkare ska de vara. */
const COVER_KM = 3000;
const COVER_ODDS = 1.5;
const ESCORT_ODDS = 1.2;
const THREAT_KM = 2000;
/** Så många divisioner på en ö utan hamn hämtas därifrån. */
const BEACH_MIN = 3;
/** En etapp åt rätt håll ska vara minst så här mycket närmare (km sjöväg). */
const CLOSER_KM = 1000;
/** Landstigning: mål värda minst så här mycket (huvudstad, stora städer) tas med risk. */
const BOLD_VALUE = 8;
/** Sjövägen är för farlig när fiendens sjömakt i zonen är så här många gånger vår (zoneBalance). */
const OVERWHELMING = 6;
/**
 * Södra gruppen: en sjömakt som också har en landfront tar divisioner därifrån till svagt försvarade
 * mål på andra sidan havet, högst denna andel av armén och bara så många som fronten kan avvara
 * (Japan 1941: elva divisioner av femtio gick söderut, resten stod kvar i Kina och Manchuriet).
 */
const EXPEDITION_SHARE = 0.25;
/** Värdet av en råvarukälla för landstigningen (per enhet och dag), när nationen har brist respektive gott om den. */
const RESOURCE_VALUE = { oil: 4, rare: 2, ore: 0.8, coal: 0.2 } as const;
const PLENTY_FACTOR = 0.2;
const PLENTY_DAYS = 540;
/** Transportflottan delas när landstigningen lämnar minst så här många lastplatser tomma. */
const SPLIT_SPARE = 2;
/** Längre än så här många steg till hamnen: med tåg om det går. */
const RAIL_HOPS = 5;

/** Överskeppning: ett steg till sjöss väger så här mycket mot ett steg på land till fronten. */
const FERRY_SEA_WEIGHT = 0.7;
/** Landstigning: lastens anfallskraft (med straffet för anfall från havet) mot försvaret. */
const INVADE_RATIO = 1.3;
/** Landstigning: divisioner som får hämtas till hamnen från högst så här många steg bort. */
const GATHER_HOPS = 4;
/** Landstigning: så många av de bästa målen prövas mot hamnarna. */
const INVADE_CANDIDATES = 12;

/**
 * Invasionsstyrkan: när så många lediga divisioner står i uppmarschhamnarna (utöver hemmaförsvaret)
 * samlas transporter till en flotta som bär INVASION_LIFT divisioner, och landstigning går före
 * överskeppning. Förr skeppade varje transportflottilj en division i taget till Storbritannien och
 * 180 amerikanska divisioner stod där 1944 utan att landstiga.
 */
const STAGED_ENOUGH = 10;
/** Uppmarschen gäller fiender med minst denna andel av den starkaste fiendens industri. */
const MAJOR_FOE_SHARE = 0.5;
const INVASION_LIFT = 12;
/** Uppmarschön behåller denna andel av sina divisioner hemma när huvudstaden ligger där, högst MAX. */
const STAGING_GUARD = 0.4;
const STAGING_GUARD_MAX = 15;
/** Ett brohuvud fylls på medan det ligger så här nära fronten (steg) och har färre divisioner än så. */
const BEACH_HOPS = 2;
const BEACH_STACK = 12;

const transportsOf = (state: GameState, f: Fleet) =>
  f.ships.length > 0 && f.ships.every((s) => shipTypeOf(state, s)?.role === "transport");

/** Felsökning: sätts av provskript för att se varför en nation inte planerar (null = av). */
export const amphibDebug: { tag: string | null; log: (msg: string) => void } = { tag: null, log: () => {} };

/** Divisioner som hör till en sjöoperation (land-AI:n lämnar dem i fred). */
export function seaOpUnits(state: GameState): Set<UnitId> {
  const s = new Set<UnitId>();
  for (const op of state.seaOps ?? []) for (const id of op.units) s.add(id);
  return s;
}

/** Flottor i en sjöoperation (flott-AI:n lämnar dem i fred). */
export function seaOpFleets(state: GameState): Set<string> {
  return new Set((state.seaOps ?? []).map((o) => o.fleet));
}

/** Erövrat eller annekterat land: varken kärnland eller egen koloni. */
const foreign = (p: Province | undefined, tag: NationTag) => !!p && p.controller === tag && (p.owner !== tag || (p.core !== undefined && p.core !== tag));

/** En liten ö: högst två landprovinser hänger ihop. */
function isIsland(state: GameState, id: ProvinceId): boolean {
  const ns = state.provinces[id]?.neighbors.filter((n) => state.provinces[n]) ?? [];
  return ns.length === 0 || (ns.length === 1 && state.provinces[ns[0]!]!.neighbors.filter((n) => state.provinces[n]).length === 1);
}

/** Antal steg genom eget land från `from` (BFS). */
function landHops(state: GameState, tag: NationTag, from: ProvinceId): Map<ProvinceId, number> {
  const dist = new Map<ProvinceId, number>();
  if (!state.provinces[from]) return dist; // till sjöss (landstiger)
  dist.set(from, 0);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    for (const n of state.provinces[queue[i]!]!.neighbors) {
      const c = state.provinces[n]?.controller;
      if (dist.has(n) || !c || (c !== tag && !hasAccess(state, tag, c))) continue;
      dist.set(n, dist.get(queue[i]!)! + 1);
      queue.push(n);
    }
  }
  return dist;
}

/**
 * Är sjövägen för flottan från `from` till `to` säker nog? Ingen fientlig ytflotta till sjöss i
 * zonerna längs vägen just nu, och ingen zon där fienden har ett förkrossande sjöherravälde
 * (OVERWHELMING gånger vår egen styrka). Flottor i hamn räknas inte: Weserübung gick under näsan på
 * Royal Navy, som låg i Scapa Flow.
 */
function safePath(state: GameState, f: Fleet, from: ProvinceId, to: ProvinceId, bold = false, cover = 0): ProvinceId[] | null {
  const probe: Fleet = { ...f, location: from, base: isSeaZone(state, from) ? f.base : from, path: [] };
  const path = findSeaPath(state, probe, to);
  if (!path) return null;
  const danger = enemyAtSea(state, f.owner);
  const bad = (z: ProvinceId): boolean => {
    const bal = zoneBalance(state, z, f.owner);
    // Behärskar vi själva zonen går konvojen fram trots fiendens flottor där. Ett djärvt företag
    // (fiendens huvudstad, Weserübung) tar risken med fientliga flottor till sjöss.
    const own = Math.max(bal.own, cover);
    if (danger.has(z) && !bold && own < bal.enemy * 1.5) return true;
    return bal.enemy > OVERWHELMING * (bold ? 3 : 1) * Math.max(1, own);
  };
  if (!path.some((z) => isSeaZone(state, z) && bad(z))) return path;
  // Närmaste vägen är farlig: gå runt (Honolulu–Taiwan söder om Marianerna).
  const known = new Map<ProvinceId, boolean>();
  return findSeaPath(state, probe, to, (z) => {
    let b = known.get(z);
    if (b === undefined) known.set(z, (b = z !== from && bad(z)));
    return b;
  });
}

/** Ytstridskraften nationen kan sända till zonen från sina baser. Flottorna kan inte vara överallt, därav COVER_ODDS. */
const coverCache = new WeakMap<GameState, { tick: number; by: Map<string, number> }>();
function coverPower(state: GameState, tag: NationTag, zone: ProvinceId): number {
  let c = coverCache.get(state);
  if (!c || c.tick !== state.tick) coverCache.set(state, (c = { tick: state.tick, by: new Map() }));
  const key = `${tag}:${zone}`;
  let n = c.by.get(key);
  if (n === undefined) {
    n = 0;
    for (const f of Object.values(state.fleets ?? {})) {
      if (f.owner !== tag || f.retreating || (reachDistances(state, f.base, tag).get(zone) ?? Infinity) > Math.min(COVER_KM, fleetRange(state, f))) continue;
      n += surfacePower(state, f);
    }
    c.by.set(key, n);
  }
  return n;
}

/**
 * Eskorten en landstigningsflotta behöver: mer än den starkaste fientliga flottan med bas inom
 * räckhåll av målet, också när den för tillfället ligger i hamn eller är ute.
 */
export function escortNeed(state: GameState, op: SeaOp, f: Fleet): number {
  if (op.kind !== "invade" || !op.zone) return 0;
  const at = new Map<ProvinceId, number>();
  for (const e of Object.values(state.fleets ?? {})) {
    if (!atWar(state, f.owner, e.owner) || (reachDistances(state, op.zone, e.owner).get(e.base) ?? Infinity) > THREAT_KM) continue;
    const p = surfacePower(state, e);
    if (p > 0) at.set(e.base, (at.get(e.base) ?? 0) + p);
  }
  return ESCORT_ODDS * Math.max(0, ...at.values());
}

/**
 * Egna stridsfartyg med flottan, eller redan i eller på väg till målets havszon. En eskort räcker för
 * flera landstigningar där (förr väntade småkonvojerna tills de lossade igen, hela kriget igenom).
 */
function coverGoing(state: GameState, op: SeaOp, f: Fleet): number {
  let sum = surfacePower(state, f);
  for (const x of Object.values(state.fleets ?? {})) {
    if (x.owner !== f.owner || x.id === f.id) continue;
    const sameOp = state.seaOps?.some((o) => o.fleet === x.id && o.kind === "invade" && o.zone === op.zone);
    if (sameOp || x.location === op.zone || x.path[x.path.length - 1] === op.zone) sum += surfacePower(state, x);
  }
  return sum;
}

/** Stridsgrupper i lastningshamnen går med i landstigningsflottan tills eskorten räcker (flott-AI:n sänder dem dit). */
function joinEscorts(state: GameState, op: SeaOp, f: Fleet) {
  const need = escortNeed(state, op, f);
  if (need <= 0 || surfacePower(state, f) >= need) return;
  const inOps = seaOpFleets(state);
  const groups = Object.values(state.fleets ?? {})
    .filter((x) => x.owner === f.owner && x.id !== f.id && x.location === f.location && x.path.length === 0 && !x.retreating && !x.cargo?.length && !inOps.has(x.id) && fleetCapacity(state, x) === 0 && surfacePower(state, x) > 0)
    .sort((a, b) => surfacePower(state, b) - surfacePower(state, a) || a.id.localeCompare(b.id));
  for (const g of groups) {
    if (surfacePower(state, f) >= need) break;
    mergeFleets(state, f.owner, g.id, f.id);
  }
}

/** Ger flottan order, längs en säker väg om det finns någon. */
function sail(state: GameState, tag: NationTag, id: string, to: ProvinceId): string | null {
  const err = moveFleet(state, tag, id, to);
  if (err) return err;
  const f = state.fleets![id]!;
  const path = safePath(state, f, f.location, to);
  if (path?.length && path[0] === f.path[0]) f.path = path;
  else if (path?.length) {
    f.path = path;
    f.progress = 0;
  }
  return null;
}

/** Zoner där en fientlig ytflotta ligger till sjöss (cache per tick). */
const atSeaCache = new WeakMap<GameState, { tick: number; byTag: Map<NationTag, Set<ProvinceId>> }>();
function enemyAtSea(state: GameState, tag: NationTag): Set<ProvinceId> {
  let c = atSeaCache.get(state);
  if (!c || c.tick !== state.tick) atSeaCache.set(state, (c = { tick: state.tick, byTag: new Map() }));
  let s = c.byTag.get(tag);
  if (!s) {
    s = new Set();
    for (const f of Object.values(state.fleets ?? {})) {
      if (!isSeaZone(state, f.location) || !atWar(state, tag, f.owner) || transportsOf(state, f)) continue;
      if (f.ships.some((x) => x.strength > 0 && shipTypeOf(state, x)?.role !== "submarine")) s.add(f.location);
    }
    c.byTag.set(tag, s);
  }
  return s;
}

function idleUnit(state: GameState, u: Unit, busy: Set<UnitId>, fighting: Set<UnitId>): boolean {
  return !u.rail && !u.landing && !u.airdrop && u.path.length === 0 && !busy.has(u.id) && !fighting.has(u.id);
}

function walkTo(state: GameState, u: Unit, to: ProvinceId): boolean {
  if (u.location === to) return true;
  const path = findPath(state, u, to, { friendlyOnly: true });
  if (path && path.length > RAIL_HOPS && orderRail(state, u.owner, u.id, to) === null) return true;
  if (!path?.length) return false;
  u.path = path;
  u.progress = 0;
  return true;
}

/** Vad provinsens råvaror är värda för nationen: mest det den har brist på. */
function resourceValue(state: GameState, tag: NationTag, p: Province): number {
  let v = 0;
  for (const r of ["oil", "rare", "ore", "coal"] as const) {
    const n = p.resources?.[r] ?? 0;
    if (n <= 0) continue;
    const need = ownNeed(state, tag, r), stock = state.economy?.[tag]?.stock?.[r] ?? 0;
    const plenty = need <= 0 || (stock > need * PLENTY_DAYS && resourceBalance(state, tag, r) >= 0);
    v += n * RESOURCE_VALUE[r] * (plenty ? PLENTY_FACTOR : 1);
  }
  return v;
}

/** Oljan räcker kortare än så här många dagar, med underskott: sjömakten söker egna källor. */
const OIL_CRISIS_DAYS = 540;
/**
 * Oljekris: en sjömakt som förbrukar mer olja än den får och vars lager är på väg att ta slut (Japan
 * efter embargot). Då planeras ett fälttåg mot fiendens oljefält (planOps) och transporter byggs (navalai.ts).
 */
export function oilCrisis(state: GameState, tag: NationTag): boolean {
  if (!state.navalPowers?.includes(tag)) return false;
  const need = ownNeed(state, tag, "oil");
  return need > 0.5 && resourceBalance(state, tag, "oil") < 0 && (state.economy?.[tag]?.stock?.oil ?? 0) < need * OIL_CRISIS_DAYS;
}
/** Oljefältens baser: hamnar inom detta avstånd öppnar vägen dit (Singapore, Manila) och är värda mer. */
const CAMPAIGN_KM = 2200;
const CAMPAIGN_PORT_VALUE = 6;
const CAMPAIGN_MIN_VALUE = 2;
/** I fälttåget får så här stor andel av armén stå på andra sidan havet, och minst så stor avvaras från huvudfronten. */
const CAMPAIGN_SHARE = 0.4;
const CAMPAIGN_MIN_SPARE = 0.15;
/**
 * Krigsskådeplatsen: en nation skickar ingen armé längre från huvudstaden än FAR_THEATRE_KM, om inte
 * eget land (eller en lydstats) ligger inom NEAR_OWN_KM. Förr låg Japans transportflotta i Flensburg
 * och på Kos när kriget i Stilla havet började.
 */
const FAR_THEATRE_KM = 7000;
const NEAR_OWN_KM = 3000;
/** En stormakt har inga reserver bakom en kust längre bort än så från sin huvudstad (Malaya). */
const RESERVES_KM = 4000;

/** Nästa id för en operation. */
function nextOpId(state: GameState): string {
  state.nextSeaOp = (state.nextSeaOp ?? 0) + 1;
  return `op${state.nextSeaOp}`;
}

/** Driver de pågående operationerna ett steg. */
function progressOps(state: GameState, events: SimEvent[]) {
  const keep: SeaOp[] = [];
  for (const op of state.seaOps ?? []) {
    const f = state.fleets?.[op.fleet];
    const age = (state.tick - op.since) / 24;
    // Divisioner som inte längre finns (förlorade, ombord) räknas bort ur listan.
    op.units = op.units.filter((id) => state.units[id] || f?.cargo?.some((c) => c.id === id));
    if (!f || f.owner !== op.nation || state.capitulated.includes(op.nation)) continue;
    const done = () => {
      if (isSeaZone(state, f.location)) {
        const home = nearestBase(state, f.owner, f.location);
        if (home) sail(state, f.owner, f.id, home);
      }
      setFleetMission(state, f.owner, f.id, "port");
    };
    if (age > MAX_OP_DAYS && op.stage !== "land") {
      // Avbryt: lasten går iland där flottan ligger om det är en hamn.
      if (f.cargo?.length && !isSeaZone(state, f.location)) disembark(state, f.owner, f.id, f.location, events);
      if (!f.cargo?.length) {
        done();
        continue;
      }
    }
    if (op.stage === "gather") {
      const berth = op.pickup ?? op.port;
      if (f.location !== berth) {
        if (f.path.length === 0 && sail(state, f.owner, f.id, berth) !== null) continue; // når inte hamnen
        keep.push(op);
        continue;
      }
      if (op.kind === "invade") joinEscorts(state, op, f);
      const here = op.units.filter((id) => state.units[id]?.location === op.port);
      const room = fleetCapacity(state, f) - (f.cargo?.length ?? 0);
      if (here.length && room > 0) embark(state, f.owner, f.id, here.slice(0, room));
      const aboard = f.cargo?.length ?? 0;
      const waiting = op.units.filter((id) => state.units[id]).length;
      if (aboard > 0 && (waiting === 0 || aboard >= fleetCapacity(state, f) || age >= GATHER_DAYS)) {
        // Segla: hamnen för överskeppning, havszonen för landstigning.
        const dest = op.kind === "ferry" ? op.target : op.zone!;
        // Kan flottan täcka landstigningen väntar konvojen tills täckningen är på plats.
        const sea = op.zone ? zoneBalance(state, op.zone, f.owner) : null;
        const uncovered = op.kind === "invade" && !!sea && coverPower(state, f.owner, op.zone!) >= COVER_ODDS * Math.max(sea.enemy, escortNeed(state, op, f))
          && coverGoing(state, op, f) < escortNeed(state, op, f);
        if (uncovered || !safePath(state, f, f.location, dest, op.kind === "invade") || sail(state, f.owner, f.id, dest) !== null) {
          if (age < GATHER_DAYS * 2) keep.push(op);
          else {
            disembark(state, f.owner, f.id, f.location, events);
            done();
          }
          continue;
        }
        // De som inte hann fram släpps.
        op.units = op.units.filter((id) => !state.units[id]);
        op.stage = "sail";
      } else if (aboard === 0 && waiting === 0) {
        done();
        continue;
      }
      keep.push(op);
      continue;
    }
    if (op.stage === "sail") {
      // Tom förflyttning till uppmarschhamnen (utan operation kallade flott-AI:n hem den varje dag).
      if (op.kind === "ferry" && op.units.length === 0 && !f.cargo?.length && f.location !== op.target && age <= MAX_OP_DAYS) {
        if (f.path.length > 0 || sail(state, f.owner, f.id, op.target) === null) keep.push(op);
        continue;
      }
      if (!f.cargo?.length) {
        done();
        continue;
      }
      if (f.path.length > 0) {
        keep.push(op);
        continue;
      }
      const dest = op.kind === "ferry" ? op.target : op.zone!;
      if (f.location !== dest) {
        if (sail(state, f.owner, f.id, dest) === null) keep.push(op);
        else {
          if (!isSeaZone(state, f.location)) disembark(state, f.owner, f.id, f.location, events);
          done();
        }
        continue;
      }
      const err = disembark(state, f.owner, f.id, op.target, events);
      if (err) {
        // Kusten går inte att nå (t.ex. storm): vänta, men inte för evigt.
        if (age < MAX_OP_DAYS) keep.push(op);
        else done();
        continue;
      }
      // Fler ombord än farkosterna räckte till: resten går iland när de är lediga igen.
      if (f.cargo?.length && age < MAX_OP_DAYS) {
        keep.push(op);
        continue;
      }
      op.stage = op.kind === "invade" ? "land" : "return";
      if (op.stage === "return") {
        done();
        continue;
      }
      keep.push(op);
      continue;
    }
    if (op.stage === "land") {
      if (landingUnits(state, f).length > 0) {
        keep.push(op);
        continue;
      }
      done();
      continue;
    }
  }
  state.seaOps = keep;
}

/** Planerar nya operationer för nationen med lediga transportflottor i hamn. */
function planOps(state: GameState, tag: NationTag, fighting: Set<UnitId>, events: SimEvent[]) {
  const opFleets = seaOpFleets(state);
  // Flottor med last men utan operation (en landstigning som slogs tillbaka eller avbröts): hem och
  // lossa. Förr låg de kvar i hamnen med trupperna ombord, och hela invasionsflottan var borta.
  for (const f of Object.values(state.fleets ?? {})) {
    if (f.owner !== tag || !f.cargo?.length || opFleets.has(f.id) || fleetCapacity(state, f) === 0 || f.path.length > 0 || landingUnits(state, f).length > 0) continue;
    if (!isSeaZone(state, f.location)) disembark(state, tag, f.id, f.location, events);
    else {
      const port = nearestBase(state, tag, f.location);
      if (port) sail(state, tag, f.id, port);
    }
  }
  // Landstigningsflottor med eskort delas upp igen i hamnen när operationen är över.
  for (const id of Object.keys(state.fleets ?? {}).sort()) {
    const f = state.fleets![id]!;
    if (f.owner !== tag || opFleets.has(id) || f.cargo?.length || isSeaZone(state, f.location) || f.path.length > 0 || transportsOf(state, f) || fleetCapacity(state, f) === 0) continue;
    splitFleet(state, tag, id, f.ships.filter((s) => shipTypeOf(state, s)?.role !== "transport").map((s) => s.id), `${f.name} escort`);
  }
  const fleets = Object.keys(state.fleets ?? {})
    .sort()
    .map((id) => state.fleets![id]!)
    .filter((f) => f.owner === tag && transportsOf(state, f) && !opFleets.has(f.id) && !f.cargo?.length && !isSeaZone(state, f.location) && f.path.length === 0 && fleetCapacity(state, f) > 0)
    // En flotta som inte hittade något att göra försöker igen först efter RETRY_DAYS.
    .filter((f) => (state.seaOpRetry?.[f.id] ?? 0) <= state.tick);
  if (amphibDebug.tag === tag) amphibDebug.log(`${state.tick} lediga transportflottor: ${fleets.map((f) => f.id).join(",") || "inga"}`);
  if (fleets.length === 0) return;
  const toFront = frontDistances(state, tag);
  const busy = seaOpUnits(state);
  const own = Object.values(state.units).filter((u) => u.owner === tag).sort((a, b) => a.id.localeCompare(b.id));
  const ownAt = new Set(own.map((u) => u.location));
  const hopCache = new Map<ProvinceId, Map<ProvinceId, number>>();
  const hopsFrom = (port: ProvinceId) => {
    let h = hopCache.get(port);
    if (!h) hopCache.set(port, (h = landHops(state, tag, port)));
    return h;
  };
  // Hamnar som lånade divisioner, och egna i allierat land på väg mellan två fronter (Aden),
  // kan marschera till.
  const lentAt = new Set<ProvinceId>();
  for (const u of own) if (u.lentFrom || (state.provinces[u.location] && state.provinces[u.location]!.controller !== tag)) for (const id of hopsFrom(u.location).keys()) if (state.provinces[id]?.navalBase) lentAt.add(id);
  const enemyByProv = new Map<ProvinceId, Unit[]>();
  for (const e of Object.values(state.units)) if (atWar(state, tag, e.owner)) (enemyByProv.get(e.location) ?? enemyByProv.set(e.location, []).get(e.location)!).push(e);
  // Uppmarschhamnar: vänliga hamnar inom MAX_INVADE_KM från fiendens kust, för den som saknar
  // landväg till fronten (USA:s armé till Storbritannien 1942–44, och därifrån landstigning).
  // Bara mot fiender som betyder något: annars samlades hela armén mot Italiens sista by i stället
  // för att gå vidare till Japan.
  const foes = [...new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])))];
  const foeIc = (t: NationTag) => state.economy?.[t]?.ic ?? 0;
  const strongest = Math.max(0, ...foes.map(foeIc));
  const major = new Set(foes.filter((t) => foeIc(t) >= strongest * MAJOR_FOE_SHARE));
  const enemyCoast = [...new Set(Object.values(state.seaZones ?? {}).flatMap((z) => z.coasts))].filter((id) => major.has(state.provinces[id]?.controller ?? ""));
  const stagingCache = new Map<ProvinceId, number>();
  const coastKm = (id: ProvinceId) => {
    let km = stagingCache.get(id);
    if (km === undefined) stagingCache.set(id, (km = enemyCoast.reduce((m, c) => Math.min(m, airDistanceKm(state, id, c)), Infinity)));
    return km;
  };
  const friendlyPort = (id: ProvinceId) => {
    const p = state.provinces[id]!;
    return !!p.navalBase && canDock(state, tag, id) && !isHostile(state, tag, p);
  };
  const capitalAt = state.nations[tag]?.capital;
  const theatre = new Map<ProvinceId, boolean>();
  const ours = Object.keys(state.provinces).filter((id) => { const c = state.provinces[id]!.controller; return c === tag || masterOf(state, c) === tag; });
  const inTheatre = (id: ProvinceId) => {
    let ok = theatre.get(id);
    if (ok === undefined) theatre.set(id, (ok = !capitalAt || !state.provinces[capitalAt] || airDistanceKm(state, capitalAt, id) <= FAR_THEATRE_KM || ours.some((o) => airDistanceKm(state, o, id) <= NEAR_OWN_KM)));
    return ok;
  };
  // Oljekrisen: fiendens oljefält på andra sidan havet är fälttågets mål.
  const fields = oilCrisis(state, tag) ? Object.keys(state.provinces).filter((id) => (state.provinces[id]!.resources?.oil ?? 0) >= 0.3 && atWar(state, tag, state.provinces[id]!.controller) && inTheatre(id) && !toFront.has(id)) : [];
  const stagingPorts = Object.keys(state.provinces).filter((id) => friendlyPort(id) && inTheatre(id) && !toFront.has(id) && coastKm(id) <= MAX_INVADE_KM).sort();
  // Etapper: hur många sjöresor varje vänlig hamn ligger från en uppmarschhamn eller en hamn vid
  // fronten. Den som inte når fram i ett steg tar nästa hamn på vägen (Los Angeles–Honolulu–Manila).
  // Avstånden är sjövägen, inte fågelvägen (Inverness–Hongkong går inte över Sibirien).
  const seaKm = (a: ProvinceId, b: ProvinceId) => {
    const d = reachDistances(state, a, tag);
    return Math.min(...(state.provinces[b]?.seaZones ?? []).map((z) => d.get(z) ?? Infinity), Infinity);
  };
  const relay = new Map<ProvinceId, number>();
  const allPorts = Object.keys(state.provinces).filter(friendlyPort).sort();
  const relayRange = Math.min(...fleets.map((f) => fleetRange(state, f))) * 0.95;
  {
    let ring = allPorts.filter((id) => stagingPorts.includes(id) || toFront.has(id));
    for (const id of ring) relay.set(id, 0);
    while (ring.length) {
      const next: ProvinceId[] = [];
      for (const id of allPorts) if (!relay.has(id) && ring.some((r) => seaKm(r, id) <= relayRange)) next.push(id);
      for (const id of next) relay.set(id, relay.get(ring[0]!)! + 1);
      ring = next;
    }
  }
  const staged = new Set<ProvinceId>();
  for (const port of stagingPorts) for (const id of hopsFrom(port).keys()) staged.add(id);

  // Transportflottor i samma hamn slås ihop (upp till INVASION_LIFT divisioner).
  for (let i = 0; i < fleets.length; i++) {
    for (let j = fleets.length - 1; j > i; j--) {
      const a = fleets[i]!, b = fleets[j]!;
      if (a.location !== b.location || fleetCapacity(state, a) + fleetCapacity(state, b) > INVASION_LIFT) continue;
      if (mergeFleets(state, tag, b.id, a.id) === null) fleets.splice(j, 1);
    }
  }
  const home = state.nations[tag]?.capital;
  const waiting = own.filter((u) => idleUnit(state, u, busy, fighting) && staged.has(u.location) && !toFront.has(u.location));
  const guardAtHome = home && staged.has(home) ? Math.min(STAGING_GUARD_MAX, Math.ceil(waiting.length * STAGING_GUARD)) : 0;
  const invasion = waiting.length - guardAtHome >= STAGED_ENOUGH;
  // Hamnen där styrkan samlas: flest väntande divisioner inom GATHER_HOPS, sedan närmast fiendens kust.
  let base: ProvinceId | null = null;
  let gathered = 0;
  // Hellre en hamn mot fiendens hemland än en i utkanten av hans erövringar (Taiwan före Saigon).
  const foeCapitals = [...major].map((t) => state.nations[t]?.capital).filter((c): c is string => !!c && !!state.provinces[c]);
  const pull = (port: ProvinceId) => 1 / (1 + Math.min(...foeCapitals.map((c) => airDistanceKm(state, port, c)), 20000) / CAPITAL_PULL_KM);
  if (invasion) {
    let bs = 0;
    for (const port of [...stagingPorts].sort((a, b) => coastKm(a) - coastKm(b) || a.localeCompare(b))) {
      const hops = hopsFrom(port);
      const n = waiting.reduce((k, u) => k + ((hops.get(u.location) ?? 99) <= GATHER_HOPS ? 1 : 0), 0);
      // Bara en hamn som någon ledig transportflotta når (annars samlades 66 divisioner i Akaba).
      const score = (n + 1) * pull(port);
      if (score > bs && fleets.some((f) => f.location === port || (airDistanceKm(state, f.location, port) <= fleetRange(state, f) && safePath(state, f, f.location, port)))) {
        bs = score;
        gathered = n;
        base = port;
      }
    }
  }
  if (amphibDebug.tag === tag) amphibDebug.log(`${state.tick} uppmarsch: ${waiting.length} väntar (${guardAtHome} hemma), hamn ${base ?? "ingen"}, uppmarschhamnar ${stagingPorts.join(",")}`);
  // Lastförmåga som redan ligger i eller är på väg till hamnen, eller landstiger.
  let lift = 0;
  if (base) {
    for (const f of Object.values(state.fleets ?? {})) {
      if (f.owner !== tag || !transportsOf(state, f)) continue;
      const inv = state.seaOps?.some((o) => o.fleet === f.id && (o.kind === "invade" || (o.target === base && o.units.length === 0)));
      if (inv || (!opFleets.has(f.id) && (f.path.length ? f.path[f.path.length - 1] : f.location) === base)) lift += fleetCapacity(state, f);
    }
  }
  // Brohuvuden: egna eller vänliga kustprovinser vid en front, som en flotta kan nå från hamnen.
  const beaches = base
    ? Object.entries(state.seaZones ?? {}).flatMap(([zone, z]) => z.coasts.map((target) => ({ zone, target })))
        .filter(({ target }) => {
          const p = state.provinces[target];
          if (!p || isHostile(state, tag, p) || (toFront.get(target) ?? 99) > BEACH_HOPS) return false;
          if (!(p.controller === tag || hasAccess(state, tag, p.controller)) || airDistanceKm(state, base!, target) > MAX_INVADE_KM) return false;
          return own.filter((u) => u.location === target).length < BEACH_STACK;
        })
        .sort((a, b) => airDistanceKm(state, base!, a.target) - airDistanceKm(state, base!, b.target) || a.target.localeCompare(b.target) || a.zone.localeCompare(b.zone))
        .slice(0, INVADE_CANDIDATES)
    : [];

  // Divisioner som huvudfronten kan avvara (södra gruppen), och fronter på andra sidan havet som
  // behöver hjälp (Indokina 1942, när armén stod i Kina utan landväg dit).
  let spare = 0;
  let main: Map<ProvinceId, number> | null = null;
  const reliefs: { ports: ProvinceId[]; need: number }[] = [];
  if (state.navalPowers?.includes(tag)) {
    const capital = state.nations[tag]?.capital;
    const parts: { hops: Map<ProvinceId, number>; units: number; ours: number; theirs: number; ports: ProvinceId[]; foes: Set<NationTag> }[] = [];
    const starts = [...new Set([...own.map((u) => u.location), ...allPorts.filter((id) => state.provinces[id]!.controller === tag)])];
    for (const id of starts) if (state.provinces[id] && !parts.some((x) => x.hops.has(id))) parts.push({ hops: hopsFrom(id), units: 0, ours: 0, theirs: 0, ports: [], foes: new Set() });
    for (const x of parts) {
      const facing = new Set<ProvinceId>();
      for (const id of x.hops.keys()) if (toFront.get(id) === 0) for (const n of state.provinces[id]!.neighbors) facing.add(n);
      for (const id of facing) for (const e of enemyByProv.get(id) ?? []) { x.theirs += power(state, e, "attack"); x.foes.add(e.owner); }
      for (const u of own) if (x.hops.has(u.location)) { x.units++; x.ours += power(state, u, "defense"); }
      x.ports = allPorts.filter((id) => x.hops.has(id) && state.provinces[id]!.controller === tag);
    }
    const fronts = parts.filter((x) => x.theirs > 0 && x.units > 0).sort((a, b) => b.units - a.units);
    if (fronts[0]) {
      main = fronts[0].hops;
      const home = capital ? parts.find((x) => x.hops.has(capital)) : undefined;
      // På andra sidan havet: de som varken står hemma eller mot huvudfrontens fiende (Kanton hör till Kina).
      const near = parts.filter((x) => x === home || [...x.foes].some((t) => fronts[0]!.foes.has(t)));
      const overseas = own.filter((u) => busy.has(u.id) || !near.some((x) => x.hops.has(u.location))).length;
      const free = fronts[0].units * (1 - fronts[0].theirs / Math.max(1, fronts[0].ours));
      spare = Math.max(0, Math.floor(Math.min(own.length * (fields.length ? CAMPAIGN_SHARE : EXPEDITION_SHARE) - overseas, fields.length ? Math.max(free, fronts[0].units * CAMPAIGN_MIN_SPARE) : free)));
      const each = fronts[0].ours / fronts[0].units;
      for (const x of parts) if (x !== fronts[0] && x !== home && x.ports.length && x.theirs > x.ours) reliefs.push({ ports: x.ports, need: Math.ceil((x.theirs - x.ours) / Math.max(1, each)) });
      reliefs.sort((a, b) => b.need - a.need || a.ports[0]!.localeCompare(b.ports[0]!));
      if (amphibDebug.tag === tag) amphibDebug.log(`${state.tick} södra gruppen: ${spare} kan avvaras (front ${fronts[0].units}, ${fronts[0].ours.toFixed(0)} mot ${fronts[0].theirs.toFixed(0)}, ${overseas} på andra sidan havet), undsättning ${reliefs.map((x) => `${x.ports[0]}:${x.need}`).join(" ")}`);
    }
  }
  /** Lediga divisioner som huvudfronten kan avvara, de längst bak först. */
  const drawn = (hops: Map<ProvinceId, number>, skip: Set<UnitId>) =>
    spare > 0 && main
      ? own
          .filter((u) => !skip.has(u.id) && idleUnit(state, u, busy, fighting) && hops.has(u.location) && main!.has(u.location))
          .sort((a, b) => (toFront.get(b.location) ?? 99) - (toFront.get(a.location) ?? 99) || hops.get(a.location)! - hops.get(b.location)! || a.id.localeCompare(b.id))
          .slice(0, spare)
      : [];

  // Hamnkapacitet (overseas.ts): hur många divisioner till området bakom målet kan försörja, med
  // dem som redan är på väg avräknade. Hellre en ny landstigning än hundra divisioner genom Cherbourg.
  const areas: OverseasArea[] = [];
  const atHomeSea = new Set<ProvinceId>();
  const room = (target: ProvinceId) => {
    if (atHomeSea.has(target)) return Infinity;
    let a = areas.find((x) => x.provinces.has(target));
    if (!a) {
      const found = overseasArea(state, tag, target);
      if (!found) {
        atHomeSea.add(target);
        return Infinity;
      }
      areas.push((a = found));
    }
    let coming = 0;
    for (const o of state.seaOps ?? []) if (o.target && a.provinces.has(o.target)) for (const id of o.units) if (state.units[id] && !a.provinces.has(state.units[id]!.location)) coming += portLoad(state, state.units[id]!);
    return Math.floor(a.capacity - a.load - coming);
  };

  const cautious = isDemocracy(state, tag);
  const reserveCache = new Map<ProvinceId, number>();
  /** Fiendens anfallskraft inom RESERVE_HOPS steg från målet, mindre ju längre bort. */
  const reserves = (target: ProvinceId) => {
    let sum = reserveCache.get(target);
    if (sum !== undefined) return sum;
    sum = 0;
    const dist = new Map([[target, 0]]);
    const queue = [target];
    for (let i = 0; i < queue.length; i++) {
      const d = dist.get(queue[i]!)!;
      for (const e of enemyByProv.get(queue[i]!) ?? []) sum += power(state, e, "attack") * (d <= RESERVE_HOPS ? 1 - d / (RESERVE_HOPS + 2) : DISTANT_RESERVES);
      for (const n of state.provinces[queue[i]!]!.neighbors) if (!dist.has(n) && state.provinces[n] && atWar(state, tag, state.provinces[n]!.controller)) { dist.set(n, d + 1); queue.push(n); }
    }
    reserveCache.set(target, sum);
    return sum;
  };
  /** Är en demokrati säker nog på framgången? `ready` är divisionerna som kan följa efter. */
  const assured = (target: ProvinceId, port: ProvinceId, ready: Unit[], wave: number) => {
    const foe = reserves(target);
    const p = state.provinces[target]!;
    if (foe > SERIOUS_RESERVES) {
      if (seaKm(port, target) > MAX_INVADE_KM) return false;
      if (!p.navalBase && !p.neighbors.some((n) => state.provinces[n]?.navalBase && atWar(state, tag, state.provinces[n]!.controller))) return false;
      // Hellre fylla det brohuvud som finns än öppna ett till.
      if (beaches.some((b) => room(b.target) > 0)) return false;
    }
    const ours = ready.map((u) => power(state, u, "defense")).sort((a, b) => b - a).slice(0, wave * FOLLOW_UP_WAVES).reduce((s, x) => s + x, 0);
    if (amphibDebug.tag === tag) amphibDebug.log(`  ${target}: reserver ${foe.toFixed(0)}, vi ${ours.toFixed(0)} med ${ready.length} divisioner`);
    return ours >= foe * ASSURED_RATIO;
  };

  // Transporter på fel sida jorden går hem, i etapper: till den nåbara hamn som ligger närmast huvudstaden.
  if (capitalAt) {
    for (const f of [...fleets]) {
      if (inTheatre(f.location)) continue;
      const here = airDistanceKm(state, f.location, capitalAt);
      const ports = allPorts.map((id) => ({ id, km: airDistanceKm(state, id, capitalAt) })).filter((x) => x.km < here - CLOSER_KM).sort((x, y) => x.km - y.km || x.id.localeCompare(y.id));
      const step = ports.find((x) => seaKm(f.location, x.id) <= fleetRange(state, f) && safePath(state, f, f.location, x.id));
      if (step && sail(state, tag, f.id, step.id) === null) fleets.splice(fleets.indexOf(f), 1);
    }
  }

  for (const f of fleets) {
    const cap = fleetCapacity(state, f);
    // En landstigning tar högst så många divisioner som farkosterna sätter iland på en gång.
    const wave = Math.min(cap, landingCraft(state, tag).total);
    const atBase = !!base && f.location === base;
    // Först brohuvudet: divisionerna i uppmarschhamnen följer efter så länge där finns plats.
    if (atBase && beaches.length) {
      const hops = hopsFrom(base!);
      const units = waiting
        .filter((u) => !busy.has(u.id) && (hops.get(u.location) ?? 99) <= GATHER_HOPS)
        .sort((a, b) => hops.get(a.location)! - hops.get(b.location)! || a.id.localeCompare(b.id))
        .slice(0, wave);
      const spot = units.length ? beaches.find((b) => room(b.target) > 0 && safePath(state, f, base!, b.zone, true)) : undefined;
      const sent = spot ? units.slice(0, room(spot.target)).filter((u) => walkTo(state, u, base!)) : [];
      if (spot && sent.length) {
        for (const u of sent) busy.add(u.id);
        (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "invade", port: base!, zone: spot.zone, target: spot.target, units: sent.map((u) => u.id), stage: "gather", since: state.tick });
        continue;
      }
    }
    // Styrkan är utspridd på öar och kuster: hämta den till uppmarschhamnen (1945 stod tjugosex
    // divisioner på sex öar, och ingen av dem räckte till en landstigning).
    if (base && gathered < STAGED_ENOUGH) {
      const at = new Map<ProvinceId, Unit[]>();
      const baseHops = hopsFrom(base);
      for (const u of waiting) if (!busy.has(u.id) && (baseHops.get(u.location) ?? 99) > GATHER_HOPS) (at.get(u.location) ?? at.set(u.location, []).get(u.location)!).push(u);
      const pick = [...at]
        .filter(([, us]) => us.length > 1)
        .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
        .flatMap(([loc, us]) => {
          const port = [...hopsFrom(loc)].filter(([id]) => friendlyPort(id)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]?.[0];
          return port ? [{ port, units: us.slice(0, cap) }] : [];
        })
        .find(({ port }) => port !== base && safePath(state, f, f.location, port) && safePath(state, f, port, base!));
      const sent = pick ? pick.units.filter((u) => walkTo(state, u, pick.port)) : [];
      if (pick && sent.length) {
        for (const u of sent) busy.add(u.id);
        gathered += sent.length;
        (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "ferry", port: pick.port, target: base, units: sent.map((u) => u.id), stage: "gather", since: state.tick });
        continue;
      }
    }
    // Erövrade öar utan hamn: hämta garnisonen från stranden när kriget gått vidare.
    {
      const at = new Map<ProvinceId, Unit[]>();
      for (const u of own) {
        const p = state.provinces[u.location];
        if (!p || p.navalBase || !p.seaZones?.length || toFront.has(u.location) || atWar(state, tag, p.controller) || !idleUnit(state, u, busy, fighting)) continue;
        if (p.owner === tag && !p.colonial && p.core === tag) continue;
        (at.get(u.location) ?? at.set(u.location, []).get(u.location)!).push(u);
      }
      const goal = base ?? [...stagingPorts].sort((a, b) => pull(b) - pull(a) || a.localeCompare(b))[0];
      const pick = goal
        ? [...at]
            // En vakt stannar. Finns en hamn att marschera till sköter överskeppningen det.
            .filter(([loc, us]) => us.length >= BEACH_MIN && ![...hopsFrom(loc).keys()].some((id) => friendlyPort(id)))
            .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
            .map(([loc, us]) => ({ loc, units: us.slice(1, 1 + cap), zone: state.provinces[loc]!.seaZones!.find((z) => safePath(state, f, f.location, z)) }))
            .find((x) => x.zone && safePath(state, f, goal, x.zone))
        : undefined;
      if (pick?.zone && goal) {
        for (const u of pick.units) busy.add(u.id);
        (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "ferry", port: pick.loc, pickup: pick.zone, target: goal, units: pick.units.map((u) => u.id), stage: "gather", since: state.tick });
        continue;
      }
    }
    // Samla invasionsflottan i hamnen innan fler divisioner hämtas hemifrån.
    if (base && !atBase && lift < INVASION_LIFT && airDistanceKm(state, f.location, base) <= fleetRange(state, f) && safePath(state, f, f.location, base) && sail(state, tag, f.id, base) === null) {
      (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "ferry", port: f.location, target: base, units: [], stage: "sail", since: state.tick });
      lift += cap;
      continue;
    }
    // --- Överskeppning: divisioner utan landväg till fronten.
    const stranded = own.filter((u) => idleUnit(state, u, busy, fighting) && !toFront.has(u.location) && !staged.has(u.location) && !isSeaZone(state, u.location));
    // Hemmaförsvaret: en ö-nation (huvudstaden utan landväg till fronten) behåller hemma hälften av
    // de divisioner som stod på huvudstadens ö första gången den skeppade (fast antal, annars
    // skulle den skeppa iväg nästan allt efter hand).
    const capital = state.nations[tag]?.capital;
    let allowed = stranded.length;
    if (capital && !toFront.has(capital)) {
      const home = hopsFrom(capital);
      const atHome = stranded.filter((u) => home.has(u.location) && !u.lentFrom);
      // Lånade divisioner, och egna i ockuperat land långt från varje front (fälttåget där är över:
      // 1945 stod fyrtio brittiska divisioner kvar i Libyens öken).
      // Också de som väntar på nästa etapp i en hamn på vägen (Honolulu), utom en vakt.
      const waypoint = new Set<UnitId>();
      for (const [id, legs] of relay) if (legs > 0 && !home.has(id)) for (const u of stranded.filter((x) => x.location === id).slice(1)) waypoint.add(u.id);
      const lent = stranded.filter((u) => u.lentFrom || waypoint.has(u.id) || (!home.has(u.location) && foreign(state.provinces[u.location], tag)));
      // Står fienden nära (Storbritannien 1940) stannar tre fjärdedelar; annars en femtedel.
      const threatened = enemyCoast.some((c) => airDistanceKm(state, capital, c) <= HOME_THREAT_KM) || [...enemyByProv.keys()].some((id) => airDistanceKm(state, capital, id) <= HOME_THREAT_KM);
      const guard = ((state.homeGuard ??= {})[tag] ??= Math.ceil(atHome.length * (threatened ? HOME_GUARD : HOME_GUARD_SAFE)));
      // I krig med en sjömakt står alltid en del av hela armén kvar på hemöarna (Japan hade 1944
      // inte en enda division hemma: alla stod i Kina).
      const seaFoe = foes.some((t) => state.navalPowers?.includes(t) && !state.capitulated.includes(t));
      const keep = Math.max(guard, seaFoe && home.size <= ISLAND_HOME_MAX ? Math.ceil(own.length * ISLAND_GUARD) : 0);
      // Bara från hemön och lånade divisioner (expeditionsstyrkor från samväldet, aidiplomacy.ts):
      // kolonialgarnisonerna (Indien, Afrika) stannar där de är.
      allowed = Math.max(0, atHome.length - keep) + lent.length;
      stranded.splice(0, stranded.length, ...lent, ...atHome);
    }
    if (allowed > 0 && !atBase) {
      // Hamnen: den egna hamn dit flest strandade kan marschera och dit flottan når.
      const ports = Object.keys(state.provinces)
        // Egna hamnar, och allierade hamnar där lånade divisioner står (Halifax, Sydney).
        .filter((id) => state.provinces[id]!.navalBase && !toFront.has(id) && (state.provinces[id]!.controller === tag || (lentAt.has(id) && canDock(state, tag, id))))
        .sort();
      let best: { port: ProvinceId; units: Unit[]; target: ProvinceId } | null = null;
      let bestLegs = Infinity;
      for (const port of ports) {
        const hops = hopsFrom(port);
        const near = stranded.filter((u) => hops.has(u.location)).slice(0, Math.min(cap, allowed));
        // Flest divisioner, och vid lika den hamn som har kortast väg kvar (Los Angeles före Boston mot Japan).
        // Hamnen där flottan redan ligger går före, och en hamn den inte når räknas inte (förr väntade
        // hundra divisioner i Aden medan transporterna där försökte hämta sex i Los Angeles).
        const legs = port === f.location ? -1 : (relay.get(port) ?? 99);
        if (near.length === 0 || (best && (near.length < best.units.length || (near.length === best.units.length && legs >= bestLegs)))) continue;
        if (port !== f.location && !safePath(state, f, f.location, port)) continue;
        // Mål: vänlig hamn med landväg till fronten; bäst är kort väg till fronten plus kort sjöväg.
        const targets = Object.keys(state.provinces)
          .filter((id) => toFront.has(id) && inTheatre(id) && canDock(state, tag, id) && !isHostile(state, tag, state.provinces[id]!) && room(id) > 0)
          .sort((a, b) => toFront.get(a)! - toFront.get(b)! || a.localeCompare(b));
        let target: ProvinceId | null = null, tScore = Infinity;
        // Också uppmarschhamnar mot fiendens kust (hamnar med landväg till fronten ligger ofta utom
        // räckhåll, som Murmansk och Alexandria från Boston).
        const staging = [...stagingPorts].sort((a, b) => coastKm(a) - coastKm(b) || a.localeCompare(b)).filter((id) => room(id) > 0).slice(0, 8);
        for (const t of staging) {
          if (airDistanceKm(state, port, t) > fleetRange(state, f)) continue;
          const path = safePath(state, f, port, t);
          if (!path) continue;
          const sc = coastKm(t) / 200 + path.length * FERRY_SEA_WEIGHT;
          if (sc < tScore) {
            tScore = sc;
            target = t;
          }
        }
        for (const t of targets.slice(0, 12)) {
          // Inom transporternas räckvidd (fågelvägen): Halifax–Liverpool går, Sydney–Alexandria inte.
          if (airDistanceKm(state, port, t) > fleetRange(state, f)) continue;
          const path = safePath(state, f, port, t);
          if (!path) continue;
          const sc = toFront.get(t)! + path.length * FERRY_SEA_WEIGHT;
          if (sc < tScore) {
            tScore = sc;
            target = t;
          }
        }
        // Inget mål inom räckhåll: nästa etapp på vägen.
        if (!target && (relay.get(port) ?? 0) > 0) {
          const step = [...relay]
            .filter(([id, legs]) => legs < relay.get(port)! && seaKm(port, id) <= fleetRange(state, f))
            .sort((a, b) => a[1] - b[1] || seaKm(port, a[0]) - seaKm(port, b[0]) || a[0].localeCompare(b[0]))
            .find(([id]) => safePath(state, f, port, id));
          if (step) target = step[0];
        }
        // Är det sista steget spärrat av fiendens flotta: närmare fronten så långt vattnen är våra
        // (Aden–Singapore medan Sydkinesiska havet är japanskt).
        if (!target && relay.has(port)) {
          const left = (id: ProvinceId) => Math.min(Infinity, ...[...stagingPorts, ...targets].map((t) => seaKm(t, id)));
          const here = left(port);
          const step = allPorts
            .filter((id) => relay.has(id) && left(id) < here - CLOSER_KM && seaKm(port, id) <= fleetRange(state, f))
            .sort((a, b) => left(a) - left(b) || a.localeCompare(b))
            .find((id) => safePath(state, f, port, id));
          if (step) target = step;
        }
        if (target) {
          best = { port, units: near.slice(0, Math.max(1, room(target))), target };
          bestLegs = legs;
        }
      }
      if (amphibDebug.tag === tag) amphibDebug.log(`${state.tick} ${f.id} överskeppning: ${stranded.length} strandade, ${allowed} får gå, uppmarschhamnar ${stagingPorts.length}, bäst ${best ? `${best.units.length} från ${best.port} till ${best.target}` : "inget"}`);
      if (best && safePath(state, f, f.location, best.port) !== null) {
        const sent = best.units.filter((u) => walkTo(state, u, best!.port));
        if (sent.length) {
          for (const u of sent) busy.add(u.id);
          (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "ferry", port: best.port, target: best.target, units: sent.map((u) => u.id), stage: "gather", since: state.tick });
          continue;
        }
      }
    }
    // --- Undsättning: en front på andra sidan havet där fienden är starkare.
    if (reliefs.length && spare > 0) {
      let sentAny = false;
      for (const x of reliefs) {
        if (x.need <= 0) continue;
        for (const port of allPorts.filter((id) => main!.has(id))) {
          const target = x.ports.find((id) => room(id) > 0 && safePath(state, f, port, id));
          if (!target || !safePath(state, f, f.location, port)) continue;
          const sent = drawn(hopsFrom(port), new Set()).slice(0, Math.min(cap, x.need, room(target))).filter((u) => walkTo(state, u, port));
          if (!sent.length) continue;
          for (const u of sent) busy.add(u.id);
          spare -= sent.length;
          x.need -= sent.length;
          (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "ferry", port, target, units: sent.map((u) => u.id), stage: "gather", since: state.tick });
          sentAny = true;
          break;
        }
        if (sentAny) break;
      }
      if (sentAny) continue;
    }
    // --- Landstigning: fientlig kustprovins utan landväg dit, svagt försvarad, i öppet vatten.
    // Egna hamnar och vänliga uppmarschhamnar där egna divisioner står (Storbritannien för USA).
    const homePorts = Object.keys(state.provinces)
      .filter((id) => state.provinces[id]!.navalBase && (state.provinces[id]!.controller === tag || (lentAt.has(id) && canDock(state, tag, id)) || (stagingPorts.includes(id) && [...ownAt].some((pid) => hopsFrom(id).has(pid)))))
      .sort();
    let bestInv: { score: number; port: ProvinceId; zone: ProvinceId; target: ProvinceId; units: Unit[] } | null = null;
    const naval = !!state.navalPowers?.includes(tag);
    const cands0: { score: number; zone: ProvinceId; target: ProvinceId; def: number; bold: boolean; homeland: boolean }[] = [];
    // Havszoner inom räckvidd från någon egen hamn (km), för att inte pröva mål på andra sidan jorden.
    const range = fleetRange(state, f);
    const reach = new Map<ProvinceId, number>();
    for (const port of homePorts) for (const [z, km] of reachDistances(state, port, tag)) if (km <= range && km < (reach.get(z) ?? Infinity)) reach.set(z, km);
    for (const [zoneId, zone] of Object.entries(state.seaZones ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
      const km = reach.get(zoneId);
      if (km === undefined || km > (naval ? MAX_ISLAND_KM : MAX_INVADE_KM)) continue;
      const coastal = zone.coasts.filter((t) => { const p = state.provinces[t]; return !!p && atWar(state, tag, p.controller); });
      if (coastal.length === 0) continue;
      const bal = zoneBalance(state, zoneId, tag);
      if (bal.enemy > OVERWHELMING * Math.max(1, bal.own, coverPower(state, tag, zoneId) / COVER_ODDS)) continue;
      for (const target of coastal) {
        const p = state.provinces[target]!;
        // Den angripnas egen flotta får inte dominera zonen (ingen landstigning i England mot Home
        // Fleet), men en allierads flotta i hamn stoppar inte (Norge 1940).
        // Vår egen flotta räknas med det den kan sända dit (den täcker landstigningen, navalai.ts), så
        // en flotta i hamn i Tokyo stoppar inte en som är fem gånger större på Taiwan.
        const defenderNavy = state.seaControl?.[zoneId]?.power?.[p.controller] ?? 0;
        if (defenderNavy > Math.max(1, bal.own, coverPower(state, tag, zoneId) / COVER_ODDS) * 1.5) continue;
        // Nås den över land från egna provinser intill, sköter land-AI:n det.
        if (p.neighbors.some((n) => state.provinces[n]?.controller === tag)) continue;
        // Försvaret: de som står där plus hälften av fiendens förband intill (de kan motanfalla
        // brohuvudet – därför ingen landstigning i Skottland 1939).
        const near = p.neighbors.reduce((sum, n) => sum + (enemyByProv.get(n) ?? []).reduce((x, e) => x + power(state, e, "attack"), 0), 0);
        // I fiendens hemland (egen kärnprovins för en stormakt) kommer motanfallet snabbare och
        // starkare: hela grannstyrkan och ett golv för reserverna bakom.
        const foeCapital = state.nations[p.controller]?.capital;
        const distant = !!foeCapital && !!state.provinces[foeCapital] && airDistanceKm(state, foeCapital, target) > RESERVES_KM;
        const homeland = !p.colonial && !distant && p.owner === p.controller && (p.core ?? p.owner) === p.owner && (state.economy?.[p.owner]?.ic ?? 0) > HOMELAND_IC;
        // Långt bort bara mot öar och kolonier, inte mot fiendens hemland.
        if (!inTheatre(target)) continue;
        if (km > MAX_INVADE_KM && !p.colonial && !isIsland(state, target)) continue;
        const great = (state.economy?.[p.controller]?.ic ?? 0) > HOMELAND_IC && !distant;
        const def = (enemyByProv.get(target) ?? []).reduce((s, e) => s + power(state, e, "defense"), 0) * TERRAIN_DEFENSE[p.terrain] + near * (homeland ? 1 : NEAR_ENEMY) + (homeland ? HOMELAND_RESERVE : great ? HOMELAND_RESERVE / 2 : 0);
        // Kusten intill en hamn är bättre: hamnen är det som bär en armé (Normandie vid Cherbourg).
        const nearPort = Math.max(0, ...p.neighbors.map((n) => (state.provinces[n]?.controller === p.controller ? (state.provinces[n]!.navalBase ?? 0) : 0))) / 4;
        const value = 1 + nearPort + (p.victoryPoints ?? 0) + (state.nations[p.controller]?.capital === target ? 10 : 0) + (p.navalBase ? 2 + (fields.some((o) => airDistanceKm(state, o, target) <= CAMPAIGN_KM) ? CAMPAIGN_PORT_VALUE : 0) : 0) + resourceValue(state, tag, p);
        // I oljekrisen går kraften till oljan, hamnarna på vägen dit och stränderna intill dem, inte till tomma öar.
        const campaignBeach = fields.length > 0 && p.neighbors.some((n) => state.provinces[n]?.navalBase && atWar(state, tag, state.provinces[n]!.controller) && fields.some((o) => airDistanceKm(state, o, n) <= CAMPAIGN_KM));
        if (fields.length && value < CAMPAIGN_MIN_VALUE && !campaignBeach) continue;
        // En annan flotta är redan på väg till den tomma ön.
        if (def < 1 && state.seaOps?.some((o) => o.nation === tag && o.kind === "invade" && o.target === target)) continue;
        cands0.push({ score: (value + (campaignBeach ? CAMPAIGN_PORT_VALUE / 2 : 0)) / (1 + def) / (1 + km / 400), zone: zoneId, target, def, bold: value - resourceValue(state, tag, p) >= BOLD_VALUE, homeland });
      }
    }
    cands0.sort((a, b) => b.score - a.score || a.target.localeCompare(b.target));
    if (amphibDebug.tag === tag) amphibDebug.log(`${state.tick} ${f.id}@${f.location} cap${cap} cands ${cands0.slice(0, 8).map((c) => `${c.target}:${c.score.toFixed(2)}/def${c.def.toFixed(0)}`).join(" ")}`);
    for (const { score, zone: zoneId, target, def, bold, homeland } of cands0.slice(0, INVADE_CANDIDATES)) {
      if (!bold && enemyAtSea(state, tag).has(zoneId) && coverPower(state, tag, zoneId) < COVER_ODDS * zoneBalance(state, zoneId, tag).enemy) continue;
      {
        if (bestInv) break;
        for (const port of homePorts) {
          const hops = hopsFrom(port);
          if (![...ownAt].some((pid) => hops.has(pid))) continue;
          if (!safePath(state, f, port, zoneId, bold, coverPower(state, tag, zoneId) / COVER_ODDS) || !safePath(state, f, f.location, port)) continue;
          const ready = own
            .filter((u) => idleUnit(state, u, busy, fighting) && (hops.get(u.location) ?? 99) <= GATHER_HOPS && (toFront.get(u.location) ?? 99) > 1)
            .sort((a, b) => (hops.get(a.location)! - hops.get(b.location)!) || a.id.localeCompare(b.id));
          if (cautious && !assured(target, port, ready, landingCraft(state, tag).total)) continue;
          let cands = ready.slice(0, wave);
          // Oljefälten och deras hamnar ska hållas, inte bara tas: aldrig en ensam division dit.
          const least = def < 1 && !fields.length ? 1 : Math.min(MIN_INVADE, wave);
          // Räcker de inte: ta från landfronten det den kan avvara, längst bakifrån, och inte fler än
          // målet kräver.
          if (spare > 0 && !homeland && cands.length < wave && (cands.length < least || cands.reduce((s, u) => s + power(state, u, "attack"), 0) * AMPHIBIOUS_FACTOR < Math.max(1, def * INVADE_RATIO * 1.2))) {
            const have = new Set(cands.map((u) => u.id));
            const more = drawn(hops, have).slice(0, wave - cands.length);
            let sum = cands.reduce((s, u) => s + power(state, u, "attack"), 0) * AMPHIBIOUS_FACTOR;
            for (const u of more) {
              if (cands.length >= least && sum >= def * INVADE_RATIO * 1.2) break;
              cands = [...cands, u];
              sum += power(state, u, "attack") * AMPHIBIOUS_FACTOR;
            }
          }
          const atk = cands.reduce((s, u) => s + power(state, u, "attack"), 0) * AMPHIBIOUS_FACTOR;
          if (amphibDebug.tag === tag) amphibDebug.log(`  ${target} via ${port}: ${cands.length} div atk ${atk.toFixed(1)} mot ${(def * INVADE_RATIO).toFixed(1)}`);
          // En tom ö tas av en ensam division.
          if (cands.length < (def < 1 ? least : base ? MIN_INVADE : Math.min(MIN_INVADE, wave)) || atk < def * INVADE_RATIO) continue;
          bestInv = { score, port, zone: zoneId, target, units: cands };
          break;
        }
      }
    }
    if (bestInv) {
      const sent = bestInv.units.filter((u) => walkTo(state, u, bestInv!.port));
      if (sent.length) {
        for (const u of sent) {
          busy.add(u.id);
          if (main?.has(u.location)) spare--;
        }
        // Ett svagt försvarat mål tar inte hela transportflottan: resten är fri för nästa.
        if (sent.length <= cap - SPLIT_SPARE && f.ships.length > sent.length) splitFleet(state, tag, f.id, f.ships.slice(sent.length + 1).map((s) => s.id), `${f.name.replace(/ \(reserve\)$/, "")} (reserve)`);
        (state.seaOps ??= []).push({ id: nextOpId(state), nation: tag, fleet: f.id, kind: "invade", port: bestInv.port, zone: bestInv.zone, target: bestInv.target, units: sent.map((u) => u.id), stage: "gather", since: state.tick });
      }
    }
    if (!state.seaOps?.some((o) => o.fleet === f.id)) (state.seaOpRetry ??= {})[f.id] = state.tick + RETRY_DAYS * 24;
  }
}

/** Varje dag: driv och planera sjöoperationer för AI-nationer i krig. */
export function runAmphibAI(state: GameState, events: SimEvent[]) {
  if (state.tick % 24 !== AMPHIB_HOUR || !state.fleets) return;
  progressOps(state, events);
  const fighting = new Set<UnitId>();
  for (const b of Object.values(state.battles)) for (const id of [...b.attackers, ...b.defenders]) fighting.add(id);
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.humanNations.includes(tag) || state.capitulated.includes(tag) || !militaryAI(state, tag)) continue;
    if (!state.wars.some(([a, b]) => a === tag || b === tag)) continue;
    planOps(state, tag, fighting, events);
  }
}
