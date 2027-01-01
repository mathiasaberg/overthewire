/**
 * AI:ns produktion efter läge (plan/design-ai.md § 3 steg 4). Körs varje dag i runEconomy
 * med den IC som blir över efter förnödenheter, forskning, påfyllning och uppgraderingar.
 *
 * - **Andelar:** IC:n delas mellan armé, flyg och flotta efter läget.
 *   - Flyg: AIR_SHARE för nationer med minst MIN_IC_FOR_WINGS.
 *   - Flotta: en sjömakt (scenariots `navalPowers`) lägger NAVY_SHARE på fartyg, men bara
 *     NAVY_SHARE_LAND när fienden står vid hemlandets gräns (Frankrike 1939, Italien vid Alperna).
 *     Andra nationer med fiender vid kusten bygger lite (NAVY_SHARE_COASTAL).
 *   - Armén får resten.
 * - **I krig** bygger armén mot kapprustningsmålet (fiendernas armé och den planerade fiendens
 *   enligt ai_plan och ai_focus, högst 0,9 divisioner per IC). Det armén inte använder – målet nått eller arbetskraften slut – går först till
 *   brigader på divisioner utan brigad (upp till BRIGADE_SHARE) och sedan till flyg och flotta. Inget blir över i krig
 *   (Italien 1940 stod annars med hela industrin stilla).
 * - **I fred** bygger AI:n mot upprustningsmålet (rearmament.ts) och sjömakterna bygger flottan
 *   (PEACE_NAVY_SHARE, och det som armén och flyget lämnar).
 * - **Nödläge:** fienden i hemlandet, armén under EMERGENCY_SHARE av målet och fienden fler.
 *   Då gäller inte taket per IC (målet är fiendens armé), flottan får inget,
 *   ej påbörjade fartyg och brigader stryks ur kön, inga nya brigader, inga uppgraderingar
 *   (upgrades.ts), och armén bygger bara milis och infanteri (Sovjet 1941).
 * - **Arméns mix och flygtyperna** väljs efter styrka per kostnad, olja, arbetskraft, tidspress och
 *   roll (aichoice.ts). Var tredje infanteridivision får artilleri, eller pansarvärn när fiendens armé har minst ANTI_TANK_ABOVE pansar.
 * - **Fartyg** (navalai.ts: aiShipType) väljs efter vad nationen redan har och fiendens flotta.
 */
import { MIN_IC_FOR_WINGS } from "./airai.js";
import { landChooser, wingChoice } from "./aichoice.js";
import { MIN_IC_FOR_SHIPS, aiShipType } from "./navalai.js";
import { depotAllowance, majorWar } from "./depots.js";
import { airDistanceKm } from "./air.js";
import { shipyard } from "./naval.js";
import { lawOf, setMobilization } from "./manpower.js";
import { maxQueue, buildBlocker, economyOf, frontDistances, itemCost, queueBrigade, queueBuilding, queueProduction } from "./production.js";
import { rearmamentDivisions, rearmamentWings } from "./rearmament.js";
import type { GameState, NationTag, ProductionItem } from "./state.js";

