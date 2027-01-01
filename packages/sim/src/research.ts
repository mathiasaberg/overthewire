/**
 * Forskning.
 *
 * - Teknikträdet ligger i data (`technologies.yaml`): område, historiskt år, grundtid, krav och effekter.
 * - Forskningsplatser: 1 + IC ÷ 30, högst 5 (ingen forskning under 10 IC). Platserna blir dyrare ju
 *   fler som används: den första kostar 2 IC per dag, den andra 4, … den femte 10 (alla fem 30 IC).
 *   Kostnaden tas efter förnödenheterna men före produktionskön. Räcker IC inte forskar alla
 *   platser långsammare. Med drygt 400 tekniker hinner ingen allt: forskningen är en prioritering.
 * - Tid: grundtiden gäller under teknikens år. Före året blir den 30 % längre per år i förväg,
 *   efter året 10 % kortare per år (högst 40 %). Nationella styrkor gör ett område snabbare.
 * - Effekter gäller alla enheter direkt när tekniken blir klar (modifierare per nation, cachade
 *   på listan med färdiga tekniker). Syntetbränsle och syntetiska material läggs till en gång.
 * - AI fyller sina platser med den tidigaste tillgängliga tekniken, styrkor först; flottans och
 *   flygets tekniker tidigare efter hur stor del av IC:n som går dit (en sjömakt i krig: 0,7 år).
 */
import { productionShares } from "./aiproduction.js";
import { frontDistances } from "./production.js";
import { policyFactor } from "./policy.js";
import { modifierFactor } from "./modifiers.js";
import type { AirMissionType, AirType, GameState, NationResearch, NationTag, Ship, ShipType, TechArea, Technology, UnitType, UnitTypeId } from "./state.js";
import type { SimEvent } from "./tick.js";
import { dateAt } from "./time.js";

/** IC per dag för den första aktiva forskningsplatsen; plats n kostar n gånger så mycket. */
export const RESEARCH_SLOT_IC = 2;

/** IC per dag för n aktiva platser: 2 + 4 + … + 2n. */
export function researchCost(n: number): number {
  return (RESEARCH_SLOT_IC * n * (n + 1)) / 2;
}
/** IC per forskningsplats (1 + IC ÷ 30). */
const IC_PER_SLOT = 30;
export const MAX_RESEARCH_SLOTS = 5;
/** Under så här mycket IC forskar man inte alls. */
const MIN_RESEARCH_IC = 10;
/** Tidsfaktor per år före respektive efter teknikens år. */
const AHEAD_PER_YEAR = 0.3;
const BEHIND_PER_YEAR = 0.1;
const BEHIND_FLOOR = 0.6;
/** Längsta kö. */
const MAX_RESEARCH_QUEUE = 20;
/** AI: en andel av IC till flotta eller flyg flyttar områdets tekniker så här många år per hel andel. */
const SITUATION_YEARS = 2;
/** AI: en sjömakt med hela kriget på andra sidan havet tar landstigningstekniken så här många år tidigare. */
const LANDING_YEARS = 3;
/** AI: den som förbrukar mer olja än den utvinner och har mindre än OIL_SHORT_DAYS i lager forskar fram syntetbränsle och raffinering så här många år tidigare. */
const OIL_YEARS = 3;
const OIL_SHORT_DAYS = 540;
/** AI:ns ordning mellan områden när åren är lika. */
const AREA_ORDER: Record<TechArea, number> = {
  industry: 0,
  infantry: 1,
  artillery: 2,
  armor: 3,
  land_doctrine: 4,
  electronics: 5,
  aircraft: 6,
  air_doctrine: 7,
  naval: 8,
  naval_doctrine: 9,
  secret: 10,
};

export const TECH_AREAS: TechArea[] = [
  "infantry",
  "armor",
  "artillery",
  "naval",
  "aircraft",
  "industry",
  "electronics",
  "land_doctrine",
  "naval_doctrine",
  "air_doctrine",
  "secret",
];
export const TECH_AREA_NAMES: Record<TechArea, string> = {
  infantry: "Infantry",
  armor: "Armour",
  artillery: "Artillery",
  naval: "Naval",
  aircraft: "Aircraft",
  industry: "Industry",
  electronics: "Electronics",
  land_doctrine: "Land doctrine",
  naval_doctrine: "Naval doctrine",
  air_doctrine: "Air doctrine",
  secret: "Secret weapons",
};

// --- Modifierare --------------------------------------------------------------

export interface UnitMods {
  softAttack: number;
  hardAttack: number;
  defense: number;
  toughness: number;
  morale: number;
  org: number;
  speed: number;
  supply: number;
  oil: number;
}

export interface BrigadeMods {
  softAttack: number;
  hardAttack: number;
  defense: number;
}

export interface ShipMods {
  seaAttack: number;
  subAttack: number;
  convoyAttack: number;
  shore: number;
  aa: number;
  seaDefense: number;
  airDefense: number;
  detection: number;
  visibility: number;
  speed: number;
  range: number;
}

export interface AirMods {
  airAttack: number;
  softAttack: number;
  hardAttack: number;
  navalAttack: number;
  strategicAttack: number;
  airDefense: number;
  surfaceDefense: number;
  speed: number;
  range: number;
  org: number;
}

export interface TechMods {
  unit: Record<UnitTypeId, UnitMods>;
  brigade: Record<string, BrigadeMods>;
  ship: Record<string, ShipMods>;
  air: Record<string, AirMods>;
  industry: number;
  resourceUse: number;
  refining: number;
  landingCraft: number;
  manpower: number;
  reinforce: number;
  buildCost: number;
  buildTime: number;
  navalBuild: number;
  research: number;
  aaEffect: number;
  radarEffect: number;
  convoyDefense: number;
  landing: number;
  upgradeCost: number;
  training: number;
  officers: number;
  command: number;
  pilots: number;
  serial: number;
  airMission: Partial<Record<AirMissionType, number>>;
}

type ScalarMod = Exclude<keyof TechMods, "unit" | "brigade" | "ship" | "air" | "airMission">;

const modsCache = new WeakMap<string[], TechMods>();
const NO_DONE: string[] = [];

