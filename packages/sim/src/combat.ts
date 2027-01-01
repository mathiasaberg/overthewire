/**
 * Strid. Avgörs timvis per provins (se plan/design-enheter-strid.md).
 *
 * - Anfallare: enheter vars nästa steg är provinsen och som är i krig med någon som står där.
 * - Försvarare: enheter i provinsen som är i krig med någon av anfallarna.
 * - Eld: mjuk attack × motståndarnas mjukhet + hård attack × (1 − mjukhet), gånger styrka,
 *   organisation, försörjning, truppkvalitet och erfarenhet (anfall över stor flod × 0,6).
 *   Staplingsstraff över 8 divisioner per sida; +10 % för kombinerade vapen.
 * - Skada: varje enhet får sin andel (efter styrka) av motståndarnas eld, minskad av sitt försvar
 *   (försvarare, gånger nedgrävning) eller sin tålighet (anfallare): × 1 ÷ (1 + värde ÷ 6).
 *   Terrängen gör anfallarnas förluster större. Skadan tas mest på organisationen.
 * - Försvarare med slut på organisation retirerar till en egen grannprovins. Finns ingen
 *   sådan är de inringade och förintas. Anfallare med slut på organisation avbryter anfallet.
 */
import { nightAttackFactor } from "./daylight.js";
import { dissentCombatFactor } from "./dissent.js";
import { modifierFactor } from "./modifiers.js";
import { surpriseFactor } from "./intel.js";
import { weatherAttackFactor } from "./weather.js";
import { amphibiousFactor, shoreBombardment, landingLoss } from "./landing.js";
import { leaderFire, leaderProtection } from "./leaders.js";
import { atWar, hasAccess } from "./diplomacy.js";
import { allied } from "./factions.js";
import { nextRandom } from "./rng.js";
import { supplyAttackFactor, supplyCombatFactor } from "./supply.js";
import { coordinationBonus, loseOfficers, officerCoverage, trainingInfo } from "./officers.js";
import { statsOf, techMods } from "./research.js";
import { slider } from "./policy.js";
import type { Battle, GameState, NationTag, ProvinceId, Terrain, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Försvarsbonus i terrängen. */
export const TERRAIN_DEFENSE: Record<Terrain, number> = {
  plains: 1,
  forest: 1.25,
  hills: 1.3,
  marsh: 1.3,
  urban: 1.35,
  mountain: 1.6,
  desert: 1.0,
  jungle: 1.4,
};

// Kalibrerat så att 1 mot 1 tar ett par dygn och en kraftig övermakt vinner på ungefär ett halvt dygn.
/** Anfall över en stor flod: anfallskraften multipliceras med detta. */
export const RIVER_ATTACK_FACTOR = 0.6;

/** Skada per eldpoäng och timme, mot försvarare respektive anfallare (före försvar/tålighet). */
const DAMAGE_TO_DEFENDERS = 0.36;
const DAMAGE_TO_ATTACKERS = 0.325;
/** Försvar eller tålighet som halverar skadan. */
const MITIGATION_REF = 6;
const ORG_LOSS = 1.0; // organisationsförlust per skadepoäng
const STR_LOSS = 0.2; // styrkeförlust per skadepoäng
/** Divisioner per sida som räknas fullt; varje division därutöver räknas så här mycket. */
/**
 * Stapling (land, flyg, flotta): de första `limit` förbanden på en sida räknas fullt, varje
 * förband därutöver allt mindre (gånger `decay` för vart och ett). Ett stort antal i samma strid
 * ger alltså avtagande nytta: fronten är bara så bred, luftrummet så stort.
 */
export function stackWeight(k: number, limit: number, decay: number): number {
  return k < limit ? 1 : Math.pow(decay, k - limit + 1);
}
/** Snittvikten för n förband (stackWeight för 0 … n−1). */
export function stackFactor(n: number, limit: number, decay: number): number {
  if (n <= limit) return 1;
  const extra = (decay * (1 - Math.pow(decay, n - limit))) / (1 - decay);
  return (limit + extra) / n;
}
export const STACK_LIMIT = 8;
export const STACK_DECAY = 0.75;
/** Flyg: flottiljer per sida och mål (eller luftstrid) som räknas fullt, och avtagandet därutöver. */
export const AIR_STACK_LIMIT = 4;
export const AIR_STACK_DECAY = 0.7;
/** Flotta: fartyg per sida i ett sjöslag som skjuter fullt, och avtagandet därutöver. */
export const NAVAL_STACK_LIMIT = 20;
export const NAVAL_STACK_DECAY = 0.85;
/** Extra eld för en sida med både pansar och infanteri. */
export const COMBINED_ARMS_BONUS = 0.1;
const ARMOR_SOFTNESS = 0.5;
const INFANTRY_SOFTNESS = 0.8;
/** Nedgrävning: högsta försvarsbonus och dagar till full nedgrävning. */
export const ENTRENCH_MAX_BONUS = 0.3;
export const ENTRENCH_DAYS = 10;
/** Erfarenhet: eldbonus vid 100 och tillväxt per stridstimme. */
/** Erfarenhet 100 ger så här mycket mer eld (0,5 = +50 %); utbildningen ger förbanden en grund. */
export const EXPERIENCE_MAX_BONUS = 0.5;
/**
 * Utbildning (erfarenhet 0–100 som nya förband och påfyllning får): grund + doktrinforskningen
 * (stabsdoktrin och skolornas steg, effekten `training`) − ett per steg mot värnpliktsarmé
 * (reglaget yrkesarmé–värnplikt). Ersätter den fasta truppkvaliteten (plan/design-krigsekonomi.md):
 * en armé med lång tradition och genomarbetad doktrin utbildar bättre även i krig.
 */
export const TRAINING_BASE = 10;
export const TRAINING_PER_DRAFT_STEP = 1;
export const TRAINING_MAX = 60;

/** Utbildningsnivån för nya förband och påfyllning (0 i ett läge utan reglage och forskning). */
export function trainingOf(state: GameState, tag: NationTag): number {
  const research = !!state.research?.[tag]?.done.length;
  if (!research && !state.policies) return 0;
  const tech = research ? techMods(state, tag).training : 0;
  const draft = state.policies ? slider(state, tag, "standing_army") : 0;
  const base = Math.max(0, TRAINING_BASE + tech - TRAINING_PER_DRAFT_STEP * draft);
  // Utbildningstiden, och officerarna som ska hålla i den (officers.ts).
  return Math.min(TRAINING_MAX, base * trainingInfo(state, tag).quality * Math.min(1.1, officerCoverage(state, tag)));
}
const EXPERIENCE_PER_HOUR = 0.1;

function sortedIds(record: Record<string, unknown>) {
  return Object.keys(record).sort();
}

/** Stridsduglighet: styrka × organisation × försörjning × truppkvalitet × erfarenhet. */
export function condition(state: GameState, u: Unit): number {
  const t = statsOf(state, u);
  const quality = state.nations[u.owner]?.quality ?? 1;
  return (
    (u.strength / 100) *
    (0.4 + 0.6 * (u.org / t.maxOrg)) *
    supplyCombatFactor(state, u) *
    quality *
    modifierFactor(state, u.owner, "landCombat") *
    (1 + (EXPERIENCE_MAX_BONUS * (u.experience ?? 0)) / 100)
  );
}

/** Eld mot mål med en viss mjukhet (0–1). */
export function fireAt(state: GameState, u: Unit, softness: number): number {
  const t = statsOf(state, u);
  return (t.softAttack * softness + t.hardAttack * (1 - softness)) * condition(state, u);
}

export function entrenchFactor(u: Unit): number {
  return 1 + ENTRENCH_MAX_BONUS * (u.entrench ?? 0);
}

/** Andel kvar av skadan för ett försvar eller en tålighet. */
export function mitigation(value: number): number {
  return 1 / (1 + value / MITIGATION_REF);
}

/**
 * Ungefärlig kraft för AI:ns jämförelser: anfall = eld mot mjuka mål, försvar = försvar ×
 * nedgrävning × stridsduglighet.
 */
export function power(state: GameState, u: Unit, stat: "attack" | "defense") {
  if (stat === "attack") return fireAt(state, u, 1);
  return statsOf(state, u).defense * entrenchFactor(u) * fortFactor(state.provinces[u.location]?.fort) * condition(state, u);
}

/** Skydd per befästningsnivå för försvararna. */
export const FORT_DEFENSE = 0.12;
/** Anfallarnas förluster ökar så här mycket per befästningsnivå. */
export const FORT_ATTACKER_LOSS = 0.03;
/** Försvararnas skyddsmultiplikator vid en befästningsnivå. */
export function fortFactor(level: number | undefined): number {
  return 1 + FORT_DEFENSE * (level ?? 0);
}

/**
 * Under denna andel av max-organisation kan en enhet inte anfalla: anfallet avbryts och vägen
 * töms. Förr gällde exakt 0, och en enhet som avbrutit hann återfå en timmes organisation och gick
 * då in i striden igen med nästan ingen organisation, timme efter timme.
 */
export const BREAK_OFF_ORG = 0.1;
const canAttack = (state: GameState, u: Unit) => u.org >= BREAK_OFF_ORG * statsOf(state, u).maxOrg;

/** Hittar alla pågående strider utifrån enheternas lägen och vägar. */
export function findBattles(state: GameState): Record<ProvinceId, Battle> {
  const byLocation = new Map<ProvinceId, Unit[]>();
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const list = byLocation.get(u.location) ?? [];
    list.push(u);
    byLocation.set(u.location, list);
  }
  const battles: Record<ProvinceId, Battle> = {};
  for (const id of sortedIds(state.units)) {
    const a = state.units[id]!;
    const target = a.path[0];
    if (target === undefined || !canAttack(state, a)) continue;
    // Ordern har inte nått fram än (ledningstempot, eller samordnad ankomst).
    if (a.waitUntil !== undefined && state.tick < a.waitUntil) continue;
    const present = byLocation.get(target) ?? [];
    const enemies = present.filter((d) => atWar(state, a.owner, d.owner));
    if (enemies.length === 0) continue;
    const b = (battles[target] ??= {
      province: target,
      attackers: [],
      defenders: [],
      startedTick: state.battles[target]?.startedTick ?? state.tick,
    });
    b.attackers.push(a.id);
    for (const d of enemies) if (!b.defenders.includes(d.id)) b.defenders.push(d.id);
  }
  for (const b of Object.values(battles)) {
    b.attackers.sort();
    b.defenders.sort();
  }
  return battles;
}