/** Andel av IC till flyg. */
export const AIR_SHARE = 0.25;
/** En sjömakts andel till flottan i krig, utan och med landfront mot hemlandet. */
export const NAVY_SHARE = 0.35;
export const NAVY_SHARE_LAND = 0.1;
/** Andra nationers andel till flottan i krig mot en kuststat. */
export const NAVY_SHARE_COASTAL = 0.05;
/** En sjömakts andel till flottan i fred. */
export const PEACE_NAVY_SHARE = 0.2;
/** Andel av divisionerna som AI:n vill ge en brigad. */
export const BRIGADE_SHARE = 0.5;
/** När armén nått sitt mål: så stor andel av divisionerna får brigad i stället för fler divisioner. */
export const BRIGADE_SHARE_FULL = 0.9;
/** En landmakts flotta får högst så här stor andel även när armén och flyget lämnar IC över. */
const NAVY_SHARE_LANDPOWER_MAX = 0.15;
/** Fiendens andel pansar (hårda divisioner) som får AI:n att bygga pansarvärn. */
export const ANTI_TANK_ABOVE = 0.1;
/** Under så här stor andel av arméns mål, med fienden i hemlandet, bygger AI:n milis. */
const EMERGENCY_SHARE = 0.6;
/** Nödläget gäller också bara om armén är mindre än så här många gånger fiendens förband på eller vid eget land. */
const EMERGENCY_NEAR = 0.9;
/** Högst en flygflottilj per så här många IC (Tyskland 1940: ungefär 60). */
const IC_PER_WING = 2.5;
/** Samma krigsmål för armén som förut (production.ts). */
const ARMS_RACE = 1.2;
const WAR_ARMY_PER_IC = 0.9;
/** Utan landfront: armén byggs ut så långt officerskåren räcker, men alltid till en grundarmé per IC (USA:s 90 divisioner). */
const CADRE_FLOOR = 0.78;
const BASE_ARMY_PER_IC = 0.17;
/** Grundarmén är full från denna krigsekonomi (USA hösten 1942). */
const FULL_WAR_ECONOMY = 0.65;
const MIN_WAR_ARMY = 12;

type Category = "land" | "air" | "navy";

function categoryOf(state: GameState, q: ProductionItem): Category | null {
  if (q.building) return null;
  if (q.attachTo) return "land";
  if (state.shipTypes?.[q.type]) return "navy";
  if (state.airTypes?.[q.type]) return "air";
  return "land";
}

/** IC per dag som kön tar i varje kategori. */
function queued(state: GameState, tag: NationTag) {
  const econ = economyOf(state, tag);
  const out: Record<Category | "other", number> = { land: 0, air: 0, navy: 0, other: 0 };
  for (const q of econ.queue) {
    const { cost, days } = itemCost(state, q, tag);
    out[categoryOf(state, q) ?? "other"] += Math.min(cost / days, cost - q.progress);
  }
  return out;
}

/** Står en fiende vid gränsen till nationens eget, icke-koloniala land? */
export function homelandFront(state: GameState, tag: NationTag, enemies: Set<NationTag>): boolean {
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag || p.controller !== tag || p.colonial) continue;
    for (const n of p.neighbors) {
      const c = state.provinces[n]?.controller;
      if (c && enemies.has(c)) return true;
    }
  }
  return false;
}

/** Andelarna av IC till armé, flyg och flotta. */
export function productionShares(state: GameState, tag: NationTag): Record<Category, number> {
  const econ = economyOf(state, tag);
  const ic = econ.ic ?? 0;
  const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
  const naval = !!state.navalPowers?.includes(tag) && ic >= MIN_IC_FOR_SHIPS && !!shipyard(state, tag);
  let navy = 0;
  if (enemies.size) {
    let coastal = false;
    for (const p of Object.values(state.provinces)) if (p.navalBase && enemies.has(p.controller)) { coastal = true; break; }
    if (naval) navy = homelandFront(state, tag, enemies) ? NAVY_SHARE_LAND : NAVY_SHARE;
    else if (coastal && ic >= MIN_IC_FOR_SHIPS && shipyard(state, tag)) navy = NAVY_SHARE_COASTAL;
  } else if (naval && state.settings?.historicalAI !== false) navy = PEACE_NAVY_SHARE;
  const air = ic >= MIN_IC_FOR_WINGS ? AIR_SHARE : 0;
  return { land: 1 - air - navy, air, navy };
}

/**
 * AI:n skärper mobiliseringen ett steg när arbetskraften sinar i krig (högst en gång i månaden),
 * till total med fienden vid hemlandet eller i ett stormaktskrig. Förr stod USA kvar på begränsad värnplikt hela kriget
 * och hade 1944 industri för hundratals divisioner men inga män till dem.
 */
