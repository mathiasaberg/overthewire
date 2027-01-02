/**
 * Underrättelser och krigsdimma (plan/design-vader-underrattelser.md § 2).
 *
 * Nivåer för främmande (inte egna eller allierades) trupper på en plats:
 *   0 – inget syns, 1 – upptäckt (att något finns, ägaren och ungefär hur mycket),
 *   2 – identifierad (typer och antal, nästa marschsteg), 3 – fullständig (allt).
 *
 * Var man ser (kontakt, avstånd 0): provinser som man själv eller en allierad kontrollerar eller har
 * divisioner i, pågående strider med egna eller allierades trupper, havszoner med egna eller
 * allierades flottor, målen för egna och allierades flyguppdrag (spaning) – och grannarna till allt
 * detta (kustprovinser ser även havszonerna utanför; en flotta ser grannzonerna men inte kusten). Radarstationer ser fiendens flyg och fartyg
 * (inte landtrupper) inom RADAR_KM per nivå.
 *
 * Kryptering och kodknäckning: varje nation har 1 + teknikernas värden. Övertaget mot en motpart
 * (egen kodknäckning − motpartens kryptering) ger detaljnivå vid kontakt, räckvidd bakom fronten
 * (bara för den motpartens trupper) och en liten överraskningsbonus i strid.
 *
 * AI-nationerna ser allt; dimman gäller det som skickas till spelarna (servern filtrerar).
 *
 * Byggen (befästningar, flygbaser, luftvärn, radar) i främmande provinser: "senast känt läge".
 * Det som fanns vid start är offentligt (utom radar och luftvärn). Där man har kontakt ser man det
 * verkliga läget och minns det; annars visas det man såg senast, eller det offentliga läget.
 */
import { battleForParticipant, inBattleWith } from "./battleview.js";
import { allied } from "./factions.js";
import type { Fleet, GameState, KnownBuildings, NationTag, Province, ProvinceId, Sighting, Unit, Wing } from "./state.js";

/** Antal provinssteg från egna divisioner där man ser främmande divisioners rörelser (äldre klientregel). */
export const INTEL_RANGE = 1;
/** Radarns räckvidd per nivå (km) mot flyg och fartyg. */
export const RADAR_KM = 120;
/** Överraskning: eld per poängs kryptoövertag, högst SURPRISE_MAX poäng. */
export const SURPRISE_PER_POINT = 0.03;
export const SURPRISE_MAX = 3;

export type IntelLevel = 0 | 1 | 2 | 3;

