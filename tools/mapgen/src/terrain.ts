/**
 * Terräng och floder för kartgeneratorn.
 *
 * Det finns ingen höjddata tillgänglig, så terrängen byggs av:
 *  - Natural Earths bergskedjor (polygoner) → berg eller kuperat,
 *  - några handritade områden (träsk, större skogar),
 *  - barrskog norr om en viss latitud,
 *  - storstäder → stad.
 * Floder kommer från Natural Earths flodlinjer.
 *
 * Varje kartpixel får en terrängklass (för grafiken), och varje provins en terräng
 * (för spelet) utifrån vilken klass som dominerar.
 */
import type { GeoProjection } from "d3-geo";
import type { LonLat } from "./config.js";
import { fillPolygon, Raster, type Ring } from "./raster.js";

/** Terrängklass per pixel (värdet lagras i terrain.png och används av shadern). */
export const TERRAIN_CLASS = { plains: 0, forest: 1, marsh: 2, hills: 3, mountain: 4, desert: 5, jungle: 6 } as const;
/** Prioritet när områden överlappar: högre vinner (berg skriver över skog osv.). */
const PRIORITY = [0, 1, 3, 4, 5, 1, 2];
export type TerrainClass = keyof typeof TERRAIN_CLASS;
export type ProvinceTerrain = TerrainClass | "urban";

export interface TerrainArea {
  note: string;
  terrain: Exclude<TerrainClass, "plains">;
  polygon: LonLat[];
}

export interface TerrainConfig {
  /** Natural Earth-bergskedjor (NAME i geography_regions_polys) som blir berg. */
  mountainRanges: string[];
  /** … som blir kuperat. */
  hillRanges: string[];
  /** Handritade områden. */
  areas: TerrainArea[];
  /** Barrskog norr om denna latitud (där inget annat gäller). */
  forestNorthOfLat: number;
  /** Provinser med en ort med minst så här många invånare blir stad. */
  urbanMinPop: number;
  /** Floder med scalerank ≤ detta ritas. */
  riverDrawMaxScalerank: number;
  /** Floder med scalerank ≤ detta räknas som hinder vid anfall … */
  riverCrossingMaxScalerank: number;
  /** … om de dessutom finns i denna lista (de strategiskt viktiga). */
  riverCrossingNames: string[];
}

type Position = [number, number];
interface Feature {
  properties: Record<string, unknown>;
  geometry:
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] }
    | { type: "LineString"; coordinates: Position[] }
    | { type: "MultiLineString"; coordinates: Position[][] }
    | null;
}

function polygonsOf(f: Feature): Position[][][] {
  if (!f.geometry) return [];
  if (f.geometry.type === "Polygon") return [f.geometry.coordinates];
  if (f.geometry.type === "MultiPolygon") return f.geometry.coordinates;
  return [];
}

/**
 * Bygger en terrängklass per kartpixel (bara land räknas; vatten blir plains/0).
 * `isLand(i)` säger om pixel i är land, `latAt(x, y)` ger latitud.
 */
export function buildTerrainRaster(
  W: number,
  H: number,
  projection: GeoProjection,
  cfg: TerrainConfig,
  regions: Feature[],
  isLand: (i: number) => boolean,
  latAt: (x: number, y: number) => number,
): Uint8Array {
  const raster = new Raster(W, H, 0);

  // 1. Barrskog i norr.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (latAt(x, y) >= cfg.forestNorthOfLat) raster.data[y * W + x] = TERRAIN_CLASS.forest;
    }
  }
  // 2. Områden i stigande prioritet, så att berg skriver över skog osv.
  const fill = (rings: Ring[], cls: number) =>
    fillPolygon(raster, rings, cls, (i) => PRIORITY[raster.data[i]!]! < PRIORITY[cls]!);
  const project = (poly: Position[][]) => poly.map((ring) => ring.map((p) => projection(p) as [number, number]));

  const byClass: [number, Position[][][]][] = [];
  for (const area of cfg.areas) byClass.push([TERRAIN_CLASS[area.terrain], [[area.polygon]]]);
  const found = new Set<string>();
  for (const f of regions) {
    const name = String(f.properties.NAME ?? "");
    if (f.properties.FEATURECLA !== "Range/mtn") continue;
    if (cfg.mountainRanges.includes(name)) byClass.push([TERRAIN_CLASS.mountain, polygonsOf(f)]);
    else if (cfg.hillRanges.includes(name)) byClass.push([TERRAIN_CLASS.hills, polygonsOf(f)]);
    else continue;
    found.add(name);
  }
  for (const n of [...cfg.mountainRanges, ...cfg.hillRanges]) {
    if (!found.has(n)) console.warn(`[mapgen] VARNING: bergskedjan "${n}" finns inte i Natural Earth`);
  }
  byClass.sort((a, b) => a[0] - b[0]);
  for (const [cls, polys] of byClass) for (const poly of polys) fill(project(poly), cls);

  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = isLand(i) ? raster.data[i]! : 0;
  return out;
}

