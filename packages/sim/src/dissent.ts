/**
 * Konsumtionsvaror, missnöje, oroligheter och partisaner (plan/design-inrikes.md § 2–3).
 *
 * - Konsumtionsvaror: en andel av IC (0–50 %) som spelaren väljer och som går före förnödenheterna.
 *   Befolkningen kräver en andel som beror på statsskick och krig: demokratier 15 % i fred och 10 % i
 *   krig, auktoritära 8 % och 5 %.
 * - Missnöje 0–100 per nation (nationell moral). Ändras varje dag av konsumtionsvarorna, maten,
 *   bombningen (upp till en gräns), förlorade divisioner och förlorat land (hemlandet mest), segrar
 *   och en långsam återgång, snabbare i fred än i krig.
 * - Verkan: stridskraft och organisationens återhämtning × (1 − m/250), IC × (1 − m/400),
 *   rekrytering × (1 − m/200), kapitulationsgränsen + m/400 och oroligheter från 50.
 * - Oroligheter i egna provinser (`unrest`) sänker IC, råvaror och försörjning tills en division
 *   står där en vecka. Partisaner (`resistance` 0–100) växer i ockuperat land och sänker
 *   ockupantens utbyte; garnisoner håller dem nere.
 */
import { isAnnexed, occupationInfo } from "./occupation.js";
import { modifierSum } from "./modifiers.js";
import { isDemocracy, policyConsumerDemand, policyLossFactor, policyResistance } from "./policy.js";
import { provinceValue } from "./peace.js";
import type { GameState, NationEconomy, NationTag, Province } from "./state.js";
import type { SimEvent } from "./tick.js";

export const MAX_CONSUMER_SHARE = 0.95;
/**
 * Konsumtionskrav (andel av IC) per statsskick: civil ekonomi (krigsekonomi 0) och fullt
 * omställd (krigsekonomi 1). Kravet däremellan följer krigsekonomin (plan/design-krigsekonomi.md):
 * historiskt gick 1–2 % av USA:s nationalinkomst till försvaret 1939 och 42 % 1943, Tysklands
 * 23 % och 70 %.
 */
export const CONSUMER_DEMAND = {
  democracy: { peace: 0.9, war: 0.12 },
  authoritarian: { peace: 0.75, war: 0.06 },
} as const;
/**
 * Omställningen per dag: krigsekonomin närmar sig målet med denna andel av avståndet (i krig
 * ungefär två tredjedelar på två och ett halvt år, så att produktionen växer till 1943–44; i fred
 * långsammare nedåt). Målet i krig beror på hur stort kriget är: fiendernas IC mot den egna gånger
 * WAR_SCALE, högst 1. Japan ställer inte om helt för Kina, och Sovjet inte för Finland. Står
 * fienden på eget kärnland går det HOMELAND_RATE gånger så fort (Sovjet 1941).
 */
export const WAR_ECONOMY_RATE = 1 / 900;
export const WAR_SCALE = 1.2;
export const HOMELAND_RATE = 2;
export const PEACE_ECONOMY_RATE = 1 / 1080;
/** Krigsekonomi för en nation som scenariot inte anger: i krig och i fred. */
export const DEFAULT_WAR_ECONOMY = { war: 0.5, peace: 0.15 };
/** Missnöje per dag när konsumtionsvarorna saknas helt, och när maten saknas helt. */
export const CONSUMER_DISSENT = 0.5;
export const FOOD_DISSENT = 0.5;
/** Överskott av konsumtionsvaror sänker missnöjet: högst så här mycket per dag (vid dubbla kravet). */
export const CONSUMER_RELIEF = 0.25;
/**
 * Missnöje per dag när all industri är utslagen av bomber, och nivån där bombningen slutar bita.
 * Bombkriget sänkte stämningen i England och Tyskland men bröt den aldrig: de amerikanska
 * efterkrigsundersökningarna fann trötthet och apati, inte uppror. Bomber ensamma leder därför
 * aldrig till oroligheter.
 */
