/**
 * Enkel produktion.
 *
 * - Varje provins har en industrikapacitet (IC). Ägaren som också kontrollerar provinsen
 *   får hela kapaciteten; en ockupant får 30 %.
 * - En gång per speldag fördelas nationens IC:
 *     1. Förnödenheter till ett nationellt lager: dagens förbrukning plus en tiondel av det
 *        som saknas till lagermålet (dagar av förbrukning, valt av spelaren).
 *     2. Resten går till produktionskön, uppifrån och ned. Varje beställning tar emot högst
 *        `cost / buildDays` IC per dag, så flera divisioner byggs parallellt när IC räcker.
 * - Trupperna förbrukar förnödenheter ur lagret efter typ och styrka, dubbelt i strid, och
 *   bara den andel som når fram (försörjningsnätet). Räcker lagret inte får alla mindre.
 * - Påfyllning av förluster kostar förnödenheter och arbetskraft, efter att trupperna fått sitt.
 * - Färdiga divisioner sätts in i huvudstaden (eller närmaste egna provins med god försörjning),
 *   med låg organisation som byggs upp under några dagar.
 * - AI-nationer i krig bygger tills armén är något större än fiendernas (högst en division
 *   per 2 IC); i fred bygger de inget.
 *
 * Arbetskraft (se manpower.ts): nya divisioner betalar arbetskraft när de läggs i kön, och
 * påfyllning kostar arbetskraft per förlorad styrkeprocent. Mobiliseringslagen påverkar IC.
 *
 * Kostnader är i "IC-dagar": en division som kostar 450 tar 450 IC under en dag, eller
 * 15 IC per dag i 30 dagar.
 */
import { noteProduced } from "./tally.js";
import { trainingOf } from "./combat.js";
import { DEPOT_PART, depotAllowance } from "./depots.js";
import { officerCoverage, aiTraining, runOfficers, trainingInfo } from "./officers.js";
import { runSerial, SERIAL_CLASSES, serialClassOf, serialCostFactor, type SerialClass } from "./serial.js";
import { planAIProduction } from "./aiproduction.js";
import { railRoute } from "./railway.js";
import { runUpgrades } from "./upgrades.js";
import { fleetOilUse, launchShip, shipyard } from "./naval.js";
import { airfield, deployWing } from "./air.js";
import { wingOilUse } from "./airwar.js";
import { hasAccess, isHostile } from "./diplomacy.js";
import { lawOf, manpowerCost, manpowerGrowthAll, MOBILIZATION } from "./manpower.js";
import { dissentIcFactor, dissentRecruitFactor, idleCapacityFactor, provinceOutputFactor, runConsumerGoods } from "./dissent.js";
import { FOOD_PER_THOUSAND, oilUseOf, resourceProductionAll, runResources } from "./resources.js";

/** Rekryteringen när maten är helt slut (andel av den vanliga). */
export const FOOD_RECRUIT_FLOOR = 0.3;
/** Svält: under denna andel mättade minskar befolkningen med FAMINE_RATE × bristen per dag. */
export const FAMINE_BELOW = 0.75;
export const FAMINE_RATE = 0.001;
import { applyTribute } from "./puppets.js";
import { runAITrade, runTrade } from "./trade.js";
import { runResearch, statsOf, techFactor, unitTypeOf } from "./research.js";
import type {
  GameState,
  NationEconomy,
  NationTag,
  ProductionItem,
  Province,
  ProvinceId,
  Unit,
  UnitId,
  UnitTypeId, BuildingKind } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Andel av en ockuperad provins IC som ockupanten får. */
export const OCCUPIED_IC_SHARE = 0.3;
/**
 * Andel av IC i en provins som nationen äger men som är någon annans kärnland (erövrad och
 * annekterad, t.ex. Polen och Frankrike efter kapitulationen). Förr gav sådan mark full IC, och
 * Tysklands industri växte med 60 % till 1941; historiskt växte BNP med 14 % 1939–44
 * (plan/design-krigsekonomi.md).
 */
export const ANNEXED_IC_SHARE = 0.5;

/** Andel av provinsens IC som kontrollanten får (egen mark, annekterad mark, ockuperad mark). */
function controlShare(p: { owner: NationTag; controller: NationTag; core?: NationTag }): number {
  if (p.owner !== p.controller) return OCCUPIED_IC_SHARE;
  return p.core !== undefined && p.core !== p.owner ? ANNEXED_IC_SHARE : 1;
}
/** Standardmål för förnödenhetslagret, i dagars förbrukning. */
export const DEFAULT_SUPPLY_DAYS = 30;
/** Valbara lagermål (dagar). */
export const SUPPLY_TARGETS = [0, 15, 30, 60, 90];
/**
 * Lagret fylls mot målet med så här stor andel av skillnaden per dag (vid 30 dagars mål knappt en
 * dags förbrukning). Med 0,1 (tre dagars förbrukning per dag) gick all IC till lagret efter ett
 * fälttåg och produktionen stod still.
 */
const SUPPLY_FILL_RATE = 0.03;
/** Förnödenheter per dag och division om enhetstypen inte anger något. */
const DEFAULT_SUPPLY_USE = 0.4;
/**
 * Det som inte når fram förbrukas till hälften på vägen: tågen, lastbilarna och hästarna äter, och en
 * del går förlorat. En armé långt från hemlandet kostar därför nästan lika mycket som en hemma, fast
 * den får mindre (förr var den billigare ju sämre den var försörjd).
 */
export const SUPPLY_TRANSIT_LOSS = 0.5;
/**
 * Fotfolk på egen mark lever till stor del av landet (mat, foder, kläder och arbetare från byarna),
 * så industrin behöver bara stå för den här andelen. Motoriserat och pansar kräver allt.
 */
