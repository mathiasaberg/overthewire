/**
 * Väder (plan/design-vader-underrattelser.md § 1).
 *
 * - Klimatzoner ur läge och terräng: polar, kontinental, tempererad, medelhav, öken, tropisk, monsun.
 *   Södra halvklotet har årstiderna förskjutna ett halvår.
 * - Väderregioner: rutor om 6° × 6° (lat/lon). Alla provinser och havszoner i en ruta delar väder.
 * - Dagligt väder (klart, mulet, regn, storm, snö, snöstorm) efter zon och månad, med ett minne
 *   (vädret hänger kvar några dagar). Slumpen tas ur matchens RNG – simuleringen är deterministisk.
 * - Mark: torr, lera, frusen, snötäckt. Regn blöter upp, klart väder torkar; den kontinentala zonens
 *   lerperioder (april, oktober) gör marken till lera; kyla fryser den och snöfall täcker den.
 * - Effekter: marschtid, anfallarens eld, flyguppdrag, upptäckt till sjöss och landstigning,
 *   vinterförluster (se konstanterna nedan).
 */
import { nextRandom } from "./rng.js";
import type { GameState, Province, ProvinceId } from "./state.js";
import { dateAt } from "./time.js";

export type Climate = "polar" | "continental" | "temperate" | "mediterranean" | "desert" | "tropical" | "monsoon";
export type WeatherKind = "clear" | "overcast" | "rain" | "storm" | "snow" | "blizzard";
export type Ground = "dry" | "mud" | "frozen" | "snow";

export interface RegionWeather {
  climate: Climate;
  weather: WeatherKind;
  /** Markens väta 0–10 (lera från 6). */
  wet: number;
  /** Snödjup 0–10 (snötäckt från 3). */
  snow: number;
  /** Kall årstid i regionen (marken fryser, nederbörd blir snö). */
  cold?: boolean;
}

/** Väderregionens storlek i grader. */
export const WEATHER_CELL = 6;

export const WEATHER_NAMES: Record<WeatherKind, string> = {
  clear: "Clear",
  overcast: "Overcast",
  rain: "Rain",
  storm: "Storm",
  snow: "Snow",
  blizzard: "Blizzard",
};
export const GROUND_NAMES: Record<Ground, string> = { dry: "Dry", mud: "Mud", frozen: "Frozen", snow: "Snow cover" };
export const CLIMATE_NAMES: Record<Climate, string> = {
  polar: "Polar",
  continental: "Continental",
  temperate: "Temperate",
  mediterranean: "Mediterranean",
  desert: "Desert",
  tropical: "Tropical",
  monsoon: "Monsoon",
};

/** Marschtid per väder och mark (mark: lera gäller alla, motoriserat och pansar får dessutom MUD_MOBILE). */
const MOVE_WEATHER: Record<WeatherKind, number> = { clear: 1, overcast: 1, rain: 1.2, storm: 1.3, snow: 1.3, blizzard: 1.8 };
const MOVE_GROUND: Record<Ground, number> = { dry: 1, mud: 1.6, frozen: 1, snow: 1.25 };
/** Extra för motoriserat och pansar i lera (sammanlagt ×2). */
export const MUD_MOBILE = 1.25;
/** Anfallarens eld per väder och mark. */
const ATTACK_WEATHER: Record<WeatherKind, number> = { clear: 1, overcast: 1, rain: 0.9, storm: 0.85, snow: 0.85, blizzard: 0.6 };
const ATTACK_GROUND: Record<Ground, number> = { dry: 1, mud: 0.8, frozen: 1, snow: 0.9 };
/** Flyguppdragens verkan per väder (0 = planen står på marken). */
const AIR_WEATHER: Record<WeatherKind, number> = { clear: 1, overcast: 0.8, rain: 0.5, storm: 0, snow: 0.5, blizzard: 0 };
/** Vinterförluster: styrka per dag (procentenheter) i hård vinter; teknik och försörjning ändrar. */
export const WINTER_ATTRITION = 0.3;
/** Tekniken som skyddar mot vintern (en tredjedel av förlusterna). */
export const WINTER_TECH = "inf_winter_1940";