export const BOMBING_DISSENT = 0.15;
export const BOMBING_DISSENT_MAX = 20;
/** Missnöje när en förlorad division är 1/20 av armén (mindre andel ger mindre). */
export const DIVISION_LOSS_DISSENT = 0.6;
/**
 * I en demokrati väger divisioner som går under i en misslyckad landstigning så här mycket till:
 * Gallipoli och Dieppe blev politiska kriser. Därför väntade de allierade tills de var säkra 1944.
 */
export const FAILED_LANDING_FACTOR = 2;
/**
 * Missnöje när hela landet förloras (andel av landets värde); regeringen flyttar utan kostnad (events.ts).
 * Förlorade erövringar känns bara lite hemma: det är hemlandet som räknas.
 */
export const TERRITORY_LOSS_DISSENT = 20;
export const CONQUEST_LOSS_DISSENT = 6;
/** Erövringar sänker missnöjet (per andel av det egna landets värde). */
export const CONQUEST_RELIEF = 10;
/** En utplånad fiende sänker missnöjet. */
export const VICTORY_RELIEF = 5;
/** Långsam återgång per dag i fred; i krig tar krigströttheten ut det mesta av den. */
export const DISSENT_DECAY = 0.03;
export const DISSENT_DECAY_WAR = 0.01;

/** Oroligheter börjar vid detta missnöje. */
export const UNREST_FROM = 50;
/** Dagar en division måste stå i en orolig provins för att lugna den. */
export const UNREST_GARRISON_DAYS = 7;
/** Orolig provins: IC och råvaror × detta, försörjning × UNREST_SUPPLY. */
export const UNREST_OUTPUT = 0.5;
export const UNREST_SUPPLY = 0.7;

/** Partisaner: tillväxt per dag i ockuperat land, mer om det gamla landet finns kvar. */
export const RESISTANCE_GROWTH = 0.08;
export const RESISTANCE_NATION_ALIVE = 0.08;
/** En demokratisk ockupant väcker mindre motstånd. */
export const RESISTANCE_DEMOCRACY = -0.05;
/** Garnison (en division av ockupanten) sänker motståndet per dag. */
export const RESISTANCE_GARRISON = 1;

export function governmentOf(state: GameState, tag: NationTag): "democracy" | "authoritarian" {
  return isDemocracy(state, tag) ? "democracy" : "authoritarian";
}

function inWar(state: GameState, tag: NationTag): boolean {
  return state.wars.some(([a, b]) => a === tag || b === tag);
}

/** Krigsekonomin 0–1 (se NationEconomy.warEconomy); saknas den räknas den som full i krig. */
export function warEconomyOf(state: GameState, tag: NationTag): number {
  return state.economy?.[tag]?.warEconomy ?? (inWar(state, tag) ? 1 : 0);
}
/**
 * IC-faktor ur outnyttjad kapacitet: arbetslösa och stilla fabriker sätts i arbete när
 * krigsbeställningarna kommer (USA 1940–44). 1 utan krigsekonomi eller kapacitet.
 */
export function idleCapacityFactor(state: GameState, tag: NationTag): number {
  const slack = state.nations[tag]?.idleCapacity ?? 0;
  const w = state.economy?.[tag]?.warEconomy;
  return slack > 0 && w !== undefined ? 1 + slack * w : 1;
}
/** Fasta krav utan krigsekonomi (ett läge utan scenariodata, t.ex. testerna): fred och krig. */
const FIXED_DEMAND = { democracy: { peace: 0.15, war: 0.1 }, authoritarian: { peace: 0.08, war: 0.05 } } as const;

/** Konsumtionskravet som andel av IC. */
export function consumerDemand(state: GameState, tag: NationTag): number {
  const gov = governmentOf(state, tag);
  const d = CONSUMER_DEMAND[gov];
  const base =
    state.economy?.[tag]?.warEconomy === undefined
      ? FIXED_DEMAND[gov][inWar(state, tag) ? "war" : "peace"]
      : d.peace - (d.peace - d.war) * warEconomyOf(state, tag);
  // Reglagen flyttar kravet (policy.ts), aldrig under 2 %.
  return Math.max(0.02, Math.min(MAX_CONSUMER_SHARE, Math.round((base + policyConsumerDemand(state, tag) + modifierSum(state, tag, "consumerDemand")) * 1000) / 1000));
}