/** Provinsens terräng utifrån andelen pixlar per klass. */
export function classifyProvince(counts: number[], total: number, hasBigCity: boolean): ProvinceTerrain {
  const f = (c: number) => (counts[c] ?? 0) / Math.max(1, total);
  const m = f(TERRAIN_CLASS.mountain), h = f(TERRAIN_CLASS.hills);
  if (m >= 0.35) return "mountain";
  if (hasBigCity) return "urban";
  if (m + h >= 0.35) return "hills";
  if (f(TERRAIN_CLASS.marsh) >= 0.35) return "marsh";
  if (f(TERRAIN_CLASS.jungle) >= 0.45) return "jungle";
  if (f(TERRAIN_CLASS.desert) >= 0.5) return "desert";
  if (f(TERRAIN_CLASS.forest) >= 0.5) return "forest";
  return "plains";
}

// --- Floder ----------------------------------------------------------------

export interface RiverLine {
  name: string;
  /** 1 = stor flod (hinder vid anfall), 2 = mindre (bara grafik). */
  major: boolean;
  /** Platta koordinater [x0, y0, x1, y1, …] i kartpixlar (avrundade). */
  points: number[];
}

/** Douglas–Peucker-förenkling. */
function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length <= 2) return pts;
  const [a, b] = [pts[0]!, pts[pts.length - 1]!];
  let maxD = -1, idx = 0;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

/** Regler för världskartans terräng (se config-world.ts). */
export interface WorldTerrainRules {
  mountainMaxRank: number;
  mountainRanges: string[];
  hillRanges: string[];
  mountainPlateaus: string[];
  desertMaxRank: number;
  notDesert: string[];
  forestBands: [number, number, number, number][];
  areas: TerrainArea[];
}

/**
 * Terräng för hela världen: barrskogsbälten, öknar och bergskedjor från Natural Earth
 * (efter rang), handritade områden (djungel, träsk, skogar). `lonLatAt` ger lon/lat för en pixel.
 */