export const MOBILIZE_BELOW_DAYS = 365;
/** Total mobilisering kostar industrin 15 %: först när poolen är nästan tömd. */
const TOTAL_BELOW_DAYS = 90;
const TOTAL_WAR_ECONOMY = 0.85;
export function aiMobilize(state: GameState, tag: NationTag, war: boolean) {
  const econ = economyOf(state, tag);
  if (!war || !econ.manpowerGrowth || Math.floor(state.tick / 24) % 30 !== 0) return;
  if ((econ.manpower ?? 0) >= econ.manpowerGrowth * MOBILIZE_BELOW_DAYS) return;
  const law = lawOf(state, tag);
  const next = law === "volunteer" ? "limited" : law === "limited" ? "extensive" : law === "extensive" ? "total" : null;
  if (!next) return;
  if (next === "total") {
    if ((econ.manpower ?? 0) >= econ.manpowerGrowth * TOTAL_BELOW_DAYS) return;
    const threatened = homelandFront(state, tag, new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : []))));
    // Det totala kriget kommer när landet ställt om (1942–43), inte den första månaden.
    if (!threatened && (econ.warEconomy ?? 1) < TOTAL_WAR_ECONOMY) return;
    const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
    // Också i ett stormaktskrig på andra sidan havet: USA kallade in över tio miljoner.
    if (!homelandFront(state, tag, enemies) && !majorWar(state, tag)) return;
  }
  setMobilization(state, tag, next);
}

/** Avstånd: fiendens hemland inom FORWARD_KM, ingen vänlig marinbas inom BASE_GAP_KM. */
const FORWARD_KM = 5000;
const BASE_GAP_KM = 1200;
function forwardBase(state: GameState, tag: NationTag, enemies: Set<NationTag>): string | null {
  const all = Object.values(state.provinces);
  const capitals = [...enemies].filter((e) => (state.economy?.[e]?.ic ?? 0) > 40).map((e) => state.nations[e]?.capital).filter((c): c is string => !!c && enemies.has(state.provinces[c]?.controller ?? ""));
  if (!capitals.length) return null;
  const bases = all.filter((p) => p.navalBase && !enemies.has(p.controller));
  let best: string | null = null, bd = FORWARD_KM;
  for (const p of all) {
    if (p.controller !== tag || p.owner === tag || p.navalBase || !p.seaZones?.length) continue;
    const d = Math.min(...capitals.map((c) => airDistanceKm(state, p.id, c)));
    if (d >= bd || bases.some((b) => airDistanceKm(state, b.id, p.id) < BASE_GAP_KM)) continue;
    bd = d;
    best = p.id;
  }
  return best;
}

