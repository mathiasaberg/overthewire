import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type { ModelNames } from "@otw/sim";
import {
  addWar,
  computeSupply,
  DEFAULT_NEUTRALITY,
  DEFAULT_SUPPLY_DAYS,
  economyOf,
  INDUSTRY_USE,
  OIL_CAP_PER_IC,
  FOOD_START_DAYS,
  consumerDemand,
  DEFAULT_WAR_ECONOMY,
  trainingOf,
  DEFAULT_POLICY,
  oilUseOf,
  industryOf,
  manpowerGrowthAll,
  MOBILIZATION,
  supplyUseOf,
  statsOf, updateWeather, initRelations,
  type Fleet,
  type GameState,
  type Province,
  type Unit,
  initForceTally,
  initPublicBuildings,
  officerNeed,
  pilotTraining,
} from "@otw/sim";
import {
  EventSchema,
  MapSchema,
  ScenarioSchema,
  UnitTypeSchema,
  ResourceSourcesSchema,
  TechnologySchema,
  LeaderSchema,
  ShipTypeSchema,
  AirTypeSchema,
  BrigadeTypeSchema,
  type BrigadeTypeData,
  type ResourceSourcesData,
  type TechnologyData,
  type LeaderData,
  type ShipTypeData,
  type AirTypeData,
  type FleetSetup,
  type UnitTypeData,
  type EventData,
  type MapData,
  type ScenarioData,
} from "./schemas.js";

/** Självförsörjning med livsmedel för nationer som scenariot inte anger. */
const DEFAULT_FOOD_SELF_SUFFICIENCY = 1.05;
/** Hur mycket jordbruk terrängen bär (vikt per befolkning). */
const FOOD_TERRAIN: Record<string, number> = { plains: 1, forest: 0.6, hills: 0.7, jungle: 0.5, marsh: 0.3, mountain: 0.3, desert: 0.15, urban: 0.15 };

export * from "./schemas.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCENARIO_ROOT = join(ROOT, "scenarios");
/** Mapp med genererade kartor. Klienten serverar samma filer statiskt. */
export const MAPS_ROOT = join(ROOT, "maps");