function emptyUnitMods(): UnitMods {
  return { softAttack: 0, hardAttack: 0, defense: 0, toughness: 0, morale: 0, org: 0, speed: 0, supply: 0, oil: 0 };
}
function emptyShipMods(): ShipMods {
  return { seaAttack: 0, subAttack: 0, convoyAttack: 0, shore: 0, aa: 0, seaDefense: 0, airDefense: 0, detection: 0, visibility: 0, speed: 0, range: 0 };
}
function emptyAirMods(): AirMods {
  return { airAttack: 0, softAttack: 0, hardAttack: 0, navalAttack: 0, strategicAttack: 0, airDefense: 0, surfaceDefense: 0, speed: 0, range: 0, org: 0 };
}
function emptyMods(): TechMods {
  return {
    unit: {},
    brigade: {},
    ship: {},
    air: {},
    industry: 0,
    resourceUse: 0,
    refining: 0,
    landingCraft: 0,
    manpower: 0,
    reinforce: 0,
    buildCost: 0,
    buildTime: 0,
    navalBuild: 0,
    research: 0,
    aaEffect: 0,
    radarEffect: 0,
    convoyDefense: 0,
    landing: 0,
    upgradeCost: 0,
    training: 0,
    officers: 0,
    command: 0,
    pilots: 0,
    serial: 0,
    airMission: {},
  };
}

/** Lägger en tekniks effekter till modifierarna (enhets-, fartygs- och flygeffekter bara om `withTypes`). */
function addEffects(m: TechMods, state: GameState, tech: Technology, withTypes: boolean, withScalars: boolean) {
  for (const e of tech.effects) {
    if ("units" in e) {
      if (!withTypes) continue;
      for (const ut of e.units === "all" ? Object.keys(state.unitTypes) : e.units) {
        const u = (m.unit[ut] ??= emptyUnitMods());
        u.softAttack += (e.attack ?? 0) + (e.soft_attack ?? 0);
        u.hardAttack += (e.attack ?? 0) + (e.hard_attack ?? 0);
        u.defense += e.defense ?? 0;
        u.toughness += e.toughness ?? 0;
        u.morale += e.morale ?? 0;
        u.org += e.org ?? 0;
        u.speed += e.speed ?? 0;
        u.supply += e.supply ?? 0;
        u.oil += e.oil ?? 0;
      }
    } else if ("brigades" in e) {
      if (!withTypes) continue;
      for (const b of e.brigades) {
        const x = (m.brigade[b] ??= { softAttack: 0, hardAttack: 0, defense: 0 });
        x.softAttack += e.soft_attack ?? 0;
        x.hardAttack += e.hard_attack ?? 0;
        x.defense += e.defense ?? 0;
      }
    } else if ("ships" in e) {
      if (!withTypes) continue;
      for (const st of e.ships) {
        const x = (m.ship[st] ??= emptyShipMods());
        x.seaAttack += e.sea_attack ?? 0;
        x.subAttack += e.sub_attack ?? 0;
        x.convoyAttack += e.convoy_attack ?? 0;
        x.shore += e.shore ?? 0;
        x.aa += e.aa ?? 0;
        x.seaDefense += e.sea_defense ?? 0;
        x.airDefense += e.air_defense ?? 0;
        x.detection += e.detection ?? 0;
        x.visibility += e.visibility ?? 0;
        x.speed += e.speed ?? 0;
        x.range += e.range ?? 0;
      }
    } else if ("air" in e) {
      if (!withTypes) continue;
      for (const at of e.air) {
        const x = (m.air[at] ??= emptyAirMods());
        x.airAttack += e.air_attack ?? 0;
        x.softAttack += e.soft_attack ?? 0;
        x.hardAttack += e.hard_attack ?? 0;
        x.navalAttack += e.naval_attack ?? 0;
        x.strategicAttack += e.strategic_attack ?? 0;
        x.airDefense += e.air_defense ?? 0;
        x.surfaceDefense += e.surface_defense ?? 0;
        x.speed += e.speed ?? 0;
        x.range += e.range ?? 0;
        x.org += e.org ?? 0;
      }
    } else if (!withScalars) continue;
    else if ("air_mission" in e) m.airMission[e.air_mission] = (m.airMission[e.air_mission] ?? 0) + e.value;
    else if ("industry" in e) m.industry += e.industry;
    else if ("resource_use" in e) m.resourceUse += e.resource_use;
    else if ("refining" in e) m.refining += e.refining;
    else if ("landing_craft" in e) m.landingCraft += e.landing_craft;
    else if ("manpower" in e) m.manpower += e.manpower;
    else if ("reinforce" in e) m.reinforce += e.reinforce;
    else if ("build_cost" in e) m.buildCost += e.build_cost;
    else if ("build_time" in e) m.buildTime += e.build_time;
    else if ("naval_build" in e) m.navalBuild += e.naval_build;
    else if ("research" in e) m.research += e.research;
    else if ("aa_effect" in e) m.aaEffect += e.aa_effect;
    else if ("radar_effect" in e) m.radarEffect += e.radar_effect;
    else if ("convoy_defense" in e) m.convoyDefense += e.convoy_defense;
    else if ("landing" in e) m.landing += e.landing;
    else if ("upgrade_cost" in e) m.upgradeCost += e.upgrade_cost;
    else if ("training" in e) m.training += e.training;
    else if ("officers" in e) m.officers += e.officers;
    else if ("command" in e) m.command += e.command;
    else if ("pilots" in e) m.pilots += e.pilots;
    else if ("serial" in e) m.serial += e.serial;
  }
}

/**
 * Summan av effekterna från nationens färdiga tekniker, utom modellteknikernas enhetseffekter
 * (de beror på varje enhets modell, se modelMods). Cachad på listan med färdiga tekniker.
 */
export function techMods(state: GameState, tag: NationTag): TechMods {
  const done = state.research?.[tag]?.done ?? NO_DONE;
  const hit = modsCache.get(done);
  if (hit) return hit;
  const m = emptyMods();
  for (const id of done) {
    const t = state.technologies?.[id];
    if (t) addEffects(m, state, t, !t.model, true);
  }
  modsCache.set(done, m);
  return m;
}

