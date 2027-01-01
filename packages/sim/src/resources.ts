/**
 * Råvaror: kol (energi), malm (metall), olja och strategiska material.
 *
 * - Provinser med råvarukällor producerar varje dag till kontrollantens lager, om provinsen
 *   har försörjningsförbindelse med hemlandet (över land, eller över havet för kustområden).
 *   Ägaren får allt, en ockupant hälften.
 * - Industrin förbrukar per IC och dag kol 1, malm 0,5 och strategiska material 0,1. Räcker
 *   lagret inte sjunker den användbara IC:n efter den råvara som är knappast (lägst 25 %).
 * - Olja förbrukas av motoriserade förband och pansar, dubbelt när de rör sig eller strider.
 *   Utan olja blir de långsammare och svagare.
 * - Civil olja: ekonomin använder olja per IC (econ.civilOil, störst i USA). Ransoneringen i
 *   krigsekonomin sparar upp till CIVIL_OIL_RATIONING. Förbanden får sitt först; fattas civil olja
 *   går industrin ned till CIVIL_OIL_FLOOR.
 * - Livsmedel (1 = mat för en miljon människor ett dygn) produceras i jordbruksprovinser och äts av
 *   befolkningen i nationens egna provinser. Brist sänker rekryteringen (och ger missnöje).
 * - Nationer med syntetbränsleverk omvandlar överskottskol till olja (3 kol → 1 olja) när
 *   oljelagret är lågt.
 */
import { provinceOutputFactor } from "./dissent.js";
import { statsOf } from "./research.js";
import type { GameState, NationEconomy, NationTag, Resource, Unit } from "./state.js";

export const RESOURCES: Resource[] = ["coal", "ore", "oil", "rare", "food"];
export const RESOURCE_NAMES: Record<Resource, string> = {
  coal: "Coal",
  ore: "Iron ore",
  oil: "Oil",
  rare: "Strategic materials",
  food: "Food",
};
/** Tom tabell med alla råvaror. */
export function noResources(): Record<Resource, number> {
  return { coal: 0, ore: 0, oil: 0, rare: 0, food: 0 };
}
/** Industrins förbrukning per IC och dag. */
export const INDUSTRY_USE: Record<"coal" | "ore" | "rare", number> = { coal: 1, ore: 0.5, rare: 0.1 };
/** Livsmedel startar med så här många dagars förbrukning i lager. */
export const FOOD_START_DAYS = 120;
/** Livsmedelsbehov per tusen invånare och dag (provinsbefolkningen anges i tusental). */
export const FOOD_PER_THOUSAND = 1e-3;
/** Andel av en ockuperad provins råvaror som ockupanten får. */
export const OCCUPIED_RESOURCE_SHARE = 0.5;
/** Användbar andel av IC när en råvara är helt slut (lägsta värdet av INDUSTRY_FLOORS). */
export const INDUSTRY_FLOOR = 0.25;
/**
 * Användbar andel av IC per råvara när den är helt slut. Strategiska material går delvis att
 * ersätta (snålare legeringar, återvinning, ersatz), så brist på dem slår hårdare mot kvaliteten
 * än mot mängden: industrin går då på 60 %, inte 25 %.
 */
export const INDUSTRY_FLOORS: Record<"coal" | "ore" | "rare", number> = { coal: 0.25, ore: 0.25, rare: 0.6 };
/**
 * Lagret rymmer högst så här många dagars förbrukning (överskottet går förlorat), men minst
 * 60 dagars egen produktion så att exportörer har något att sälja.
 */
export const STOCK_CAP_DAYS = 730;
/** Kol per enhet syntetiska strategiska material (Buna-gummi och andra ersättningsmaterial). */
export const SYNTH_COAL_PER_RARE = 5;
/** Syntetiska material tillverkas när lagret räcker kortare än så här många dagar. */
const SYNTH_RARE_TARGET_DAYS = 90;
/** Kol per enhet syntetisk olja. */
export const SYNTH_COAL_PER_OIL = 3;
/** Oljedepåerna rymmer minst så här mycket per IC. */
export const OIL_CAP_PER_IC = 25;
/** Syntetbränsle tillverkas när oljelagret räcker kortare än så här många dagar. */
const SYNTH_OIL_TARGET_DAYS = 90;
/** ...och bara av kol utöver så här många dagars förbrukning. */
const SYNTH_COAL_RESERVE_DAYS = 30;