export const HOME_SUPPLY_SHARE = 0.6;
/** I fred förbrukar förbanden mindre (kaserner, ingen ammunition, delvis hemförlovade). */
export const PEACE_SUPPLY_USE = 0.6;
/** Påfyllning per timme vid full försörjning och full finansiering (styrkepoäng). */
export const REINFORCE_PER_HOUR = 0.05;
/**
 * Under denna försörjning kommer ingen ersättning fram; över den går påfyllningen i takt med
 * försörjningen. (Förr 0,75: då fick ingen division långt från hemlandet ersättning alls, och
 * den japanska armén i Kina och den tyska i öster smälte bort.)
 */
export const REINFORCE_MIN_SUPPLY = 0.3;
/**
 * Kostnad för påfyllning (förnödenheter) per styrkepoäng, som andel av divisionens pris. Infanteriets
 * förluster är mest män (drygt en fjärdedel av priset för en hel påfyllning), pansarets och de motoriserades
 * mest materiel (drygt hälften). Arbetskraften betalas fullt. Det gynnar den som har folk men ont om
 * fabriker (Sovjet, Kina), och gör en pansartung armé dyr att hålla igång. Med hela priset (0,01) åt påfyllningen
 * all industri i ett stort krig: Sovjet byggde inte en division på ett halvår efter juni 1941.
 */
export const REINFORCE_COST_PER_POINT = { infantry: 0.0028, vehicles: 0.0055 } as const;
/** Högsta andel av dagens IC som går till påfyllning. */
export const REINFORCE_MAX_SHARE = 0.3;
/** Högsta andel av IC:n per dag som produktionen kan ta ur förråden (lagret över målet). */
export const STOCK_DRAW_SHARE = 0.5;
/** Oanvänd IC blir förnödenheter i lagret med den här verkningsgraden ... */
export const STOCKPILE_EFFICIENCY = 0.5;
/** ... upp till så här många dagars förbrukning. */
export const STOCKPILE_DAYS = 365;
/** Organisation (andel av max) när en ny division sätts in. */
const NEW_UNIT_ORG = 0.3;
/** Längsta kö. */
export const MAX_QUEUE = 30;
/**
 * Högsta antal beställningar i kön: MAX_QUEUE, eller en per fyra IC för de största. (Med 30 fick
 * USA bara ut ungefär 260 IC per dag av 430 år 1943, och resten stod stilla.)
 */
export function maxQueue(state: GameState, tag: NationTag): number {
  return Math.max(MAX_QUEUE, Math.round((state.economy?.[tag]?.ic ?? 0) / 4));
}

export function emptyEconomy(): NationEconomy {
  return {
    queue: [],
    manpower: 0,
    manpowerGrowth: 0,
    mobilization: "limited",
    manpowerFunding: 1,
    supplies: 0,
    supplyTargetDays: DEFAULT_SUPPLY_DAYS,
    supplyProduced: 0,
    supplyUsed: 0,
    supplyFactor: 1,
    ic: 0,
    reinforce: 0,
    production: 0,
    unused: 0,
    reinforceFunding: 1,
    nextItem: 1,
    built: {},
  };
}

export function economyOf(state: GameState, tag: NationTag): NationEconomy {
  state.economy ??= {};
  return (state.economy[tag] ??= emptyEconomy());
}

/** Nationens industrikapacitet just nu (IC). */
export function industryOf(state: GameState, tag: NationTag): { total: number; owned: number; occupied: number } {
  let owned = 0, occupied = 0;
  for (const p of Object.values(state.provinces)) {
    if (p.controller !== tag) continue;
    const ic = (p.industry ?? 0.5) * (1 - (p.bombed ?? 0)) * provinceOutputFactor(p) * controlShare(p);
    if (p.owner === tag) owned += ic;
    else occupied += ic;
  }
  return { total: owned + occupied, owned, occupied };
}

/** IC för alla nationer i ett svep (samma värden som industryOf). */
export function industryAll(state: GameState): Map<NationTag, number> {
  const owned = new Map<NationTag, number>();
  const occupied = new Map<NationTag, number>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    const ic = (p.industry ?? 0.5) * (1 - (p.bombed ?? 0)) * provinceOutputFactor(p) * controlShare(p);
    if (p.owner === p.controller) owned.set(p.controller, (owned.get(p.controller) ?? 0) + ic);
    else occupied.set(p.controller, (occupied.get(p.controller) ?? 0) + ic);
  }
  const total = new Map<NationTag, number>();
  for (const t of new Set([...owned.keys(), ...occupied.keys()])) total.set(t, (owned.get(t) ?? 0) + (occupied.get(t) ?? 0));
  return total;
}

/** Kostnad (IC-dagar) och minsta byggtid för en enhetstyp, med nationens tekniker om `owner` anges. */
export function buildCost(state: GameState, type: UnitTypeId, owner?: NationTag): { cost: number; days: number } {
  const t = state.unitTypes[type];
  const cost = t?.cost ?? 500, days = t?.buildDays ?? 30;
  if (!owner) return { cost, days };
  return { cost: cost * techFactor(state, owner, "buildCost") * serialCostFactor(state, owner, serialClassOf(state, { type })), days: Math.max(1, days * techFactor(state, owner, "buildTime") * trainingInfo(state, owner).time) };
}

/** Förnödenheter per dag för en division av typen vid full styrka. */
export function supplyUseOf(state: GameState, type: UnitTypeId, owner?: NationTag): number {
  if (owner && state.unitTypes[type]) return unitTypeOf(state, owner, type).supplyUse ?? DEFAULT_SUPPLY_USE;
  return state.unitTypes[type]?.supplyUse ?? DEFAULT_SUPPLY_USE;
}

/** Byter lagermål för förnödenheter. Returnerar ett felmeddelande (engelska) eller null. */
export function setSupplyTarget(state: GameState, tag: NationTag, days: number): string | null {
  if (!SUPPLY_TARGETS.includes(days)) return "Unknown supply target";
  economyOf(state, tag).supplyTargetDays = days;
  return null;
}