/**
 * Omställningen för dagen: i krig mot 1, i fred mot fredsnivån (scenariot + modifieraren
 * warEconomy). Modifieraren warEconomyRate snabbar på (t.ex. totalt krig, Speer).
 */
export function runWarEconomy(state: GameState, tag: NationTag, econ: NationEconomy) {
  if (econ.warEconomy === undefined) return;
  const war = inWar(state, tag);
  const now = econ.warEconomy;
  const peace = Math.min(1, Math.max(0, (econ.warEconomyBase ?? DEFAULT_WAR_ECONOMY.peace) + modifierSum(state, tag, "warEconomy")));
  let target = peace, homeland = 1;
  if (war) {
    const enemies = new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])));
    let theirs = 0;
    for (const e of enemies) theirs += state.economy?.[e]?.ic ?? 0;
    target = Math.max(peace, Math.min(1, (WAR_SCALE * theirs) / Math.max(1, econ.ic ?? 1)));
    if (Object.values(state.provinces).some((p) => (p.core ?? p.owner) === tag && !p.colonial && enemies.has(p.controller))) {
      target = 1;
      homeland = HOMELAND_RATE;
    }
  }
  const rate = homeland * (target > now ? WAR_ECONOMY_RATE : PEACE_ECONOMY_RATE) * Math.max(0.1, 1 + modifierSum(state, tag, "warEconomyRate"));
  econ.warEconomy = Math.round((now + (target - now) * rate) * 10000) / 10000;
}

/**
 * Andel av IC som går till konsumtionsvaror. AI:n följer kravet och köper ned missnöjet med lite mer:
 * några procent av industrin tar bort det på ett halvår (förr först över 30, och där låg Sovjet
 * och USA kvar i flera år).
 */
export function consumerShare(state: GameState, tag: NationTag, econ: NationEconomy): number {
  if (!state.humanNations.includes(tag)) return consumerDemand(state, tag) + ((econ.dissent ?? 0) > 5 ? 0.03 : 0);
  return econ.consumerShare ?? consumerDemand(state, tag);
}

export function consumerBlocker(share: number): string | null {
  if (!(share >= 0 && share <= MAX_CONSUMER_SHARE)) return "Consumer goods must be between 0 and 95 % of IC";
  return null;
}

export function setConsumerShare(econ: NationEconomy, share: number) {
  econ.consumerShare = Math.round(share * 100) / 100;
}

// --- Verkan -----------------------------------------------------------------

export function dissentOf(state: GameState, tag: NationTag): number {
  return state.economy?.[tag]?.dissent ?? 0;
}
/** Stridskraft och organisationens återhämtning. */
export function dissentCombatFactor(state: GameState, tag: NationTag): number {
  return 1 - dissentOf(state, tag) / 250;
}
export function dissentIcFactor(state: GameState, tag: NationTag): number {
  return 1 - dissentOf(state, tag) / 400;
}
export function dissentRecruitFactor(state: GameState, tag: NationTag): number {
  return 1 - dissentOf(state, tag) / 200;
}
/** Tillägg på kapitulationsgränsen (andel). */
export function dissentCapitulation(state: GameState, tag: NationTag): number {
  return dissentOf(state, tag) / 400;
}

/** IC och råvaror i provinsen: oroligheter hos ägaren och partisaner mot en ockupant. */
export function provinceOutputFactor(p: Province): number {
  let f = 1;
  if (p.unrest) f *= UNREST_OUTPUT;
  if (p.resistance) f *= 1 - p.resistance / 200;
  return f;
}
/** Försörjning i provinsen för kontrollanten. */
export function provinceSupplyFactor(p: Province): number {
  let f = 1;
  if (p.unrest) f *= UNREST_SUPPLY;
  if (p.resistance) f *= 1 - p.resistance / 300;
  return f;
}

// --- Daglig uppdatering -----------------------------------------------------

/**
 * Konsumtionsvarorna för dagen: tar sin andel av IC och returnerar det som blir kvar.
 * Anropas från produktionen efter råvarorna.
 */
export function runConsumerGoods(state: GameState, tag: NationTag, econ: NationEconomy, ic: number): number {
  runWarEconomy(state, tag, econ);
  const share = Math.min(MAX_CONSUMER_SHARE, consumerShare(state, tag, econ));
  const goods = ic * share;
  econ.consumerGoods = Math.round(goods * 10) / 10;
  econ.consumerNeed = Math.round(ic * consumerDemand(state, tag) * 10) / 10;
  return ic - goods;
}