/** Andel av den civila oljan som ransoneringen sparar i en fullt omställd krigsekonomi. */
export const CIVIL_OIL_RATIONING = 0.6;
/** Industrins andel när den civila oljan är slut. */
export const CIVIL_OIL_FLOOR = 0.85;
/** Civilt oljebehov per dag. */
export function civilOilNeed(econ: NationEconomy, ic: number): number {
  return ic * (econ.civilOil ?? 0) * (1 - CIVIL_OIL_RATIONING * (econ.warEconomy ?? 0));
}

/** Råvaruproduktion per dag för alla nationer (efter förbindelse och ockupation). */
export function resourceProductionAll(state: GameState): Map<NationTag, Record<Resource, number>> {
  const out = new Map<NationTag, Record<Resource, number>>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (!p.resources) continue;
    const c = p.controller;
    if ((state.supply?.[c]?.[id] ?? 0) <= 0) continue; // ingen förbindelse med hemlandet
    const share = (p.owner === c ? 1 : OCCUPIED_RESOURCE_SHARE) * provinceOutputFactor(p);
    let r = out.get(c);
    if (!r) out.set(c, (r = noResources()));
    for (const res of RESOURCES) r[res] += (p.resources[res] ?? 0) * share;
  }
  return out;
}

/** Oljeförbrukning per dag för en enhet (0 för enheter som inte använder olja). */
export function oilUseOf(state: GameState, unit: Unit, level: number, busy: boolean): number {
  const use = state.unitTypes[unit.type] ? (statsOf(state, unit).oilUse ?? 0) : 0;
  return use * (unit.strength / 100) * level * (busy ? 2 : 1);
}

/** Faktor på försörjning och fart för en enhet av oljebristen (1 om typen inte använder olja). */
export function oilEffect(state: GameState, unit: Unit, floor: number): number {
  if (!state.unitTypes[unit.type]?.oilUse) return 1;
  const f = state.economy?.[unit.owner]?.oilFactor ?? 1;
  return f >= 1 ? 1 : floor + (1 - floor) * f;
}

/**
 * Dagens råvaror för en nation: produktion in i lagret, syntetbränsle, industrins och
 * förbandens förbrukning. Returnerar den användbara IC:n.
 */