/** Väderregionens id för en plats med läge, annars null (kartor utan lat/lon har inget väder). */
export function regionOf(place: { lat?: number; lon?: number } | undefined): string | null {
  if (!place || place.lat === undefined || place.lon === undefined) return null;
  const r = Math.floor((place.lat + 90) / WEATHER_CELL);
  const c = Math.floor((((place.lon + 180) % 360) + 360) % 360 / WEATHER_CELL);
  return `${r}_${c}`;
}

/** Regionens mitt (lat, lon). */
function regionCenter(id: string): { lat: number; lon: number } {
  const [r, c] = id.split("_").map(Number) as [number, number];
  return { lat: r * WEATHER_CELL - 90 + WEATHER_CELL / 2, lon: c * WEATHER_CELL - 180 + WEATHER_CELL / 2 };
}

/** Klimatzon ur regionens läge och andelen öken bland dess provinser. */
export function climateAt(lat: number, lon: number, desertShare: number): Climate {
  const a = Math.abs(lat);
  if (desertShare >= 0.5) return "desert";
  if (a >= 63) return "polar";
  if (lon >= 65 && lon <= 125 && lat >= 0 && lat < 30) return "monsoon";
  if (a < 23) return "tropical";
  if (a >= 45) {
    const eurasia = lon >= 15 && lon <= 145;
    const america = lat > 0 && lon >= -115 && lon <= -75;
    return eurasia || america ? "continental" : "temperate";
  }
  if (a >= 30) {
    if (lat > 0 && lon >= -10 && lon <= 50) return "mediterranean";
    if (lat >= 38 && lon >= 100 && lon <= 145) return "continental"; // Manchuriet och Korea
  }
  return "temperate";
}

/** Månad med södra halvklotets årstider vända. */
function seasonMonth(month: number, lat: number): number {
  return lat < 0 ? ((month + 5) % 12) + 1 : month;
}

/** Kallt (marken fryser, nederbörd blir snö) i zonen den här månaden? */
function isCold(climate: Climate, month: number): boolean {
  switch (climate) {
    case "polar":
      return month >= 10 || month <= 4;
    case "continental":
      return month >= 11 || month <= 3;
    case "temperate":
      return month === 1 || month === 2;
    default:
      return false;
  }
}

/** Sannolikhet för nederbörd och för att den är en storm. */
function precipitation(climate: Climate, month: number): { p: number; storm: number } {
  switch (climate) {
    case "polar":
      return { p: 0.35, storm: 0.2 };
    case "continental":
      return { p: month === 4 || month === 10 ? 0.45 : 0.3, storm: 0.15 };
    case "temperate":
      return { p: 0.4, storm: 0.12 };
    case "mediterranean":
      return { p: month >= 5 && month <= 9 ? 0.06 : 0.35, storm: 0.12 };
    case "desert":
      return { p: 0.06, storm: 0.6 }; // stormarna är sandstormar
    case "tropical":
      return { p: 0.4, storm: 0.2 };
    case "monsoon":
      return { p: month >= 6 && month <= 9 ? 0.7 : 0.15, storm: 0.25 };
  }
}

/** Väderregionerna, med klimat, för alla platser i läget (räknas en gång och sparas i state.weather). */
function initRegions(state: GameState): Record<string, RegionWeather> {
  const members = new Map<string, { n: number; desert: number }>();
  const add = (place: { lat?: number; lon?: number }, desert: boolean) => {
    const id = regionOf(place);
    if (!id) return;
    const m = members.get(id) ?? { n: 0, desert: 0 };
    m.n += 1;
    if (desert) m.desert += 1;
    members.set(id, m);
  };
  for (const p of Object.values(state.provinces)) add(p, p.terrain === "desert");
  for (const z of Object.values(state.seaZones ?? {})) add(z, false);
  const out: Record<string, RegionWeather> = {};
  for (const id of [...members.keys()].sort()) {
    const m = members.get(id)!;
    const c = regionCenter(id);
    out[id] = { climate: climateAt(c.lat, c.lon, m.n > 0 ? m.desert / m.n : 0), weather: "clear", wet: 0, snow: 0 };
  }
  return out;
}

/** Nytt väder för dagen (anropas en gång per dag från step, och när vädret saknas). */
export function updateWeather(state: GameState): void {
  if (!state.weather) {
    state.weather = initRegions(state);
    if (Object.keys(state.weather).length === 0) return;
    // Första dagen: några dagars väder i förväg så att marken stämmer med årstiden.
    for (let i = 0; i < 10; i++) stepWeather(state);
    return;
  }
  stepWeather(state);
}