/** Händelser under timmen som påverkar missnöjet (förlorade divisioner). Segrar räknas i capitulation.ts. */
export function noteDissentEvents(state: GameState, events: SimEvent[]) {
  for (const e of events) {
    if (e.type === "unitDestroyed") {
      const econ = state.economy?.[e.owner];
      if (econ) econ.divisionsLost = (econ.divisionsLost ?? 0) + 1;
      if (econ && e.landing && isDemocracy(state, e.owner)) econ.landingsLost = (econ.landingsLost ?? 0) + 1;
    }
  }
}

/** Dagligt missnöje, oroligheter och partisaner för alla nationer. */
export function dailyDissent(state: GameState, events: SimEvent[]) {
  const garrison = new Map<string, Set<NationTag>>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    let s = garrison.get(u.location);
    if (!s) garrison.set(u.location, (s = new Set()));
    s.add(u.owner);
  }
  const divisions = new Map<NationTag, number>();
  for (const u of Object.values(state.units)) divisions.set(u.owner, (divisions.get(u.owner) ?? 0) + 1);

  // Landets värde: eget land som hålls, och fientligt land som hålls (hälften).
  const owned = new Map<NationTag, number>();
  const home = new Map<NationTag, number>();
  const conquests = new Map<NationTag, number>();
  const bombed = new Map<NationTag, [number, number]>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    const v = provinceValue(state, p);
    owned.set(p.owner, (owned.get(p.owner) ?? 0) + v);
    const held = p.controller === p.owner ? home : conquests;
    held.set(p.controller, (held.get(p.controller) ?? 0) + (held === home ? v : v / 2));
    if (p.controller === p.owner && p.industry) {
      const b = bombed.get(p.owner) ?? [0, 0];
      b[0] += p.industry * (p.bombed ?? 0);
      b[1] += p.industry;
      bombed.set(p.owner, b);
    }
  }

  for (const tag of Object.keys(state.economy ?? {}).sort()) {
    const econ = state.economy![tag]!;
    const n = state.nations[tag];
    if (!n || state.capitulated.includes(tag)) continue;
    const drivers: Record<string, number> = {};
    const add = (k: string, v: number) => {
      if (Math.abs(v) < 1e-6) return;
      drivers[k] = (drivers[k] ?? 0) + v;
    };
    // Konsumtionsvaror mot kravet.
    const need = econ.consumerNeed ?? 0;
    if (need > 0) {
      const ratio = (econ.consumerGoods ?? 0) / need;
      if (ratio < 1) add("consumer", CONSUMER_DISSENT * (1 - ratio));
      else add("consumer", -CONSUMER_RELIEF * Math.min(1, ratio - 1));
    }
    // Maten.
    const fed = econ.foodFactor ?? 1;
    if (fed < 1) add("food", FOOD_DISSENT * (1 - fed));
    // Bombningen.
    const b = bombed.get(tag);
    if (b && b[1] > 0 && (econ.dissent ?? 0) < BOMBING_DISSENT_MAX) add("bombing", BOMBING_DISSENT * (b[0] / b[1]));
    // Förlorade divisioner (efter arméns storlek).
    if (econ.divisionsLost) {
      const each = (policyLossFactor(state, tag) * DIVISION_LOSS_DISSENT * 20) / Math.max(20, (divisions.get(tag) ?? 0) + econ.divisionsLost);
      add("losses", each * econ.divisionsLost);
      if (econ.landingsLost) add("landings", each * econ.landingsLost * FAILED_LANDING_FACTOR);
      delete econ.landingsLost;
      econ.divisionsLost = 0;
    }
    // Förlorat och erövrat land sedan i går.
    const base = Math.max(1, owned.get(tag) ?? 0);
    const now = home.get(tag) ?? 0, abroad = conquests.get(tag) ?? 0;
    if (econ.landScore !== undefined && econ.conquestScore !== undefined) {
      const d = now - econ.landScore, c = abroad - econ.conquestScore;
      if (d < 0) add("territory", (TERRITORY_LOSS_DISSENT * -d) / base);
      else if (d > 0) add("conquest", (-CONQUEST_RELIEF * d) / base);
      if (c < 0) add("territory", (CONQUEST_LOSS_DISSENT * -c) / base);
      else if (c > 0) add("conquest", (-CONQUEST_RELIEF * c) / base);
    }
    econ.landScore = Math.round(now * 1000) / 1000;
    econ.conquestScore = Math.round(abroad * 1000) / 1000;
    if (econ.victories) {
      add("conquest", -VICTORY_RELIEF * econ.victories);
      econ.victories = 0;
    }
    if ((econ.dissent ?? 0) > 0) add("decay", -(inWar(state, tag) ? DISSENT_DECAY_WAR : DISSENT_DECAY));

    const before = econ.dissent ?? 0;
    const delta = Object.values(drivers).reduce((s, v) => s + v, 0);
    econ.dissent = Math.round(Math.min(100, Math.max(0, before + delta)) * 100) / 100;
    for (const k of Object.keys(drivers)) drivers[k] = Math.round(drivers[k]! * 100) / 100;
    econ.dissentDrivers = drivers;
    if (before < UNREST_FROM && econ.dissent >= UNREST_FROM) events.push({ type: "dissentHigh", nation: tag });
  }

  // Oroligheter och partisaner.
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.controller === p.owner) {
      // Annekterat land gör motstånd bara när det sugs ut, och lugnar sig annars.
      if (p.resistance || isAnnexed(p)) {
        let g = isAnnexed(p) ? occupationInfo(state, p.owner).annexedResistance || -0.1 : -100;
        if (garrison.get(id)?.has(p.owner)) g -= RESISTANCE_GARRISON;
        const r = Math.min(100, Math.max(0, (p.resistance ?? 0) + g));
        if (r > 0) p.resistance = Math.round(r * 100) / 100;
        else delete p.resistance;
      }
      const d = dissentOf(state, p.owner);
      const guarded = garrison.get(id)?.has(p.owner) ?? false;
      if (p.unrest) {
        // En division på plats lugnar provinsen efter en vecka; lågt missnöje lugnar den till slut ändå.
        p.unrestGarrison = guarded ? (p.unrestGarrison ?? 0) + 1 : 0;
        if (p.unrestGarrison >= UNREST_GARRISON_DAYS || (d < UNREST_FROM - 20 && hash(state.tick, id) < 0.05)) {
          delete p.unrest;
          delete p.unrestGarrison;
        }
      } else if (d > UNREST_FROM && !guarded && !p.colonial && (p.population ?? 0) > 0) {
        if (hash(state.tick, id) < (d - UNREST_FROM) / 5000) {
          p.unrest = true;
          p.unrestGarrison = 0;
          events.push({ type: "unrest", nation: p.owner, province: id });
        }
      }
    } else {
      if (p.unrest) {
        delete p.unrest;
        delete p.unrestGarrison;
      }
      // Ockuperat land: bara mot en fiende (allierade befriare väcker inget motstånd).
      if (!state.wars.some(([a, b]) => (a === p.owner && b === p.controller) || (b === p.owner && a === p.controller)) && !state.capitulated.includes(p.owner)) {
        if (p.resistance) delete p.resistance;
        continue;
      }
      const core = p.core ?? p.owner;
      let g = RESISTANCE_GROWTH;
      if (state.nations[core] && !state.capitulated.includes(core)) g += RESISTANCE_NATION_ALIVE;
      if (governmentOf(state, p.controller) === "democracy") g += RESISTANCE_DEMOCRACY;
      g += policyResistance(state, p.controller);
      g *= occupationInfo(state, p.controller).resistance;
      if (p.colonial || !(p.population ?? 0)) g /= 3;
      if (garrison.get(id)?.has(p.controller)) g -= RESISTANCE_GARRISON;
      const r = Math.min(100, Math.max(0, (p.resistance ?? 0) + g));
      if (r > 0) p.resistance = Math.round(r * 100) / 100;
      else delete p.resistance;
    }
  }
}

/** Deterministisk pseudoslump 0–1 per tick och provins. */
function hash(tick: number, id: string): number {
  let h = 2166136261 ^ tick;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}