export function runResources(
  state: GameState,
  econ: NationEconomy,
  ic: number,
  produced: Record<Resource, number> | undefined,
  forceOil: number,
  /** Råvaruförbrukning per IC jämfört med grundvärdet (tekniker). */
  useFactor = 1,
  /** Livsmedelsbehov (befolkningen i egna provinser, miljoner). */
  foodNeed = 0,
): number {
  const civil = civilOilNeed(econ, ic);
  const oilNeed = forceOil + civil;
  // Saknas lager (äldre sparfiler, testlägen) börjar nationen med ett halvårs förbrukning.
  const stock = (econ.stock ??= {
    coal: ic * INDUSTRY_USE.coal * 180,
    ore: ic * INDUSTRY_USE.ore * 180,
    rare: ic * INDUSTRY_USE.rare * 180,
    oil: oilNeed * 90,
  });
  if (stock.food === undefined) stock.food = foodNeed * FOOD_START_DAYS;
  const prod = produced ?? noResources();
  for (const r of RESOURCES) stock[r] = (stock[r] ?? 0) + prod[r];
  econ.resProduced = Object.fromEntries(RESOURCES.map((r) => [r, round2(prod[r])])) as Record<Resource, number>;

  // Syntetbränsle av överskottskol.
  const coalNeed = ic * INDUSTRY_USE.coal * useFactor;
  let synth = 0;
  const capacity = econ.syntheticOil ?? 0;
  if (capacity > 0 && stock.oil! < oilNeed * SYNTH_OIL_TARGET_DAYS) {
    const spare = stock.coal! - coalNeed * SYNTH_COAL_RESERVE_DAYS;
    synth = Math.max(0, Math.min(capacity, spare / SYNTH_COAL_PER_OIL));
    stock.coal! -= synth * SYNTH_COAL_PER_OIL;
    stock.oil! += synth;
  }
  econ.synthProduced = round2(synth);

  // Syntetiska strategiska material av överskottskol.
  let synthRare = 0;
  const rareCap = econ.syntheticRare ?? 0;
  if (rareCap > 0 && stock.rare! < ic * INDUSTRY_USE.rare * useFactor * SYNTH_RARE_TARGET_DAYS) {
    const spare = stock.coal! - coalNeed * SYNTH_COAL_RESERVE_DAYS;
    synthRare = Math.max(0, Math.min(rareCap, spare / SYNTH_COAL_PER_RARE));
    stock.coal! -= synthRare * SYNTH_COAL_PER_RARE;
    stock.rare! += synthRare;
  }
  econ.synthRareProduced = round2(synthRare);

  // Industrin: den råvara som begränsar mest styr, med olika golv (se INDUSTRY_FLOORS).
  const need: Record<string, number> = {};
  const share: Record<string, number> = {};
  let factor = 1;
  for (const r of ["coal", "ore", "rare"] as const) {
    need[r] = ic * INDUSTRY_USE[r] * useFactor;
    share[r] = need[r]! > 0 ? Math.max(0, Math.min(1, stock[r]! / need[r]!)) : 1;
    factor = Math.min(factor, INDUSTRY_FLOORS[r] + (1 - INDUSTRY_FLOORS[r]) * share[r]!);
  }
  const used: Record<Resource, number> = noResources();
  for (const r of ["coal", "ore", "rare"] as const) {
    // Industrin går på `factor`; den knappa råvaran förbrukas så långt den räcker.
    used[r] = need[r]! * Math.min(factor, share[r]!);
    stock[r] = Math.max(0, stock[r]! - used[r]);
    // Tak för lagret (överskottet går förlorat); den som exporterar behåller minst 60 dagars produktion.
    const cap = Math.max(need[r]! * STOCK_CAP_DAYS, prod[r] * 60);
    if (cap > 0 && stock[r]! > cap) stock[r] = cap;
  }
  econ.industryFactor = round2(factor);

  // Förbandens olja.
  const of = forceOil > 0 ? Math.min(1, stock.oil! / forceOil) : 1;
  // Den civila ekonomin får det som blir över.
  const co = civil > 0 ? Math.min(1, Math.max(0, stock.oil! - forceOil * of) / civil) : 1;
  used.oil = forceOil * of + civil * co;
  econ.industryFactor = round2(Math.min(factor, CIVIL_OIL_FLOOR + (1 - CIVIL_OIL_FLOOR) * co));
  stock.oil = Math.max(0, stock.oil! - used.oil);
  // Depåerna rymmer mycket även när förbanden står still: förbrukningen i fred säger lite om krigets.
  const oilCap = Math.max(oilNeed * STOCK_CAP_DAYS, prod.oil * 60, ic * OIL_CAP_PER_IC);
  if (oilCap > 0 && stock.oil > oilCap) stock.oil = oilCap;
  econ.oilFactor = round2(of);

  // Befolkningens livsmedel.
  const ff = foodNeed > 0 ? Math.min(1, stock.food! / foodNeed) : 1;
  used.food = foodNeed * ff;
  stock.food = Math.max(0, stock.food! - used.food);
  const foodCap = Math.max(foodNeed * STOCK_CAP_DAYS, prod.food * 60);
  if (foodCap > 0 && stock.food > foodCap) stock.food = foodCap;
  econ.foodFactor = round2(ff);
  econ.foodNeed = round2(foodNeed);
  econ.resUsed = Object.fromEntries(RESOURCES.map((r) => [r, round2(used[r])])) as Record<Resource, number>;
  econ.oilNeed = round2(oilNeed);
  econ.oilCivil = round2(civil);
  return ic * econ.industryFactor;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
