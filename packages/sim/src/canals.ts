/**
 * Kanaler och sund: ställen där den som håller en provins bestämmer vem som får gå igenom.
 *
 * - **Kanaler** (Panama, Suez, Kiel) och Bosporen binder ihop två havszoner som annars inte är grannar.
 * - **Sund** (Danska sunden, Gibraltar) ligger mellan två zoner som redan är grannar och kan spärras.
 *
 * Reglerna: ägaren och dess vänner går igenom, och andra så länge ingen av deras fiender har passage
 * där. Den som är i krig med ägaren måste ta platsen eller gå runt. Är ägaren neutral är sundet stängt
 * för krigförandes örlogsfartyg (`neutralClosed`: Montreuxkonventionen, de danska farvattnen) men
 * öppet för handel. Ubåtar kan smyga förbi där det är brett och djupt nog (`subs`: Gibraltar).
 */
import { atWar, hasAccess } from "./diplomacy.js";
import type { GameState, NationTag, ProvinceId } from "./state.js";

export interface Canal {
  name: string;
  province: ProvinceId;
  a: ProvinceId;
  b: ProvinceId;
  /** Zonerna är redan grannar: passagen spärras i stället för att öppnas. */
  strait?: boolean;
  /** Stängd för krigförandes örlogsfartyg så länge ägaren är neutral. */
  neutralClosed?: boolean;
  /** Ubåtar tar sig igenom även när passagen är stängd. */
  subs?: boolean;
  /**
   * Fästning som är för liten för en egen provins på kartan: nationen håller passagen så länge
   * den finns kvar och ingen av dess fiender har tagit provinsen intill.
   */
  fortress?: NationTag;
}
export const CANALS: Canal[] = [
  { name: "Panama Canal", province: "panama_city", a: "sea_caribbean_sea_iv", b: "sea_north_pacific_ocean_55" },
  { name: "Suez Canal", province: "ismailia", a: "sea_mediterranean_sea_xiii", b: "sea_red_sea_iii" },
  { name: "Kiel Canal", province: "flensburg", a: "sea_baltic_sea", b: "sea_north_sea_v" },
  { name: "Turkish Straits", province: "istanbul", a: "sea_aegean_sea", b: "sea_black_sea", neutralClosed: true },
  { name: "Danish Straits", province: "kobenhavn", a: "sea_skagerrak", b: "sea_baltic_sea", strait: true, neutralClosed: true },
  { name: "Strait of Gibraltar", province: "cadiz", a: "sea_north_atlantic_ocean_44", b: "sea_alboran_sea", strait: true, subs: true, fortress: "ENG" },
];

/** Vad som ska igenom: örlogsfartyg, ubåtar eller handelsfartyg (även försörjning). */
export type Passage = "warship" | "submarine" | "merchant";

/** Vem som bestämmer över passagen. */
export function canalHolder(state: GameState, c: Canal): NationTag | null {
  const holder = state.provinces[c.province]?.controller;
  if (!holder) return null;
  if (c.fortress && state.nations[c.fortress] && !state.capitulated.includes(c.fortress) && !atWar(state, c.fortress, holder)) return c.fortress;
  return holder;
}

export function canalOpen(state: GameState, tag: NationTag, c: Canal, what: Passage = "warship"): boolean {
  const holder = canalHolder(state, c);
  if (!holder) return !!c.strait;
  if (holder === tag || hasAccess(state, tag, holder)) return true;
  if (c.subs && what === "submarine") return true;
  if (atWar(state, tag, holder)) return false;
  if (c.neutralClosed && what !== "merchant" && state.wars.some(([x, y]) => x === tag || y === tag) && !state.wars.some(([x, y]) => x === holder || y === holder)) return false;
  return !state.wars.some(([x, y]) => (x === tag && hasAccess(state, y, holder)) || (y === tag && hasAccess(state, x, holder)));
}

/** Zonerna på andra sidan kanalerna från `zone`. Utan `tag`: alla kanaler (avstånd utan politik). */
export function canalNeighbors(state: GameState, zone: ProvinceId, tag?: NationTag, what?: Passage): ProvinceId[] {
  const out: ProvinceId[] = [];
  for (const c of CANALS) {
    if (c.strait) continue;
    const other = c.a === zone ? c.b : c.b === zone ? c.a : null;
    if (other && state.seaZones?.[other] && state.provinces[c.province] && (tag === undefined || canalOpen(state, tag, c, what))) out.push(other);
  }
  return out;
}

const STRAIT_ZONES = new Set(CANALS.filter((c) => c.strait).flatMap((c) => [c.a, c.b]));

/** Är steget mellan två angränsande zoner spärrat av ett sund som är stängt för nationen? */
export function straitClosed(state: GameState, from: ProvinceId, to: ProvinceId, tag: NationTag | undefined, what?: Passage): boolean {
  if (tag === undefined || !STRAIT_ZONES.has(from) || !STRAIT_ZONES.has(to)) return false;
  for (const c of CANALS) {
    if (!c.strait || !((c.a === from && c.b === to) || (c.b === from && c.a === to))) continue;
    return !!state.provinces[c.province] && !canalOpen(state, tag, c, what);
  }
  return false;
}

/** Vilka passager som är öppna för nationens handel och försörjning (för signaturer). */
export const canalSig = (state: GameState, tag: NationTag) =>
  CANALS.map((c) => (state.provinces[c.province] && canalOpen(state, tag, c, "merchant") ? 1 : 0)).join("");