function stepWeather(state: GameState) {
  const { month } = dateAt(state.startDate, state.tick);
  const regions = state.weather!;
  const next: Record<string, RegionWeather> = {};
  for (const id of Object.keys(regions).sort()) {
    const r = regions[id]!;
    const lat = regionCenter(id).lat;
    const m = seasonMonth(month, lat);
    const cold = isCold(r.climate, m);
    const { p, storm } = precipitation(r.climate, m);
    // Vädret hänger kvar med 55 % (om det fortfarande går för årstiden).
    let w: WeatherKind;
    const keep = nextRandom(state) < 0.55;
    const fits = (k: WeatherKind) => (cold ? r.climate === "temperate" || (k !== "rain" && k !== "storm") : k !== "snow" && k !== "blizzard");
    // Stormar och snöstormar blåser över på en dag eller två.
    const passing = (r.weather === "storm" || r.weather === "blizzard") && nextRandom(state) < 0.6;
    if (keep && !passing && fits(r.weather)) w = r.weather;
    else {
      const x = nextRandom(state);
      if (x < p) {
        const s = nextRandom(state) < storm;
        // I den tempererade zonen faller hälften av vinterns nederbörd som regn.
        const asSnow = cold && (r.climate !== "temperate" || nextRandom(state) < 0.5);
        w = asSnow ? (s ? "blizzard" : "snow") : s ? "storm" : "rain";
      } else w = x < p + (1 - p) * 0.35 ? "overcast" : "clear";
    }
    // Marken.
    let wet = r.wet;
    if (w === "rain") wet += 1.5;
    else if (w === "storm") wet += r.climate === "desert" ? 0 : 2.5;
    else if (w === "overcast") wet -= 0.5;
    else if (w === "clear") wet -= r.climate === "desert" || r.climate === "mediterranean" ? 3 : 2;
    // Sommaren torkar upp marken (utom i tropikerna och monsunen).
    if (m >= 5 && m <= 9 && r.climate !== "tropical" && r.climate !== "monsoon") wet -= 1;
    // Rasputitsa: snösmältning och höstregn gör vägarna bottenlösa – men bara där det faktiskt regnar.
    if (r.climate === "continental" && (m === 4 || m === 10)) wet += w === "rain" || w === "storm" ? 1.5 : w === "overcast" ? 0.5 : 0;
    if (r.climate === "desert") wet = Math.min(wet, 2);
    let snow = r.snow;
    if (cold) snow += (w === "snow" ? 2 : w === "blizzard" ? 4 : 0) - (r.climate === "temperate" ? 1 : 0);
    else if (snow > 0) {
      // Tövädret blöter upp marken.
      wet += Math.min(snow, 3) * 0.7;
      snow -= 3;
    }
    next[id] = { climate: r.climate, weather: w, wet: clamp(wet), snow: clamp(snow), ...(cold ? { cold: true } : {}) };
  }
  state.weather = next;
}

function clamp(v: number): number {
  return Math.max(0, Math.min(10, Math.round(v * 10) / 10));
}

/** Vädret på en plats (provins eller havszon), eller null utan väder. */
const regionCache = new WeakMap<object, string | null>();

export function weatherAt(state: GameState, place: ProvinceId | { lat?: number; lon?: number } | undefined): RegionWeather | null {
  if (!state.weather) return null;
  const p = typeof place === "string" ? (state.provinces[place] ?? state.seaZones?.[place]) : place;
  if (!p) return null;
  // Regionen per plats cachas (marschtiderna slår upp vädret ofta).
  let id = regionCache.get(p);
  if (id === undefined) regionCache.set(p, (id = regionOf(p)));
  return id ? (state.weather[id] ?? null) : null;
}

/**
 * Lokal väta: regionens väta varierar inom regionen. Sankmark och skog håller vatten, höjder och
 * städer dränerar, och regnet faller fläckvis (brus i rutor om 2° som skiftar var tredje dag).
 * Därför blir leran fläckig i stället för att täcka hela regionen.
 */