/**
 * Provinsbyggen. Kostnad i IC-dagar och minsta byggtid per steg; befästning +1 nivå (högst 10),
 * infrastruktur +10 % (högst 100 %), industri +1 IC (högst MAX_PROVINCE_IC i provinsen).
 */
export const BUILDINGS: Record<BuildingKind, { name: string; cost: number; days: number }> = {
  fort: { name: "Fortifications", cost: 150, days: 30 },
  infra: { name: "Infrastructure", cost: 100, days: 30 },
  industry: { name: "Industry", cost: 500, days: 120 },
  airbase: { name: "Air base", cost: 120, days: 30 },
  aa: { name: "Anti-aircraft", cost: 100, days: 20 },
  radar: { name: "Radar", cost: 150, days: 40 },
  port: { name: "Naval base", cost: 200, days: 40 },
};
export const MAX_AIRBASE = 10;
export const MAX_NAVAL_BASE = 10;
export const MAX_FORT = 10;
export const MAX_PROVINCE_IC = 15;
export const INFRA_STEP = 0.1;

/** Provinsens nivå för ett bygge efter allt som redan är beställt (för gränserna). */
function plannedLevel(state: GameState, tag: NationTag, kind: BuildingKind, province: ProvinceId): number {
  const p = state.provinces[province]!;
  const queued = economyOf(state, tag).queue.filter((q) => q.building?.kind === kind && q.building.province === province).length;
  const now = kind === "fort" ? (p.fort ?? 0) : kind === "infra" ? Math.round(p.infra * 10) : kind === "airbase" ? (p.airBase ?? 0) : kind === "aa" ? (p.aa ?? 0) : kind === "radar" ? (p.radar ?? 0) : kind === "port" ? (p.navalBase ?? 0) : (p.industry ?? 0.5);
  return now + queued;
}

/** Varför bygget inte går (engelska), eller null. */
export function buildingBlocker(state: GameState, tag: NationTag, kind: BuildingKind, province: ProvinceId): string | null {
  const p = state.provinces[province];
  if (!p || !BUILDINGS[kind]) return "Unknown province";
  // En framskjuten marinbas kan byggas också på erövrad kust (Ulithi, Guam 1944).
  if (p.controller !== tag || (p.owner !== tag && kind !== "port")) return "You can only build in provinces you own and hold";
  if (kind === "port" && !p.seaZones?.length) return "A naval base needs a coast";
  const level = plannedLevel(state, tag, kind, province);
  if (kind === "fort" && level >= MAX_FORT) return `Fortifications are at most level ${MAX_FORT}`;
  if (kind === "infra" && level >= 10) return "Infrastructure is already at 100%";
  if (kind === "industry" && level + 1 > MAX_PROVINCE_IC) return `A province can have at most ${MAX_PROVINCE_IC} IC`;
  if (kind === "airbase" && level >= MAX_AIRBASE) return `Air bases are at most level ${MAX_AIRBASE}`;
  if (kind === "aa" && level >= 10) return "Anti-aircraft defences are at most level 10";
  if (kind === "port" && level >= MAX_NAVAL_BASE) return `Naval bases are at most level ${MAX_NAVAL_BASE}`;
  if (kind === "radar" && level >= 10) return "Radar is at most level 10";
  return null;
}

/** Order: ett provinsbygge i produktionskön. */
export function queueBuilding(state: GameState, tag: NationTag, kind: BuildingKind, province: ProvinceId): string | null {
  const err = buildingBlocker(state, tag, kind, province);
  if (err) return err;
  const econ = economyOf(state, tag);
  if (econ.queue.length + 1 > maxQueue(state, tag)) return `The production queue is full (max ${maxQueue(state, tag)})`;
  econ.queue.push({ id: `${tag}-p${econ.nextItem++}`, type: kind, building: { kind, province }, progress: 0, daily: 0 });
  return null;
}

/** Kostnad, byggtid och arbetskraft för en beställning (division, division med brigad, brigad eller bygge). */
/** Från denna andel av officersbehovet utbildas nya divisioner i normal takt. */
const FULL_CADRE = 0.9;
export function itemCost(state: GameState, item: Pick<ProductionItem, "type" | "brigade" | "attachTo" | "building">, tag: NationTag) {
  const costFactor = techFactor(state, tag, "buildCost");
  const timeFactor = techFactor(state, tag, "buildTime");
  if (item.building) {
    const b = BUILDINGS[item.building.kind];
    return { cost: b.cost * costFactor, days: Math.max(1, b.days * timeFactor), manpower: 0 };
  }
  const serial = serialCostFactor(state, tag, serialClassOf(state, item));
  const ship = state.shipTypes?.[item.type];
  if (ship && !item.attachTo) return { cost: ship.cost * costFactor * serial, days: Math.max(1, ship.buildDays * timeFactor * techFactor(state, tag, "navalBuild")), manpower: ship.manpower };
  const air = state.airTypes?.[item.type];
  if (air && !item.attachTo) return { cost: air.cost * costFactor * serial, days: Math.max(1, air.buildDays * timeFactor * trainingInfo(state, tag).time), manpower: air.manpower };
  if (item.attachTo) {
    const b = state.brigadeTypes?.[item.type];
    return { cost: (b?.cost ?? 150) * costFactor * serial, days: Math.max(1, (b?.buildDays ?? 20) * timeFactor), manpower: b?.manpower ?? 0 };
  }
  const d = buildCost(state, item.type, tag);
  const b = item.brigade ? state.brigadeTypes?.[item.brigade] : undefined;
  return {
    cost: d.cost + (b ? b.cost * costFactor * serialCostFactor(state, tag, serialClassOf(state, { type: item.brigade!, attachTo: "x" })) : 0),
    // För få officerare: divisionen tar längre tid att utbilda (högst dubbelt). Milisen klarar sig utan.
    days: Math.max(d.days, b ? b.buildDays * timeFactor : 0) * (item.type === "militia" ? 1 : Math.min(2, Math.max(1, FULL_CADRE / officerCoverage(state, tag)))),
    manpower: manpowerCost(state, item.type) + (b?.manpower ?? 0),
  };
}

