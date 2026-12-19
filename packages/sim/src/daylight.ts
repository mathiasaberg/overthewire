/**
 * Dag och natt (beslut 2026-12-19).
 *
 * Dagsljuset räknas per plats ur solhöjden: läge (latitud, longitud), datum och klockslag.
 * Spelets klocka går på Greenwichtid; lokal soltid = klockan + longitud/15. Ljuset är 1 när solen
 * står över horisonten, 0 när den är mer än 6° under (borgerlig skymning), och däremellan glider
 * det. Långa nätter på vintern i norr och midnattssol på sommaren följer av sig själva.
 *
 * Verkan (natt = ljus 0, glider i skymningen):
 * - Landstrid: anfallarens eld × 0,75.
 * - Flyg: markstöd, förbindelseanfall, flygbasanfall och sjöanfall × 0,3; strategisk bombning
 *   × 0,6 (ytbombning i mörker). Jakten hittar fienden mycket sämre utan radar.
 * - Sjö: upptäckten halveras; jagare och ubåtar (torpeder) skjuter 20 % bättre, slagskepp och
 *   kryssare 20 % sämre; hangarfartygens plan flyger inte.
 */
import type { AirMissionType, GameState, ProvinceId } from "./state.js";

export const NIGHT_LAND_ATTACK = 0.75;
export const NIGHT_SEA_DETECT = 0.5;
export const NIGHT_TORPEDO = 1.2;
export const NIGHT_GUNS = 0.8;
/** Under denna solhöjd (grader) är det natt. */
const TWILIGHT_DEG = -6;

const RAD = Math.PI / 180;

/** Dagens nummer i året (1–366) och timme i Greenwichtid för en tick. */
let cache: { start: string; tick: number; v: { n: number; hour: number } } | null = null;
function dayHour(state: GameState, tick: number): { n: number; hour: number } {
  if (cache && cache.start === state.startDate && cache.tick === tick) return cache.v;
  const v = computeDayHour(state, tick);
  cache = { start: state.startDate, tick, v };
  return v;
}
function computeDayHour(state: GameState, tick: number): { n: number; hour: number } {
  const start = Date.parse(`${state.startDate}T00:00:00Z`);
  const d = new Date(start + tick * 3_600_000);
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { n: Math.floor((d.getTime() - jan1) / 86_400_000) + 1, hour: d.getUTCHours() };
}

/** Solhöjd i grader på platsen. */
export function sunElevation(state: GameState, lat: number, lon: number, tick = state.tick): number {
  const { n, hour } = dayHour(state, tick);
  const decl = 23.44 * Math.sin((2 * Math.PI * (284 + n)) / 365);
  // Mitt i timmen, lokal soltid.
  const solar = hour + 0.5 + lon / 15;
  const ha = 15 * (solar - 12);
  const s = Math.sin(lat * RAD) * Math.sin(decl * RAD) + Math.cos(lat * RAD) * Math.cos(decl * RAD) * Math.cos(ha * RAD);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

/** Ljuset 0 (natt) – 1 (dag) på en provins eller havszon. Platser utan koordinater: alltid dag. */
export function daylight(state: GameState, place: ProvinceId): number {
  const p = state.provinces[place] ?? state.seaZones?.[place];
  if (!p || p.lat === undefined || p.lon === undefined) return 1;
  const e = sunElevation(state, p.lat, p.lon);
  if (e >= 0) return 1;
  if (e <= TWILIGHT_DEG) return 0;
  return 1 - e / TWILIGHT_DEG;
}

/** "day", "dusk" eller "night" för gränssnittet. */
export function lightName(light: number): "day" | "dusk" | "night" {
  return light >= 1 ? "day" : light <= 0 ? "night" : "dusk";
}

/** Faktor på anfallarens eld i landstrid. */
export function nightAttackFactor(state: GameState, province: ProvinceId): number {
  const l = daylight(state, province);
  return 1 - (1 - NIGHT_LAND_ATTACK) * (1 - l);
}

/** Faktor på ett flyguppdrags verkan över målet (bara för andra än jaktens uppdrag). */
export function nightMissionFactor(state: GameState, place: ProvinceId, mission: AirMissionType): number {
  const l = daylight(state, place);
  if (l >= 1) return 1;
  const night = mission === "strategic_bombing" ? 0.6 : 0.3;
  return night + (1 - night) * l;
}
