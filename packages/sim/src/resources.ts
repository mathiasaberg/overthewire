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
 * - Nationer med syntetbränsleverk omvandlar överskottskol till olja (3 kol → 1 olja) när
 *   oljelagret är lågt.
 */
import type { GameState, NationEconomy, NationTag, Resource, Unit } from "./state.js";

export const RESOURCES: Resource[] = ["coal", "ore", "oil", "rare"];
export const RESOURCE_NAMES: Record<Resource, string> = {
  coal: "Coal",
  ore: "Iron ore",
  oil: "Oil",
  rare: "Strategic materials",
};
/** Industrins förbrukning per IC och dag. */
export const INDUSTRY_USE: Record<Exclude<Resource, "oil">, number> = { coal: 1, ore: 0.5, rare: 0.1 };
/** Andel av en ockuperad provins råvaror som ockupanten får. */
export const OCCUPIED_RESOURCE_SHARE = 0.5;
/** Användbar andel av IC när en råvara är helt slut. */
export const INDUSTRY_FLOOR = 0.25;
/** Kol per enhet syntetisk olja. */
export const SYNTH_COAL_PER_OIL = 3;
/** Syntetbränsle tillverkas när oljelagret räcker kortare än så här många dagar. */
const SYNTH_OIL_TARGET_DAYS = 60;
/** ...och bara av kol utöver så här många dagars förbrukning. */
const SYNTH_COAL_RESERVE_DAYS = 30;

/** Råvaruproduktion per dag för alla nationer (efter förbindelse och ockupation). */
export function resourceProductionAll(state: GameState): Map<NationTag, Record<Resource, number>> {
  const out = new Map<NationTag, Record<Resource, number>>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (!p.resources) continue;
    const c = p.controller;
    if ((state.supply?.[c]?.[id] ?? 0) <= 0) continue; // ingen förbindelse med hemlandet
    const share = p.owner === c ? 1 : OCCUPIED_RESOURCE_SHARE;
    let r = out.get(c);
    if (!r) out.set(c, (r = { coal: 0, ore: 0, oil: 0, rare: 0 }));
    for (const res of RESOURCES) r[res] += (p.resources[res] ?? 0) * share;
  }
  return out;
}

/** Oljeförbrukning per dag för en enhet (0 för enheter som inte använder olja). */
export function oilUseOf(state: GameState, unit: Unit, level: number, busy: boolean): number {
  const use = state.unitTypes[unit.type]?.oilUse ?? 0;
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
  oilNeed: number,
): number {
  // Saknas lager (äldre sparfiler, testlägen) börjar nationen med ett halvårs förbrukning.
  const stock = (econ.stock ??= {
    coal: ic * INDUSTRY_USE.coal * 180,
    ore: ic * INDUSTRY_USE.ore * 180,
    rare: ic * INDUSTRY_USE.rare * 180,
    oil: oilNeed * 90,
  });
  const prod = produced ?? { coal: 0, ore: 0, oil: 0, rare: 0 };
  for (const r of RESOURCES) stock[r] = (stock[r] ?? 0) + prod[r];
  econ.resProduced = Object.fromEntries(RESOURCES.map((r) => [r, round2(prod[r])])) as Record<Resource, number>;

  // Syntetbränsle av överskottskol.
  const coalNeed = ic * INDUSTRY_USE.coal;
  let synth = 0;
  const capacity = econ.syntheticOil ?? 0;
  if (capacity > 0 && stock.oil! < oilNeed * SYNTH_OIL_TARGET_DAYS) {
    const spare = stock.coal! - coalNeed * SYNTH_COAL_RESERVE_DAYS;
    synth = Math.max(0, Math.min(capacity, spare / SYNTH_COAL_PER_OIL));
    stock.coal! -= synth * SYNTH_COAL_PER_OIL;
    stock.oil! += synth;
  }
  econ.synthProduced = round2(synth);

  // Industrin: den knappaste råvaran styr.
  let f = 1;
  const need: Record<string, number> = {};
  for (const r of ["coal", "ore", "rare"] as const) {
    need[r] = ic * INDUSTRY_USE[r];
    if (need[r] > 0) f = Math.min(f, stock[r]! / need[r]);
  }
  f = Math.max(0, Math.min(1, f));
  const used: Record<Resource, number> = { coal: 0, ore: 0, oil: 0, rare: 0 };
  for (const r of ["coal", "ore", "rare"] as const) {
    used[r] = need[r]! * f;
    stock[r] = Math.max(0, stock[r]! - used[r]);
  }
  econ.industryFactor = round2(INDUSTRY_FLOOR + (1 - INDUSTRY_FLOOR) * f);

  // Förbandens olja.
  const of = oilNeed > 0 ? Math.min(1, stock.oil! / oilNeed) : 1;
  used.oil = oilNeed * of;
  stock.oil = Math.max(0, stock.oil! - used.oil);
  econ.oilFactor = round2(of);
  econ.resUsed = Object.fromEntries(RESOURCES.map((r) => [r, round2(used[r])])) as Record<Resource, number>;
  econ.oilNeed = round2(oilNeed);
  return ic * econ.industryFactor;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