/** Markstöd över provinsen för `tag`s sida (egna och allierade flottiljer). */
export function groundSupportFor(state: GameState, pid: ProvinceId, tag: NationTag): number {
  const m = state.airSupport?.[pid];
  if (!m) return 0;
  let sum = 0;
  for (const t in m) if (t === tag || allied(state, t, tag)) sum += m[t]!;
  return sum;
}

export function damageUnit(u: Unit, damage: number) {
  u.org = Math.max(0, u.org - damage * ORG_LOSS);
  u.strength = Math.max(0, u.strength - damage * STR_LOSS);
}

export interface UnitInBattle {
  id: UnitId;
  /** Enhetens eld efter flod (före stapling och kombinerade vapen). */
  fire: number;
  /** Försvar (försvarare, med nedgrävning) eller tålighet (anfallare). */
  protection: number;
  /** Förväntad skada per timme (organisation; styrkan tar en femtedel). */
  damage: number;
  crossesRiver: boolean;
}

export interface SideReport {
  units: UnitInBattle[];
  /** Mjukhet (snitt viktat efter styrka). */
  softness: number;
  /** Eld före stapling och kombinerade vapen. */
  rawFire: number;
  stacking: number;
  combinedArms: boolean;
  /** Eld efter alla modifierare. */
  fire: number;
  /** Kustbombardemang från egna fartyg (landstigning), ingår i fire. */
  bombard: number;
  /** Markstöd från egna och allierade flottiljer över provinsen, ingår i fire. */
  air: number;
  /** Väder och mark (bara anfallarna; 1 = ingen påverkan), ingår i fire. */
  weather: number;
  /** Överraskning av kryptoövertag (1 = ingen; intel.ts), ingår i fire. */
  surprise: number;
  /** Anfallarens försörjning (snitt av supplyAttackFactor); 1 för försvararen. */
  supply: number;
}