export function buildWorldTerrainRaster(
  W: number,
  H: number,
  projectRings: (poly: Position[][]) => Ring[][],
  rules: WorldTerrainRules,
  regions: Feature[],
  isLand: (i: number) => boolean,
  lonLatAt: (x: number, y: number) => [number, number],
): Uint8Array {
  const out = new Uint8Array(W * H);
  const raster = { width: W, height: H, data: out } as unknown as Raster;
  // 1. Barrskogsbälten.
  for (let y = 0; y < H; y++) {
    const lat = lonLatAt(0, y)[1];
    const bands = rules.forestBands.filter(([, s, , n]) => lat >= s && lat <= n);
    if (!bands.length) continue;
    for (let x = 0; x < W; x++) {
      const lon = lonLatAt(x, y)[0];
      if (bands.some(([w, , e]) => lon >= w && lon <= e)) out[y * W + x] = TERRAIN_CLASS.forest;
    }
  }
  // 2. Öknar, bergskedjor och handritade områden i stigande prioritet.
  const items: [number, Position[][][]][] = [];
  for (const f of regions) {
    const name = String(f.properties.NAME ?? "");
    const cls = String(f.properties.FEATURECLA ?? "");
    const rank = Number(f.properties.SCALERANK ?? 9);
    if (cls === "Desert" && rank <= rules.desertMaxRank && !rules.notDesert.includes(name)) items.push([TERRAIN_CLASS.desert, polygonsOf(f)]);
    else if (cls === "Plateau" && rules.mountainPlateaus.includes(name)) items.push([TERRAIN_CLASS.mountain, polygonsOf(f)]);
    else if (cls === "Range/mtn") {
      if (rules.mountainRanges.includes(name)) items.push([TERRAIN_CLASS.mountain, polygonsOf(f)]);
      else if (rules.hillRanges.includes(name)) items.push([TERRAIN_CLASS.hills, polygonsOf(f)]);
      else if (rank <= rules.mountainMaxRank) items.push([TERRAIN_CLASS.mountain, polygonsOf(f)]);
      else if (rank === rules.mountainMaxRank + 1) items.push([TERRAIN_CLASS.hills, polygonsOf(f)]);
    }
  }
  for (const a of rules.areas) items.push([TERRAIN_CLASS[a.terrain], [[a.polygon]]]);
  items.sort((a, b) => PRIORITY[a[0]]! - PRIORITY[b[0]]!);
  for (const [cls, polys] of items) {
    for (const poly of polys) {
      for (const rings of projectRings(poly)) {
        fillPolygon(raster, rings, cls, (i) => PRIORITY[out[i]!]! < PRIORITY[cls]!);
      }
    }
  }
  for (let i = 0; i < W * H; i++) if (!isLand(i)) out[i] = 0;
  return out;
}

export function buildRivers(
  features: Feature[],
  projection: GeoProjection,
  cfg: TerrainConfig,
  bbox: [number, number, number, number],
  W: number,
  H: number,
): RiverLine[] {
  const rivers: RiverLine[] = [];
  for (const f of features) {
    if (f.properties.featurecla !== "River" || !f.geometry) continue;
    const rank = Number(f.properties.scalerank ?? 99);
    if (rank > cfg.riverDrawMaxScalerank) continue;
    const lines =
      f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [];
    for (const line of lines) {
      if (!line.some(([x, y]) => x >= bbox[0] - 1 && x <= bbox[2] + 1 && y >= bbox[1] - 1 && y <= bbox[3] + 1)) continue;
      const projected = line.map((p) => projection(p) as [number, number]);
      // Klipp grovt mot kartan (behåll punkter i eller nära bild).
      const inside = projected.filter(([x, y]) => x > -50 && y > -50 && x < W + 50 && y < H + 50);
      if (inside.length < 2) continue;
      // Dela linjen där den hoppar över kartans kant (världskartan går runt).
      const pieces: [number, number][][] = [[]];
      inside.forEach((pt, i) => {
        if (i > 0 && Math.abs(pt[0] - inside[i - 1]![0]) > W / 2) pieces.push([]);
        pieces[pieces.length - 1]!.push(pt);
      });
      for (const piece of pieces) {
        if (piece.length < 2) continue;
        const simple = simplify(piece, 1.2);
        rivers.push({
          name: String(f.properties.name ?? ""),
          major: rank <= cfg.riverCrossingMaxScalerank && cfg.riverCrossingNames.includes(String(f.properties.name ?? "")),
          points: simple.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
        });
      }
    }
  }
  return rivers;
}

function segmentsIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (d === 0) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}

/**
 * Avgör om en stor flod skiljer två grannprovinser åt: om linjen mellan deras mittpunkter
 * korsar en stor flod. (En approximation – exakta flodgränser kan justeras i en editor senare.)
 */
export function riverBetween(rivers: RiverLine[], a: { x: number; y: number }, b: { x: number; y: number }): string | null {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  for (const r of rivers) {
    if (!r.major) continue;
    const p = r.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x1 = p[i]!, y1 = p[i + 1]!, x2 = p[i + 2]!, y2 = p[i + 3]!;
      if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX || Math.max(y1, y2) < minY || Math.min(y1, y2) > maxY) continue;
      if (segmentsIntersect(a.x, a.y, b.x, b.y, x1, y1, x2, y2)) return r.name || "river";
    }
  }
  return null;
}
