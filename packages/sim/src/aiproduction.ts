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
 *   (PEACE_NAVY_SHARE). Resten står stilla: en fredsekonomi.
 * - **Nödläge:** fienden i hemlandet, armén under EMERGENCY_SHARE av målet och fienden fler.
 *   Då gäller inte taket per IC (målet är fiendens armé), flottan får inget och flyget hälften,
 *   ej påbörjade fartyg och brigader stryks ur kön, inga nya brigader, inga uppgraderingar
 *   (upgrades.ts), och armén bygger bara milis och infanteri (Sovjet 1941).
 * - **Arméns mix:** mest infanteri (milis för små nationer i krig och i nödläget), pansar och
 *   motoriserat för den som redan har sådant, bergsdivisioner för den som har. Var tredje infanteridivision får
 *   artilleri, eller pansarvärn när fiendens armé har minst ANTI_TANK_ABOVE pansar.
 * - **Flyg** (airai.ts: aiWingType) och **fartyg** (navalai.ts: aiShipType) väljs efter vad
 *   nationen redan har.
 */
import { MIN_IC_FOR_WINGS, aiWingType } from "./airai.js";
import { MIN_IC_FOR_SHIPS, aiShipType } from "./navalai.js";
import { shipyard } from "./naval.js";
import { MAX_QUEUE, buildBlocker, economyOf, itemCost, queueBrigade, queueProduction } from "./production.js";
import { rearmamentDivisions, rearmamentWings } from "./rearmament.js";
import type { GameState, NationTag, ProductionItem, UnitTypeId } from "./state.js";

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
/** Fiendens andel pansar (hårda divisioner) som får AI:n att bygga pansarvärn. */
export const ANTI_TANK_ABOVE = 0.1;
/** Under så här stor andel av arméns mål, med fienden i hemlandet, bygger AI:n milis. */
const EMERGENCY_SHARE = 0.6;
/** Högst en flygflottilj per så här många IC (Tyskland 1940: ungefär 60). */
const IC_PER_WING = 3;
/** Samma krigsmål för armén som förut (production.ts). */
const ARMS_RACE = 1.2;
const WAR_ARMY_PER_IC = 0.9;
const MIN_WAR_ARMY = 12;
const MILITIA_IC = 20;
/** Pansar och motoriserat byggs av nationer med minst så här mycket IC (även utan sådana förband). */
const ARMOR_MIN_IC = 40;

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