/** Provinser där `viewer` ser främmande divisioners rörelser (egna divisioner och grannarna). */
export function intelProvinces(state: GameState, viewer: NationTag, range = INTEL_RANGE): Set<ProvinceId> {
  const seen = new Set<ProvinceId>();
  let frontier: ProvinceId[] = [];
  for (const u of Object.values(state.units)) {
    if (u.owner === viewer && !seen.has(u.location)) {
      seen.add(u.location);
      frontier.push(u.location);
    }
  }
  for (let step = 0; step < range; step++) {
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      for (const n of state.provinces[id]?.neighbors ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return seen;
}

/** Ser `viewer` vart divisionen är på väg? `seen` från intelProvinces (för att slippa räkna om). */
export function movementVisible(state: GameState, viewer: NationTag, unit: Unit, seen?: Set<ProvinceId>): boolean {
  if (unit.owner === viewer || allied(state, viewer, unit.owner)) return true;
  if (unit.seen !== undefined) return unit.seen >= 2;
  return (seen ?? intelProvinces(state, viewer)).has(unit.location);
}

// --- Kryptering och kodknäckning -------------------------------------------------------------

const cryptoCache = new WeakMap<readonly string[], { enc: number; dec: number }>();

/** Nationens kryptering och kodknäckning (1 + teknikerna). */
export function cryptoOf(state: GameState, tag: NationTag): { enc: number; dec: number } {
  const done = state.research?.[tag]?.done;
  if (!done) return { enc: 1, dec: 1 };
  const hit = cryptoCache.get(done);
  if (hit) return hit;
  let enc = 1, dec = 1;
  for (const id of done) {
    for (const e of state.technologies?.[id]?.effects ?? []) {
      if ("encryption" in e) enc += e.encryption;
      if ("decryption" in e) dec += e.decryption;
    }
  }
  const out = { enc, dec };
  cryptoCache.set(done, out);
  return out;
}

/** Kryptoövertaget för `viewer` mot `target` (egen kodknäckning − motpartens kryptering). */
export function cryptoAdvantage(state: GameState, viewer: NationTag, target: NationTag): number {
  return cryptoOf(state, viewer).dec - cryptoOf(state, target).enc;
}

/** Överraskningsfaktor på eld för sidan `own` mot `foe` (1 + 3 % per poängs övertag, högst +9 %). */
export function surpriseFactor(state: GameState, own: NationTag | undefined, foe: NationTag | undefined): number {
  if (!own || !foe) return 1;
  const adv = Math.max(0, Math.min(SURPRISE_MAX, cryptoAdvantage(state, own, foe)));
  return 1 + SURPRISE_PER_POINT * adv;
}

// --- Synlighet ---------------------------------------------------------------------------------

export interface Vision {
  viewer: NationTag;
  /** Avstånd i provinssteg från kontakt (0–3) för landprovinser; havszoner bara 0. */
  dist: Map<ProvinceId, number>;
  /** Platser inom egen eller allierad radar (flyg och fartyg syns på nivå 1). */
  radar: Set<ProvinceId>;
}

function km(a: { lat?: number; lon?: number }, b: { lat?: number; lon?: number }): number {
  if (a.lat === undefined || a.lon === undefined || b.lat === undefined || b.lon === undefined) return Infinity;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Radartäckningen ändras bara när stationerna gör det: cachad per uppsättning stationer. */
const radarCache = new Map<string, Set<ProvinceId>>();
function radarCover(state: GameState, stations: { id: ProvinceId; radar?: number; lat?: number; lon?: number }[]): Set<ProvinceId> {
  if (stations.length === 0) return new Set();
  const key = stations.map((p) => `${p.id}:${p.radar}`).join(",");
  const hit = radarCache.get(key);
  if (hit) return hit;
  const radar = new Set<ProvinceId>();
  const places: { id: ProvinceId; lat?: number; lon?: number }[] = [...Object.values(state.provinces), ...Object.values(state.seaZones ?? {})];
  for (const st of stations) {
    const reach = RADAR_KM * (st.radar ?? 0);
    for (const pl of places) if (km(st, pl) <= reach) radar.add(pl.id);
  }
  if (radarCache.size > 64) radarCache.clear();
  radarCache.set(key, radar);
  return radar;
}

/** Vad `viewer` (och dess allierade) ser: kontaktområdet med avstånd och radartäckningen. */
export function visionOf(state: GameState, viewer: NationTag): Vision {
  const friend = (t: NationTag) => t === viewer || allied(state, viewer, t);
  const contact = new Set<ProvinceId>();
  const addWithNeighbors = (id: ProvinceId) => {
    contact.add(id);
    const p = state.provinces[id];
    if (p) {
      for (const n of p.neighbors) contact.add(n);
      for (const z of p.seaZones ?? []) contact.add(z);
      return;
    }
    // Havszoner är stora: en flotta ser grannzonerna, men inte trupperna längs hela kusten.
    const z = state.seaZones?.[id];
    if (z) for (const n of z.neighbors) contact.add(n);
  };
  for (const p of Object.values(state.provinces)) if (friend(p.controller)) addWithNeighbors(p.id);
  for (const u of Object.values(state.units)) if (friend(u.owner)) addWithNeighbors(u.location);
  for (const f of Object.values(state.fleets ?? {})) if (friend(f.owner)) addWithNeighbors(f.location);
  // Spaning: målen för egna och allierades flyguppdrag.
  for (const w of Object.values(state.wings ?? {})) if (friend(w.owner) && w.mission) addWithNeighbors(w.mission.target);
  // Strider där egna eller allierade deltar.
  for (const b of Object.values(state.battles)) {
    if ([...b.attackers, ...b.defenders].some((id) => state.units[id] && friend(state.units[id]!.owner))) contact.add(b.province);
  }
  for (const b of Object.values(state.seaBattles ?? {})) if (friend(b.attacker) || friend(b.defender)) contact.add(b.zone);

  // Avstånd bakom kontakten (för kryptots räckvidd), högst tre steg över land.
  const dist = new Map<ProvinceId, number>();
  let frontier: ProvinceId[] = [];
  for (const id of contact) {
    dist.set(id, 0);
    if (state.provinces[id]) frontier.push(id);
  }
  for (let d = 1; d <= 3; d++) {
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      for (const n of state.provinces[id]?.neighbors ?? []) {
        if (dist.has(n)) continue;
        dist.set(n, d);
        next.push(n);
      }
    }
    frontier = next;
  }

  // Radar: flyg och fartyg inom räckvidden från egna och allierades stationer.
  const stations = Object.values(state.provinces).filter((p) => (p.radar ?? 0) > 0 && friend(p.controller));
  return { viewer, dist, radar: radarCover(state, stations) };
}

/** Nivån för landtrupper som tillhör `owner` på platsen. */
export function landLevel(state: GameState, v: Vision, owner: NationTag, place: ProvinceId): IntelLevel {
  if (owner === v.viewer || allied(state, v.viewer, owner)) return 3;
  const d = v.dist.get(place);
  if (d === undefined) return 0;
  const adv = cryptoAdvantage(state, v.viewer, owner);
  if (d === 0) return adv >= 2 ? 3 : 2;
  if (d === 1) return adv >= 3 ? 2 : adv >= 1 ? 1 : 0;
  if (d === 2) return adv >= 4 ? 2 : adv >= 2 ? 1 : 0;
  return adv >= 3 ? 1 : 0;
}

/** Nivån för flyg och fartyg på platsen (som landtrupper, men radarn ger minst nivå 1). */
export function airSeaLevel(state: GameState, v: Vision, owner: NationTag, place: ProvinceId): IntelLevel {
  const l = landLevel(state, v, owner, place);
  return l === 0 && v.radar.has(place) ? 1 : l;
}

// --- Spelarens vy (servern skickar bara detta) --------------------------------------------------

export interface FogView {
  units: Record<string, Unit>;
  fleets: Record<string, Fleet>;
  wings: Record<string, Wing>;
  sightings: Sighting[];
  battles: GameState["battles"];
  seaBattles: NonNullable<GameState["seaBattles"]>;
}

/**
 * En fiendedivision som vi slåss mot: namn, styrka, organisation och erfarenhet blir kända genom
 * fångar och iakttagelser, avrundade till tiotal. Vart den ska sedan förblir okänt.
 */
function fightingUnit(u: Unit): Unit {
  const ten = (v: number) => Math.round(v / 10) * 10;
  return { ...redactUnit(u), name: u.name, strength: Math.max(10, ten(u.strength)), org: Math.max(1, ten(u.org)), experience: ten(u.experience ?? 0), ...(u.entrench ? { entrench: Math.round(u.entrench * 10) / 10 } : {}), ...(u.model !== undefined ? { model: u.model } : {}) };
}

/** Division på nivå 2: typ, plats och nästa steg – inte namn, styrka, organisation eller erfarenhet. */
function redactUnit(u: Unit): Unit {
  return {
    id: u.id,
    owner: u.owner,
    name: "",
    type: u.type,
    location: u.location,
    strength: 100,
    org: 0,
    path: u.path.slice(0, 1),
    progress: u.progress,
    ...(u.brigade ? { brigade: u.brigade } : {}),
    ...(u.landing ? { landing: u.landing } : {}),
    ...(u.retreatedAt !== undefined ? { retreatedAt: u.retreatedAt } : {}),
    seen: 2,
  };
}

function redactFleet(f: Fleet): Fleet {
  return {
    id: f.id,
    owner: f.owner,
    name: "",
    location: f.location,
    base: f.location,
    path: f.path.slice(0, 1),
    progress: f.progress,
    mission: "patrol",
    ships: f.ships.map((s) => ({ id: s.id, type: s.type, name: "", strength: 100, org: 0 })),
    ...(f.retreating ? { retreating: true } : {}),
    seen: 2,
  };
}

function redactWing(w: Wing): Wing {
  return {
    id: w.id,
    owner: w.owner,
    name: "",
    type: w.type,
    base: w.base,
    strength: 100,
    org: 0,
    ...(w.rebase ? { rebase: w.rebase } : {}),
    ...(w.mission ? { mission: w.mission } : {}),
    seen: 2,
  };
}

/**
 * Det `viewer` får se av läget: egna och allierades enheter helt, främmande efter nivå (3 helt med
 * `seen: 3`, 2 rensade, 1 som observationer), strider och sjöslag bara där man har kontakt.
 */
export function fogView(state: GameState, viewer: NationTag, vision = visionOf(state, viewer)): FogView {
  const friend = (t: NationTag) => t === viewer || allied(state, viewer, t);
  const counts = new Map<string, Sighting & { n: number }>();
  const sight = (place: ProvinceId, owner: NationTag, kind: Sighting["kind"], n = 1) => {
    const key = `${place}|${owner}|${kind}`;
    const s = counts.get(key);
    if (s) s.n += n;
    else counts.set(key, { place, owner, kind, size: "few", n });
  };
  // Motståndarna i strider som vi eller en allierad är med i.
  const ours = new Set(Object.values(state.battles).filter((b) => inBattleWith(state, viewer, b)).map((b) => b.province));
  const fighting = new Set([...ours].flatMap((pid) => [...state.battles[pid]!.attackers, ...state.battles[pid]!.defenders]));
  const units: Record<string, Unit> = {};
  for (const u of Object.values(state.units)) {
    if (friend(u.owner)) {
      units[u.id] = u;
      continue;
    }
    const l = u.landing ? airSeaLevel(state, vision, u.owner, u.location) : landLevel(state, vision, u.owner, u.location);
    if (l === 3) units[u.id] = { ...u, seen: 3 };
    else if (fighting.has(u.id)) units[u.id] = fightingUnit(u);
    else if (l === 2) units[u.id] = redactUnit(u);
    else if (l === 1) sight(u.location, u.owner, "land");
  }
  const fleets: Record<string, Fleet> = {};
  for (const f of Object.values(state.fleets ?? {})) {
    if (friend(f.owner)) {
      fleets[f.id] = f;
      continue;
    }
    const l = airSeaLevel(state, vision, f.owner, f.location);
    if (l === 3) fleets[f.id] = { ...f, cargo: undefined, seen: 3 };
    else if (l === 2) fleets[f.id] = redactFleet(f);
    else if (l === 1) sight(f.location, f.owner, "sea", f.ships.length);
  }
  const wings: Record<string, Wing> = {};
  for (const w of Object.values(state.wings ?? {})) {
    if (friend(w.owner)) {
      wings[w.id] = w;
      continue;
    }
    const atBase = airSeaLevel(state, vision, w.owner, w.base);
    const over = w.mission ? airSeaLevel(state, vision, w.owner, w.mission.target) : 0;
    const l = Math.max(atBase, over) as IntelLevel;
    // Syns flottiljen bara i luften visas den över målet (basen förblir okänd).
    if (atBase === 0 && l >= 2 && w.mission) wings[w.id] = { ...redactWing(w), base: w.mission.target, rebase: undefined };
    else if (l === 3) wings[w.id] = { ...w, seen: 3 };
    else if (l === 2) wings[w.id] = redactWing(w);
    else if (l === 1) sight(over >= atBase && w.mission ? w.mission.target : w.base, w.owner, "air");
  }
  const sightings: Sighting[] = [...counts.values()]
    .map(({ n, ...s }) => ({ ...s, size: (n >= 4 ? "many" : "few") as Sighting["size"] }))
    .sort((a, b) => (a.place + a.owner + a.kind < b.place + b.owner + b.kind ? -1 : 1));
  const battles: GameState["battles"] = {};
  for (const [pid, b] of Object.entries(state.battles)) if (ours.has(pid)) battles[pid] = battleForParticipant(state, viewer, b);
    else if (vision.dist.get(pid) === 0) battles[pid] = b;
  const seaBattles: NonNullable<GameState["seaBattles"]> = {};
  for (const [z, b] of Object.entries(state.seaBattles ?? {})) if (vision.dist.get(z) === 0 || vision.radar.has(z) || friend(b.attacker) || friend(b.defender)) seaBattles[z] = b;
  return { units, fleets, wings, sightings, battles, seaBattles };
}

// --- Byggen: senast känt läge --------------------------------------------------------------------

/** En provins byggen som underrättelserna gäller. */
export function buildingsOf(p: Province): KnownBuildings {
  const b: KnownBuildings = {};
  if (p.fort) b.fort = p.fort;
  if (p.airBase) b.airBase = p.airBase;
  if (p.aa) b.aa = p.aa;
  if (p.radar) b.radar = p.radar;
  return b;
}

function sameBuildings(a: KnownBuildings, b: KnownBuildings): boolean {
  return (a.fort ?? 0) === (b.fort ?? 0) && (a.airBase ?? 0) === (b.airBase ?? 0) && (a.aa ?? 0) === (b.aa ?? 0) && (a.radar ?? 0) === (b.radar ?? 0);
}

/** Sparar det offentliga läget (befästningar och flygbaser vid start). Anropas när läget skapas eller laddas. */
export function initPublicBuildings(state: GameState) {
  if (state.publicBuildings) return;
  const out: Record<ProvinceId, KnownBuildings> = {};
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    const b: KnownBuildings = {};
    if (p.fort) b.fort = p.fort;
    if (p.airBase) b.airBase = p.airBase;
    if (b.fort || b.airBase) out[id] = b;
  }
  state.publicBuildings = out;
}

/** Ser `viewer` byggena i provinsen just nu? Egna och allierades alltid, främmande vid kontakt. */
export function buildingsVisible(state: GameState, v: Vision, p: Province): boolean {
  return p.controller === v.viewer || allied(state, v.viewer, p.controller) || v.dist.get(p.id) === 0;
}

/**
 * Uppdaterar spelarens minne av främmande byggen där den har kontakt (servern anropar det för
 * spelade nationer). Bara avvikelser från det offentliga läget sparas.
 */
export function rememberBuildings(state: GameState, v: Vision) {
  const mem = ((state.knownBuildings ??= {})[v.viewer] ??= {});
  for (const [id, d] of v.dist) {
    if (d !== 0) continue;
    const p = state.provinces[id];
    if (!p || p.controller === v.viewer || allied(state, v.viewer, p.controller)) continue;
    const now = buildingsOf(p);
    if (sameBuildings(now, state.publicBuildings?.[id] ?? {})) delete mem[id];
    else mem[id] = { ...now, tick: state.tick };
  }
}

/**
 * Byggena `viewer` ser i provinsen: verkliga om de syns, annars det senast sedda (med `tick`) eller
 * det offentliga läget (`tick` 0 = förkrigsuppgifter).
 */
export function knownBuildingsAt(state: GameState, v: Vision, p: Province): KnownBuildings {
  if (buildingsVisible(state, v, p)) return buildingsOf(p);
  const mem = state.knownBuildings?.[v.viewer]?.[p.id];
  if (mem) return mem;
  return { ...(state.publicBuildings?.[p.id] ?? {}), tick: 0 };
}

// --- Ekonomi och forskning: dold för andra ------------------------------------------------------

/** Kodknäckningsövertag som räcker för att läsa en annan nations ekonomi och forskning. */
export const ECONOMY_INTEL_ADVANTAGE = 2;

/** Ser `viewer` hela ekonomin och forskningen hos `target`? Egen, allierades, eller med övertag i kodknäckning. */
export function economyVisible(state: GameState, viewer: NationTag, target: NationTag): boolean {
  return viewer === target || allied(state, viewer, target) || cryptoAdvantage(state, viewer, target) >= ECONOMY_INTEL_ADVANTAGE;
}

/**
 * Ekonomin som `viewer` ser: hela för sig själv, allierade och dem man läser med kodknäckning;
 * för övriga bara det offentliga (IC avrundad till hela tal och mobiliseringslag), med `hidden`.
 */
export function economyView(state: GameState, viewer: NationTag): NonNullable<GameState["economy"]> {
  const out: NonNullable<GameState["economy"]> = {};
  for (const [tag, e] of Object.entries(state.economy ?? {})) {
    if (economyVisible(state, viewer, tag)) out[tag] = e;
    else
      out[tag] = {
        queue: [],
        ic: Math.round(e.ic),
        ...(e.mobilization ? { mobilization: e.mobilization } : {}),
        reinforce: 0,
        production: 0,
        unused: 0,
        reinforceFunding: 1,
        nextItem: 0,
        built: {},
        hidden: true,
      };
  }
  return out;
}

/** Forskningen som `viewer` ser: hela, eller bara klara tekniker (behövs för enheternas värden). */
export function researchView(state: GameState, viewer: NationTag): NonNullable<GameState["research"]> {
  const out: NonNullable<GameState["research"]> = {};
  for (const [tag, r] of Object.entries(state.research ?? {})) {
    out[tag] = economyVisible(state, viewer, tag) ? r : { done: r.done, active: [], queue: [], progress: {}, hidden: true };
  }
  return out;
}