/** Varför nationen inte kan bygga typen (engelska), eller null. */
export function buildBlocker(state: GameState, tag: NationTag, type: UnitTypeId, brigade?: string): string | null {
  const done = state.research?.[tag]?.done ?? [];
  const needs = (id: string | undefined) => (id && state.technologies?.[id] && !done.includes(id) ? id : null);
  const ship = state.shipTypes?.[type];
  if (ship) {
    if (brigade) return "Ships cannot have brigades";
    const m = needs(ship.requires);
    if (m) return `Requires ${state.technologies![m]!.name}`;
    if (!shipyard(state, tag)) return "You have no naval base to build ships in";
    return null;
  }
  const air = state.airTypes?.[type];
  if (air) {
    if (brigade) return "Air wings cannot have brigades";
    const m = needs(air.requires);
    if (m) return `Requires ${state.technologies![m]!.name}`;
    if (!airfield(state, tag)) return "You have no air base to station the wing";
    return null;
  }
  const t = state.unitTypes[type];
  if (!t) return "Unknown unit type";
  const missing = needs(t.requires);
  if (missing) return `Requires ${state.technologies![missing]!.name}`;
  if (brigade) {
    const b = state.brigadeTypes?.[brigade];
    if (!b) return "Unknown brigade";
    if (!t.brigades?.includes(brigade)) return `${b.name} cannot be attached to ${t.name}`;
    const m = needs(b.requires);
    if (m) return `Requires ${state.technologies![m]!.name}`;
  }
  return null;
}

/** Order: en brigad till en befintlig division (sätts på när den är klar). */
export function queueBrigade(state: GameState, tag: NationTag, brigade: string, unitId: UnitId): string | null {
  const u = state.units[unitId];
  if (!u || u.owner !== tag) return "Unknown division";
  if (u.brigade) return "The division already has a brigade";
  const err = buildBlocker(state, tag, u.type, brigade);
  if (err) return err;
  const econ = economyOf(state, tag);
  if (econ.queue.some((q) => q.attachTo === unitId)) return "A brigade is already being built for this division";
  if (econ.queue.length + 1 > maxQueue(state, tag)) return `The production queue is full (max ${maxQueue(state, tag)})`;
  const { manpower } = itemCost(state, { type: brigade, attachTo: unitId }, tag);
  if ((econ.manpower ?? 0) < manpower) return `Not enough manpower (${Math.floor(econ.manpower ?? 0)}k available, ${manpower}k needed)`;
  econ.manpower = (econ.manpower ?? 0) - manpower;
  econ.queue.push({ id: `${tag}-p${econ.nextItem++}`, type: brigade, attachTo: unitId, progress: 0, daily: 0 });
  return null;
}

/** Lägg beställningar i kön. Returnerar ett felmeddelande (engelska) eller null. */
export function queueProduction(state: GameState, tag: NationTag, type: UnitTypeId, count: number, brigade?: string): string | null {
  const blocked = buildBlocker(state, tag, type, brigade);
  if (blocked) return blocked;
  const econ = economyOf(state, tag);
  const n = Math.max(1, Math.min(10, Math.floor(count)));
  if (econ.queue.length + n > maxQueue(state, tag)) return `The production queue is full (max ${maxQueue(state, tag)})`;
  const mp = itemCost(state, { type, brigade }, tag).manpower;
  const pool = econ.manpower ?? 0;
  if (pool < mp * n) {
    return n === 1 || pool < mp
      ? `Not enough manpower (${Math.floor(pool)}k available, ${mp}k needed)`
      : `Not enough manpower for ${n} divisions (${Math.floor(pool)}k available, ${mp * n}k needed)`;
  }
  econ.manpower = pool - mp * n;
  for (let i = 0; i < n; i++) {
    econ.queue.push({ id: `${tag}-p${econ.nextItem++}`, type, ...(brigade ? { brigade } : {}), progress: 0, daily: 0 });
  }
  return null;
}

export function cancelProduction(state: GameState, tag: NationTag, itemId: string): string | null {
  const econ = economyOf(state, tag);
  const i = econ.queue.findIndex((q) => q.id === itemId);
  if (i < 0) return "That order is no longer in the queue";
  const [item] = econ.queue.splice(i, 1);
  // Arbetskraften återgår till poolen; investerad IC går förlorad.
  econ.manpower = (econ.manpower ?? 0) + itemCost(state, item!, tag).manpower;
  return null;
}

export function prioritizeProduction(state: GameState, tag: NationTag, itemId: string): string | null {
  const econ = economyOf(state, tag);
  const i = econ.queue.findIndex((q) => q.id === itemId);
  if (i < 0) return "That order is no longer in the queue";
  const [item] = econ.queue.splice(i, 1);
  econ.queue.unshift(item!);
  return null;
}

/** Påfyllning per timme för en enhet, med hänsyn till försörjning och finansiering. */
/**
 * Infanteriet och milisen fylls på åtminstone i den här takten bara med män, gevär ur byn och det som
 * tagits från fienden, också när industrin inte räcker (Kina 1937–45, Sovjet 1941–42).
 */
export const LEVY_FUNDING = 0.3;
/** Andelen av påfyllningen som blir av: efter industrin och männen, för fotfolk minst LEVY_FUNDING om männen finns. */
export function refillFunding(econ: NationEconomy, vehicles: boolean): number {
  return vehicles ? econ.reinforceFunding : Math.max(econ.reinforceFunding, Math.min(LEVY_FUNDING, econ.manpowerFunding ?? 1));
}