// --- Generationer (modeller) ----------------------------------------------------

const chainCache = new WeakMap<object, Map<string, Technology[]>>();

/** Modellteknikerna för en enhets-, fartygs- eller flygtyp i ordning (år, sedan id). */
export function modelChain(state: GameState, typeId: string): Technology[] {
  const techs = state.technologies;
  if (!techs) return [];
  let byType = chainCache.get(techs);
  if (!byType) {
    byType = new Map();
    for (const t of Object.values(techs)) {
      if (!t.model) continue;
      for (const e of t.effects) {
        const ids = "units" in e ? (e.units === "all" ? [] : e.units) : "ships" in e ? e.ships : "air" in e ? e.air : [];
        for (const id of ids) {
          const list = byType.get(id) ?? [];
          if (!list.includes(t)) list.push(t);
          byType.set(id, list);
        }
      }
    }
    for (const list of byType.values()) list.sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1));
    chainCache.set(techs, byType);
  }
  return byType.get(typeId) ?? [];
}

/** Nationens senaste modellnivå för typen (antal färdiga modelltekniker i kedjan). */
const levelCache = new WeakMap<string[], Map<string, number>>();

export function nationModel(state: GameState, tag: NationTag, typeId: string): number {
  const done = state.research?.[tag]?.done;
  if (!done || done.length === 0) return 0;
  // Cachad på listan med färdiga tekniker (ny lista vid varje ändring).
  let cache = levelCache.get(done);
  if (!cache) levelCache.set(done, (cache = new Map()));
  const hit = cache.get(typeId);
  if (hit !== undefined) return hit;
  const set = new Set(done);
  let n = 0;
  for (const t of modelChain(state, typeId)) if (set.has(t.id)) n++;
  cache.set(typeId, n);
  return n;
}

/** Enhetens modellnivå: sin egen, annars nationens nuvarande. */
export function modelOf(state: GameState, x: { owner?: NationTag; type: string; model?: number }): number {
  return x.model ?? (x.owner ? nationModel(state, x.owner, x.type) : 0);
}

/** Namnet på modellen (t.ex. "Infantry 1941"), eller null för grundmodellen. */
export function modelName(state: GameState, typeId: string, level: number, owner?: NationTag): string | null {
  if (level <= 0) return null;
  const tech = modelChain(state, typeId)[level - 1];
  if (!tech) return null;
  return (owner && nationalName(state, typeId, tech.id, owner)) || tech.name;
}

/** Det nationella namnet för en modellteknik, om ägaren (eller dess namnkälla) har ett. */
export function nationalName(state: GameState, typeId: string, techId: string, owner: NationTag): string | null {
  const per = state.modelNames?.names[typeId]?.[techId];
  if (!per) return null;
  return per[owner] ?? per[state.modelNames!.sources[owner] ?? ""] ?? null;
}

/**
 * Modellens namn för gränssnittet. Med ägare används det nationella namnet ("Panzer V Panther
 * Ausf. D") om det finns, annars det generiska med version ("Medium Tank 1943"), eller för
 * grundmodellen (före den första modelltekniken) t.ex. "Infantry (pre-1918)".
 */
export function modelLabel(state: GameState, typeId: string, level: number, owner?: NationTag): string {
  const named = modelName(state, typeId, level, owner);
  if (named) return named;
  return genericModelLabel(state, typeId, level);
}

/** Det generiska namnet med version, utan nationellt namn (för tooltips). */
export function genericModelLabel(state: GameState, typeId: string, level: number): string {
  const named = modelName(state, typeId, level);
  if (named) return named;
  const type = state.unitTypes[typeId]?.name ?? state.shipTypes?.[typeId]?.name ?? state.airTypes?.[typeId]?.name ?? typeId;
  const first = modelChain(state, typeId)[0];
  return first ? `${type.replace(/ Division$/, "")} (pre-${first.year})` : type;
}

/** En divisions, flottiljs eller flygflottiljs modellnamn (se modelLabel). */
export function unitModelLabel(state: GameState, x: { owner?: NationTag; type: string; model?: number; lentFrom?: NationTag }): string {
  // En utlånad division behåller långivarens utrustning och därmed dess namn.
  return modelLabel(state, x.type, modelOf(state, x), x.lentFrom ?? x.owner);
}

/** Nationella namn för en modellteknik hos ägaren (alla typer den gäller, t.ex. slagskepp och slagkryssare). */
export function techNationalName(state: GameState, techId: string, owner: NationTag): string | null {
  const out: string[] = [];
  for (const type of Object.keys(state.modelNames?.names ?? {})) {
    const n = nationalName(state, type, techId, owner);
    if (n && !out.includes(n)) out.push(n);
  }
  return out.length ? out.join(" / ") : null;
}

/** Brigadernas modellkedjor: brigaderna har inga generationer, namnet följer den senaste tekniken. */
export const BRIGADE_MODEL_CHAINS: Record<string, string[]> = {
  artillery: ["art_model_1936", "art_model_1939", "art_model_1941", "art_model_1943", "art_model_1945"],
  anti_tank: ["art_at_guns_1938", "art_at_1940", "art_at_1942", "art_at_1944"],
  rocket_artillery: ["art_rockets_1941", "art_rockets_1943", "art_rockets_1945"],
  sp_artillery: ["art_self_propelled_1941", "art_sp_1943", "art_sp_1945"],
};

/** Brigadens modellnamn för ägaren: det nationella namnet för den senaste framforskade tekniken i kedjan. */
export function brigadeModelLabel(state: GameState, owner: NationTag, brigadeType: string): string | null {
  const done = new Set(state.research?.[owner]?.done ?? []);
  const chain = BRIGADE_MODEL_CHAINS[brigadeType] ?? [];
  const tech = [...chain].reverse().find((t) => done.has(t));
  if (!tech) return null;
  return nationalName(state, brigadeType, tech, owner) ?? state.technologies?.[tech]?.name ?? null;
}

const modelCache = new WeakMap<object, Map<string, TechMods>>();