export interface BattleReport {
  province: ProvinceId;
  terrain: Terrain;
  terrainFactor: number;
  /** Befästningsnivå 0–10 och försvararnas skyddsmultiplikator av den. */
  fort: number;
  fortFactor: number;
  attackers: SideReport;
  defenders: SideReport;
}

function softnessOf(state: GameState, units: Unit[]): number {
  const total = units.reduce((s, u) => s + u.strength, 0);
  if (total <= 0) return 1;
  return units.reduce((s, u) => s + statsOf(state, u).softness * u.strength, 0) / total;
}

function sideModifiers(state: GameState, units: Unit[]): { stacking: number; combinedArms: boolean } {
  const n = units.length;
  const stacking = stackFactor(n, STACK_LIMIT, STACK_DECAY);
  const soft = units.map((u) => statsOf(state, u).softness);
  const combinedArms = soft.some((x) => x <= ARMOR_SOFTNESS) && soft.some((x) => x >= INFANTRY_SOFTNESS);
  return { stacking, combinedArms };
}

/**
 * Stridens siffror utan slump: eld, modifierare och förväntad skada per enhet och timme.
 * Används av resolveBattles och av stridsvyn i klienten.
 */
export function battleReport(state: GameState, b: Battle): BattleReport {
  const province = state.provinces[b.province]!;
  const attackers = b.attackers.map((id) => state.units[id]).filter((u): u is Unit => !!u);
  const defenders = b.defenders.map((id) => state.units[id]).filter((u): u is Unit => !!u);
  const terrainFactor = TERRAIN_DEFENSE[province.terrain];
  const softA = softnessOf(state, attackers);
  const softD = softnessOf(state, defenders);

  const side = (units: Unit[], targetSoftness: number, attacking: boolean) => {
    const list = units.map((u) => {
      const river = attacking && crossesRiver(state, u.location, b.province);
      const riverFactor = river ? 1 - (1 - RIVER_ATTACK_FACTOR) * (brigadeOf(state, u)?.riverFactor ?? 1) : u.landing && attacking ? amphibiousFactor(state, u) : 1;
      const t = statsOf(state, u);
      return {
        id: u.id,
        fire: fireAt(state, u, targetSoftness) * riverFactor * (attacking ? supplyAttackFactor(state, u) : 1) * leaderFire(state, u, attacking, province.terrain, province) * dissentCombatFactor(state, u.owner),
        protection: (attacking ? t.toughness : t.defense * entrenchFactor(u) * fortFactor(province.fort)) * leaderProtection(state, u, attacking, province),
        damage: 0,
        crossesRiver: river,
      };
    });
    const rawFire = list.reduce((s, x) => s + x.fire, 0);
    const mods = sideModifiers(state, units);
    // Kustbombardemang från egna fartyg stöder en landstigning.
    const bombard = attacking ? shoreBombardment(state, units) : 0;
    // Markstöd från flyget (satt av insatspassen, se airwar.ts).
    const air = units.length ? groundSupportFor(state, b.province, units[0]!.owner) : 0;
    // Väder och mark försvagar anfallet (weather.ts).
    // Mörker försvagar också anfallet (daylight.ts).
    const weather = attacking ? weatherAttackFactor(state, b.province) * nightAttackFactor(state, b.province) : 1;
    const foe = (attacking ? defenders : attackers)[0]?.owner;
    const surprise = surpriseFactor(state, units[0]?.owner, foe);
    const fire = (rawFire * mods.stacking * (mods.combinedArms ? 1 + coordinationBonus(state, units[0]?.owner, COMBINED_ARMS_BONUS) : 1) + bombard + air) * weather * surprise;
    const supply = attacking && units.length ? units.reduce((s, u) => s + supplyAttackFactor(state, u), 0) / units.length : 1;
    return { units: list, softness: attacking ? softA : softD, supply, rawFire, fire, bombard, air, weather, surprise, ...mods };
  };
  const A = side(attackers, softD, true);
  const D = side(defenders, softA, false);
  // Skada: varje enhet får sin andel (efter styrka) av motståndarnas eld.
  const share = (units: Unit[]) => {
    const total = units.reduce((s, u) => s + u.strength, 0);
    return (u: Unit) => (total > 0 ? u.strength / total : 0);
  };
  const shD = share(defenders);
  D.units.forEach((x, i) => (x.damage = A.fire * DAMAGE_TO_DEFENDERS * shD(defenders[i]!) * mitigation(x.protection)));
  const shA = share(attackers);
  const fort = province.fort ?? 0;
  const fortLoss = 1 + FORT_ATTACKER_LOSS * fort;
  A.units.forEach((x, i) => (x.damage = D.fire * DAMAGE_TO_ATTACKERS * terrainFactor * fortLoss * shA(attackers[i]!) * mitigation(x.protection)));
  return { province: b.province, terrain: province.terrain, terrainFactor, fort, fortFactor: fortFactor(fort), attackers: A, defenders: D };
}