export function reinforceRate(state: GameState, unit: Unit, supply: number): number {
  if (supply < REINFORCE_MIN_SUPPLY) return 0;
  const econ = state.economy?.[unit.owner];
  const funding = econ ? refillFunding(econ, (state.unitTypes[unit.type]?.oilUse ?? 0) > 0) : 1;
  return REINFORCE_PER_HOUR * supply * funding * trainingInfo(state, unit.owner).refill;
}

/** Körs en gång per speldag. */
export function runEconomy(state: GameState, events: SimEvent[]) {
  const icOf = industryAll(state);
  const growthOf = manpowerGrowthAll(state);
  const resOf = resourceProductionAll(state);
  applyTribute(state, resOf);
  // Handel: leveranser in i lagren och betalning i IC.
  const tradeIc = runTrade(state, events);
  runAITrade(state, events);
  const fighting = new Set<string>();
  for (const b of Object.values(state.battles)) for (const id of [...b.attackers, ...b.defenders]) fighting.add(id);
  const unitsOf = new Map<NationTag, Unit[]>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    const list = unitsOf.get(u.owner);
    if (list) list.push(u);
    else unitsOf.set(u.owner, [u]);
  }
  // Befolkningen i egna provinser (äter livsmedel).
  const popOf = new Map<NationTag, number>();
  const fedOf = new Map<NationTag, string[]>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.owner !== p.controller || !p.population || p.colonial) continue;
    popOf.set(p.owner, (popOf.get(p.owner) ?? 0) + p.population);
    const l = fedOf.get(p.owner);
    if (l) l.push(id);
    else fedOf.set(p.owner, [id]);
  }
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.capitulated.includes(tag)) {
      if (state.economy?.[tag]) delete state.economy[tag];
      continue;
    }
    const econ = economyOf(state, tag);
    const icBase = Math.max(
      0,
      (icOf.get(tag) ?? 0) * MOBILIZATION[lawOf(state, tag)].icFactor * techFactor(state, tag, "industry") * dissentIcFactor(state, tag) * idleCapacityFactor(state, tag) +
        (tradeIc.get(tag) ?? 0),
    );
    econ.icBase = round1(icBase);

    // Råvaror: produktion, förbrukning och den IC som råvarorna räcker till.
    let oilNeed = 0;
    for (const u of unitsOf.get(tag) ?? []) {
      const level = state.supply?.[tag]?.[u.location] ?? 0;
      oilNeed += oilUseOf(state, u, level, fighting.has(u.id) || u.path.length > 0);
    }
    for (const f of Object.values(state.fleets ?? {})) if (f.owner === tag) oilNeed += fleetOilUse(state, f);
    oilNeed += wingOilUse(state, tag);
    // Raffineringen: bättre krackning ger mer drivmedel ur samma råolja, för alla vapenslag.
    oilNeed /= techFactor(state, tag, "refining");
    const icAll = runResources(state, econ, icBase, resOf.get(tag), oilNeed, techFactor(state, tag, "resourceUse"), (popOf.get(tag) ?? 0) * FOOD_PER_THOUSAND);
    econ.ic = round1(icAll);
    // Konsumtionsvaror före allt annat (dissent.ts).
    const ic = runConsumerGoods(state, tag, econ, icAll);

    // Total mobilisering gäller bara i krig.
    if (econ.mobilization && MOBILIZATION[econ.mobilization].warOnly && !state.wars.some(([a, b]) => a === tag || b === tag)) {
      econ.mobilization = "extensive";
    }

    // Svält: långvarig brist krymper befolkningen i egna provinser.
    const fed = econ.foodFactor ?? 1;
    if (fed < FAMINE_BELOW) {
      const k = 1 - FAMINE_RATE * (1 - fed);
      for (const id of fedOf.get(tag) ?? []) {
        const p = state.provinces[id]!;
        p.population = Math.round(p.population! * k * 1000) / 1000;
      }
    }
    // 0. Nya rekryter (färre när maten inte räcker).
    const growth = (growthOf.get(tag) ?? 0) * (FOOD_RECRUIT_FLOOR + (1 - FOOD_RECRUIT_FLOOR) * (econ.foodFactor ?? 1)) * dissentRecruitFactor(state, tag);
    econ.manpowerGrowth = Math.round(growth * 100) / 100;
    econ.manpower = (econ.manpower ?? 0) + growth;

    // 1. Truppernas förbrukning (det som når fram) och påfyllningens behov.
    runOfficers(state, tag, econ, unitsOf.get(tag) ?? []);
    if (!state.humanNations.includes(tag)) aiTraining(state, tag, econ);
    let use = 0, need = 0, needMp = 0, needFoot = 0;
    const reinforceFactor = techFactor(state, tag, "reinforce");
    // Serieproduktionen: påfyllningen räknas till sitt slag (serial.ts).
    const spentBy: Record<SerialClass, number> = { infantry: 0, vehicles: 0, aircraft: 0, ships: 0 };
    const serialFactor = Object.fromEntries(SERIAL_CLASSES.map((c) => [c, serialCostFactor(state, tag, c)])) as Record<SerialClass, number>;
    const tagSupply = state.supply?.[tag] ?? {};
    const refill = trainingInfo(state, tag).refill;
    const atWarNow = state.wars.some(([a, b]) => a === tag || b === tag);
    for (const u of unitsOf.get(tag) ?? []) {
      const level = tagSupply[u.location] ?? 0;
      const at = state.provinces[u.location];
      const local = atWarNow && at && at.owner === tag && at.controller === tag && !at.colonial && (at.core === undefined || at.core === tag) && !(state.unitTypes[u.type]?.oilUse ?? 0);
      use += (local ? HOME_SUPPLY_SHARE : 1) * (statsOf(state, u).supplyUse ?? DEFAULT_SUPPLY_USE) * (u.strength / 100) * (level > 0 ? level + (1 - level) * SUPPLY_TRANSIT_LOSS : 0) * (fighting.has(u.id) ? 2 : atWarNow ? 1 : PEACE_SUPPLY_USE);
      if (u.strength >= 100 || level < REINFORCE_MIN_SUPPLY) continue;
      const points = Math.min(100 - u.strength, REINFORCE_PER_HOUR * level * 24 * refill);
      const bc = u.brigade ? (state.brigadeTypes?.[u.brigade]?.cost ?? 0) : 0;
      const cls = serialClassOf(state, { type: u.type })!;
      const n = points * (buildCost(state, u.type).cost + bc) * (cls === "vehicles" ? REINFORCE_COST_PER_POINT.vehicles : REINFORCE_COST_PER_POINT.infantry) * reinforceFactor * serialFactor[cls];
      need += n;
      spentBy[cls] += n;
      const men = (points / 100) * manpowerCost(state, u.type) * reinforceFactor;
      needMp += men;
      if (cls === "infantry") needFoot += men;
    }

    // 2. IC till förnödenheter: förbrukning och påfyllning, plus en del av det som fattas till målet.
    // Först det trupperna förbrukar och påfyllningen, sedan forskningen, sedan påfyllning av lagret.
    const stock = econ.supplies ?? 0;
    // Lagret ska räcka för förbrukningen (med påfyllningen i målet hamstrade en nation i storkrig
    // all IC i lagret). Påfyllningen får högst REINFORCE_MAX_SHARE av dagens IC, så att nya
    // divisioner fortfarande byggs i ett stort krig (Sovjet 1941 både fyllde på och satte upp
    // hundratals nya divisioner; utan tak åt påfyllningen hela industrin under fälttågen).
    const target = (econ.supplyTargetDays ?? DEFAULT_SUPPLY_DAYS) * use;
    const needCap = Math.min(need, ic * REINFORCE_MAX_SHARE);
    const wanted = Math.max(0, use + needCap + (target - stock) * SUPPLY_FILL_RATE);
    const base = Math.min(ic, use + needCap, wanted);
    let rest = runResearch(state, tag, ic - base, events);
    const fill = Math.min(rest, wanted - base);
    rest -= fill;
    const produce = base + fill;
    econ.supplies = stock + produce;
    econ.supplyProduced = round1(produce);

    // 3. Trupperna får sitt först; räcker lagret inte får alla en lika stor andel.
    const factor = use > 0 ? Math.min(1, econ.supplies / use) : 1;
    econ.supplies -= use * factor;
    econ.supplyFactor = round2(factor);
    econ.supplyUsed = round1(use * factor);

    // 4. Påfyllning ur det som blir över, begränsad av förnödenheter och arbetskraft.
    const supplyFunding = need > 0 ? Math.min(needCap / need, econ.supplies / need) : 1;
    const mpFunding = needMp > 0 ? Math.min(1, econ.manpower / needMp) : 1;
    econ.manpowerFunding = round2(mpFunding);
    econ.reinforceFunding = Math.min(supplyFunding, mpFunding);
    econ.supplies = Math.max(0, econ.supplies - need * econ.reinforceFunding);
    econ.manpower = Math.max(0, econ.manpower - needFoot * refillFunding(econ, false) - (needMp - needFoot) * econ.reinforceFunding);
    econ.reinforce = round1(need * econ.reinforceFunding);

    // 4b. Uppgraderingar till nya generationer (upgrades.ts), högst en femtedel av IC.
    rest = runUpgrades(state, tag, ic, rest);

    // 5. AI fyller på kön.
    // Förråden: det som ligger i lagret utöver målet får användas till produktionen, upp till
    // STOCK_DRAW_SHARE av IC:n per dag (materielen i förråd utrustar nya divisioner).
    const spare = Math.max(0, econ.supplies - target);
    const draw = Math.min(spare, ic * STOCK_DRAW_SHARE);
    let left = rest + draw;
    if (!state.humanNations.includes(tag)) planAIProduction(state, tag, left);

    // 6. Produktion, uppifrån och ned. En brigad till en division som inte längre finns byggs inte
    // vidare (förr gick IC till den tills den var klar och sedan kastades); arbetskraften återgår.
    for (const item of [...econ.queue]) {
      if (!item.attachTo || state.units[item.attachTo]?.owner === tag) continue;
      econ.queue.splice(econ.queue.indexOf(item), 1);
      econ.manpower = (econ.manpower ?? 0) + itemCost(state, item, tag).manpower;
    }
    let spent = 0;
    const depot = depotAllowance(state, tag);
    let depotLeft = depot;
    for (const c of SERIAL_CLASSES) spentBy[c] *= econ.reinforceFunding;
    const typesBy: Record<SerialClass, Set<string>> = { infantry: new Set(), vehicles: new Set(), aircraft: new Set(), ships: new Set() };
    for (const item of econ.queue) {
      const { cost, days } = itemCost(state, item, tag);
      const most = Math.max(0, Math.min(cost / days, cost - item.progress));
      // Vapenförråden betalar en del av infanteriet i ett stort krig (depots.ts).
      const old = !item.building && serialClassOf(state, item) === "infantry" ? Math.min(depotLeft, most * DEPOT_PART) : 0;
      const give = Math.max(0, Math.min(most - old, left));
      depotLeft -= old;
      item.progress += give + old;
      item.daily = round1(give + old);
      const cls = give > 0 ? serialClassOf(state, item) : null;
      if (cls) {
        spentBy[cls] += give;
        typesBy[cls].add(item.type);
      }
      left -= give;
      spent += give;
    }
    if (depot > depotLeft) econ.depots = Math.max(0, econ.depots! - (depot - depotLeft));
    runSerial(econ, spentBy, { infantry: typesBy.infantry.size, vehicles: typesBy.vehicles.size, aircraft: typesBy.aircraft.size, ships: typesBy.ships.size });
    // Det som togs ur förråden dras av (först det som blev över av dagens IC).
    const fromStock = Math.max(0, Math.min(draw, spent - rest));
    econ.supplies -= fromStock;
    left = Math.max(0, left - (draw - fromStock));
    econ.production = round1(spent);
    econ.unused = round1(Math.max(0, left));
    // Det som blir över läggs i lagret (vapen och materiel i förråd), till hälften och upp till
    // STOCKPILE_DAYS dagars förbrukning: Sovjets stilla industri 1940–41 blev förråden som fyllde
    // på armén och satte upp de nya divisionerna 1941.
    const cap = STOCKPILE_DAYS * use;
    if (left > 0 && econ.supplies < cap) econ.supplies = Math.min(cap, econ.supplies + left * STOCKPILE_EFFICIENCY);

    // 7. Färdiga divisioner sätts in.
    for (const item of [...econ.queue]) {
      if (item.progress < itemCost(state, item, tag).cost - 1e-6) continue;
      if (item.building) {
        // Bygget gäller bara om provinsen fortfarande är vår; annars är investeringen förlorad.
        econ.queue.splice(econ.queue.indexOf(item), 1);
        const p = state.provinces[item.building.province];
        const kind = item.building.kind;
        if (!p || p.controller !== tag || (p.owner !== tag && kind !== "port")) continue;
        if (kind === "fort") p.fort = Math.min(MAX_FORT, (p.fort ?? 0) + 1);
        else if (kind === "infra") p.infra = Math.min(1, Math.round((p.infra + INFRA_STEP) * 10) / 10);
        else if (kind === "airbase") p.airBase = Math.min(MAX_AIRBASE, (p.airBase ?? 0) + 1);
        else if (kind === "aa") p.aa = Math.min(10, (p.aa ?? 0) + 1);
        else if (kind === "port") p.navalBase = Math.min(MAX_NAVAL_BASE, (p.navalBase ?? 0) + 1);
        else if (kind === "radar") p.radar = Math.min(10, (p.radar ?? 0) + 1);
        else p.industry = Math.min(MAX_PROVINCE_IC, Math.round(((p.industry ?? 0.5) + 1) * 100) / 100);
        const level = kind === "fort" ? p.fort! : kind === "infra" ? p.infra : kind === "airbase" ? p.airBase! : kind === "aa" ? p.aa! : kind === "radar" ? p.radar! : kind === "port" ? p.navalBase! : p.industry!;
        events.push({ type: "buildingCompleted", owner: tag, province: p.id, kind, level });
        continue;
      }
      if (item.attachTo) {
        // Brigad till befintlig division: sätts på om divisionen finns kvar och saknar brigad.
        econ.queue.splice(econ.queue.indexOf(item), 1);
        const u = state.units[item.attachTo];
        if (u && u.owner === tag && !u.brigade) {
          u.brigade = item.type;
          events.push({ type: "brigadeAttached", unitId: u.id, owner: tag, brigade: item.type });
        }
        continue;
      }
      if (state.shipTypes?.[item.type]) {
        // Fartyg sjösätts i nationens största marinbas, som en egen flotta.
        const fleet = launchShip(state, tag, item.type, econ.built);
        if (!fleet) continue; // ingen bas just nu – vänta
        econ.queue.splice(econ.queue.indexOf(item), 1);
        noteProduced(state, tag, item.type);
        events.push({ type: "shipLaunched", fleetId: fleet.id, owner: tag, name: fleet.name, province: fleet.location });
        continue;
      }
      if (state.airTypes?.[item.type]) {
        // Flygflottiljer ställs på nationens bästa flygbas.
        const wing = deployWing(state, tag, item.type, econ.built);
        if (!wing) continue; // ingen bas just nu – vänta
        econ.queue.splice(econ.queue.indexOf(item), 1);
        noteProduced(state, tag, item.type);
        events.push({ type: "wingDeployed", wingId: wing.id, owner: tag, name: wing.name, province: wing.base });
        continue;
      }
      // Divisionen sätts upp i ett hemområde efter befolkningen och åker sedan tåg till
      // samlingsplatsen (spelare) eller fronten (AI). Når tåget inte fram stannar den hemma;
      // en AI-nation sätter då in den direkt vid fronten som förut (t.ex. Japan i Korea).
      const home = raiseLocation(state, tag);
      if (!home) break; // ingen plats att sätta in – vänta
      const human = state.humanNations.includes(tag);
      const goal = human ? econ.rallyPoint : deployLocation(state, tag);
      const goalOk = !!goal && state.provinces[goal]?.controller === tag && goal !== home;
      const byRail = goalOk && !!railRoute(state, tag, home, goal!);
      const where = !human && goalOk && !byRail ? goal! : home;
      econ.queue.splice(econ.queue.indexOf(item), 1);
      (econ.raised ??= {})[home] = (econ.raised[home] ?? 0) + 1;
      const unit = createUnit(state, tag, item.type, where);
      noteProduced(state, tag, item.type);
      if (item.brigade) unit.brigade = item.brigade;
      if (byRail && where === home) unit.rail = { to: goal!, queued: state.tick };
      events.push({ type: "unitDeployed", unitId: unit.id, owner: tag, name: unit.name, province: where });
    }
  }
}