const TERRAIN_WET: Record<string, number> = { marsh: 1.5, jungle: 1, forest: 0.5, plains: 0, hills: -1, urban: -1.5, mountain: -2, desert: -3 };
/** Hur mycket regnfläckarna höjer eller sänker vätan (±). */
export const LOCAL_WET_NOISE = 2.5;
const NOISE_CELL = 2;
const NOISE_DAYS = 3;

function hash3(x: number, y: number, t: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(t | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Mjukt brus −1…1 över läge och tid (bilinjärt i rummet, linjärt mellan perioder). */
function patchNoise(lat: number, lon: number, day: number): number {
  const gx = lon / NOISE_CELL, gy = lat / NOISE_CELL, gt = day / NOISE_DAYS;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), t0 = Math.floor(gt);
  const fx = gx - x0, fy = gy - y0, ft = gt - t0;
  const sm = (f: number) => f * f * (3 - 2 * f);
  const at = (t: number) => {
    const a = hash3(x0, y0, t), b = hash3(x0 + 1, y0, t), c = hash3(x0, y0 + 1, t), d = hash3(x0 + 1, y0 + 1, t);
    const u = sm(fx), v = sm(fy);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  return at(t0) * (1 - ft) + at(t0 + 1) * ft;
}

/** Vätan i en viss provins: regionens väta plus terräng och regnfläckar. */
export function localWet(state: GameState, r: RegionWeather, p: { lat?: number; lon?: number; terrain?: string }): number {
  if (p.lat === undefined || p.lon === undefined) return r.wet;
  const day = Math.floor(state.tick / 24);
  return r.wet + (TERRAIN_WET[p.terrain ?? "plains"] ?? 0) + LOCAL_WET_NOISE * patchNoise(p.lat, p.lon, day);
}

/** Markens tillstånd i regionen (`wet` kan ersättas med en provins lokala väta). */
export function groundOf(r: RegionWeather, wet = r.wet): Ground {
  if (r.snow >= 3) return "snow";
  if (r.cold && r.climate !== "temperate") return "frozen";
  if (r.weather === "snow" || r.weather === "blizzard") return "frozen";
  if (wet >= 6 && r.climate !== "desert") return "mud";
  return "dry";
}

/** Markens tillstånd i en provins (lokal väta). */
export function groundAt(state: GameState, p: Province): Ground | null {
  const r = weatherAt(state, p);
  return r ? groundOf(r, localWet(state, r, p)) : null;
}

/** Faktor på marschtiden in i provinsen (väder × mark). */
export function weatherMoveFactor(state: GameState, to: Province): number {
  const r = weatherAt(state, to);
  if (!r) return 1;
  return MOVE_WEATHER[r.weather] * MOVE_GROUND[groundOf(r, localWet(state, r, to))];
}

/** Lera i provinsen (motoriserat och pansar fastnar mer). */
export function isMud(state: GameState, p: Province): boolean {
  return groundAt(state, p) === "mud";
}

/** Frusen eller snötäckt mark: floderna är frusna och inget hinder. */
export function riversFrozen(state: GameState, p: Province): boolean {
  const g = groundAt(state, p);
  return g === "frozen" || g === "snow";
}

/** Faktor på anfallarens eld i provinsen. */
export function weatherAttackFactor(state: GameState, province: ProvinceId): number {
  const p = state.provinces[province];
  const r = weatherAt(state, province);
  if (!r) return 1;
  return ATTACK_WEATHER[r.weather] * ATTACK_GROUND[p ? groundOf(r, localWet(state, r, p)) : groundOf(r)];
}

/** Flyguppdragens verkan över platsen (0 = inga uppdrag). */
export function weatherAirFactor(state: GameState, place: ProvinceId): number {
  const r = weatherAt(state, place);
  return r ? AIR_WEATHER[r.weather] : 1;
}

/** Storm i havszonen: halverad upptäckt, inga nya landstigningar, hangarfartygens plan på däck. */
export function stormAt(state: GameState, zone: ProvinceId): boolean {
  const w = weatherAt(state, zone)?.weather;
  return w === "storm" || w === "blizzard";
}

/** Hård vinter på platsen: snöstorm, eller polar/kontinental vinter med snötäckt mark. */
export function harshWinter(state: GameState, place: ProvinceId): boolean {
  const r = weatherAt(state, place);
  if (!r) return false;
  if (r.weather === "blizzard") return true;
  return (r.climate === "polar" || r.climate === "continental") && groundOf(r) === "snow";
}