export function listScenarios(): string[] {
  return readdirSync(SCENARIO_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

export function loadMap(id: string): MapData {
  return MapSchema.parse(JSON.parse(readFileSync(join(MAPS_ROOT, id, "provinces.json"), "utf8")));
}

export function loadBrigadeTypes(): BrigadeTypeData[] {
  try {
    return BrigadeTypeSchema.array().parse(JSON.parse(readFileSync(join(ROOT, "brigade_types.json"), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export function loadUnitTypes(): UnitTypeData[] {
  return UnitTypeSchema.array().parse(JSON.parse(readFileSync(join(ROOT, "unit_types.json"), "utf8")));
}

export function loadTechnologies(): TechnologyData[] {
  try {
    return TechnologySchema.array().parse(parseYaml(readFileSync(join(ROOT, "technologies.yaml"), "utf8")) ?? []);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

/** Nationella modellnamn: typ -> modellteknik -> nation -> namn, och nationer som lånar andras namn. */
export function loadModelNames(): ModelNames | undefined {
  try {
    const raw = parseYaml(readFileSync(join(ROOT, "model_names.yaml"), "utf8")) as ModelNames | null;
    return raw ? { sources: raw.sources ?? {}, names: raw.names ?? {} } : undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

export function loadShipTypes(): ShipTypeData[] {
  try {
    return ShipTypeSchema.array().parse(JSON.parse(readFileSync(join(ROOT, "ship_types.json"), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export function loadAirTypes(): AirTypeData[] {
  try {
    return AirTypeSchema.array().parse(JSON.parse(readFileSync(join(ROOT, "air_types.json"), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

/** Scenariots flottor → spelets flottor (id:n f001…, flottiljer med full styrka). */
function fleetsFrom(setups: FleetSetup[], shipTypes: ShipTypeData[]): Record<string, Fleet> {
  const types = new Map(shipTypes.map((t) => [t.id, t]));
  const out: Record<string, Fleet> = {};
  setups.forEach((f, i) => {
    const id = `f${String(i + 1).padStart(3, "0")}`;
    out[id] = {
      id,
      owner: f.owner,
      name: f.name,
      location: f.at ?? f.base,
      base: f.base,
      path: [],
      progress: 0,
      mission: "patrol",
      ships: f.ships.map((s, j) => ({ id: `${id}s${j + 1}`, type: s.type, name: s.name, strength: 100, org: types.get(s.type)?.maxOrg ?? 30 })),
    };
  });
  return out;
}

export function loadLeaders(): LeaderData[] {
  try {
    // Generaler och amiraler (admirals.yaml; vapenslaget sätts till navy om det saknas).
    const army = LeaderSchema.array().parse(parseYaml(readFileSync(join(ROOT, "leaders.yaml"), "utf8")) ?? []);
    const divisions = LeaderSchema.array().parse(parseYaml(readFileSync(join(ROOT, "division_commanders.yaml"), "utf8")) ?? []);
    let navy: LeaderData[] = [];
    try {
      navy = LeaderSchema.array().parse(parseYaml(readFileSync(join(ROOT, "admirals.yaml"), "utf8")) ?? []).map((l) => ({ ...l, service: l.service ?? "navy" }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    let air: LeaderData[] = [];
    try {
      air = LeaderSchema.array().parse(parseYaml(readFileSync(join(ROOT, "air_commanders.yaml"), "utf8")) ?? []).map((l) => ({ ...l, service: l.service ?? "air" }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return [...army, ...divisions, ...navy, ...air];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export interface LoadedScenario {
  scenario: ScenarioData;
  /** Teknikträdet (gemensamt för alla scenarier). */
  technologies?: TechnologyData[];
  /** Brigadtyper (gemensamma för alla scenarier). */
  brigadeTypes?: BrigadeTypeData[];
  /** Generaler (gemensamma; bara de vars nation finns i scenariot används). */
  leaders?: LeaderData[];
  /** Fartygstyper (gemensamma). */
  shipTypes?: ShipTypeData[];
  /** Flygplanstyper (gemensamma). */
  airTypes?: AirTypeData[];
  /** Nationella modellnamn (gemensamma, model_names.yaml). */
  modelNames?: ModelNames;
  events: EventData[];
  map: MapData;
  unitTypes: UnitTypeData[];
  /** Råvarukällor för kartan (tom om kartan saknar resources.json). */
  resources: ResourceSourcesData["sources"];
  /** Hamnpunkter per kustprovins (tools/mapgen/harbors.py); saknas filen ritas hamnar som förut. */
  harbors?: Record<string, [number, number, number, number, string]>;
}

export function loadHarbors(mapId: string): LoadedScenario["harbors"] {
  try {
    return JSON.parse(readFileSync(join(MAPS_ROOT, mapId, "harbors.json"), "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

export function loadResources(mapId: string): ResourceSourcesData["sources"] {
  try {
    return ResourceSourcesSchema.parse(JSON.parse(readFileSync(join(MAPS_ROOT, mapId, "resources.json"), "utf8"))).sources;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export function loadScenario(id: string): LoadedScenario {
  const dir = join(SCENARIO_ROOT, id);
  const scenario = ScenarioSchema.parse(JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8")));
  let events: EventData[] = [];
  try {
    const raw = parseYaml(readFileSync(join(dir, "events.yaml"), "utf8")) as unknown;
    events = EventSchema.array().parse(raw ?? []);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  // Lägeseventen (events/situations.yaml) gäller alla scenarier på världskartan.
  if (scenario.map === "world") {
    const raw = (process.env.NO_SIT ? [] : parseYaml(readFileSync(join(ROOT, "events", "situations.yaml"), "utf8"))) as unknown;
    const own = new Set(events.map((e) => e.id));
    events = [...events, ...EventSchema.array().parse(raw ?? []).filter((e) => !own.has(e.id))];
  }
  return {
    scenario,
    events,
    map: loadMap(scenario.map),
    unitTypes: loadUnitTypes(),
    resources: loadResources(scenario.map),
    harbors: loadHarbors(scenario.map),
    technologies: loadTechnologies(),
    brigadeTypes: loadBrigadeTypes(),
    // Gemensamma befälhavare (ev. till en annan nation) och scenariots egna; ett eget med samma
    // id ersätter det gemensamma (t.ex. Rokossovskij 1936, innan utrensningarna avgjort hans öde).
    leaders: [
      ...loadLeaders()
        .filter((l) => !scenario.leaders.some((o) => o.id === l.id))
        .map((l) => (scenario.leaderNations[l.id] ? { ...l, nation: scenario.leaderNations[l.id]! } : l)),
      ...scenario.leaders,
    ],
    shipTypes: loadShipTypes(),
    airTypes: loadAirTypes(),
    modelNames: loadModelNames(),
  };
}

/** Semantiska kontroller som Zod inte kan göra: referenser, symmetri osv. */
export function checkScenario({ scenario, events, map, unitTypes, technologies = [], brigadeTypes = [], leaders = [], shipTypes = [], airTypes = [], modelNames }: LoadedScenario): string[] {
  const errors: string[] = [];
  const airIds = new Set(airTypes.map((t) => t.id));
  for (const w of scenario.wings) {
    if (!scenario.provinces[w.base]?.airBase) errors.push(`flottilj ${w.name}: ${w.base} har ingen flygbas`);
    if (!airIds.has(w.type)) errors.push(`flottilj ${w.name}: okänd flygplanstyp ${w.type}`);
  }
  const shipIds = new Set(shipTypes.map((t) => t.id));
  for (const f of scenario.fleets) {
    if (!scenario.provinces[f.base]?.navalBase) errors.push(`flotta ${f.name}: ${f.base} har ingen marinbas`);
    for (const sh of f.ships) if (!shipIds.has(sh.type)) errors.push(`flotta ${f.name}: okänd fartygstyp ${sh.type}`);
  }
  const leaderIds = new Set<string>();
  for (const l of leaders) {
    if (leaderIds.has(l.id)) errors.push(`general ${l.id}: id finns redan`);
    leaderIds.add(l.id);
  }
  const brigadeIds = new Set(brigadeTypes.map((b) => b.id));
  const techIds = new Set(technologies.map((t) => t.id));
  // Modellnamnen: kända typer och tekniker, och nationer som finns (eller lånas ut).
  if (modelNames) {
    const typeIds = new Set([...unitTypes.map((t) => t.id), ...shipTypes.map((t) => t.id), ...airTypes.map((t) => t.id), ...brigadeTypes.map((b) => b.id)]);
    for (const [type, techs] of Object.entries(modelNames.names)) {
      if (!typeIds.has(type)) errors.push(`modellnamn: okänd typ ${type}`);
      for (const [tech, per] of Object.entries(techs)) {
        if (!techIds.has(tech)) errors.push(`modellnamn ${type}: okänd teknik ${tech}`);
        // Namnen är gemensamma för alla scenarier; nationer som saknas i just detta hoppas över.
        for (const tag of Object.keys(per)) if (!/^[A-Z]{3}$/.test(tag)) errors.push(`modellnamn ${type}/${tech}: ogiltig nation ${tag}`);
      }
    }
  }
  for (const t of unitTypes) {
    if (t.requires && !techIds.has(t.requires)) errors.push(`${t.id}: okänd teknik ${t.requires}`);
    for (const b of t.brigades ?? []) if (!brigadeIds.has(b)) errors.push(`${t.id}: okänd brigad ${b}`);
  }
  for (const b of brigadeTypes) if (b.requires && !techIds.has(b.requires)) errors.push(`${b.id}: okänd teknik ${b.requires}`);
  for (const u of scenario.units) {
    if (u.brigade && !unitTypes.find((t) => t.id === u.type)?.brigades?.includes(u.brigade)) {
      errors.push(`${u.name}: brigaden ${u.brigade} får inte sitta på ${u.type}`);
    }
  }
  // Teknikträdet: unika id, krav som finns och inte är senare än tekniken, kända enhetstyper.
  const techs = new Map(technologies.map((t) => [t.id, t]));
  if (techs.size !== technologies.length) errors.push("Dubbletter bland teknikerna");
  const unitIds = new Set(unitTypes.map((t) => t.id));
  for (const t of technologies) {
    for (const q of t.requires) {
      const req = techs.get(q);
      if (!req) errors.push(`${t.id}: okänt krav ${q}`);
      else if (req.year > t.year) errors.push(`${t.id}: kravet ${q} är från ett senare år`);
    }
    for (const e of t.effects) {
      if ("units" in e && e.units !== "all") for (const u of e.units) if (!unitIds.has(u)) errors.push(`${t.id}: okänd enhetstyp ${u}`);
      if ("ships" in e) for (const x of e.ships) if (!shipTypes.some((st) => st.id === x)) errors.push(`${t.id}: okänd fartygstyp ${x}`);
      if ("air" in e) for (const x of e.air) if (!airTypes.some((at) => at.id === x)) errors.push(`${t.id}: okänd flygtyp ${x}`);
      if ("brigades" in e) for (const x of e.brigades) if (!brigadeTypes.some((bt) => bt.id === x)) errors.push(`${t.id}: okänd brigadtyp ${x}`);
    }
  }
  for (const n of scenario.nations) {
    const have = new Set(n.techs ?? []);
    for (const id of n.techs ?? []) {
      const t = techs.get(id);
      if (!t) errors.push(`${n.tag}: okänd teknik ${id}`);
      else for (const q of t.requires) if (!have.has(q)) errors.push(`${n.tag}: ${id} kräver ${q}, som saknas vid start`);
    }
  }
  const provinces = new Map(map.provinces.map((p) => [p.id, p]));
  const tags = new Set(scenario.nations.map((n) => n.tag));

  if (provinces.size !== map.provinces.length) errors.push("Kartan: dubbletter bland provins-id");
  if (tags.size !== scenario.nations.length) errors.push("Dubbletter bland nationstaggar");
  map.provinces.forEach((p, i) => {
    if (p.index !== i + 1) errors.push(`Kartan: ${p.id} har index ${p.index}, väntat ${i + 1}`);
  });

  for (const p of map.provinces) {
    for (const n of p.neighbors) {
      const other = provinces.get(n);
      if (!other) errors.push(`Kartan: ${p.id} har okänd granne ${n}`);
      else if (!other.neighbors.includes(p.id)) errors.push(`Kartan: ${p.id} → ${n} saknar motsvarande ${n} → ${p.id}`);
    }
    for (const n of p.riverNeighbors) {
      if (!p.neighbors.includes(n)) errors.push(`Kartan: ${p.id} har flodgräns mot ${n} som inte är granne`);
      else if (!provinces.get(n)?.riverNeighbors.includes(p.id)) errors.push(`Kartan: flodgränsen ${p.id}–${n} är inte symmetrisk`);
    }
    if (p.kind === "sea") continue;
    const setup = scenario.provinces[p.id];
    const owner = setup?.owner ?? p.owner1939;
    if (!owner || !tags.has(owner)) errors.push(`${p.id}: ägaren ${owner} saknas bland scenariots nationer`);
  }
  for (const [id, setup] of Object.entries(scenario.provinces)) {
    if (!provinces.has(id)) errors.push(`Scenario: okänd provins ${id}`);
    if (setup.controller && !tags.has(setup.controller)) errors.push(`${id}: okänd kontrollant ${setup.controller}`);
  }
  const typeIds = new Set(unitTypes.map((t) => t.id));
  if (typeIds.size !== unitTypes.length) errors.push("Dubbletter bland enhetstyper");
  for (const n of scenario.nations) {
    if (n.capital && !provinces.has(n.capital)) errors.push(`${n.tag}: okänd huvudstad ${n.capital}`);
    for (const id of n.claims ?? []) if (!provinces.has(id)) errors.push(`${n.tag}: anspråk på okänd provins ${id}`);
  }
  for (const [a, b] of scenario.wars) {
    if (!tags.has(a) || !tags.has(b) || a === b) errors.push(`Ogiltigt krig: ${a}–${b}`);
  }
  for (const { nation: n, against: e } of scenario.aiHold) {
    if (!tags.has(n) || !tags.has(e) || n === e) errors.push(`Ogiltig AI-återhållsamhet: ${n}→${e}`);
  }
  const factionIds = new Set(scenario.factions.map((f) => f.id));
  const inFaction = new Map<string, string>();
  for (const f of scenario.factions) {
    if (!f.members.includes(f.leader)) errors.push(`${f.id}: ledaren ${f.leader} är inte medlem`);
    for (const m of f.members) {
      if (!tags.has(m)) errors.push(`${f.id}: okänd medlem ${m}`);
      if (inFaction.has(m)) errors.push(`${m} är med i både ${inFaction.get(m)} och ${f.id}`);
      inFaction.set(m, f.id);
    }
  }
  for (const [a, b] of [...scenario.pacts, ...scenario.guarantees]) {
    if (!tags.has(a) || !tags.has(b) || a === b) errors.push(`Ogiltig pakt eller garanti: ${a}–${b}`);
  }
  for (const n of scenario.nations) {
    if (n.lean && !factionIds.has(n.lean)) errors.push(`${n.tag}: lutar åt okänd fraktion ${n.lean}`);
  }
  for (const [g, h] of scenario.militaryAccess) {
    if (!tags.has(g) || !tags.has(h) || g === h) errors.push(`Ogiltig militär passage: ${g}→${h}`);
  }
  for (const u of scenario.units) {
    if (!typeIds.has(u.type)) errors.push(`Enhet ${u.name}: okänd enhetstyp ${u.type}`);
    if (!tags.has(u.owner)) errors.push(`Enhet ${u.name}: okänd ägare ${u.owner}`);
    if (!provinces.has(u.location)) errors.push(`Enhet ${u.name}: okänd provins ${u.location}`);
  }

  const eventIds = new Set(events.map((e) => e.id));
  if (eventIds.size !== events.length) errors.push("Dubbletter bland event-id");
  for (const e of events) {
    for (const t of e.fire_for) if (t !== "*" && !tags.has(t)) errors.push(`Event ${e.id}: okänd nation ${t}`);
    const json = JSON.stringify(e);
    for (const m of json.matchAll(/"(?:fire_event|event_fired)":"([a-z0-9_]+)"/g)) {
      if (!eventIds.has(m[1]!)) errors.push(`Event ${e.id}: refererar okänt event ${m[1]}`);
    }
    for (const m of json.matchAll(/"province":"([a-z0-9_]+)"/g)) {
      if (!provinces.has(m[1]!)) errors.push(`Event ${e.id}: okänd provins ${m[1]}`);
    }
  }
  return errors;
}

/**
 * Industrikapacitet (IC) för en provins: efter största ortens storlek, och högre i mer
 * utvecklade länder (infrastrukturen används som mått på utvecklingsnivå).
 */
export function industryFor(cityPop: number, infra: number): number {
  const base = cityPop >= 1_000_000 ? 4 : cityPop >= 500_000 ? 2.5 : cityPop >= 200_000 ? 1.5 : cityPop >= 50_000 ? 0.8 : 0.3;
  return Math.round(base * (0.5 + infra) * 100) / 100;
}

/** Officerskårens täckning för nationer utan egen uppgift. */
const DEFAULT_OFFICERS = 0.85;

/** Skapar ett startläge för simuleringen från karta + scenario. */
export function createInitialState({
  scenario,
  map,
  unitTypes,
  events,
  resources,
  harbors,
  technologies = [],
  brigadeTypes = [],
  leaders = [],
  shipTypes = [],
  airTypes = [],
  modelNames,
}: LoadedScenario): GameState {
  const nations = Object.fromEntries(scenario.nations.map((n) => [n.tag, n]));
  const provinces: Record<string, Province> = {};
  for (const p of map.provinces) {
    if (p.kind === "sea") continue; // havszoner används först när flottan finns
    const setup = scenario.provinces[p.id] ?? {};
    const owner = setup.owner ?? p.owner1939!;
    provinces[p.id] = {
      id: p.id,
      name: setup.name ?? p.name,
      owner,
      controller: setup.controller ?? owner,
      terrain: setup.terrain ?? p.terrain,
      infra: setup.infra ?? nations[owner]?.infra ?? 0.5,
      neighbors: [...p.neighbors],
      rivers: [...p.riverNeighbors],
      coastal: p.coastal,
      ...(setup.port ? { port: true } : {}),
      industry: setup.industry ?? industryFor(p.cityPop, setup.infra ?? nations[owner]?.infra ?? 0.5),
      ...(setup.colonial ? { colonial: true } : { core: owner }),
      ...(setup.victoryPoints ? { victoryPoints: setup.victoryPoints } : {}),
      ...(setup.fort ? { fort: setup.fort } : {}),
      ...(setup.navalBase ? { navalBase: setup.navalBase } : {}),
      ...(setup.airBase ? { airBase: setup.airBase } : {}),
      ...(setup.aa ? { aa: setup.aa } : {}),
      ...(setup.radar ? { radar: setup.radar } : {}),
      ...(setup.navalBase && harbors?.[p.id] ? { harbor: harbors[p.id]!.slice(0, 4) as [number, number, number, number] } : {}),
      ...(p.seaNeighbors.length ? { seaZones: [...p.seaNeighbors] } : {}),
      x: p.x,
      y: p.y,
      ...(p.lon !== undefined && p.lat !== undefined ? { lon: p.lon, lat: p.lat } : {}),
    };
  }
  distributePopulation(provinces, map, scenario);
  placeResources(provinces, map, resources ?? []);
  const types = Object.fromEntries(unitTypes.map((t) => [t.id, t]));
  const units: Record<string, Unit> = {};
  const experienceOf = new Map(scenario.nations.map((n) => [n.tag, n.experience ?? 0]));
  scenario.units.forEach((u, i) => {
    const id = `u${String(i + 1).padStart(3, "0")}`;
    const exp = experienceOf.get(u.owner) ?? 0;
    units[id] = { id, ...u, org: types[u.type]?.maxOrg ?? 0, path: [], progress: 0, ...(exp > 0 ? { experience: exp } : {}) };
  });
  const state: GameState = {
    tick: 0,
    startDate: scenario.startDate,
    rngState: scenario.seed,
    kmPerPixel: map.kmPerPixel,
    unitTypes: types,
    ...(brigadeTypes.length > 0 ? { brigadeTypes: Object.fromEntries(brigadeTypes.map((b) => [b.id, { ...b }])) } : {}),
    ...(map.provinces.some((p) => p.kind === "sea")
      ? {
          seaZones: Object.fromEntries(
            map.provinces
              .filter((p) => p.kind === "sea")
              .map((p) => [
                p.id,
                {
                  id: p.id,
                  name: p.name,
                  neighbors: [...p.neighbors],
                  coasts: [...p.seaNeighbors],
                  x: p.x,
                  y: p.y,
                  ...(p.lon !== undefined && p.lat !== undefined ? { lon: p.lon, lat: p.lat } : {}),
                },
              ]),
          ),
        }
      : {}),
    ...(shipTypes.length > 0 ? { shipTypes: Object.fromEntries(shipTypes.map((t) => [t.id, { ...t }])) } : {}),
    ...(scenario.fleets.length > 0 ? { fleets: fleetsFrom(scenario.fleets, shipTypes) } : {}),
    ...(airTypes.length > 0 ? { airTypes: Object.fromEntries(airTypes.map((t) => [t.id, { ...t }])) } : {}),
    ...(scenario.wings.length > 0
      ? {
          wings: Object.fromEntries(
            scenario.wings.map((w, i) => {
              const id = `w${String(i + 1).padStart(3, "0")}`;
              const max = airTypes.find((t) => t.id === w.type)?.maxOrg ?? 30;
              return [id, { id, owner: w.owner, name: w.name, type: w.type, base: w.base, strength: 100, org: max }];
            }),
          ),
          nextWingSeq: scenario.wings.length + 1,
        }
      : {}),
    ...(leaders.some((l) => nations[l.nation])
      ? {
          leaders: Object.fromEntries(
            leaders
              .filter((l) => nations[l.nation])
              .map((l) => {
                // En period (from/until) blir en lista; flera perioder anges direkt.
                const { until, reason, periods, promotions, ...rest } = l;
                const ps = periods ?? (until ? [{ from: l.from, until, reason }] : undefined);
                return [l.id, { ...rest, traits: [...l.traits], ...(ps ? { periods: ps.map((p) => ({ ...p })) } : {}), ...(promotions ? { promotions: promotions.map((p) => ({ ...p })) } : {}) }];
              }),
          ),
          armies: {},
        }
      : {}),
    ...(modelNames ? { modelNames } : {}),
    ...(technologies.length > 0
      ? {
          technologies: Object.fromEntries(technologies.map((t) => [t.id, { ...t, requires: [...t.requires] }])),
          research: Object.fromEntries(
            scenario.nations.map((n) => [
              n.tag,
              { done: [...(n.techs ?? [])], active: [], queue: [], progress: {}, ...(n.researchBonus ? { bonus: { ...n.researchBonus } } : {}) },
            ]),
          ),
        }
      : {}),
    wars: [],
    battles: {},
    events,
    flags: {},
    firedEvents: {},
    pendingEvents: [],
    humanNations: [],
    capitulated: [],
    peaceOffers: [],
    warStart: {},
    access: scenario.militaryAccess.map(([g, h]) => [g, h] as [string, string]),
    aiHold: scenario.aiHold.map((h) => ({ ...h })),
    ...(Object.keys(scenario.puppets).length ? { puppets: { ...scenario.puppets } } : {}),
    ...(scenario.modifiers.length
      ? { modifiers: scenario.modifiers.map(({ days, ...m }) => ({ ...m, start: 0, until: Math.round(days * 24) })) }
      : {}),
    ...(Object.keys(scenario.rearmament).length ? { rearmament: Object.fromEntries(Object.entries(scenario.rearmament).map(([t, r]) => [t, { ...r }])) } : {}),
    navalPowers: [...scenario.navalPowers],
    ...(scenario.factions.length > 0
      ? {
          factions: scenario.factions.map((f) => ({ ...f, members: [...f.members].sort() })),
          neutrality: Object.fromEntries(scenario.nations.map((n) => [n.tag, n.neutrality ?? DEFAULT_NEUTRALITY])),
          lean: Object.fromEntries(scenario.nations.flatMap((n) => (n.lean ? [[n.tag, n.lean]] : []))),
          casusBelli: [],
          pacts: scenario.pacts.map(([a, b]) => (a < b ? { a, b } : { a: b, b: a })),
          guarantees: scenario.guarantees.map(([g, t]) => [g, t] as [string, string]),
          diploRequests: [],
          nextDiplo: 1,
        }
      : {}),
    trades: [],
    nextTrade: 1,
    peaceCooldowns: {},
    settings: { historicalAI: scenario.historicalAI },
    supply: {},
    economy: {},
    provinces,
    nations: Object.fromEntries(scenario.nations.map((n) => [n.tag, { tag: n.tag, name: n.name, color: n.color, playable: n.playable, capital: n.capital, ...(n.quality !== undefined ? { quality: n.quality } : {}), ...(n.idleCapacity ? { idleCapacity: n.idleCapacity } : {}), ...(n.gauge && n.gauge !== "standard" ? { gauge: n.gauge } : {}), ...(n.evacuationSpeed !== undefined ? { evacuationSpeed: n.evacuationSpeed } : {}), ...(n.peaceRule ? { peaceRule: n.peaceRule } : {}), ...(n.oilPatron ? { oilPatron: n.oilPatron } : {}), ...(n.government ? { government: n.government } : {}), ...(n.dormant ? { dormant: n.dormant } : {}) }])),
    units,
    nextUnitSeq: scenario.units.length + 1,
    nextFleetSeq: scenario.fleets.length + 1,
  };
  for (const [a, b] of scenario.wars) addWar(state, a, b);
  computeSupply(state);
  // Industrin syns direkt i startläget (annars först efter första speldagen).
  // Mobilisering och arbetskraft vid start.
  for (const n of scenario.nations) economyOf(state, n.tag).mobilization = n.mobilization;
  const growth = manpowerGrowthAll(state);
  for (const n of scenario.nations) {
    const econ = economyOf(state, n.tag);
    econ.manpowerGrowth = Math.round((growth.get(n.tag) ?? 0) * 100) / 100;
    econ.manpower = n.manpower ?? Math.round((growth.get(n.tag) ?? 0) * START_POOL_DAYS);
  }
  // Förnödenhetslager vid start: lagermålet i dagars förbrukning.
  const use = new Map<string, number>();
  for (const u of Object.values(state.units)) {
    const level = state.supply[u.owner]?.[u.location] ?? 0;
    use.set(u.owner, (use.get(u.owner) ?? 0) + supplyUseOf(state, u.type) * (u.strength / 100) * level);
  }
  for (const tag of Object.keys(state.nations).sort()) {
    const econ = economyOf(state, tag);
    econ.supplies = Math.round((use.get(tag) ?? 0) * (econ.supplyTargetDays ?? DEFAULT_SUPPLY_DAYS));
  }
  for (const tag of Object.keys(state.nations).sort()) {
    const econ = economyOf(state, tag);
    const factor = MOBILIZATION[econ.mobilization ?? "limited"].icFactor;
    econ.ic = econ.unused = econ.icBase = Math.round(industryOf(state, tag).total * factor * 10) / 10;
  }
  // Råvarulager vid start och syntetbränsle.
  const oilNeed = new Map<string, number>();
  for (const u of Object.values(state.units)) {
    oilNeed.set(u.owner, (oilNeed.get(u.owner) ?? 0) + oilUseOf(state, u, state.supply[u.owner]?.[u.location] ?? 0, false));
  }
  for (const n of scenario.nations) {
    const econ = economyOf(state, n.tag);
    const ic = econ.ic;
    const days = n.stockDays ?? {};
    econ.stock = {
      coal: Math.round(ic * INDUSTRY_USE.coal * (days.coal ?? START_STOCK_DAYS)),
      ore: Math.round(ic * INDUSTRY_USE.ore * (days.ore ?? START_STOCK_DAYS)),
      rare: Math.round(ic * INDUSTRY_USE.rare * (days.rare ?? START_STOCK_DAYS)),
      oil: Math.round(Math.min(ic * OIL_CAP_PER_IC, ((oilNeed.get(n.tag) ?? 0) + ic * (n.civilOil ?? 0) * 0.7) * (days.oil ?? START_OIL_DAYS))),
      ...n.stock,
    };
    econ.industryFactor = 1;
    econ.oilFactor = 1;
    if (n.syntheticOil) econ.syntheticOil = n.syntheticOil;
    if (n.civilOil) econ.civilOil = n.civilOil;
    if (n.syntheticRare) econ.syntheticRare = n.syntheticRare;
  }
  // Startteknik höjer max-organisationen: enheterna börjar fulla.
  if (state.research) for (const u of Object.values(state.units)) u.org = statsOf(state, u).maxOrg;
  // Vädret finns från början (kartan visar det redan när spelet står pausat).
  updateWeather(state);
  // Spårvidd: provinsen har ägarens spårvidd från start (railway.ts).
  for (const p of Object.values(state.provinces)) {
    const g = state.nations[p.owner]?.gauge;
    if (g && g !== "standard") p.gauge = g;
  }
  // Livsmedel: varje nations produktion kalibreras mot dess självförsörjning och fördelas på
  // provinserna efter terräng och befolkning (kolonier räknas varken som producenter eller ätare).
  const selfSuff = new Map(scenario.nations.map((n) => [n.tag, n.foodSelfSufficiency ?? DEFAULT_FOOD_SELF_SUFFICIENCY]));
  const foodWeight = new Map<string, number>();
  const weightSum = new Map<string, number>();
  const popSum = new Map<string, number>();
  for (const p of Object.values(state.provinces)) {
    if (p.colonial || !p.population) continue;
    const w = (FOOD_TERRAIN[p.terrain] ?? 0.5) * Math.pow(p.population, 0.7);
    foodWeight.set(p.id, w);
    weightSum.set(p.owner, (weightSum.get(p.owner) ?? 0) + w);
    popSum.set(p.owner, (popSum.get(p.owner) ?? 0) + p.population);
  }
  for (const [id, w] of foodWeight) {
    const p = state.provinces[id]!;
    const total = ((popSum.get(p.owner) ?? 0) / 1000) * (selfSuff.get(p.owner) ?? DEFAULT_FOOD_SELF_SUFFICIENCY);
    const amount = Math.round((total * w) / (weightSum.get(p.owner) || 1) * 1000) / 1000;
    if (amount > 0) p.resources = { ...(p.resources ?? {}), food: amount };
  }
  for (const [tag, pop] of popSum) {
    const econ = state.economy?.[tag];
    if (!econ?.stock) continue;
    const need = Math.round(pop) / 1000;
    econ.foodNeed = Math.round(need * 100) / 100;
    econ.foodFactor = 1;
    econ.stock.food ??= Math.round(need * FOOD_START_DAYS);
  }
  // Inrikespolitikens reglage: scenariots värden, annars standard efter statsskick (policy.ts).
  state.policies = Object.fromEntries(
    scenario.nations.map((n) => [n.tag, { ...(n.policy ?? DEFAULT_POLICY[n.government ?? "authoritarian"]) }]),
  );
  // Officerskåren (officers.ts): täckningen vid start plus reservofficerarna.
  for (const n of scenario.nations) {
    const econ = state.economy?.[n.tag];
    if (!econ || !scenario.nations.some((x) => x.officers !== undefined)) continue;
    econ.officerNeed = Math.round(officerNeed(state, n.tag) * 100) / 100;
    econ.officers = Math.round((econ.officerNeed * (n.officers ?? DEFAULT_OFFICERS)) * 1000) / 1000;
    econ.officerPeak = econ.officers;
    econ.officerReserve = n.officerReserve ?? 0;
    econ.depots = n.depots ?? 0;
    econ.trainingLevel = "full";
  }
  for (const w of Object.values(state.wings ?? {})) {
    const t = pilotTraining(state, w.owner);
    if (t > (w.experience ?? 0)) w.experience = t;
  }
  // Utbildningen (combat.ts): förbanden vid start har minst nationens utbildning som erfarenhet.
  for (const u of Object.values(state.units)) {
    const t = trainingOf(state, u.owner);
    if (t > (u.experience ?? 0)) u.experience = t;
  }
  // Missnöje vid start och konsumtionsvarornas andel (spelarna börjar på kravet).
  for (const n of scenario.nations) {
    const econ = state.economy?.[n.tag];
    if (!econ) continue;
    if (n.dissent) econ.dissent = n.dissent;
    const atWar = state.wars.some(([a, b]) => a === n.tag || b === n.tag);
    // Krigsekonomin: scenariots värde är både startläget och fredsnivån.
    const w = n.warEconomy ?? (atWar ? DEFAULT_WAR_ECONOMY.war : DEFAULT_WAR_ECONOMY.peace);
    econ.warEconomy = w;
    const v = n.serial ?? 0;
    econ.serial = { infantry: v, vehicles: v, aircraft: v, ships: v, supplies: v };
    econ.warEconomyBase = n.warEconomyPeace ?? n.warEconomy ?? DEFAULT_WAR_ECONOMY.peace;
    econ.consumerShare = consumerDemand(state, n.tag);
  }
  // Byggen som var kända av alla vid start (underrättelser om byggen, intel.ts).
  initPublicBuildings(state);
  initForceTally(state);
  // Relationer, aggressivitet och diplomatiska poäng (bara när scenariot har fraktioner och neutralitet).
  if (state.neutrality) {
    initRelations(state);
    for (const n of scenario.nations) if (n.belligerence) state.belligerence![n.tag] = n.belligerence;
  }
  for (const n of scenario.nations) {
    for (const id of n.claims ?? []) {
      const p = state.provinces[id];
      if (p && p.owner !== n.tag) p.claims = [...(p.claims ?? []), n.tag].sort();
    }
  }
  return state;
}

/** Lägger varje råvarukälla på närmaste landprovins (efter longitud och latitud). */
function placeResources(provinces: Record<string, Province>, map: MapData, sources: ResourceSourcesData["sources"]) {
  const land = map.provinces.filter((p) => p.kind !== "sea" && p.lon !== undefined && p.lat !== undefined && provinces[p.id]);
  for (const s of sources) {
    let best: string | null = s.province && provinces[s.province] ? s.province : null;
    let bd = Infinity;
    const c = Math.cos((s.lat * Math.PI) / 180);
    for (const p of best ? [] : land) {
      const dx = ((((p.lon! - s.lon + 540) % 360) - 180) * c);
      const dy = p.lat! - s.lat;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = p.id;
      }
    }
    if (!best) continue;
    const prov = provinces[best]!;
    prov.resources ??= {};
    prov.resources[s.resource] = Math.round(((prov.resources[s.resource] ?? 0) + s.amount) * 100) / 100;
  }
}

/** Råvarulager vid start för nationer utan eget värde, i dagars förbrukning. */
const START_STOCK_DAYS = 180;
const START_OIL_DAYS = 90;

/** Arbetskraftspool vid start för nationer utan eget värde: så här många dagars rekryter. */
const START_POOL_DAYS = 180;

/**
 * Landsbygdens befolkningstäthet per terräng (invånare per km²), för att fördela en nations
 * befolkning på provinserna tillsammans med städernas storlek.
 */
const RURAL_DENSITY: Record<string, number> = {
  plains: 30,
  urban: 30,
  forest: 10,
  hills: 18,
  mountain: 6,
  marsh: 4,
  desert: 0.5,
  jungle: 5,
};

/**
 * Hur glest landet är mot vad terrängen säger: kallt, torrt eller otillgängligt (lon0, lon1, lat0,
 * lat1, andel; den första rutan som träffar gäller). Utan dem bodde mer än hälften av Sovjets folk
 * öster om Ural, och Kanadas folkrikaste provins var Igloolik.
 */
const SPARSE: [number, number, number, number, number][] = [
  [-180, -50, 52, 90, 0.005], // Alaska, norra Kanada, Grönland
  [-130, -50, 49, 52, 0.15], // präriens och Labradors norra del
  [-120, -101, 30, 49, 0.12], // Klippiga bergen och de torra slätterna
  [4, 32, 62, 72, 0.15], // norra Skandinavien och Finland
  [32, 60, 62, 90, 0.1], // norra Ryssland
  [60, 180, 57.5, 90, 0.01], // norra Sibirien
  [95, 180, 42, 57.5, 0.06], // östra Sibirien, Amur och Kamtjatka
  [60, 95, 50, 57.5, 0.3], // Transsibiriska bältet
  [50, 76, 43, 50, 0.08], // Kazakstans stäpp
  [50, 64, 36, 43, 0.08], // Karakum
  [76, 103, 27, 50, 0.04], // Tibet, Xinjiang och Gobi
  [103, 118, 41.5, 50, 0.08], // Mongoliet
  [-76, -48, -14, 6, 0.08], // Amazonas
  [-76, -60, -56, -39, 0.08], // Patagonien
  [-15, 35, 17, 29.5, 0.02], // Sahara
  [35, 60, 13, 31, 0.1], // Arabien
  [113, 141, -32, -11, 0.01], // Australiens inland och norr
  [141, 146, -32, -11, 0.05],
];
const sparseness = (lon: number | undefined, lat: number | undefined) =>
  lon === undefined || lat === undefined ? 1 : (SPARSE.find(([a, b, c, d]) => lon >= a && lon < b && lat >= c && lat < d)?.[4] ?? 1);

/**
 * Fördelar varje nations befolkning (scenariots `population`, i tusental) på dess provinser,
 * efter städernas storlek plus landsbygd efter yta och terräng. Har nationen `colonialPopulation`
 * fördelas den på kolonierna och `population` på kärnlandet. Nationer utan siffra får en
 * uppskattning direkt ur städer och landsbygd.
 */
function distributePopulation(provinces: Record<string, Province>, map: MapData, scenario: ScenarioData) {
  const meta = new Map(map.provinces.map((p) => [p.id, p]));
  const weight = (p: Province) => {
    const m = meta.get(p.id)!;
    return (m.cityPop ?? 0) / 1000 + ((m.areaKm2 ?? 0) * (RURAL_DENSITY[p.terrain] ?? 10) * sparseness(m.lon, m.lat)) / 1000;
  };
  const byOwner = new Map<string, Province[]>();
  for (const id of Object.keys(provinces).sort()) {
    const p = provinces[id]!;
    (byOwner.get(p.owner) ?? byOwner.set(p.owner, []).get(p.owner)!).push(p);
  }
  const spread = (list: Province[], total: number) => {
    const sum = list.reduce((s, p) => s + weight(p), 0);
    for (const p of list) p.population = Math.round((sum > 0 ? (total * weight(p)) / sum : total / list.length) * 10) / 10;
  };
  const nations = new Map(scenario.nations.map((n) => [n.tag, n]));
  for (const [tag, list] of byOwner) {
    const n = nations.get(tag);
    if (n?.population === undefined) {
      for (const p of list) p.population = Math.round(weight(p) * 10) / 10;
    } else if (n.colonialPopulation !== undefined) {
      const core = list.filter((p) => !p.colonial), colonies = list.filter((p) => p.colonial);
      spread(core.length ? core : list, n.population);
      if (colonies.length) spread(colonies, n.colonialPopulation);
    } else {
      spread(list, n.population);
    }
  }
}