function createUnit(state: GameState, tag: NationTag, typeId: UnitTypeId, location: ProvinceId): Unit {
  const econ = economyOf(state, tag);
  const type = unitTypeOf(state, tag, typeId);
  // Numrering per nation och typ, efter de divisioner av typen som fanns från start.
  if (econ.built[typeId] === undefined) {
    econ.built[typeId] = Object.values(state.units).filter((u) => u.owner === tag && u.type === typeId).length;
  }
  const n = (econ.built[typeId] = econ.built[typeId]! + 1);
  const id = `u${String(state.nextUnitSeq++).padStart(3, "0")}`;
  const unit: Unit = {
    id,
    owner: tag,
    name: `${ordinal(n)} ${type.name}`,
    type: typeId,
    location,
    strength: 100,
    org: type.maxOrg * NEW_UNIT_ORG,
    path: [],
    progress: 0,
  };
  // Nya förband har nationens utbildning (combat.ts).
  const training = trainingOf(state, tag);
  if (training > 0) unit.experience = training;
  state.units[id] = unit;
  return unit;
}

/**
 * Antal steg från varje provins nationen kan röra sig i (egen eller med passage) till närmaste
 * front, dvs. en sådan provins som gränsar till fiendeland.
 */
export function frontDistances(state: GameState, tag: NationTag): Map<ProvinceId, number> {
  const passable = (p: Province | undefined) => !!p && (p.controller === tag || hasAccess(state, tag, p.controller));
  const dist = new Map<ProvinceId, number>();
  const queue: ProvinceId[] = [];
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (passable(p) && p.neighbors.some((n) => state.provinces[n] && isHostile(state, tag, state.provinces[n]!))) {
      dist.set(id, 0);
      queue.push(id);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]!;
    for (const n of state.provinces[cur]!.neighbors) {
      if (dist.has(n) || !passable(state.provinces[n])) continue;
      dist.set(n, dist.get(cur)! + 1);
      queue.push(n);
    }
  }
  return dist;
}

