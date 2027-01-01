/**
 * AI:ns val av förband (plan/design-vapenproduktion.md): styrka per kostnad, råvaror, arbetskraft,
 * tidspress och roll i stället för en fast byggcykel.
 *
 * **Värdet** av en typ är stridsstyrkan (roten ur anfall × tålighet, mot fiendens andel pansar, med
 * nationens tekniker och modeller) delat med priset. Priset är IC (med serieproduktionen, så den
 * som lärt sig en typ håller gärna fast vid den), arbetskraften och oljan, som blir dyrare ju mindre
 * det finns av dem. Styrkan räknas upphöjd till CONCENTRATION: få platser vid fronten gör en stark
 * division mer värd än två svaga. I nödläget räknas också byggtiden.
 *
 * **Rollen** håller blandningen allsidig: varje familj (fotfolk, pansar, rörligt, berg, milis) har en
 * grundvikt, som värdet mot infanteriets flyttar. AI:n bygger den familj som ligger längst under
 * sin andel av arméns IC-värde, och den bästa typen inom familjen.
 */
import { atWar } from "./diplomacy.js";
import { buildBlocker, economyOf, itemCost, REINFORCE_COST_PER_POINT } from "./production.js";
import { unitTypeOf } from "./research.js";
import type { GameState, NationTag, UnitTypeId } from "./state.js";

export const CONCENTRATION = 1.2;
/** Priset på 1000 man i IC-dagar, med gott om folk och när poolen är tom. */
const MANPOWER_PRICE = { plenty: 1, scarce: 20 };
/** I krig räknas också ersättarna in: så många hela påfyllningar väntas en division behöva. */
const EXPECTED_REFILLS = 1;
/** Dagar av rekrytering i poolen som räknas som gott om folk. */
const MANPOWER_PLENTY_DAYS = 365;
/** Priset på en enhet olja per dag, med fulla lager och utan olja. */
const OIL_PRICE = { plenty: 160, scarce: 2400 };
/** Dagar av förbrukning i lager som räknas som gott om olja. */
const OIL_PLENTY_DAYS = 90;
/** Pansar och motoriserat byggs av nationer med minst så här mycket IC (eller som redan har det). */
const ARMOR_MIN_IC = 40;
const MILITIA_IC = 20;

/** Brist 0 (gott om) – 1 (slut). */
export function oilScarcity(state: GameState, tag: NationTag): number {
  const e = economyOf(state, tag);
  if (!e.stock || !e.oilNeed) return 0;
  if ((e.oilFactor ?? 1) < 1) return 1;
  return 1 - Math.min(1, (e.stock.oil ?? 0) / (e.oilNeed * OIL_PLENTY_DAYS));
}
export function manpowerScarcity(state: GameState, tag: NationTag): number {
  const e = economyOf(state, tag);
  if (!e.manpowerGrowth) return 0;
  return 1 - Math.min(1, Math.max(0, e.manpower ?? 0) / (e.manpowerGrowth * MANPOWER_PLENTY_DAYS));
}
const between = (r: { plenty: number; scarce: number }, s: number) => r.plenty + (r.scarce - r.plenty) * s * s;
/** Pris i IC-dagar med arbetskraft och olja. */
export function fullPrice(state: GameState, tag: NationTag, type: string, oilUse: number): number {
  const c = itemCost(state, { type }, tag);
  const war = state.wars.some(([a, b]) => a === tag || b === tag);
  const refill = war ? EXPECTED_REFILLS * 100 * (oilUse > 0 ? REINFORCE_COST_PER_POINT.vehicles : REINFORCE_COST_PER_POINT.infantry) : 0;
  return c.cost * (1 + refill) + c.manpower * between(MANPOWER_PRICE, manpowerScarcity(state, tag)) + oilUse * between(OIL_PRICE, oilScarcity(state, tag));
}

/** Stridsstyrkan hos en division av typen mot en armé med `enemyHard` andel pansar. */
export function unitPower(state: GameState, tag: NationTag, type: UnitTypeId, enemyHard: number): number {
  const u = unitTypeOf(state, tag, type);
  const attack = u.softAttack * (1 - enemyHard) + u.hardAttack * enemyHard;
  // Mest mjuka anfall på slagfältet: hårda mål tål mer.
  const staying = (u.defense + u.toughness) / (0.5 + 0.5 * u.softness);
  return Math.sqrt(attack * staying) * (u.maxOrg / 60) * Math.pow(u.speed / 2.5, 0.2);
}

type Family = "foot" | "armor" | "mobile" | "mountain" | "militia";
const TYPES: Record<Family, UnitTypeId[]> = {
  foot: ["infantry"],
  armor: ["armor", "heavy_armor", "light_armor"],
  mobile: ["motorized", "mechanized"],
  mountain: ["mountain"],
  militia: ["militia"],
};

export interface LandContext {
  war: boolean;
  ic: number;
  /** Fiendens andel hårda divisioner. */
  enemyHard: number;
  emergency: boolean;
}