/** Summan av modellteknikernas effekter för typen upp till och med nivån. */
function modelMods(state: GameState, typeId: string, level: number): TechMods | null {
  if (level <= 0 || !state.technologies) return null;
  let cache = modelCache.get(state.technologies);
  if (!cache) modelCache.set(state.technologies, (cache = new Map()));
  const key = `${typeId}@${level}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = emptyMods();
  for (const t of modelChain(state, typeId).slice(0, level)) addEffects(m, state, t, true, false);
  cache.set(key, m);
  return m;
}

const pct = (v: number) => Math.max(0.1, 1 + v / 100);
const typeCache = new WeakMap<TechMods, Map<string, Map<string, Map<number | string, unknown>>>>();
const NO_MODS: TechMods = emptyMods();

/** Cache per modifierare → slag (u, b, s, a) → typ → nivå (utan att bygga strängnycklar i varje anrop). */
function cached<T>(mods: TechMods, kind: string, type: string, level: number | string, make: () => T): T {
  let byKind = typeCache.get(mods);
  if (!byKind) typeCache.set(mods, (byKind = new Map()));
  let byType = byKind.get(kind);
  if (!byType) byKind.set(kind, (byType = new Map()));
  let byLevel = byType.get(type);
  if (!byLevel) byType.set(type, (byLevel = new Map()));
  const hit = byLevel.get(level);
  if (hit !== undefined) return hit as T;
  const v = make();
  byLevel.set(level, v);
  return v;
}

function sumUnitMods(a: UnitMods | undefined, b: UnitMods | undefined): UnitMods | undefined {
  if (!a) return b;
  if (!b) return a;
  const out = emptyUnitMods();
  for (const k of Object.keys(out) as (keyof UnitMods)[]) out[k] = a[k] + b[k];
  return out;
}

/**
 * Enhetstypen med nationens tekniker och en modellnivå (standard: nationens senaste): anfall,
 * försvar, organisation, fart, förnödenheter och olja.
 */
export function unitTypeOf(state: GameState, owner: NationTag, typeId: UnitTypeId, level?: number): UnitType {
  const base = state.unitTypes[typeId]!;
  if (!state.research?.[owner]?.done.length) return base;
  const lvl = level ?? nationModel(state, owner, typeId);
  const mods = techMods(state, owner);
  return cached(mods, "u", typeId, lvl, () => {
    const u = sumUnitMods(mods.unit[typeId], modelMods(state, typeId, lvl)?.unit[typeId]);
    return u
      ? {
          ...base,
          softAttack: base.softAttack * pct(u.softAttack),
          hardAttack: base.hardAttack * pct(u.hardAttack),
          defense: base.defense * pct(u.defense),
          toughness: base.toughness * pct(u.toughness),
          morale: base.morale * pct(u.morale),
          maxOrg: base.maxOrg + u.org,
          speed: base.speed * pct(u.speed),
          supplyUse: (base.supplyUse ?? 0) * pct(u.supply),
          oilUse: (base.oilUse ?? 0) * pct(u.oil),
        }
      : base;
  });
}

/**
 * En divisions värden: typen med nationens tekniker och divisionens modell, plus brigaden
 * (fasta tillägg till attack, försvar och tålighet med brigadteknikerna, faktor på farten,
 * egen förbrukning).
 */
export function statsOf(state: GameState, u: { owner: NationTag; type: UnitTypeId; brigade?: string; model?: number }): UnitType {
  const t = unitTypeOf(state, u.owner, u.type, u.model);
  const b = u.brigade ? state.brigadeTypes?.[u.brigade] : undefined;
  if (!b) return t;
  const mods = state.research?.[u.owner]?.done.length ? techMods(state, u.owner) : NO_MODS;
  return cached(mods, "b" + b.id, u.type, u.model ?? "n", () => {
    const bm = mods.brigade[b.id];
    return {
      ...t,
      softAttack: t.softAttack + (b.softAttack ?? 0) * pct(bm?.softAttack ?? 0),
      hardAttack: t.hardAttack + (b.hardAttack ?? 0) * pct(bm?.hardAttack ?? 0),
      defense: t.defense + (b.defense ?? 0) * pct(bm?.defense ?? 0),
      toughness: t.toughness + (b.toughness ?? 0),
      speed: t.speed * (b.speedFactor ?? 1),
      supplyUse: (t.supplyUse ?? 0) + b.supplyUse,
      oilUse: (t.oilUse ?? 0) + (b.oilUse ?? 0),
    };
  });
}

/** Fartygstypen med ägarens tekniker och fartygets modell. */
export function shipStats(state: GameState, ship: Ship, owner?: NationTag): ShipType | undefined {
  const base = state.shipTypes?.[ship.type];
  const tag = owner ?? ship.owner;
  if (!base || !tag || !state.research?.[tag]?.done.length) return base;
  const lvl = ship.model ?? nationModel(state, tag, ship.type);
  const mods = techMods(state, tag);
  return cached(mods, "s", ship.type, lvl, () => {
    const a = mods.ship[ship.type];
    const b = modelMods(state, ship.type, lvl)?.ship[ship.type];
    if (!a && !b) return base;
    const v = (k: keyof ShipMods) => pct((a?.[k] ?? 0) + (b?.[k] ?? 0));
    return {
      ...base,
      seaAttack: base.seaAttack * v("seaAttack"),
      subAttack: base.subAttack * v("subAttack"),
      convoyAttack: base.convoyAttack * v("convoyAttack"),
      shoreBombard: base.shoreBombard * v("shore"),
      airAttack: base.airAttack * v("aa"),
      seaDefense: base.seaDefense * v("seaDefense"),
      airDefense: base.airDefense * v("airDefense"),
      detection: base.detection * v("detection"),
      visibility: base.visibility * v("visibility"),
      speed: base.speed * v("speed"),
      range: base.range * v("range"),
    };
  });
}

/** Flygtypen med ägarens tekniker och flottiljens modell. */
export function airStats(state: GameState, w: { type: string; owner?: NationTag; model?: number }): AirType | undefined {
  const base = state.airTypes?.[w.type];
  if (!base || !w.owner || !state.research?.[w.owner]?.done.length) return base;
  const lvl = w.model ?? nationModel(state, w.owner, w.type);
  const mods = techMods(state, w.owner);
  return cached(mods, "a", w.type, lvl, () => {
    const a = mods.air[w.type];
    const b = modelMods(state, w.type, lvl)?.air[w.type];
    if (!a && !b) return base;
    const v = (k: keyof AirMods) => pct((a?.[k] ?? 0) + (b?.[k] ?? 0));
    return {
      ...base,
      airAttack: base.airAttack * v("airAttack"),
      softAttack: base.softAttack * v("softAttack"),
      hardAttack: base.hardAttack * v("hardAttack"),
      navalAttack: base.navalAttack * v("navalAttack"),
      strategicAttack: base.strategicAttack * v("strategicAttack"),
      airDefense: base.airDefense * v("airDefense"),
      surfaceDefense: base.surfaceDefense * v("surfaceDefense"),
      speed: base.speed * v("speed"),
      range: base.range * v("range"),
      maxOrg: base.maxOrg + (a?.org ?? 0) + (b?.org ?? 0),
    };
  });
}

/** Faktor (1 + procent ÷ 100) för en nationsmodifierare. */
export function techFactor(state: GameState, tag: NationTag, key: ScalarMod): number {
  // Inrikespolitikens reglage räknas in här (policy.ts): produktion, IC, forskning och rekrytering.
  let policy = state.policies ? policyFactor(state, tag, key) : 1;
  // Eventens tidsbegränsade modifierare (modifiers.ts).
  if (state.modifiers?.length && (key === "industry" || key === "research" || key === "manpower" || key === "buildCost")) policy *= modifierFactor(state, tag, key);
  if (!state.research?.[tag]?.done.length) return policy;
  return pct(techMods(state, tag)[key]) * policy;
}

/** Faktor för ett flyguppdrag (doktriner). */
export function airMissionFactor(state: GameState, tag: NationTag, mission: AirMissionType): number {
  if (!state.research?.[tag]?.done.length) return 1;
  return pct(techMods(state, tag).airMission[mission] ?? 0);
}

// --- Platser, tid och framsteg -------------------------------------------------

export function researchSlots(state: GameState, tag: NationTag): number {
  const ic = state.economy?.[tag]?.icBase ?? 0;
  if (ic < MIN_RESEARCH_IC) return 0;
  return Math.min(MAX_RESEARCH_SLOTS, 1 + Math.floor(ic / IC_PER_SLOT));
}

/** Årtal med bråkdel (1939,67 = början av september 1939). */
export function yearNow(state: GameState): number {
  const d = dateAt(state.startDate, state.tick);
  return d.year + ((d.month - 1) * 30.4 + d.day) / 365;
}

/** Tidsfaktor efter teknikens år: dyrare i förväg, billigare i efterhand. */
export function yearFactor(tech: Technology, year: number): number {
  const diff = tech.year - year;
  return diff > 0 ? 1 + AHEAD_PER_YEAR * diff : Math.max(BEHIND_FLOOR, 1 + BEHIND_PER_YEAR * diff);
}

/**
 * Ungefär hur många tekniker nationen hinner till slutet av 1945 med alla platser i bruk, och hur
 * många som återstår till dess (för forskningsfönstret: man hinner inte allt).
 */
export function researchOutlook(state: GameState, tag: NationTag): { possible: number; remaining: number } {
  const r = state.research?.[tag];
  const all = Object.values(state.technologies ?? {});
  if (!r) return { possible: 0, remaining: 0 };
  const done = new Set(r.done);
  const left = all.filter((t) => !done.has(t.id) && t.year <= 1945 && !exclusiveChoice(state, tag, t));
  if (left.length === 0) return { possible: 0, remaining: 0 };
  const avg = left.reduce((n, t) => n + t.days, 0) / left.length;
  const days = Math.max(0, (1946 - yearNow(state)) * 365);
  const possible = Math.floor((researchSlots(state, tag) * days * techFactor(state, tag, "research")) / avg);
  return { possible: Math.min(possible, left.length), remaining: left.length };
}

/** Dagar med en full plats för teknikens återstående del, i dag. */
export function daysLeft(state: GameState, tag: NationTag, id: string): number {
  const tech = state.technologies?.[id];
  const r = state.research?.[tag];
  if (!tech || !r) return Infinity;
  const speed = (1 + (r.bonus?.[tech.area] ?? 0)) * techFactor(state, tag, "research");
  return ((1 - (r.progress[id] ?? 0)) * tech.days * yearFactor(tech, yearNow(state))) / speed;
}

export function researchOf(state: GameState, tag: NationTag): NationResearch {
  const all = (state.research ??= {});
  return (all[tag] ??= { done: [], active: [], queue: [], progress: {} });
}

function prerequisitesDone(r: NationResearch, tech: Technology): boolean {
  return tech.requires.every((q) => r.done.includes(q));
}

/** Startar tekniker från kön på lediga platser (i köns ordning, bara de vars krav är klara). */
function fillSlots(state: GameState, tag: NationTag, r: NationResearch) {
  const slots = researchSlots(state, tag);
  // Fler aktiva än platser (IC har sjunkit): de sista går tillbaka först i kön.
  while (r.active.length > slots) r.queue.unshift(r.active.pop()!);
  for (const id of [...r.queue]) {
    if (r.active.length >= slots) break;
    const tech = state.technologies?.[id];
    if (!tech || r.done.includes(id)) {
      r.queue = r.queue.filter((x) => x !== id);
      continue;
    }
    if (!prerequisitesDone(r, tech)) continue;
    r.queue = r.queue.filter((x) => x !== id);
    r.active = [...r.active, id];
  }
}

/** Varför tekniken inte kan läggas i kön (engelska), eller null. */
export function researchBlocker(state: GameState, tag: NationTag, id: string): string | null {
  const tech = state.technologies?.[id];
  if (!tech) return "Unknown technology";
  const r = researchOf(state, tag);
  if (r.done.includes(id)) return "Already researched";
  if (r.active.includes(id) || r.queue.includes(id)) return "Already being researched";
  if (r.active.length + r.queue.length >= MAX_RESEARCH_QUEUE + MAX_RESEARCH_SLOTS) return "The research queue is full";
  const chosen = exclusiveChoice(state, tag, tech);
  if (chosen) return `Ruled out: ${state.technologies?.[chosen]?.name ?? chosen} was chosen instead`;
  const planned = new Set([...r.done, ...r.active, ...r.queue]);
  const missing = tech.requires.filter((q) => !planned.has(q));
  if (missing.length > 0) return `Requires ${missing.map((q) => state.technologies?.[q]?.name ?? q).join(", ")}`;
  return null;
}

/**
 * Valgrupper (doktrinskolor): den tekniker i samma grupp som nationen redan valt – klar,
 * påbörjad (framsteg > 0) eller i kön – eller null. En tekniks väg följer kraven bakåt till
 * gruppens rot, så att även senare steg i en annan skola räknas som uteslutna.
 */
export function exclusiveChoice(state: GameState, tag: NationTag, tech: Technology): string | null {
  const root = exclusiveRoot(state, tech);
  if (!root?.exclusive) return null;
  const r = state.research?.[tag];
  if (!r) return null;
  for (const t of Object.values(state.technologies ?? {})) {
    if (t.exclusive !== root.exclusive || t.id === root.id) continue;
    if (r.done.includes(t.id) || (r.progress[t.id] ?? 0) > 0 || r.active.includes(t.id) || r.queue.includes(t.id)) return t.id;
  }
  return null;
}

/** Valgruppens rot för en teknik: den själv eller närmaste krav bakåt som har en valgrupp. */
export function exclusiveRoot(state: GameState, tech: Technology): Technology | null {
  const seen = new Set<string>();
  const stack = [tech];
  while (stack.length) {
    const t = stack.pop()!;
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (t.exclusive) return t;
    // Bara inom samma område och rad (skolans kedja), inte gemensamma rötter.
    for (const q of t.requires) {
      const p = state.technologies?.[q];
      if (p && p.area === tech.area && p.line === tech.line) stack.push(p);
    }
  }
  return null;
}

/** Order: lägg en teknik sist i kön (startar direkt om en plats är ledig). */
export function queueResearch(state: GameState, tag: NationTag, id: string): string | null {
  const err = researchBlocker(state, tag, id);
  if (err) return err;
  const r = researchOf(state, tag);
  r.queue = [...r.queue, id];
  fillSlots(state, tag, r);
  return null;
}

/** Order: ta bort en teknik ur forskningen (det som är gjort sparas). Tekniker som kräver den följer med. */
export function unqueueResearch(state: GameState, tag: NationTag, id: string): string | null {
  const r = researchOf(state, tag);
  if (!r.active.includes(id) && !r.queue.includes(id)) return "Not being researched";
  const drop = new Set([id]);
  // Väntande tekniker som bygger på den borttagna kan inte längre bli klara.
  for (let changed = true; changed; ) {
    changed = false;
    for (const q of [...r.active, ...r.queue]) {
      if (drop.has(q)) continue;
      const t = state.technologies?.[q];
      if (t?.requires.some((x) => drop.has(x) && !r.done.includes(x))) {
        drop.add(q);
        changed = true;
      }
    }
  }
  r.active = r.active.filter((x) => !drop.has(x));
  r.queue = r.queue.filter((x) => !drop.has(x));
  fillSlots(state, tag, r);
  return null;
}

/** Order: flytta en väntande teknik först i kön (byter ut den senast startade om alla platser är upptagna). */
export function prioritizeResearch(state: GameState, tag: NationTag, id: string): string | null {
  const r = researchOf(state, tag);
  if (r.active.includes(id)) return null;
  if (!r.queue.includes(id)) return "Not in the queue";
  const tech = state.technologies?.[id];
  r.queue = [id, ...r.queue.filter((x) => x !== id)];
  if (tech && prerequisitesDone(r, tech) && r.active.length >= researchSlots(state, tag) && r.active.length > 0) {
    // Den senast startade fortsätter senare (framstegen sparas).
    r.queue = [id, r.active[r.active.length - 1]!, ...r.queue.slice(1)];
    r.active = r.active.slice(0, -1);
  }
  fillSlots(state, tag, r);
  return null;
}

/**
 * Daglig forskning för en nation. Tar IC ur `available` och returnerar det som blir över.
 * Anropas från runEconomy efter förnödenheterna.
 */
export function runResearch(state: GameState, tag: NationTag, available: number, events: SimEvent[]): number {
  if (!state.technologies) return available;
  const r = researchOf(state, tag);
  if (!state.humanNations.includes(tag)) planAIResearch(state, tag, r);
  fillSlots(state, tag, r);
  if (r.active.length === 0) {
    r.icSpent = 0;
    r.funding = 1;
    return available;
  }
  const cost = researchCost(r.active.length);
  const spend = Math.max(0, Math.min(cost, available));
  const funding = cost > 0 ? spend / cost : 1;
  r.icSpent = Math.round(spend * 10) / 10;
  r.funding = Math.round(funding * 100) / 100;
  const year = yearNow(state);
  const finished: string[] = [];
  const progress = { ...r.progress };
  const general = techFactor(state, tag, "research");
  for (const id of r.active) {
    const tech = state.technologies[id];
    if (!tech) continue;
    const speed = (1 + (r.bonus?.[tech.area] ?? 0)) * funding * general;
    progress[id] = Math.min(1, (progress[id] ?? 0) + speed / (tech.days * yearFactor(tech, year)));
    if (progress[id]! >= 1 - 1e-9) finished.push(id);
  }
  r.progress = progress;
  if (finished.length > 0) {
    r.active = r.active.filter((x) => !finished.includes(x));
    r.done = [...r.done, ...finished];
    for (const id of finished) {
      delete r.progress[id];
      completeEffects(state, tag, state.technologies[id]!);
      events.push({ type: "techResearched", nation: tag, tech: id });
    }
    fillSlots(state, tag, r);
  }
  return available - spend;
}

/** Engångseffekter när en teknik blir klar. */
function completeEffects(state: GameState, tag: NationTag, tech: Technology) {
  if (tech.model) pinModels(state, tag, tech);
  const econ = state.economy?.[tag];
  if (!econ) return;
  for (const e of tech.effects) {
    if ("synthetic_oil" in e) econ.syntheticOil = (econ.syntheticOil ?? 0) + e.synthetic_oil;
    if ("synthetic_rare" in e) econ.syntheticRare = (econ.syntheticRare ?? 0) + e.synthetic_rare;
  }
}

/**
 * En ny generation är klar: enheter, flottiljer och fartyg av typerna som inte har en egen
 * modell (= hade nationens nivå) får behålla den gamla nivån. Divisioner och flygflottiljer
 * uppgraderas sedan gradvis (production.ts: runUpgrades); fartyg behåller sin modell.
 */
function pinModels(state: GameState, tag: NationTag, tech: Technology) {
  const types = new Set<string>();
  for (const e of tech.effects) {
    if ("units" in e && e.units !== "all") e.units.forEach((x) => types.add(x));
    else if ("ships" in e) e.ships.forEach((x) => types.add(x));
    else if ("air" in e) e.air.forEach((x) => types.add(x));
  }
  for (const type of types) {
    const before = nationModel(state, tag, type) - 1;
    if (before < 0) continue;
    for (const u of Object.values(state.units)) if (u.owner === tag && u.type === type && u.model === undefined) u.model = before;
    for (const w of Object.values(state.wings ?? {})) if (w.owner === tag && w.type === type && w.model === undefined) w.model = before;
    for (const f of Object.values(state.fleets ?? {})) {
      if (f.owner !== tag) continue;
      for (const sh of f.ships) if (sh.type === type && sh.model === undefined) sh.model = before;
    }
  }
}

/** Tekniker som kan startas nu (krav klara, inte gjorda eller planerade), i id-ordning. */
export function availableTechs(state: GameState, tag: NationTag): Technology[] {
  const r = researchOf(state, tag);
  const planned = new Set([...r.done, ...r.active, ...r.queue]);
  return Object.values(state.technologies ?? {})
    .filter((t) => !planned.has(t.id) && prerequisitesDone(r, t) && !exclusiveChoice(state, tag, t))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** AI: håll platserna fulla med den tidigaste tillgängliga tekniken (styrkor först), högst ett år i förväg. */
function planAIResearch(state: GameState, tag: NationTag, r: NationResearch) {
  const ic = state.economy?.[tag]?.icBase ?? 0;
  const want = Math.min(researchSlots(state, tag), 1 + Math.floor(ic / 40));
  if (r.active.length + r.queue.length >= want) return;
  const year = yearNow(state);
  // Generationer för typer nationen har går först (ett och ett halvt år), styrkor tre kvarts år.
  const owned = new Set<string>();
  for (const u of Object.values(state.units)) if (u.owner === tag) owned.add(u.type);
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) owned.add(w.type);
  for (const f of Object.values(state.fleets ?? {})) if (f.owner === tag) for (const sh of f.ships) owned.add(sh.type);
  // Läget: en sjömakt forskar fram flottan tidigare, den som bygger mycket flyg flyget (aiproduction.ts).
  const shares = productionShares(state, tag);
  const situation: Partial<Record<TechArea, number>> = {
    naval: shares.navy * SITUATION_YEARS,
    naval_doctrine: shares.navy * SITUATION_YEARS,
    aircraft: shares.air * SITUATION_YEARS,
    air_doctrine: shares.air * SITUATION_YEARS,
  };
  const capital = state.nations[tag]?.capital;
  const overseasWar = !!capital && !!state.navalPowers?.includes(tag) && state.wars.some(([a, b]) => a === tag || b === tag) && !frontDistances(state, tag).has(capital);
  const e0 = state.economy?.[tag];
  const oilShort = (e0?.oilNeed ?? 0) > Math.max(1, e0?.resProduced?.oil ?? 0) && (e0?.stock?.oil ?? 0) < e0!.oilNeed! * OIL_SHORT_DAYS;
  const score = (t: Technology) => {
    let v = t.year - ((r.bonus?.[t.area] ?? 0) > 0 ? 0.75 : 0) + AREA_ORDER[t.area] * 0.1 - (situation[t.area] ?? 0);
    if (t.model && t.effects.some((e) => ("units" in e && e.units !== "all" ? e.units : "ships" in e ? e.ships : "air" in e ? e.air : []).some((x) => owned.has(x)))) v -= 1.5;
    if (overseasWar && t.effects.some((e) => "landing_craft" in e)) v -= LANDING_YEARS;
    if (oilShort && t.effects.some((e) => "synthetic_oil" in e || "refining" in e)) v -= OIL_YEARS;
    return v;
  };
  const options = availableTechs(state, tag)
    .filter((t) => t.year <= year + 1)
    .sort((a, b) => score(a) - score(b) || (a.id < b.id ? -1 : 1));
  for (const t of options) {
    if (r.active.length + r.queue.length >= want) break;
    // Valgrupper: bara en skola (den andra är utesluten när den första står i kön).
    if (exclusiveChoice(state, tag, t)) continue;
    r.queue = [...r.queue, t.id];
  }
}

/** Kortfattad beskrivning av en effekt (engelska), för panelen. */
export function describeEffect(state: GameState, e: Technology["effects"][number]): string {
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  if ("units" in e) {
    const who =
      e.units === "all" ? "All units" : e.units.map((u) => state.unitTypes[u]?.name.replace(/ Division$/, "") ?? u).join(", ");
    const parts: string[] = [];
    if (e.attack) parts.push(`attack ${sign(e.attack)}%`);
    if (e.soft_attack) parts.push(`soft attack ${sign(e.soft_attack)}%`);
    if (e.hard_attack) parts.push(`hard attack ${sign(e.hard_attack)}%`);
    if (e.defense) parts.push(`defence ${sign(e.defense)}%`);
    if (e.toughness) parts.push(`toughness ${sign(e.toughness)}%`);
    if (e.morale) parts.push(`morale ${sign(e.morale)}%`);
    if (e.org) parts.push(`organisation ${sign(e.org)}`);
    if (e.speed) parts.push(`speed ${sign(e.speed)}%`);
    if (e.supply) parts.push(`supply use ${sign(e.supply)}%`);
    if (e.oil) parts.push(`fuel use ${sign(e.oil)}%`);
    return `${who}: ${parts.join(", ")}`;
  }
  if ("brigades" in e || "ships" in e || "air" in e) {
    const ids = "brigades" in e ? e.brigades : "ships" in e ? e.ships : e.air;
    const names = ids.map((x) =>
      ("brigades" in e ? state.brigadeTypes?.[x]?.name : "ships" in e ? state.shipTypes?.[x]?.name : state.airTypes?.[x]?.name)?.replace(/ (Brigade|Wing|Flotilla)$/, "") ?? x,
    );
    const labels: Record<string, string> = {
      soft_attack: "soft attack",
      hard_attack: "hard attack",
      defense: "defence",
      sea_attack: "sea attack",
      sub_attack: "anti-submarine attack",
      convoy_attack: "convoy attack",
      shore: "shore bombardment",
      aa: "anti-aircraft",
      sea_defense: "sea defence",
      air_defense: "air defence",
      detection: "detection",
      visibility: "visibility",
      speed: "speed",
      range: "range",
      air_attack: "air attack",
      naval_attack: "naval attack",
      strategic_attack: "strategic attack",
      surface_defense: "surface defence",
    };
    const parts: string[] = [];
    for (const [k, v] of Object.entries(e)) {
      if (typeof v !== "number" || !v) continue;
      parts.push(k === "org" ? `organisation ${sign(v)}` : `${labels[k] ?? k} ${sign(v)}%`);
    }
    return `${names.join(", ")}: ${parts.join(", ")}`;
  }
  if ("air_mission" in e) return `${AIR_MISSION_WORDS[e.air_mission] ?? e.air_mission} ${sign(e.value)}%`;
  if ("aa_effect" in e) return `Anti-aircraft fire ${sign(e.aa_effect)}%`;
  if ("radar_effect" in e) return `Radar ${sign(e.radar_effect)}%`;
  if ("convoy_defense" in e) return `Convoy losses ${sign(-e.convoy_defense)}%`;
  if ("landing" in e) return `Amphibious assault ${sign(e.landing)}%`;
  if ("upgrade_cost" in e) return `Upgrade cost ${sign(e.upgrade_cost)}%`;
  if ("serial" in e) return `Serial production: up to ${e.serial}% lower cost`;
  if ("officers" in e) return `Officer schools ${sign(e.officers)}%`;
  if ("command" in e) return `Command speed ${sign(e.command)}%`;
  if ("pilots" in e) return `Training of new aircrew ${sign(e.pilots)}`;
  if ("training" in e) return `Training of new troops ${sign(e.training)}`;
  if ("research" in e) return `Research speed ${sign(e.research)}%`;
  if ("encryption" in e) return `Encryption ${sign(e.encryption)} (enemy intelligence sees less of us)`;
  if ("decryption" in e) return `Codebreaking ${sign(e.decryption)} (we see more of the enemy)`;
  if ("naval_build" in e) return `Ship build time ${sign(e.naval_build)}%`;
  if ("industry" in e) return `Industry ${sign(e.industry)}%`;
  if ("resource_use" in e) return `Raw material use ${sign(e.resource_use)}%`;
  if ("manpower" in e) return `Recruitment ${sign(e.manpower)}%`;
  if ("reinforce" in e) return `Reinforcement cost ${sign(e.reinforce)}%`;
  if ("build_cost" in e) return `Division cost ${sign(e.build_cost)}%`;
  if ("build_time" in e) return `Build time ${sign(e.build_time)}%`;
  if ("landing_craft" in e) return `Landing craft for ${sign(e.landing_craft)} division${e.landing_craft === 1 ? "" : "s"} a week`;
  if ("refining" in e) return `Fuel from the same crude oil ${sign(e.refining)}%`;
  if ("synthetic_oil" in e) return `Synthetic fuel capacity ${sign(e.synthetic_oil)} per day`;
  return `Synthetic materials capacity ${sign(e.synthetic_rare)} per day`;
}

const AIR_MISSION_WORDS: Record<string, string> = {
  air_superiority: "Air superiority missions",
  intercept: "Interception",
  escort: "Escort missions",
  ground_support: "Ground support",
  interdiction: "Interdiction",
  strategic_bombing: "Strategic bombing",
  airbase_strike: "Air base strikes",
  naval_strike: "Naval strikes",
};

/** Varför `tag` inte kan få tekniken som ritning (engelska), eller null. */
export function grantBlocker(state: GameState, tag: NationTag, id: string): string | null {
  const tech = state.technologies?.[id];
  if (!tech) return "Unknown technology";
  const r = researchOf(state, tag);
  if (r.done.includes(id)) return "They already have it";
  const chosen = exclusiveChoice(state, tag, tech);
  if (chosen) return `Ruled out by ${state.technologies?.[chosen]?.name ?? chosen}`;
  const missing = tech.requires.filter((q) => !r.done.includes(q));
  if (missing.length > 0) return `Requires ${missing.map((q) => state.technologies?.[q]?.name ?? q).join(", ")}`;
  return null;
}

/** Ger tekniken klar direkt (ritning från en allierad). */
export function grantTech(state: GameState, tag: NationTag, id: string, events: SimEvent[]): string | null {
  const err = grantBlocker(state, tag, id);
  if (err) return err;
  const r = researchOf(state, tag);
  r.active = r.active.filter((x) => x !== id);
  r.queue = r.queue.filter((x) => x !== id);
  delete r.progress[id];
  r.done = [...r.done, id];
  completeEffects(state, tag, state.technologies![id]!);
  events.push({ type: "techResearched", nation: tag, tech: id });
  fillSlots(state, tag, r);
  return null;
}

/** Tekniker `from` har och `to` kan ta emot som ritning (krav klara), i namnordning. */
export function blueprintsFor(state: GameState, from: NationTag, to: NationTag): Technology[] {
  const have = researchOf(state, from).done;
  return have
    .map((id) => state.technologies?.[id])
    .filter((t): t is Technology => !!t && grantBlocker(state, to, t.id) === null)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