/**
 * Var en ny division sätts upp: en egen kärnprovins med god försörjning, inte vid fronten, vald
 * efter befolkning (där arbetskraften finns). Uppsättningen sprids: varje provins väger
 * befolkning ÷ (1 + antal divisioner som redan satts upp där). Som de tyska Wehrkreise.
 */
export function raiseLocation(state: GameState, tag: NationTag): ProvinceId | null {
  const supply = state.supply?.[tag] ?? {};
  const enough = deploySupply(state, tag);
  const raised = state.economy?.[tag]?.raised ?? {};
  const front = (p: Province) => p.neighbors.some((n) => state.provinces[n] && isHostile(state, tag, state.provinces[n]!));
  let best: ProvinceId | null = null, bv = -1;
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.owner !== tag || p.controller !== tag || (p.core !== undefined && p.core !== tag) || p.colonial) continue;
    if ((supply[id] ?? 0) < enough || front(p)) continue;
    const v = (p.population ?? 1) / (1 + (raised[id] ?? 0));
    if (v > bv) {
      bv = v;
      best = id;
    }
  }
  return best ?? deployLocation(state, tag);
}

/** Varför provinsen inte kan bli samlingsplats (engelska), eller null. */
export function rallyBlocker(state: GameState, tag: NationTag, province: ProvinceId | null): string | null {
  if (province === null) return null;
  const p = state.provinces[province];
  if (!p) return "Unknown province";
  if (p.controller !== tag) return "The rally point must be a province you control";
  return null;
}