/** Fyller AI-nationens kö. `available` är den IC som blir över för produktionen i dag. */
export function planAIProduction(state: GameState, tag: NationTag, available: number) {
  if (available <= 0) return;
  const econ = economyOf(state, tag);
  delete econ.aiEmergency;
  const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
  const war = enemies.size > 0;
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
  const landTarget = Math.max(war ? Math.min(warCap, theirs * ARMS_RACE + 2) : 0, rearm ?? 0);
  const wingTarget = war ? Math.max(1, Math.floor(ic / IC_PER_WING)) : rearmWings ?? 0;

  let own = divisions + landQueued;
  const emergency = homeland && own < landTarget * EMERGENCY_SHARE && theirs > divisions;
  if (emergency) econ.aiEmergency = true;
  // Nödläge (fienden i hemlandet, armén långt under målet): allt till armén utom halva flyget;
  // ej påbörjade fartyg och brigader stryks så att kön får plats med nya divisioner.
  if (emergency) {
    shares.land += shares.navy + shares.air / 2;
    shares.air /= 2;
    shares.navy = 0;
    for (const q of [...econ.queue]) {
      if (q.progress > 0 || !(q.attachTo || state.shipTypes?.[q.type])) continue;
      econ.queue.splice(econ.queue.indexOf(q), 1);
      econ.manpower = (econ.manpower ?? 0) + itemCost(state, q, tag).manpower;
    }
  }
  const budget = { land: available * shares.land, air: available * shares.air, navy: available * shares.navy };
  const room = () => econ.queue.length < MAX_QUEUE - 2;

  // 1. Armén.
  const used = queued(state, tag);
  const reserve = (econ.manpowerGrowth ?? 0) * 30;
  const mix = landMix(state, tag, war, ic, enemyHard / Math.max(1, theirs), emergency);
  if (mix) {
    while (used.land < budget.land && own < landTarget && room()) {
      const type = mix.cycle[(econ.nextItem - 1) % mix.cycle.length]!;
      const brigade = type === "infantry" && mix.support && econ.nextItem % 3 === 0 ? mix.support : undefined;
      const c = itemCost(state, { type, brigade }, tag);
      if ((econ.manpower ?? 0) - c.manpower < reserve) break;
      if (queueProduction(state, tag, type, 1, brigade) !== null) break;
      used.land += c.cost / c.days;
      own++;
    }
    // 2. Brigader till divisioner utan brigad, i krig. (I fred får bara nya divisioner brigad:
    //    Röda armén 1941 hade divisionerna men inte artilleriet till dem.)
    if (war && !emergency) {
      const support = mix.support ?? "artillery";
      const eligible = Object.values(state.units).filter((u) => u.owner === tag && !u.lentFrom && state.unitTypes[u.type]?.brigades?.includes(support));
      let have = eligible.filter((u) => u.brigade).length + econ.queue.filter((q) => q.attachTo).length;
      const want = Math.floor(eligible.length * BRIGADE_SHARE);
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

  // 3. Flyg.
  let ownWings = wings + airQueued;
  while (budget.air > 0 && used.air < budget.air && ownWings < wingTarget && room()) {
    const type = aiWingType(state, tag);
    if (!type || queueProduction(state, tag, type, 1) !== null) break;
    const c = itemCost(state, { type }, tag);
    used.air += c.cost / c.days;
    ownWings++;
  }
  // Flyg som inte kan byggas (målet nått, ingen bas) går till flottan i krig.
  if (war && shares.navy > 0 && used.air < budget.air) budget.navy += budget.air - used.air;

  // 4. Flottan.
  while (budget.navy > 0 && used.navy < budget.navy && room()) {
    const type = aiShipType(state, tag, war);
    if (!type || queueProduction(state, tag, type, 1) !== null) break;
    const c = itemCost(state, { type }, tag);
    used.navy += c.cost / c.days;
  }
}

/** Arméns byggcykel och understödsbrigad. */
function landMix(state: GameState, tag: NationTag, war: boolean, ic: number, enemyHardShare: number, emergency = false) {
  const can = (t: UnitTypeId) => !!state.unitTypes[t] && buildBlocker(state, tag, t) === null;
  if (!can("infantry")) return null;
  const owned = new Set(Object.values(state.units).filter((u) => u.owner === tag).map((u) => u.type));
  const has = (...types: UnitTypeId[]) => types.some((t) => owned.has(t));
  // Bästa byggbara typ i en familj (t.ex. tungt pansar före pansar före lätt pansar).
  const best = (...types: UnitTypeId[]) => types.find(can);
  // Milis: för små nationer i krig (billigt, snabbt, mest arbetskraft). I nödläget (fienden i
  // hemlandet, armén långt under målet) var fjärde division milis, som folkvärnet framför Moskva
  // 1941 – inte hela produktionen.
  const smallAtWar = war && ic < MILITIA_IC && can("militia");
  const cycle: UnitTypeId[] = smallAtWar ? ["militia", "militia", "infantry"] : emergency && can("militia") ? ["infantry", "infantry", "militia"] : ["infantry", "infantry", "infantry"];
  // Pansar och motoriserat för den som kan bygga det och har industri till det (inte bara den som
  // råkar ha kvar sådana divisioner: förr byggde Tyskland och Sovjet aldrig nya när de första gått
  // förlorade). Doktrinen styr hur mycket: Mobile Warfare dubbelt, Mass Assault mest infanteri.
  const armor = best("heavy_armor", "armor", "light_armor");
  const mobile = best("mechanized", "motorized");
  const done = new Set(state.research?.[tag]?.done ?? []);
  const mechanised = ic >= ARMOR_MIN_IC || has("armor", "light_armor", "heavy_armor");
  if (armor && mechanised && !smallAtWar) {
    cycle.push(armor);
    if (done.has("ldoc_mob_1936") && !emergency) cycle.push(armor);
  }
  if (!emergency && mobile && (mechanised || has("motorized", "mechanized")) && !smallAtWar) cycle.push(mobile);
  if (!emergency && has("mountain") && can("mountain")) cycle.push("mountain");
  const support = [enemyHardShare >= ANTI_TANK_ABOVE ? "anti_tank" : "artillery", "artillery"].find((b) => buildBlocker(state, tag, "infantry", b) === null);
  return { cycle, support };
}