/** Fyller AI-nationens kö. `available` är den IC som blir över för produktionen i dag. */
export function planAIProduction(state: GameState, tag: NationTag, available: number) {
  if (available <= 0) return;
  const econ = economyOf(state, tag);
  delete econ.aiEmergency;
  const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
  const war = enemies.size > 0;
  aiMobilize(state, tag, war);
  const rearm = rearmamentDivisions(state, tag);
  const rearmWings = rearmamentWings(state, tag);
  const shares = productionShares(state, tag);
  if (!war && rearm === null && rearmWings === null && shares.navy === 0) return;
  const ic = econ.ic ?? 0;

  // Målen för antal divisioner och flottiljer. Kapprustningen räknar också med den nation AI:n
  // planerar krig mot (events: ai_plan och ai_focus), så att armén växer före anfallet och inte
  // först efter (Tyskland stod 1940–41 still på 120 divisioner när bara Storbritannien var fiende).
  const planned = new Set(
    [...(state.aiFocus ?? []), ...(state.aiPlan ?? [])].filter((f) => f.nation === tag && !enemies.has(f.against) && !state.capitulated.includes(f.against)).map((f) => f.against),
  );
  let divisions = 0, theirs = 0, enemyHard = 0, wings = 0;
  for (const u of Object.values(state.units)) {
    if (u.owner === tag) divisions++;
    else if (planned.has(u.owner)) theirs++;
    else if (enemies.has(u.owner)) {
      theirs++;
      if ((state.unitTypes[u.type]?.softness ?? 1) <= 0.5) enemyHard++;
    }
  }
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) wings++;
  const landQueued = econ.queue.filter((q) => categoryOf(state, q) === "land" && !q.attachTo).length;
  const airQueued = econ.queue.filter((q) => categoryOf(state, q) === "air").length;
  // Med fienden i hemlandet gäller inte taket per IC: målet är fiendens armé, så långt
  // arbetskraften räcker (Sovjet satte upp hundratals nya divisioner 1941, mest ur reserverna).
  const homeland = war && homelandFront(state, tag, enemies);
  const warCap = homeland ? theirs * ARMS_RACE + 2 : Math.max(ic * WAR_ARMY_PER_IC, MIN_WAR_ARMY);
  // Den som har havet mellan sig och fienden sätter inte upp fler divisioner än officerskåren kan
  // leda (USA:s 90-divisionsarmé): resten går till flyg och flotta. Med en front på land, eller ett
  // fälttåg i sikte, går mängden före.
  const officerNeed = econ.officerNeed ?? 0;
  const capital = state.nations[tag]?.capital;
  const landWar = homeland || planned.size > 0 || !capital || frontDistances(state, tag).has(capital);
  const cadreCap = war && !landWar && econ.officers !== undefined && officerNeed > 0 ? Math.max(MIN_WAR_ARMY, ic * BASE_ARMY_PER_IC * Math.min(1, (econ.warEconomy ?? 1) / FULL_WAR_ECONOMY), (divisions * econ.officers) / officerNeed / CADRE_FLOOR) : Infinity;
  const landTarget = Math.min(cadreCap, Math.max(war ? Math.min(warCap, theirs * ARMS_RACE + 2) : 0, rearm ?? 0));
  const wingTarget = war ? Math.max(1, Math.floor(ic / IC_PER_WING)) : rearmWings ?? 0;

  let own = divisions + landQueued;
  // Fiendens förband i eller intill eget land avgör, inte hela hans armé: förr räknades Tysklands
  // divisioner i Frankrike med, och Sovjet stod i nödläge (milis, inget pansar, halvt flyg) till 1945.
  let near = 0;
  if (homeland && own < landTarget * EMERGENCY_SHARE) {
    for (const u of Object.values(state.units)) {
      if (!enemies.has(u.owner)) continue;
      const p = state.provinces[u.location];
      if (p && (p.owner === tag || p.neighbors.some((n) => state.provinces[n]?.controller === tag))) near++;
    }
  }
  const emergency = near > 0 && divisions < near * EMERGENCY_NEAR;
  if (emergency) econ.aiEmergency = true;
  // Nödläge (fienden i hemlandet, armén långt under målet): allt till armén utom flyget;
  // ej påbörjade fartyg och brigader stryks så att kön får plats med nya divisioner.
  if (emergency) {
    // Flyget behåller sin andel: vapenförråden (depots.ts) bär uppsättningen av nya divisioner.
    shares.land += shares.navy;
    shares.navy = 0;
    for (const q of [...econ.queue]) {
      if (q.progress > 0 || !(q.attachTo || state.shipTypes?.[q.type])) continue;
      econ.queue.splice(econ.queue.indexOf(q), 1);
      econ.manpower = (econ.manpower ?? 0) + itemCost(state, q, tag).manpower;
    }
  }
  const budget = { land: available * shares.land + depotAllowance(state, tag), air: available * shares.air, navy: available * shares.navy };
  const room = () => econ.queue.length < maxQueue(state, tag) - 2;

  // 0. Framskjuten marinbas: en erövrad kust nära fienden utan egen hamn i närheten (Pacific 1943–45).
  if (war && state.navalPowers?.includes(tag) && !econ.queue.some((q) => q.building?.kind === "port")) {
    const site = forwardBase(state, tag, enemies);
    if (site) queueBuilding(state, tag, "port", site);
  }

  // 1. Armén.
  const used = queued(state, tag);
  const reserve = (econ.manpowerGrowth ?? 0) * 30;
  const enemyHardShare = enemyHard / Math.max(1, theirs);
  const next = own < landTarget && used.land < budget.land ? landChooser(state, tag, { war, ic, enemyHard: enemyHardShare, emergency }) : null;
  const canInfantry = buildBlocker(state, tag, "infantry") === null;
  if (canInfantry) {
    const support = [enemyHardShare >= ANTI_TANK_ABOVE ? "anti_tank" : "artillery", "artillery"].find((b) => buildBlocker(state, tag, "infantry", b) === null);
    while (next && used.land < budget.land && own < landTarget && room()) {
      const type = next();
      const brigade = type === "infantry" && support && econ.nextItem % 3 === 0 ? support : undefined;
      const c = itemCost(state, { type, brigade }, tag);
      if ((econ.manpower ?? 0) - c.manpower < reserve) break;
      if (queueProduction(state, tag, type, 1, brigade) !== null) break;
      used.land += c.cost / c.days;
      own++;
    }
    // 2. Brigader till divisioner utan brigad, i krig. (I fred får bara nya divisioner brigad:
    //    Röda armén 1941 hade divisionerna men inte artilleriet till dem.)
    if (war && !emergency && support) {
      const eligible = Object.values(state.units).filter((u) => u.owner === tag && !u.lentFrom && state.unitTypes[u.type]?.brigades?.includes(support));
      let have = eligible.filter((u) => u.brigade).length + econ.queue.filter((q) => q.attachTo).length;
      const want = Math.floor(eligible.length * (own >= landTarget ? BRIGADE_SHARE_FULL : BRIGADE_SHARE));
      const bc = itemCost(state, { type: support, attachTo: "x" }, tag);
      for (const u of eligible.sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (used.land >= budget.land || have >= want || !room()) break;
        if (u.brigade || (econ.manpower ?? 0) - bc.manpower < reserve) continue;
        if (queueBrigade(state, tag, support, u.id) !== null) continue;
        used.land += bc.cost / bc.days;
        have++;
      }
    }
  }
  // Det armén inte använder går i krig till flyg och flotta.
  if (war && used.land < budget.land) {
    const spare = budget.land - used.land;
    const sum = shares.air + shares.navy;
    if (sum > 0) {
      budget.air += (spare * shares.air) / sum;
      budget.navy += (spare * shares.navy) / sum;
    }
  }

  // I fred går det som armén och flyget inte behöver till en sjömakts flotta, om landet rustar
  // (krigsekonomin är satt av upprustningen, så dess industri ska inte stå stilla).
  const navyFirst = !war && shares.navy > 0;

  // 3. Flyg.
  let ownWings = wings + airQueued;
  while (budget.air > 0 && used.air < budget.air && ownWings < wingTarget && room()) {
    const type = wingChoice(state, tag);
    if (!type || queueProduction(state, tag, type, 1) !== null) break;
    const c = itemCost(state, { type }, tag);
    used.air += c.cost / c.days;
    ownWings++;
  }
  // Flyg som inte kan byggas (målet nått, ingen bas) går till flottan i krig.
  if (war && shares.navy > 0 && used.air < budget.air) budget.navy += budget.air - used.air;
  if (war && !state.navalPowers?.includes(tag)) budget.navy = Math.min(budget.navy, available * NAVY_SHARE_LANDPOWER_MAX);
  if (navyFirst) budget.navy = Math.max(budget.navy, available - used.land - used.air);

  // En landmakt lägger det som ändå blir över på fler flottiljer i stället för hundratals ubåtar.
  const spareWings = war && !state.navalPowers?.includes(tag) && ic >= MIN_IC_FOR_WINGS ? available - used.land - used.air - budget.navy : 0;
  for (let left = spareWings; left > 0 && ownWings < wingTarget * 1.5 && room(); ownWings++) {
    const type = wingChoice(state, tag);
    if (!type || queueProduction(state, tag, type, 1) !== null) break;
    const c = itemCost(state, { type }, tag);
    left -= c.cost / c.days;
  }

  // 4. Flottan.
  while (budget.navy > 0 && used.navy < budget.navy && room()) {
    const type = aiShipType(state, tag, war);
    if (!type || queueProduction(state, tag, type, 1) !== null) break;
    const c = itemCost(state, { type }, tag);
    used.navy += c.cost / c.days;
  }
}