/** Väljare för arméns nästa division; varje anrop räknar in det förra valet. Null om inget kan byggas. */
export function landChooser(state: GameState, tag: NationTag, ctx: LandContext): (() => UnitTypeId) | null {
  const can = (t: UnitTypeId) => !!state.unitTypes[t] && buildBlocker(state, tag, t) === null;
  if (!can("infantry")) return null;
  const familyOf = (t: string) => (Object.keys(TYPES) as Family[]).find((f) => TYPES[f].includes(t));
  const have: Record<Family, number> = { foot: 0, armor: 0, mobile: 0, mountain: 0, militia: 0 };
  const count = (t: string) => {
    const f = familyOf(t);
    if (f) have[f] += state.unitTypes[t]?.cost ?? 0;
  };
  for (const u of Object.values(state.units)) if (u.owner === tag && !u.lentFrom) count(u.type);
  for (const q of economyOf(state, tag).queue) if (!q.attachTo && !q.building) count(q.type);

  const done = new Set(state.research?.[tag]?.done ?? []);
  const small = ctx.war && ctx.ic < MILITIA_IC;
  const mechanised = !small && (ctx.ic >= ARMOR_MIN_IC || have.armor > 0 || have.mobile > 0);
  const mobileDoctrine = done.has("ldoc_mob_1936");
  // Grundvikterna är andelar av arméns IC-värde vid lika värde per kostnad.
  const role: Record<Family, number> = {
    foot: 1,
    armor: mechanised ? (mobileDoctrine ? 0.45 : 0.3) : 0,
    mobile: mechanised ? (mobileDoctrine ? 0.3 : 0.2) : 0,
    mountain: have.mountain > 0 ? 0.08 : 0,
    militia: small ? 1 : ctx.emergency ? 0.25 : 0,
  };
  const worth = (t: UnitTypeId) => {
    const v = Math.pow(unitPower(state, tag, t, ctx.enemyHard), CONCENTRATION) / fullPrice(state, tag, t, state.unitTypes[t]!.oilUse ?? 0);
    return ctx.emergency ? v / Math.max(1, itemCost(state, { type: t }, tag).days) : v;
  };
  const base = worth("infantry");
  const options: { family: Family; type: UnitTypeId; weight: number }[] = [];
  for (const f of Object.keys(TYPES) as Family[]) {
    if (!role[f]) continue;
    const best = TYPES[f].filter(can).map((t) => ({ t, v: worth(t) })).sort((a, b) => b.v - a.v)[0];
    if (best) options.push({ family: f, type: best.t, weight: role[f] * Math.pow(best.v / base, 2) });
  }
  const weights = options.reduce((s, o) => s + o.weight, 0);
  return () => {
    const total = Math.max(1, options.reduce((s, o) => s + have[o.family], 0));
    let pick = options[0]!, top = -Infinity;
    for (const o of options) {
      const lack = o.weight / weights - have[o.family] / total;
      if (lack > top) {
        top = lack;
        pick = o;
      }
    }
    have[pick.family] += state.unitTypes[pick.type]!.cost ?? 0;
    return pick.type;
  };
}

/**
 * Nästa flygflottilj efter läget: jakt efter fiendens flyg, understöd när det finns en landfront,
 * strategiskt bombflyg för den som har industrin men ingen landfront, sjöbombare för sjömakter.
 * Andelar av flygvapnets IC-värde; knapp olja flyttar allt mot jakten.
 */
export function wingChoice(state: GameState, tag: NationTag): string | null {
  if (!state.airTypes) return null;
  const can = (t: string) => !!state.airTypes?.[t] && buildBlocker(state, tag, t) === null;
  const have: Record<string, number> = {};
  let mine = 0, foes = 0;
  const count = (t: string) => {
    have[t] = (have[t] ?? 0) + (state.airTypes![t]?.cost ?? 0);
    mine++;
  };
  for (const w of Object.values(state.wings ?? {})) {
    if (w.owner === tag) count(w.type);
    else if (atWar(state, tag, w.owner)) foes++;
  }
  for (const q of economyOf(state, tag).queue) if (state.airTypes[q.type]) count(q.type);
  const ic = economyOf(state, tag).ic ?? 0;
  const naval = !!state.navalPowers?.includes(tag);
  const landWar = Object.values(state.provinces).some(
    (p) => p.controller === tag && p.neighbors.some((n) => { const c = state.provinces[n]?.controller; return !!c && c !== tag && atWar(state, tag, c); }),
  );
  const oil = 1 - 0.6 * oilScarcity(state, tag);
  const want: Record<string, number> = {
    fighter: 0.45 * Math.max(0.8, Math.min(1.5, foes / Math.max(1, mine))),
    heavy_fighter: ic >= 100 ? 0.06 * oil : 0,
    cas: (landWar ? 0.25 : 0.12) * oil,
    tactical: 0.22 * oil,
    strategic: ic >= 100 && !landWar ? 0.25 * oil : ic >= 200 ? 0.15 * oil : 0,
    naval_bomber: naval ? 0.15 * oil : 0,
  };
  const types = Object.keys(want).filter((t) => want[t]! > 0 && can(t));
  if (!types.length) return null;
  const sumW = types.reduce((s, t) => s + want[t]!, 0), sumH = Math.max(1, types.reduce((s, t) => s + (have[t] ?? 0), 0));
  return types.sort((a, b) => want[b]! / sumW - (have[b] ?? 0) / sumH - (want[a]! / sumW - (have[a] ?? 0) / sumH))[0]!;
}
