/**
 * Kanalerna (Panama, Suez och Kiel): havszoner som hänger ihop genom en provins. Den som håller
 * provinsen bestämmer vem som får gå igenom: den själv och dess vänner, och andra så länge ingen
 * av deras fiender har passage där. Den som är i krig med ägaren måste ta kanalen eller gå runt.
 */
import { atWar, hasAccess } from "./diplomacy.js";
import type { GameState, NationTag, ProvinceId } from "./state.js";

export interface Canal {
  name: string;
  province: ProvinceId;
  a: ProvinceId;
  b: ProvinceId;
}
export const CANALS: Canal[] = [
  { name: "Panama Canal", province: "panama_city", a: "sea_caribbean_sea_iv", b: "sea_north_pacific_ocean_55" },
  { name: "Suez Canal", province: "ismailia", a: "sea_mediterranean_sea_xiii", b: "sea_red_sea_iii" },
  { name: "Kiel Canal", province: "flensburg", a: "sea_baltic_sea", b: "sea_north_sea_v" },
];

export function canalOpen(state: GameState, tag: NationTag, c: Canal): boolean {
  const holder = state.provinces[c.province]?.controller;
  if (!holder) return false;
  if (holder === tag || hasAccess(state, tag, holder)) return true;
  if (atWar(state, tag, holder)) return false;
  return !state.wars.some(([x, y]) => (x === tag && hasAccess(state, y, holder)) || (y === tag && hasAccess(state, x, holder)));
}

/** Zonerna på andra sidan kanalerna från `zone`. Utan `tag`: alla kanaler (avstånd utan politik). */
export function canalNeighbors(state: GameState, zone: ProvinceId, tag?: NationTag): ProvinceId[] {
  const out: ProvinceId[] = [];
  for (const c of CANALS) {
    const other = c.a === zone ? c.b : c.b === zone ? c.a : null;
    if (other && state.seaZones?.[other] && state.provinces[c.province] && (tag === undefined || canalOpen(state, tag, c))) out.push(other);
  }
  return out;
}

/** Vilka kanaler som är öppna för nationen (för signaturer). */
export const canalSig = (state: GameState, tag: NationTag) => CANALS.map((c) => (state.provinces[c.province] && canalOpen(state, tag, c) ? 1 : 0)).join("");