export function brigadeOf(state: GameState, u: Unit) {
  return u.brigade ? state.brigadeTypes?.[u.brigade] : undefined;
}

/** Väljer reträttprovins: egen, utan fiender, helst utan pågående strid. */
function retreatTarget(state: GameState, unit: Unit, battles: Record<ProvinceId, Battle>): ProvinceId | null {
  const here = state.provinces[unit.location]!;
  const hostileAt = (pid: ProvinceId) =>
    Object.values(state.units).some((o) => o.location === pid && atWar(state, unit.owner, o.owner));
  const candidates = [...here.neighbors]
    .sort()
    .filter((pid) => {
      const p = state.provinces[pid];
      return p && (p.controller === unit.owner || hasAccess(state, unit.owner, p.controller)) && !hostileAt(pid);
    });
  if (candidates.length === 0) return null;
  const calm = candidates.filter((pid) => !battles[pid]);
  const pool = calm.length > 0 ? calm : candidates;
  return pool[Math.floor(nextRandom(state) * pool.length)]!;
}

/** Skada i strid, med officersförlusterna (officers.ts). */
function hit(state: GameState, u: Unit, damage: number) {
  const before = u.strength;
  damageUnit(u, damage);
  loseOfficers(state, u, before - u.strength);
}

/** Avgör en timme av alla strider. Muterar state och lägger till händelser. */
export function resolveBattles(state: GameState, events: SimEvent[]) {
  // Enheter på väg in i en fiendeprovins utan organisation nog att anfalla stannar.
  const occupied = new Map<ProvinceId, Set<NationTag>>();
  for (const u of Object.values(state.units)) (occupied.get(u.location) ?? occupied.set(u.location, new Set()).get(u.location)!).add(u.owner);
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const target = u.path[0];
    if (target === undefined || canAttack(state, u)) continue;
    if (![...(occupied.get(target) ?? [])].some((o) => atWar(state, u.owner, o))) continue;
    u.path = [];
    u.progress = 0;
    events.push({ type: "attackStalled", unitId: id, province: target });
  }
  const battles = findBattles(state);

  for (const pid of sortedIds(state.battles)) {
    if (!battles[pid]) {
      // Striden tog slut mellan förra timmen och nu (t.ex. alla anfallare avbröt).
      events.push({ type: "battleEnded", province: pid, winner: "defenders" });
    }
  }
  for (const pid of sortedIds(battles)) {
    if (!state.battles[pid]) events.push({ type: "battleStarted", province: pid });
  }

  for (const pid of sortedIds(battles)) {
    const b = battles[pid]!;
    const province = state.provinces[pid]!;
    // En enhet kan vara med i två strider (försvarar sin provins och anfaller en annan);
    // har den förintats tidigare samma timme ska den inte räknas här.
    b.attackers = b.attackers.filter((id) => state.units[id]);
    b.defenders = b.defenders.filter((id) => state.units[id]);
    if (b.attackers.length === 0 || b.defenders.length === 0) {
      events.push({ type: "battleEnded", province: pid, winner: b.defenders.length ? "defenders" : "attackers" });
      delete battles[pid];
      continue;
    }
    const report = battleReport(state, b);
    const r1 = 0.8 + 0.4 * nextRandom(state);
    const r2 = 0.8 + 0.4 * nextRandom(state);
    for (const x of report.defenders.units) hit(state, state.units[x.id]!, x.damage * r1);
    for (const x of report.attackers.units) hit(state, state.units[x.id]!, x.damage * r2);
    for (const id of [...b.attackers, ...b.defenders]) {
      const u = state.units[id]!;
      u.experience = Math.min(100, (u.experience ?? 0) + EXPERIENCE_PER_HOUR);
    }

    // Förintade enheter.
    for (const id of [...b.attackers, ...b.defenders]) {
      const u = state.units[id];
      if (u && u.strength <= 0.5) {
        events.push({ type: "unitDestroyed", unitId: id, owner: u.owner, name: u.name, province: u.location, ...landingLoss(state, u) });
        delete state.units[id];
      }
    }
    // Försvarare utan organisation retirerar (eller förintas om de är inringade).
    for (const id of b.defenders) {
      const u = state.units[id];
      if (!u || u.org > 0) continue;
      const to = retreatTarget(state, u, battles);
      if (to) {
        events.push({ type: "unitRetreated", unitId: id, from: u.location, to });
        u.location = to;
        u.path = [];
        u.progress = 0;
        u.retreatedAt = state.tick;
      } else {
        events.push({ type: "unitDestroyed", unitId: id, owner: u.owner, name: u.name, province: u.location, encircled: true, ...landingLoss(state, u) });
        loseOfficers(state, u, u.strength, true);
        delete state.units[id];
      }
    }
    // Anfallare utan organisation nog avbryter anfallet.
    for (const id of b.attackers) {
      const u = state.units[id];
      if (!u || canAttack(state, u)) continue;
      u.path = [];
      u.progress = 0;
      events.push({ type: "attackStalled", unitId: id, province: pid });
    }

    const defendersLeft = b.defenders.some((id) => state.units[id]?.location === pid);
    const attackersLeft = b.attackers.some((id) => state.units[id]?.path[0] === pid);
    if (!defendersLeft || !attackersLeft) {
      events.push({ type: "battleEnded", province: pid, winner: defendersLeft ? "defenders" : "attackers" });
      delete battles[pid];
    }
  }

  state.battles = battles;
}

/** Går gränsen mellan två grannprovinser över en stor flod? */
export function crossesRiver(state: GameState, from: ProvinceId, to: ProvinceId): boolean {
  return state.provinces[from]?.rivers?.includes(to) ?? false;
}

/** Är enheten inblandad i någon strid just nu? */
export function inBattle(state: GameState, id: UnitId): boolean {
  for (const b of Object.values(state.battles)) {
    if (b.attackers.includes(id) || b.defenders.includes(id)) return true;
  }
  return false;
}
