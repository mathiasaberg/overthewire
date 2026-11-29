/**
 * mapgen – bygger en provinskarta från Natural Earth (public domain).
 *
 *   pnpm --filter @otw/mapgen gen [kart-id]
 *
 * Utdata i packages/data/maps/<kart-id>/:
 *   provinces.json   – metadata: provinser, grannskap, mittpunkter, tiles, föreslagen ägare 1939
 *   tile_<x>_<y>.png – ID-bitmap. RGB = provinsindex (r + g·256 + b·65536), 0 = vatten.
 *                      Varje tile har 1 px marginal runt om (för gränsdetektering i shadern).
 *   preview.png      – nedskalad förhandsvisning färgad efter ägare (för granskning, ej i spelet).
 *
 * Generatorn är ett startverktyg. När provinserna väl är genererade blir bitmappen + json
 * källan, och finjustering sker i en editor – precis som i Paradox-spelen.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { geoConicConformal, type GeoProjection } from "d3-geo";
import { PNG } from "pngjs";
import { MAPS, type MapConfig } from "./config.js";
import { fillPolygon, Raster, type Ring } from "./raster.js";
import { buildRivers, buildTerrainRaster, classifyProvince, riverBetween, TERRAIN_CLASS } from "./terrain.js";

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, "..", ".cache");
const OUT_ROOT = join(here, "..", "..", "..", "packages", "data", "maps");
const NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";

type Position = [number, number];
interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] } | null;
}

// ---------------------------------------------------------------------------

function log(msg: string) {
  console.log(`[mapgen] ${msg}`);
}

async function loadGeoJson(name: string): Promise<Feature[]> {
  const file = join(CACHE, `${name}.geojson`);
  if (!existsSync(file)) {
    mkdirSync(CACHE, { recursive: true });
    log(`laddar ner ${name} …`);
    const res = await fetch(`${NE_BASE}/${name}.geojson`);
    if (!res.ok) throw new Error(`Kunde inte hämta ${name}: ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return (JSON.parse(readFileSync(file, "utf8")) as { features: Feature[] }).features;
}

function mulberry32(seed: number) {
  let s = seed | 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polygonsOf(f: Feature): Position[][][] {
  if (!f.geometry) return [];
  return f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
}

function lonLatBounds(polys: Position[][][]) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const poly of polys) for (const ring of poly) for (const [x, y] of ring) {
    if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
  }
  return { w, s, e, n };
}

function intersectsBbox(polys: Position[][][], bbox: MapConfig["bbox"], margin = 1) {
  const b = lonLatBounds(polys);
  return !(b.e < bbox[0] - margin || b.w > bbox[2] + margin || b.n < bbox[1] - margin || b.s > bbox[3] + margin);
}

function projectRings(projection: GeoProjection, poly: Position[][]): Ring[] {
  return poly.map((ring) => ring.map((p) => projection(p) as [number, number]));
}

function slugify(name: string): string {
  const special: Record<string, string> = { ł: "l", Ł: "l", ø: "o", Ø: "o", æ: "ae", Æ: "ae", ß: "ss", đ: "d", Đ: "d", ı: "i" };
  return name
    .replace(/[łŁøØæÆßđĐı]/g, (c) => special[c]!)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

const ROMAN = ["", "", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];

// ---------------------------------------------------------------------------

async function main() {
  const mapId = process.argv[2] ?? "baltic_test";
  const cfg = MAPS[mapId];
  if (!cfg) throw new Error(`Okänd karta: ${mapId}. Finns: ${Object.keys(MAPS).join(", ")}`);
  const rand = mulberry32(cfg.seed);

  // --- Projektion ----------------------------------------------------------
  const R = 6371 / cfg.kmPerPixel;
  const base = geoConicConformal()
    .parallels(cfg.projection.parallels)
    .rotate([-cfg.projection.centralMeridian, 0])
    .scale(R)
    .translate([0, 0]);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const [bw, bs, be, bn] = cfg.bbox;
  for (let lon = bw; lon <= be + 1e-9; lon += 0.25) {
    for (const lat of [bs, bn]) {
      const [x, y] = base([lon, lat])!;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  for (let lat = bs; lat <= bn + 1e-9; lat += 0.25) {
    for (const lon of [bw, be]) {
      const [x, y] = base([lon, lat])!;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  const W = Math.ceil(maxX - minX);
  const H = Math.ceil(maxY - minY);
  const translate: [number, number] = [-minX, -minY];
  const projection = base.translate(translate);
  const pxKm2 = cfg.kmPerPixel ** 2;
  log(`karta ${cfg.id}: ${W}×${H} px (${cfg.kmPerPixel} km/px)`);

  // --- Admin-1 → raster ----------------------------------------------------
  const admin = (await loadGeoJson("ne_10m_admin_1_states_provinces")).filter((f) => {
    const a3 = f.properties.adm0_a3 as string;
    return a3 in cfg.countryOwner && intersectsBbox(polygonsOf(f), cfg.bbox);
  });
  log(`${admin.length} admin-1-enheter i regionen`);
  const adminRaster = new Raster(W, H, 0); // 0 = vatten, annars adminindex + 1
  admin.forEach((f, i) => {
    for (const poly of polygonsOf(f)) fillPolygon(adminRaster, projectRings(projection, poly), i + 1);
  });

  // --- Sjöar ---------------------------------------------------------------
  const lakes = (await loadGeoJson("ne_10m_lakes")).filter(
    (f) => Number(f.properties.scalerank ?? 99) <= cfg.maxLakeScalerank && intersectsBbox(polygonsOf(f), cfg.bbox, 0),
  );
  for (const f of lakes) for (const poly of polygonsOf(f)) fillPolygon(adminRaster, projectRings(projection, poly), 0);
  log(`${lakes.length} sjöar utritade`);

  // --- Ägare 1939 ----------------------------------------------------------
  const tags: string[] = [];
  const tagIndex = (t: string) => {
    let i = tags.indexOf(t);
    if (i < 0) i = tags.push(t) - 1;
    return i;
  };
  const adminOwner = admin.map((f) => {
    const key = `${f.properties.adm0_a3}:${f.properties.name}`;
    return tagIndex(cfg.admin1Owner[key] ?? cfg.countryOwner[f.properties.adm0_a3 as string]!);
  });
  const usedAdminKeys = new Set(admin.map((f) => `${f.properties.adm0_a3}:${f.properties.name}`));
  for (const key of Object.keys(cfg.admin1Owner)) {
    if (!usedAdminKeys.has(key)) console.warn(`[mapgen] VARNING: admin1Owner-nyckel matchar inget: ${key}`);
  }

  const owner = new Raster(W, H, -1);
  for (let i = 0; i < W * H; i++) {
    const a = adminRaster.data[i]!;
    if (a > 0) owner.data[i] = adminOwner[a - 1]!;
  }
  for (const o of cfg.overrides) {
    const ring = o.polygon.map((p) => projection(p) as [number, number]);
    const t = tagIndex(o.owner);
    fillPolygon(owner, [ring], t, (idx) => {
      const a = adminRaster.data[idx]!;
      return a > 0 && o.onlyCountries.includes(admin[a - 1]!.properties.adm0_a3 as string);
    });
  }

  // --- Latitud-uppslag för täthetsvikter ------------------------------------
  const GRID = 16;
  const gw = Math.ceil(W / GRID) + 1;
  const gh = Math.ceil(H / GRID) + 1;
  const latGrid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    latGrid[gy * gw + gx] = projection.invert!([gx * GRID, gy * GRID])![1];
  }
  const weightAtLat = (lat: number) =>
    lat < 56 ? 1 : lat < 60 ? 1 - ((lat - 56) / 4) * 0.45 : lat < 64 ? 0.55 - ((lat - 60) / 4) * 0.25 : 0.3;
  const weightAt = (x: number, y: number) => weightAtLat(latGrid[Math.round(y / GRID) * gw + Math.round(x / GRID)]!);

  // --- Sammanhängande komponenter per ägare ---------------------------------
  const comp = new Raster(W, H, -1);
  const compSize: number[] = [];
  const compOwner: number[] = [];
  const queue = new Int32Array(W * H);
  for (let start = 0; start < W * H; start++) {
    if (owner.data[start]! < 0 || comp.data[start]! >= 0) continue;
    const id = compSize.length;
    const o = owner.data[start]!;
    let head = 0, tail = 0;
    queue[tail++] = start;
    comp.data[start] = id;
    while (head < tail) {
      const p = queue[head++]!;
      const x = p % W, y = (p / W) | 0;
      const nbs = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
      for (const q of nbs) {
        if (q >= 0 && comp.data[q] === -1 && owner.data[q] === o) {
          comp.data[q] = id;
          queue[tail++] = q;
        }
      }
    }
    compSize.push(tail);
    compOwner.push(o);
  }
  log(`${compSize.length} landkomponenter`);

  // Pixellista per komponent.
  const compPixels: Int32Array[] = compSize.map((n) => new Int32Array(n));
  const fillPos = new Int32Array(compSize.length);
  for (let i = 0; i < W * H; i++) {
    const c = comp.data[i]!;
    if (c >= 0) compPixels[c]![fillPos[c]!++] = i;
  }

  // --- Dela upp stora komponenter i provinser (viktad k-means) ---------------
  const label = new Raster(W, H, -1);
  const provOwner: number[] = [];
  const targetPx = cfg.targetProvinceKm2 / pxKm2;
  const minIslandPx = cfg.minIslandKm2 / pxKm2;
  const small: number[] = [];

  for (let c = 0; c < compSize.length; c++) {
    const pixels = compPixels[c]!;
    if (pixels.length < minIslandPx) {
      small.push(c);
      continue;
    }
    let sumW = 0;
    for (const p of pixels) sumW += weightAt(p % W, (p / W) | 0);
    const k = Math.max(1, Math.round(sumW / targetPx));
    const baseLabel = provOwner.length;
    for (let i = 0; i < k; i++) provOwner.push(compOwner[c]!);
    if (k === 1) {
      for (const p of pixels) label.data[p] = baseLabel;
      continue;
    }
    partition(pixels, k, baseLabel);
  }

  function partition(pixels: Int32Array, k: number, baseLabel: number) {
    // Urval för Lloyd-iterationerna.
    const stride = Math.max(1, Math.ceil(pixels.length / 150_000));
    const sx: number[] = [], sy: number[] = [], sw: number[] = [];
    for (let i = 0; i < pixels.length; i += stride) {
      const p = pixels[i]!;
      const x = p % W, y = (p / W) | 0;
      sx.push(x); sy.push(y); sw.push(weightAt(x, y));
    }
    const n = sx.length;
    // k-means++ (seedad).
    const cx = new Float64Array(k), cy = new Float64Array(k);
    const d2 = new Float64Array(n).fill(Infinity);
    let first = Math.floor(rand() * n);
    cx[0] = sx[first]!; cy[0] = sy[first]!;
    for (let j = 1; j < k; j++) {
      let total = 0;
      for (let i = 0; i < n; i++) {
        const dx = sx[i]! - cx[j - 1]!, dy = sy[i]! - cy[j - 1]!;
        const d = dx * dx + dy * dy;
        if (d < d2[i]!) d2[i] = d;
        total += d2[i]! * sw[i]!;
      }
      let r = rand() * total;
      let pick = n - 1;
      for (let i = 0; i < n; i++) {
        r -= d2[i]! * sw[i]!;
        if (r <= 0) { pick = i; break; }
      }
      cx[j] = sx[pick]!; cy[j] = sy[pick]!;
    }
    // Lloyd.
    const assign = new Int32Array(n);
    for (let iter = 0; iter < 25; iter++) {
      const ax = new Float64Array(k), ay = new Float64Array(k), aw = new Float64Array(k);
      for (let i = 0; i < n; i++) {
        let best = 0, bd = Infinity;
        for (let j = 0; j < k; j++) {
          const dx = sx[i]! - cx[j]!, dy = sy[i]! - cy[j]!;
          const d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = j; }
        }
        assign[i] = best;
        ax[best] = ax[best]! + sx[i]! * sw[i]!;
        ay[best] = ay[best]! + sy[i]! * sw[i]!;
        aw[best] = aw[best]! + sw[i]!;
      }
      for (let j = 0; j < k; j++) if (aw[j]! > 0) { cx[j] = ax[j]! / aw[j]!; cy[j] = ay[j]! / aw[j]!; }
    }
    // Full tilldelning.
    for (const p of pixels) {
      const x = p % W, y = (p / W) | 0;
      let best = 0, bd = Infinity;
      for (let j = 0; j < k; j++) {
        const dx = x - cx[j]!, dy = y - cy[j]!;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = j; }
      }
      label.data[p] = baseLabel + best;
    }
    makeContiguous(pixels, baseLabel, k);
  }

  /** Behåll bara den största sammanhängande delen av varje provins; resten fylls från grannar. */
  function makeContiguous(pixels: Int32Array, baseLabel: number, k: number) {
    const visited = new Map<number, number>(); // pixel → delkomponent
    const partSizes: number[] = [];
    const partLabel: number[] = [];
    for (const start of pixels) {
      if (visited.has(start)) continue;
      const l = label.data[start]!;
      const part = partSizes.length;
      let head = 0, tail = 0;
      queue[tail++] = start;
      visited.set(start, part);
      while (head < tail) {
        const p = queue[head++]!;
        const x = p % W, y = (p / W) | 0;
        const nbs = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
        for (const q of nbs) {
          if (q >= 0 && !visited.has(q) && label.data[q] === l) {
            visited.set(q, part);
            queue[tail++] = q;
          }
        }
      }
      partSizes.push(tail);
      partLabel.push(l);
    }
    const largest = new Map<number, number>();
    partSizes.forEach((size, part) => {
      const l = partLabel[part]!;
      const cur = largest.get(l);
      if (cur === undefined || size > partSizes[cur]!) largest.set(l, part);
    });
    let orphans = 0;
    for (const p of pixels) {
      const part = visited.get(p)!;
      if (largest.get(partLabel[part]!) !== part) { label.data[p] = -2; orphans++; }
    }
    // Fyll föräldralösa pixlar från grannar (BFS i omgångar).
    while (orphans > 0) {
      let changed = 0;
      for (const p of pixels) {
        if (label.data[p] !== -2) continue;
        const x = p % W, y = (p / W) | 0;
        const nbs = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
        for (const q of nbs) {
          const lq = q >= 0 ? label.data[q]! : -1;
          if (lq >= baseLabel && lq < baseLabel + k) { label.data[p] = lq; orphans--; changed++; break; }
        }
      }
      if (changed === 0) break;
    }
  }

  // --- Små öar: anslut till närmaste provins med samma ägare ----------------
  const centroidOf = (l: number) => provCentroid[l]!;
  const provSum = provOwner.map(() => ({ x: 0, y: 0, n: 0 }));
  for (let i = 0; i < W * H; i++) {
    const l = label.data[i]!;
    if (l >= 0) { provSum[l]!.x += i % W; provSum[l]!.y += (i / W) | 0; provSum[l]!.n++; }
  }
  const provCentroid = provSum.map((s) => ({ x: s.x / s.n, y: s.y / s.n }));
  let attached = 0;
  for (const c of small) {
    const pixels = compPixels[c]!;
    const p0 = pixels[0]!;
    const x0 = p0 % W, y0 = (p0 / W) | 0;
    let best = -1, bd = Infinity;
    provOwner.forEach((o, l) => {
      if (o !== compOwner[c]) return;
      const cc = centroidOf(l);
      const d = (cc.x - x0) ** 2 + (cc.y - y0) ** 2;
      if (d < bd) { bd = d; best = l; }
    });
    if (best < 0) {
      best = provOwner.push(compOwner[c]!) - 1;
      provCentroid.push({ x: x0, y: y0 });
    } else attached++;
    for (const p of pixels) label.data[p] = best;
  }
  log(`${provOwner.length} provinser (${attached} småöar anslutna)`);

  // --- Terräng --------------------------------------------------------------
  const regions = await loadGeoJson("ne_10m_geography_regions_polys");
  const latAt = (x: number, y: number) => latGrid[Math.round(y / GRID) * gw + Math.round(x / GRID)]!;
  const terrainPx = buildTerrainRaster(W, H, projection, cfg.terrain, regions as never, (i) => label.data[i]! >= 0, latAt);
  log("terrängraster klart");

  // --- Statistik per provins -----------------------------------------------
  const P = provOwner.length;
  const stats = Array.from({ length: P }, () => ({
    n: 0, sx: 0, sy: 0, mainN: 0, msx: 0, msy: 0,
    minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity,
    admins: new Map<number, number>(), coastal: false, terrain: [0, 0, 0, 0, 0],
  }));
  const neighborSets = Array.from({ length: P }, () => new Set<number>());
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = label.data[i]!;
      if (l < 0) continue;
      const s = stats[l]!;
      s.n++; s.sx += x; s.sy += y;
      const tc = terrainPx[i]!;
      s.terrain[tc] = (s.terrain[tc] ?? 0) + 1;
      if (compSize[comp.data[i]!]! >= minIslandPx) { s.mainN++; s.msx += x; s.msy += y; }
      if (x < s.minX) s.minX = x; if (x > s.maxX) s.maxX = x;
      if (y < s.minY) s.minY = y; if (y > s.maxY) s.maxY = y;
      const a = adminRaster.data[i]!;
      s.admins.set(a, (s.admins.get(a) ?? 0) + 1);
      if (x + 1 < W) {
        const r = label.data[i + 1]!;
        if (r >= 0 && r !== l) { neighborSets[l]!.add(r); neighborSets[r]!.add(l); }
        else if (r < 0) s.coastal = true;
      }
      if (y + 1 < H) {
        const d = label.data[i + W]!;
        if (d >= 0 && d !== l) { neighborSets[l]!.add(d); neighborSets[d]!.add(l); }
        else if (d < 0) s.coastal = true;
      }
      if ((x > 0 && label.data[i - 1]! < 0) || (y > 0 && label.data[i - W]! < 0)) s.coastal = true;
    }
  }

  // --- Namn från orter -----------------------------------------------------
  const places = (await loadGeoJson("ne_10m_populated_places_simple"))
    .filter((f) => {
      const lon = Number(f.properties.longitude), lat = Number(f.properties.latitude);
      return lon >= bw && lon <= be && lat >= bs && lat <= bn;
    })
    .sort((a, b) => Number(b.properties.pop_max) - Number(a.properties.pop_max));
  const provPlaces: { name: string; lon: number; lat: number; pop: number }[][] = Array.from({ length: P }, () => []);
  for (const f of places) {
    const [x, y] = projection([Number(f.properties.longitude), Number(f.properties.latitude)])!;
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
    const l = label.data[yi * W + xi]!;
    if (l < 0) continue;
    const key = `${f.properties.adm0_a3}:${f.properties.name}`;
    provPlaces[l]!.push({
      name: cfg.placeNames[key] ?? String(f.properties.name),
      lon: Number(f.properties.longitude),
      lat: Number(f.properties.latitude),
      pop: Number(f.properties.pop_max ?? 0),
    });
  }

  const usedNames = new Set<string>();
  const usedIds = new Set<string>();
  const provinces = stats.map((s, l) => {
    let name: string | undefined;
    let capital: { lon: number; lat: number; pop: number } | undefined;
    for (const pl of provPlaces[l]!) {
      if (!usedNames.has(pl.name)) { name = pl.name; capital = pl; break; }
    }
    if (!name) {
      const topAdmin = [...s.admins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
      const adminName = topAdmin > 0 ? String(admin[topAdmin - 1]!.properties.name) : "Unknown";
      name = adminName;
      for (let n = 2; usedNames.has(name); n++) name = `${adminName}${ROMAN[n] ?? ` ${n}`}`;
    }
    usedNames.add(name);
    let id = slugify(name) || `p${l}`;
    for (let n = 2; usedIds.has(id); n++) id = `${slugify(name)}_${n}`;
    usedIds.add(id);

    // Mittpunkt: huvudstadens position om den finns, annars tyngdpunkt (för fastlandsdelen).
    let cx = s.mainN > 0 ? s.msx / s.mainN : s.sx / s.n;
    let cy = s.mainN > 0 ? s.msy / s.mainN : s.sy / s.n;
    if (capital) {
      const [px, py] = projection([capital.lon, capital.lat])!;
      cx = px; cy = py;
    } else if (label.get(Math.round(cx), Math.round(cy)) !== l) {
      // Tyngdpunkten hamnade utanför (konkav form) – ta närmaste egna pixel.
      let bd = Infinity, bx = cx, by = cy;
      const step = Math.max(1, Math.floor(Math.sqrt(s.n) / 60));
      for (let y = s.minY; y <= s.maxY; y += step) for (let x = s.minX; x <= s.maxX; x += step) {
        if (label.data[y * W + x] !== l) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < bd) { bd = d; bx = x; by = y; }
      }
      cx = bx; cy = by;
    }
    const topAdmins = [...s.admins.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .filter(([a]) => a > 0)
      .map(([a]) => `${admin[a - 1]!.properties.adm0_a3}:${admin[a - 1]!.properties.name}`);
    return {
      label: l,
      id,
      name,
      owner: tags[provOwner[l]!]!,
      areaKm2: Math.round(s.n * pxKm2),
      cityPop: capital?.pop ?? 0,
      x: Math.round(cx),
      y: Math.round(cy),
      bbox: [s.minX, s.minY, s.maxX, s.maxY] as [number, number, number, number],
      coastal: s.coastal,
      terrain: classifyProvince(s.terrain, s.n, provPlaces[l]!.some((pl) => pl.pop >= cfg.terrain.urbanMinPop)),
      source: topAdmins,
    };
  });

  // Stabil ordning: index efter id. Index 0 är reserverat för vatten.
  provinces.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const labelToIndex = new Int32Array(P);
  provinces.forEach((p, i) => (labelToIndex[p.label] = i + 1));

  const out = join(OUT_ROOT, cfg.id);
  mkdirSync(out, { recursive: true });

  // --- Tiles ---------------------------------------------------------------
  const T = cfg.tileSize;
  const tilesX = Math.ceil(W / T), tilesY = Math.ceil(H / T);
  const tiles: { x: number; y: number; file: string; ox: number; oy: number; w: number; h: number }[] = [];
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      // Tile täcker [tx*T, tx*T+T) med 1 px marginal runt om.
      const ox = tx * T - 1, oy = ty * T - 1;
      const w = Math.min(T, W - tx * T) + 2, h = Math.min(T, H - ty * T) + 2;
      const png = new PNG({ width: w, height: h });
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const gx = Math.min(W - 1, Math.max(0, ox + x));
          const gy = Math.min(H - 1, Math.max(0, oy + y));
          const l = label.data[gy * W + gx]!;
          const idx = l >= 0 ? labelToIndex[l]! : 0;
          const o = (y * w + x) * 4;
          png.data[o] = idx & 255;
          png.data[o + 1] = (idx >> 8) & 255;
          png.data[o + 2] = (idx >> 16) & 255;
          png.data[o + 3] = 255;
        }
      }
      const file = `tile_${tx}_${ty}.png`;
      writeFileSync(join(out, file), PNG.sync.write(png, { colorType: 6 }));
      tiles.push({ x: tx, y: ty, file, ox, oy, w, h });
    }
  }
  log(`${tiles.length} tiles à ${T}px`);

  // --- provinces.json --------------------------------------------------------
  // --- Floder -------------------------------------------------------------------
  const rivers = buildRivers((await loadGeoJson("ne_10m_rivers_lake_centerlines")) as never, projection, cfg.terrain, cfg.bbox, W, H);
  const byLabel = new Map(provinces.map((p) => [p.label, p]));
  const riverNeighbors = new Map<number, Set<string>>();
  for (const p of provinces) {
    for (const nl of neighborSets[p.label]!) {
      if (nl < p.label) continue;
      const q = byLabel.get(nl)!;
      if (riverBetween(rivers, p, q)) {
        (riverNeighbors.get(p.label) ?? riverNeighbors.set(p.label, new Set()).get(p.label)!).add(q.id);
        (riverNeighbors.get(q.label) ?? riverNeighbors.set(q.label, new Set()).get(q.label)!).add(p.id);
      }
    }
  }
  writeFileSync(join(out, "rivers.json"), JSON.stringify({ rivers }));
  log(`${rivers.length} flodlinjer, ${[...riverNeighbors.values()].reduce((s, v) => s + v.size, 0) / 2} flodgränser mellan provinser`);

  // --- Terrängtextur (1/4 upplösning, R = terrängklass) ---------------------------
  const TS = 4;
  const tw = Math.ceil(W / TS), th = Math.ceil(H / TS);
  const tpng = new PNG({ width: tw, height: th });
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const gx = Math.min(W - 1, x * TS + 2), gy = Math.min(H - 1, y * TS + 2);
    const o = (y * tw + x) * 4;
    tpng.data[o] = terrainPx[gy * W + gx]!;
    tpng.data[o + 1] = 0;
    tpng.data[o + 2] = 0;
    tpng.data[o + 3] = 255;
  }
  writeFileSync(join(out, "terrain.png"), PNG.sync.write(tpng));
  const terrainCount = new Map<string, number>();
  for (const p of provinces) terrainCount.set(p.terrain, (terrainCount.get(p.terrain) ?? 0) + 1);
  log(`terräng: ${[...terrainCount.entries()].map(([t, n]) => `${t} ${n}`).join(", ")}`);

  const json = {
    id: cfg.id,
    name: cfg.name,
    generatedBy: "tools/mapgen",
    source: "Natural Earth 10m (public domain): admin-1, lakes, populated places",
    width: W,
    height: H,
    kmPerPixel: cfg.kmPerPixel,
    projection: { type: "conicConformal", ...cfg.projection, scale: R, translate, bbox: cfg.bbox },
    tileSize: T,
    tiles,
    terrainTexture: { file: "terrain.png", scale: TS, classes: Object.keys(TERRAIN_CLASS) },
    owners: tags,
    provinces: provinces.map((p, i) => ({
      index: i + 1,
      id: p.id,
      name: p.name,
      owner1939: p.owner,
      areaKm2: p.areaKm2,
      /** Invånare i provinsens största ort (som provinsen är uppkallad efter), 0 om ingen. */
      cityPop: p.cityPop,
      x: p.x,
      y: p.y,
      bbox: p.bbox,
      coastal: p.coastal,
      neighbors: [...neighborSets[p.label]!].map((l) => provinces.find((q) => q.label === l)!.id).sort(),
      terrain: p.terrain,
      riverNeighbors: [...(riverNeighbors.get(p.label) ?? [])].sort(),
      source: p.source,
    })),
  };
  writeFileSync(join(out, "provinces.json"), JSON.stringify(json, null, 1));

  // --- Förhandsvisning -----------------------------------------------------
  const S = 4;
  const pw = Math.ceil(W / S), ph = Math.ceil(H / S);
  const preview = new PNG({ width: pw, height: ph });
  const ownerColor = tags.map((_, i) => {
    const h = (i * 137.508) % 360;
    const c = (n: number) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (0.62 - 0.22 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [c(0), c(8), c(4)];
  });
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const gx = Math.min(W - 1, x * S), gy = Math.min(H - 1, y * S);
    const l = label.data[gy * W + gx]!;
    const o = (y * pw + x) * 4;
    let rgb = [70, 95, 110];
    if (l >= 0) {
      rgb = ownerColor[provOwner[l]!]!;
      const r = gx + S < W ? label.data[gy * W + gx + S]! : l;
      const d = gy + S < H ? label.data[(gy + S) * W + gx]! : l;
      if (r !== l || d !== l) {
        const otherOwner = (v: number) => v >= 0 && provOwner[v] !== provOwner[l];
        rgb = otherOwner(r) || otherOwner(d) ? [20, 20, 20] : rgb.map((v) => v * 0.7);
      }
    }
    preview.data[o] = rgb[0]!; preview.data[o + 1] = rgb[1]!; preview.data[o + 2] = rgb[2]!; preview.data[o + 3] = 255;
  }
  writeFileSync(join(out, "preview.png"), PNG.sync.write(preview));

  // --- Sammanfattning --------------------------------------------------------
  const byOwner = new Map<string, number>();
  for (const p of provinces) byOwner.set(p.owner, (byOwner.get(p.owner) ?? 0) + 1);
  log(`provinser per ägare: ${[...byOwner.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(", ")}`);
  const lonely = json.provinces.filter((p) => p.neighbors.length === 0).map((p) => p.name);
  if (lonely.length) log(`provinser utan landgrannar (öar): ${lonely.join(", ")}`);
  log(`klart → ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