/** Order: sätt (eller ta bort, med null) samlingsplatsen för nya divisioner. */
export function setRallyPoint(state: GameState, tag: NationTag, province: ProvinceId | null): string | null {
  const err = rallyBlocker(state, tag, province);
  if (err) return err;
  const econ = economyOf(state, tag);
  if (province) econ.rallyPoint = province;
  else delete econ.rallyPoint;
  return null;
}

/**
 * Försörjningen som krävs där ett förband sätts upp: god, eller den bästa landet har. Har
 * huvudstaden fallit når ingen provins över 60 %, och då sattes förr inga förband upp alls: femton
 * färdiga divisioner låg kvar i kön och Sovjets hela industri stod stilla i två och ett halvt år.
 */
function deploySupply(state: GameState, tag: NationTag): number {
  let best = 0;
  for (const [id, s] of Object.entries(state.supply?.[tag] ?? {})) if (s > best && state.provinces[id]?.owner === tag && state.provinces[id]!.controller === tag) best = s;
  return best > 0 ? Math.min(0.85, best * 0.95) : 0.85;
}

/**
 * Huvudstaden om den är egen, försörjd och når en front över land (eller om det inte finns
 * någon front). Annars den egna, väl försörjda provins som ligger närmast en front – så att t.ex.
 * Japan sätter in nya divisioner i Korea i stället för på öarna. Sista utväg: närmaste egna,
 * väl försörjda provins från huvudstaden.
 */
export function deployLocation(state: GameState, tag: NationTag): ProvinceId | null {
  const supply = state.supply?.[tag] ?? {};
  const enough = deploySupply(state, tag);
  const ok = (p: Province) => p.controller === tag && p.owner === tag && (supply[p.id] ?? 0) >= enough;
  const capital = state.nations[tag]?.capital;
  const toFront = frontDistances(state, tag);
  if (toFront.size > 0 && !(capital && state.provinces[capital] && ok(state.provinces[capital]!) && toFront.has(capital))) {
    let best: ProvinceId | null = null;
    for (const id of Object.keys(state.provinces).sort()) {
      const d = toFront.get(id);
      if (d === undefined || !ok(state.provinces[id]!)) continue;
      if (best === null || d < toFront.get(best)!) best = id;
    }
    if (best) return best;
  }
  const start = capital && state.provinces[capital] ? capital : Object.keys(state.provinces).sort().find((id) => state.provinces[id]!.owner === tag);
  if (!start) return null;
  const seen = new Set([start]);
  let frontier = [start];
  while (frontier.length) {
    for (const id of frontier) if (ok(state.provinces[id]!)) return id;
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      for (const n of state.provinces[id]!.neighbors) {
        if (!seen.has(n) && state.provinces[n]) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next.sort();
  }
  return null;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
