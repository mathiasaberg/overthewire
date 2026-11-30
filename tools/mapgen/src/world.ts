/**
 * mapgen för hela världen.
 *
 *   pnpm --filter @otw/mapgen gen:world
 *
 * Skillnader mot regionkartorna (main.ts):
 *  - Millers cylindriska projektion. Kartan går runt i öst–väst: pixel x = W − 1 gränsar till x = 0.
 *  - Provinsstorleken styrs av täthetsnivåer (S/A/B/C) i stället för en enda målstorlek.
 *  - Haven delas i havszoner (egna provinser med kind = "sea") som namnges från Natural Earth.
 *  - Uppdelningen är en viktad k-means med rutnätssökning, så att den klarar ~70 miljoner pixlar.
 *  - Gränslinjer (borders.json) och en översikt i låg upplösning (overview.png) räknas ut här,
 *    så att klienten inte behöver hela provinsrastret i minnet.
 *
 * Utdata i packages/data/maps/world/: provinces.json, tile_*.png, overview.png, terrain.png,
 * rivers.json, borders.json, preview.png.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { world as cfg, type Tier } from "./config-world.js";
import { fillPolygon, Raster, type Ring } from "./raster.js";
import { buildRivers, buildWorldTerrainRaster, classifyProvince, riverBetween, TERRAIN_CLASS } from "./terrain.js";

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, "..", ".cache");
const OUT_ROOT = join(here, "..", "..", "..", "packages", "data", "maps");
const NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";
const EARTH_KM = 6371;

type Position = [number, number];
interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] } | null;
}

const t0 = Date.now();
function log(msg: string) {
  console.log(`[mapgen ${((Date.now() - t0) / 1000).toFixed(1)}s] ${msg}`);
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

const ROMAN = ["", "", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X", " XI", " XII", " XIII", " XIV", " XV"];
const TIER_INDEX: Record<Tier, number> = { S: 0, A: 1, B: 2, C: 3 };
const TIERS: Tier[] = ["S", "A", "B", "C"];

async function main() {
  const rand = mulberry32(cfg.seed);

  // --- Projektion (Miller, går runt) ---------------------------------------------
  const W = cfg.width;
  const R = W / (2 * Math.PI);
  const millerY = (latDeg: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * ((latDeg * Math.PI) / 180)));
  const yTop = millerY(cfg.latMax), yBot = millerY(cfg.latMin);
  const H = Math.ceil(R * (yTop - yBot));
  const project = (lon: number, lat: number): [number, number] => [((lon + 180) / 360) * W, (yTop - millerY(lat)) * R];
  const latAtY = (y: number) => {
    const m = yTop - y / R;
    return ((2.5 * Math.atan(Math.exp(0.8 * m)) - 0.625 * Math.PI) * 180) / Math.PI;
  };
  const lonAtX = (x: number) => (x / W) * 360 - 180;
  const rowLat = new Float64Array(H);
  const rowArea = new Float64Array(H); // km² per pixel
  const dLon = (2 * Math.PI) / W;
  for (let y = 0; y < H; y++) {
    rowLat[y] = latAtY(y + 0.5);
    const dLat = Math.abs(latAtY(y) - latAtY(y + 1)) * (Math.PI / 180);
    rowArea[y] = EARTH_KM * dLon * Math.cos((rowLat[y]! * Math.PI) / 180) * EARTH_KM * dLat;
  }
  /** Km per pixel i x-led på raden (för avstånd). */
  const kmPerPxX = (y: number) => (EARTH_KM * dLon * Math.cos((rowLat[Math.max(0, Math.min(H - 1, y | 0))]! * Math.PI) / 180));
  const kmPerPxAt50 = EARTH_KM * dLon * Math.cos((50 * Math.PI) / 180);
  log(`världskarta ${W}×${H} px (${(EARTH_KM * dLon).toFixed(2)} km/px vid ekvatorn, ${kmPerPxAt50.toFixed(2)} vid 50°N)`);

  /**
   * Projicerar en polygon. Ringar som korsar datumlinjen "rullas ut" så att de blir
   * sammanhängande; om de då sticker ut utanför kartan ritas de en gång till, förskjutna.
   */
  const projectPoly = (poly: Position[][]): Ring[][] => {
    let minX = Infinity, maxX = -Infinity;
    const rings = poly.map((ring) => {
      let prevLon = ring[0]?.[0] ?? 0;
      return ring.map(([lon0, lat]) => {
        let lon = lon0;
        while (lon - prevLon > 180) lon -= 360;
        while (lon - prevLon < -180) lon += 360;
        prevLon = lon;
        const p = project(lon, lat);
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        return p;
      });
    });
    const out: Ring[][] = [rings];
    const shift = (dx: number) => rings.map((r) => r.map(([x, y]) => [x + dx, y] as [number, number]));
    if (minX < 0) out.push(shift(W));
    if (maxX > W) out.push(shift(-W));
    return out;
  };
  const fill = (target: Raster, poly: Position[][], value: number, shouldWrite?: (i: number) => boolean) => {
    for (const rings of projectPoly(poly)) fillPolygon(target, rings, value, shouldWrite);
  };

  // Grannar med wrap i x (4-grannskap). Skriver in i `nb`, -1 = utanför kartan.
  const nb = new Int32Array(4);
  const neighbors4 = (p: number) => {
    const x = p % W;
    nb[0] = x > 0 ? p - 1 : p + W - 1;
    nb[1] = x < W - 1 ? p + 1 : p - W + 1;
    nb[2] = p >= W ? p - W : -1;
    nb[3] = p + W < W * H ? p + W : -1;
    return nb;
  };
  const wrapDx = (dx: number) => (dx > W / 2 ? dx - W : dx < -W / 2 ? dx + W : dx);

  // --- Admin-1 → raster ------------------------------------------------------------
  const allAdmin = await loadGeoJson("ne_10m_admin_1_states_provinces");
  const admin = allAdmin.filter((f) => (f.properties.adm0_a3 as string) in cfg.countryOwner);
  const missing = new Set(allAdmin.map((f) => f.properties.adm0_a3 as string).filter((a) => !(a in cfg.countryOwner)));
  if (missing.size) log(`land utan ägare (utelämnas): ${[...missing].sort().join(", ")}`);
  const adminRaster = new Raster(W, H, 0); // 0 = hav, -1 = sjö, annars adminindex + 1
  admin.forEach((f, i) => {
    for (const poly of polygonsOf(f)) fill(adminRaster, poly, i + 1);
  });
  log(`${admin.length} admin-1-enheter rastrerade`);
  const lakes = (await loadGeoJson("ne_10m_lakes")).filter((f) => Number(f.properties.scalerank ?? 99) <= cfg.maxLakeScalerank);
  for (const f of lakes) for (const poly of polygonsOf(f)) fill(adminRaster, poly, -1);
  log(`${lakes.length} sjöar`);

  // --- Ägare 1939 --------------------------------------------------------------------
  const tags: string[] = [];
  const tagIndex = (t: string) => {
    let i = tags.indexOf(t);
    if (i < 0) i = tags.push(t) - 1;
    return i;
  };
  const adminKeys = admin.map((f) => `${f.properties.adm0_a3}:${f.properties.name}`);
  const adminOwner = admin.map((f, i) => tagIndex(cfg.admin1Owner[adminKeys[i]!] ?? cfg.countryOwner[f.properties.adm0_a3 as string]!));
  const usedKeys = new Set(adminKeys);
  for (const key of Object.keys(cfg.admin1Owner)) if (!usedKeys.has(key)) console.warn(`[mapgen] VARNING: admin1Owner-nyckel matchar inget: ${key}`);

  // cls: ägarindex (≥ 0) för land, -2 för hav, -1 för sjö/tomrum.
  const cls = new Raster(W, H, -1);
  for (let i = 0; i < W * H; i++) {
    const a = adminRaster.data[i]!;
    cls.data[i] = a > 0 ? adminOwner[a - 1]! : a === 0 ? -2 : -1;
  }
  for (const o of cfg.overrides) {
    const t = tagIndex(o.owner);
    fill(cls, [o.polygon], t, (idx) => {
      const a = adminRaster.data[idx]!;
      return a > 0 && o.onlyCountries.includes(admin[a - 1]!.properties.adm0_a3 as string);
    });
  }

  // --- Täthetsnivåer -----------------------------------------------------------------
  const tierRaster = new Raster(W, H, TIER_INDEX.C);
  for (const tier of ["B", "A", "S"] as const) {
    for (const area of cfg.tiers.filter((a) => a.tier === tier)) fill(tierRaster, [area.polygon], TIER_INDEX[tier]);
  }
  // Öppet hav: avstånd till land (BFS i pixlar, med wrap).
  const queue = new Int32Array(W * H);
  const dist = new Uint16Array(W * H).fill(65535);
  {
    let head = 0, tail = 0;
    for (let i = 0; i < W * H; i++) if (cls.data[i]! >= 0) { dist[i] = 0; queue[tail++] = i; }
    while (head < tail) {
      const p = queue[head++]!;
      const d = dist[p]! + 1;
      for (const q of neighbors4(p)) if (q >= 0 && dist[q]! > d) { dist[q] = d; queue[tail++] = q; }
    }
  }
  const tierAt = (p: number, sea: boolean): Tier => {
    if (sea && dist[p]! * kmPerPxX((p / W) | 0) > cfg.openOceanKm) return "C";
    return TIERS[tierRaster.data[p]!]!;
  };
  // Målstorleken jämnas ut över ett grovt rutnät (log-skala, lådfilter), så att övergångarna
  // mellan nivåerna blir mjuka i stället för tvära kanter.
  const CG = 32, cgw = Math.ceil(W / CG), cgh = Math.ceil(H / CG), BLUR = 4;
  const smoothTargets = (sea: boolean) => {
    const raw = new Float64Array(cgw * cgh);
    for (let cy = 0; cy < cgh; cy++) for (let cx = 0; cx < cgw; cx++) {
      const p = Math.min(H - 1, cy * CG + CG / 2) * W + Math.min(W - 1, cx * CG + CG / 2);
      raw[cy * cgw + cx] = Math.log((sea ? cfg.seaTarget : cfg.landTarget)[tierAt(p, sea)]);
    }
    const tmp = new Float64Array(cgw * cgh), outArr = new Float64Array(cgw * cgh);
    for (let cy = 0; cy < cgh; cy++) for (let cx = 0; cx < cgw; cx++) {
      let sum = 0;
      for (let d = -BLUR; d <= BLUR; d++) sum += raw[cy * cgw + (((cx + d) % cgw) + cgw) % cgw]!;
      tmp[cy * cgw + cx] = sum / (2 * BLUR + 1);
    }
    for (let cy = 0; cy < cgh; cy++) for (let cx = 0; cx < cgw; cx++) {
      let sum = 0, n = 0;
      for (let d = -BLUR; d <= BLUR; d++) { const yy = cy + d; if (yy < 0 || yy >= cgh) continue; sum += tmp[yy * cgw + cx]!; n++; }
      outArr[cy * cgw + cx] = Math.exp(sum / n);
    }
    return outArr;
  };
  const landT = smoothTargets(false), seaT = smoothTargets(true);
  const targetAt = (p: number, sea: boolean) => {
    const c = Math.min(cgh - 1, ((p / W) | 0) / CG | 0) * cgw + Math.min(cgw - 1, ((p % W) / CG) | 0);
    return (sea ? seaT : landT)[c]!;
  };

  // --- Komponenter (sammanhängande områden med samma klass) --------------------------
  const comp = new Raster(W, H, -1);
  const compSize: number[] = [];
  const compCls: number[] = [];
  const findComponents = (want: (c: number) => boolean) => {
    const first = compSize.length;
    for (let start = 0; start < W * H; start++) {
      const c = cls.data[start]!;
      if (!want(c) || comp.data[start]! >= 0) continue;
      const id = compSize.length;
      let head = 0, tail = 0;
      queue[tail++] = start;
      comp.data[start] = id;
      while (head < tail) {
        const p = queue[head++]!;
        for (const q of neighbors4(p)) {
          if (q >= 0 && comp.data[q] === -1 && cls.data[q] === c) { comp.data[q] = id; queue[tail++] = q; }
        }
      }
      compSize.push(tail);
      compCls.push(c);
    }
    return first;
  };
  const pixelsOf = (from: number, to: number) => {
    const arr: Int32Array[] = [];
    for (let c = from; c < to; c++) arr.push(new Int32Array(compSize[c]!));
    const pos = new Int32Array(to - from);
    for (let i = 0; i < W * H; i++) {
      const c = comp.data[i]! - from;
      if (c >= 0 && c < to - from) arr[c]![pos[c]!++] = i;
    }
    return { get: (c: number) => arr[c - from]!, clear: () => (arr.length = 0) };
  };

  // --- Uppdelning: viktad k-means med rutnätssökning (centroidal Voronoi) -------------
  const label = new Raster(W, H, -1);
  const scratch = new Int32Array(W * H);
  const G = 64;
  const gw = Math.ceil(W / G), gh = Math.ceil(H / G);

  function makeGrid(cx: Float64Array, cy: Float64Array) {
    const head = new Int32Array(gw * gh).fill(-1);
    const next = new Int32Array(cx.length);
    for (let j = 0; j < cx.length; j++) {
      const c = Math.min(gh - 1, Math.max(0, Math.floor(cy[j]! / G))) * gw + (((Math.floor(cx[j]! / G) % gw) + gw) % gw);
      next[j] = head[c]!;
      head[c] = j;
    }
    return (x: number, y: number) => {
      const gx = Math.floor(x / G), gy = Math.floor(y / G);
      let best = -1, bd = Infinity;
      for (let r = 0; r < Math.max(gw, gh); r++) {
        for (let dy = -r; dy <= r; dy++) {
          const yy = gy + dy;
          if (yy < 0 || yy >= gh) continue;
          const step = Math.abs(dy) === r ? 1 : 2 * r;
          for (let dx = -r; dx <= r; dx += step || 1) {
            const xx = (((gx + dx) % gw) + gw) % gw;
            for (let j = head[yy * gw + xx]!; j >= 0; j = next[j]!) {
              const ddx = wrapDx(x - cx[j]!), ddy = y - cy[j]!;
              const d = ddx * ddx + ddy * ddy;
              if (d < bd) { bd = d; best = j; }
            }
          }
        }
        if (best >= 0 && bd <= (r * G) * (r * G)) break;
      }
      return best;
    };
  }

  function partition(pixels: Int32Array, k: number, base: number, sea: boolean) {
    const n0 = pixels.length;
    const stride = Math.max(1, Math.ceil(n0 / 200_000));
    const sx: number[] = [], sy: number[] = [], sw: number[] = [], sd: number[] = [];
    for (let i = 0; i < n0; i += stride) {
      const p = pixels[i]!;
      const y = (p / W) | 0;
      const d = rowArea[y]! / targetAt(p, sea); // önskad fröntäthet
      sx.push(p % W); sy.push(y); sd.push(d); sw.push(d * d);
    }
    const n = sx.length;
    // Startfrön: slumpvis viktat efter önskad täthet.
    const cum = new Float64Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) cum[i] = acc += sd[i]!;
    const cx = new Float64Array(k), cy = new Float64Array(k);
    for (let j = 0; j < k; j++) {
      const r = rand() * acc;
      let lo = 0, hi = n - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid]! < r) lo = mid + 1; else hi = mid; }
      cx[j] = sx[lo]! + rand() - 0.5; cy[j] = sy[lo]! + rand() - 0.5;
    }
    // Lloyd: x som cirkulärt medelvärde (kartan går runt).
    for (let iter = 0; iter < 16; iter++) {
      const nearest = makeGrid(cx, cy);
      const ac = new Float64Array(k), as = new Float64Array(k), ay = new Float64Array(k), aw = new Float64Array(k);
      for (let i = 0; i < n; i++) {
        const j = nearest(sx[i]!, sy[i]!);
        const a = (2 * Math.PI * sx[i]!) / W, w = sw[i]!;
        ac[j] = ac[j]! + w * Math.cos(a); as[j] = as[j]! + w * Math.sin(a);
        ay[j] = ay[j]! + w * sy[i]!; aw[j] = aw[j]! + w;
      }
      for (let j = 0; j < k; j++) {
        if (aw[j]! <= 0) continue;
        cx[j] = ((((Math.atan2(as[j]!, ac[j]!) * W) / (2 * Math.PI)) % W) + W) % W;
        cy[j] = ay[j]! / aw[j]!;
      }
    }
    const nearest = makeGrid(cx, cy);
    for (const p of pixels) label.data[p] = base + nearest(p % W, (p / W) | 0);
    makeContiguous(pixels, base, k);
  }

  /** Behåll bara den största sammanhängande delen av varje provins; resten fylls från grannar. */
  function makeContiguous(pixels: Int32Array, base: number, k: number) {
    for (const p of pixels) scratch[p] = -1;
    const partSize: number[] = [], partLabel: number[] = [];
    for (const start of pixels) {
      if (scratch[start] !== -1) continue;
      const l = label.data[start]!;
      const part = partSize.length;
      let head = 0, tail = 0;
      queue[tail++] = start;
      scratch[start] = part;
      while (head < tail) {
        const p = queue[head++]!;
        for (const q of neighbors4(p)) if (q >= 0 && scratch[q] === -1 && label.data[q] === l) { scratch[q] = part; queue[tail++] = q; }
      }
      partSize.push(tail);
      partLabel.push(l);
    }
    const largest = new Map<number, number>();
    partSize.forEach((size, part) => {
      const cur = largest.get(partLabel[part]!);
      if (cur === undefined || size > partSize[cur]!) largest.set(partLabel[part]!, part);
    });
    let orphans = 0;
    for (const p of pixels) if (largest.get(partLabel[scratch[p]!]!) !== scratch[p]) { label.data[p] = -2; orphans++; }
    if (!orphans) return;
    const valid = (l: number) => l >= base && l < base + k;
    let head = 0, tail = 0;
    for (const p of pixels) {
      if (label.data[p] !== -2) continue;
      for (const q of neighbors4(p)) if (q >= 0 && valid(label.data[q]!)) { label.data[p] = label.data[q]!; queue[tail++] = p; break; }
    }
    while (head < tail) {
      const p = queue[head++]!;
      for (const q of neighbors4(p)) if (q >= 0 && label.data[q] === -2) { label.data[q] = label.data[p]!; queue[tail++] = q; }
    }
  }

  const areaOfPixels = (pixels: Int32Array) => {
    let a = 0;
    for (const p of pixels) a += rowArea[(p / W) | 0]!;
    return a;
  };

  // --- Land ----------------------------------------------------------------------------
  const landFrom = findComponents((c) => c >= 0);
  const landTo = compSize.length;
  log(`${landTo - landFrom} landkomponenter`);
  const landPixels = pixelsOf(landFrom, landTo);
  const provOwner: number[] = []; // per etikett: ägarindex, -1 för hav
  const smallIslands: number[] = [];
  for (let c = landFrom; c < landTo; c++) {
    const pixels = landPixels.get(c)!;
    const area = areaOfPixels(pixels);
    if (area < cfg.minIslandKm2) { smallIslands.push(c); continue; }
    let want = 0;
    for (const p of pixels) want += rowArea[(p / W) | 0]! / targetAt(p, false);
    const k = Math.max(1, Math.round(want));
    const base = provOwner.length;
    for (let i = 0; i < k; i++) provOwner.push(compCls[c]!);
    if (k === 1) for (const p of pixels) label.data[p] = base;
    else partition(pixels, k, base, false);
  }
  log(`${provOwner.length} landprovinser före småöar`);

  // Småöar: anslut till närmaste egna provins, egen provins, eller bort (blir hav).
  const centroids = () => {
    const sc = new Float64Array(provOwner.length), ss = new Float64Array(provOwner.length), sy = new Float64Array(provOwner.length), sn = new Float64Array(provOwner.length);
    for (let i = 0; i < W * H; i++) {
      const l = label.data[i]!;
      if (l < 0) continue;
      const a = (2 * Math.PI * (i % W)) / W;
      sc[l] = sc[l]! + Math.cos(a); ss[l] = ss[l]! + Math.sin(a); sy[l] = sy[l]! + ((i / W) | 0); sn[l] = sn[l]! + 1;
    }
    return provOwner.map((_, l) => ({ x: ((((Math.atan2(ss[l]!, sc[l]!) * W) / (2 * Math.PI)) % W) + W) % W, y: sy[l]! / Math.max(1, sn[l]!) }));
  };
  {
    const cent = centroids();
    let attached = 0, own = 0, dropped = 0;
    for (const c of smallIslands) {
      const pixels = landPixels.get(c)!;
      const area = areaOfPixels(pixels);
      const p0 = pixels[0]!;
      const x0 = p0 % W, y0 = (p0 / W) | 0;
      let best = -1, bd = Infinity;
      provOwner.forEach((o, l) => {
        if (o !== compCls[c] || l >= cent.length) return;
        const dx = wrapDx(cent[l]!.x - x0) * kmPerPxX(y0), dy = (cent[l]!.y - y0) * kmPerPxX(y0);
        const d = Math.hypot(dx, dy);
        if (d < bd) { bd = d; best = l; }
      });
      if (best >= 0 && bd <= cfg.islandAttachKm) { for (const p of pixels) label.data[p] = best; attached++; }
      else if (area >= cfg.minKeepIslandKm2) { const l = provOwner.push(compCls[c]!) - 1; for (const p of pixels) label.data[p] = l; own++; }
      else { for (const p of pixels) { cls.data[p] = -2; comp.data[p] = -1; } dropped++; }
    }
    log(`småöar: ${attached} anslutna, ${own} egna provinser, ${dropped} för små (blir hav)`);
  }
  const landCount = provOwner.length;

  // --- Hav -------------------------------------------------------------------------------
  const seaFrom = findComponents((c) => c === -2);
  const seaTo = compSize.length;
  const seaPixels = pixelsOf(seaFrom, seaTo);
  let voidSea = 0;
  for (let c = seaFrom; c < seaTo; c++) {
    const pixels = seaPixels.get(c)!;
    const area = areaOfPixels(pixels);
    if (area < cfg.seaTarget.S * 0.25) { for (const p of pixels) cls.data[p] = -1; voidSea++; continue; } // instängt vatten
    let want = 0;
    for (const p of pixels) want += rowArea[(p / W) | 0]! / targetAt(p, true);
    const k = Math.max(1, Math.round(want));
    const base = provOwner.length;
    for (let i = 0; i < k; i++) provOwner.push(-1);
    if (k === 1) for (const p of pixels) label.data[p] = base;
    else partition(pixels, k, base, true);
  }
  const P = provOwner.length;
  log(`${P - landCount} havszoner (${voidSea} små vatten blev sjöar)`);
  seaPixels.clear();
  landPixels.clear();

  // --- Terräng -------------------------------------------------------------------------
  const regions = await loadGeoJson("ne_10m_geography_regions_polys");
  const terrainPx = buildWorldTerrainRaster(
    W, H, projectPoly, cfg.terrain, regions as never,
    (i) => label.data[i]! >= 0 && label.data[i]! < landCount,
    (x, y) => [lonAtX(x + 0.5), rowLat[y]!],
  );
  log("terräng klar");

  // --- Statistik och grannskap -----------------------------------------------------------
  const st = Array.from({ length: P }, () => ({
    n: 0, area: 0, sc: 0, ss: 0, sy: 0, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity,
    admins: new Map<number, number>(), terrain: [0, 0, 0, 0, 0, 0, 0], tiers: [0, 0, 0, 0],
  }));
  const nbSets = Array.from({ length: P }, () => new Set<number>());
  for (let i = 0; i < W * H; i++) {
    const l = label.data[i]!;
    if (l < 0) continue;
    const x = i % W, y = (i / W) | 0;
    const s = st[l]!;
    s.n++; s.area += rowArea[y]!;
    const a = (2 * Math.PI * x) / W;
    s.sc += Math.cos(a); s.ss += Math.sin(a); s.sy += y;
    if (x < s.minX) s.minX = x; if (x > s.maxX) s.maxX = x; if (y < s.minY) s.minY = y; if (y > s.maxY) s.maxY = y;
    s.tiers[tierRaster.data[i]!]!++;
    if (l < landCount) {
      s.terrain[terrainPx[i]!]!++;
      const ad = adminRaster.data[i]!;
      if (ad > 0) s.admins.set(ad, (s.admins.get(ad) ?? 0) + 1);
    }
    const r = x < W - 1 ? i + 1 : i - W + 1;
    const lr = label.data[r]!;
    if (lr >= 0 && lr !== l) { nbSets[l]!.add(lr); nbSets[lr]!.add(l); }
    if (y + 1 < H) {
      const ld = label.data[i + W]!;
      if (ld >= 0 && ld !== l) { nbSets[l]!.add(ld); nbSets[ld]!.add(l); }
    }
  }
  log("statistik klar");

  // --- Namn: land från orter, hav från Natural Earths havsområden ---------------------------
  const places = (await loadGeoJson("ne_10m_populated_places_simple")).sort((a, b) => Number(b.properties.pop_max) - Number(a.properties.pop_max));
  const provPlaces: { name: string; lon: number; lat: number; pop: number }[][] = Array.from({ length: P }, () => []);
  for (const f of places) {
    const lon = Number(f.properties.longitude), lat = Number(f.properties.latitude);
    if (lat < cfg.latMin || lat > cfg.latMax) continue;
    const [x, y] = project(lon, lat);
    const l = label.data[Math.min(H - 1, Math.floor(y)) * W + Math.min(W - 1, Math.floor(x))]!;
    if (l < 0 || l >= landCount) continue;
    const key = `${f.properties.adm0_a3}:${f.properties.name}`;
    provPlaces[l]!.push({ name: cfg.placeNames[key] ?? String(f.properties.name), lon, lat, pop: Number(f.properties.pop_max ?? 0) });
  }

  // Havsnamn: provpunkter per zon testas mot havsområdenas polygoner.
  const marine = (await loadGeoJson("ne_10m_geography_marine_polys")).filter((f) => f.properties.name);
  const marineRings = marine.map((f) => polygonsOf(f).map((poly) => poly.map((ring) => ring.map(([lon, lat]) => project(lon, lat)))));
  const marineBox = marineRings.map((polys) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of polys) for (const [x, y] of poly[0]!) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0, y0, x1, y1];
  });
  const inRing = (ring: [number, number][], x: number, y: number) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const seaSamples = Array.from({ length: P - landCount }, () => [] as [number, number][]);
  {
    const seen = new Uint32Array(P - landCount);
    for (let i = 0; i < W * H; i += 37) {
      const l = label.data[i]!;
      if (l < landCount) continue;
      const k = l - landCount;
      const need = Math.max(1, Math.floor(st[l]!.n / 37 / 60));
      if (seen[k]!++ % need === 0 && seaSamples[k]!.length < 80) seaSamples[k]!.push([i % W + 0.5, ((i / W) | 0) + 0.5]);
    }
  }
  const seaBaseName = seaSamples.map((pts) => {
    const counts = new Map<number, number>();
    for (const [x, y] of pts) {
      marineRings.forEach((polys, m) => {
        const b = marineBox[m]!;
        if (x < b[0]! || x > b[2]! || y < b[1]! || y > b[3]!) return;
        if (polys.some((poly) => inRing(poly[0]!, x, y) && !poly.slice(1).some((h) => inRing(h, x, y)))) counts.set(m, (counts.get(m) ?? 0) + 1);
      });
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const specific = ranked.find(([m, c]) => marine[m]!.properties.featurecla !== "ocean" && c >= pts.length * 0.3);
    const pick = specific ?? ranked[0];
    return pick ? String(marine[pick[0]]!.properties.name) : "Open Sea";
  });

  // --- Provinslista --------------------------------------------------------------------------
  const usedNames = new Set<string>();
  const usedIds = new Set<string>();
  const uniqueName = (base: string) => {
    let name = base;
    for (let n = 2; usedNames.has(name); n++) name = `${base}${ROMAN[n] ?? ` ${n}`}`;
    usedNames.add(name);
    return name;
  };
  const uniqueId = (name: string, prefix = "") => {
    const slug = prefix + (slugify(name) || "p");
    let id = slug;
    for (let n = 2; usedIds.has(id); n++) id = `${slug}_${n}`;
    usedIds.add(id);
    return id;
  };
  const centerOf = (l: number) => {
    const s = st[l]!;
    return { x: ((((Math.atan2(s.ss, s.sc) * W) / (2 * Math.PI)) % W) + W) % W, y: s.sy / s.n };
  };
  // Hav namnges i ordning väst → öst så att numreringen blir läsbar.
  const order = [...Array(P).keys()].sort((a, b) => (a < landCount) === (b < landCount) ? centerOf(a).x - centerOf(b).x : a < landCount ? -1 : 1);

  const provs: {
    label: number; id: string; name: string; sea: boolean; owner: string | null; area: number; cityPop: number;
    x: number; y: number; terrain: string | null; tier: Tier; source: string[];
  }[] = [];
  for (const l of order) {
    const s = st[l]!;
    if (s.n === 0) continue;
    const sea = l >= landCount;
    const tier = TIERS[s.tiers.indexOf(Math.max(...s.tiers))]!;
    let { x: cx, y: cy } = centerOf(l);
    let name: string;
    let cityPop = 0;
    let terrain: string | null = null;
    let source: string[] = [];
    if (sea) {
      name = uniqueName(seaBaseName[l - landCount]!);
    } else {
      const capital = provPlaces[l]!.find((pl) => !usedNames.has(pl.name));
      if (capital) {
        name = capital.name;
        usedNames.add(name);
        cityPop = capital.pop;
        [cx, cy] = project(capital.lon, capital.lat);
      } else {
        const top = [...s.admins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
        name = uniqueName(top > 0 ? String(admin[top - 1]!.properties.name) : "Unknown");
      }
      terrain = classifyProvince(s.terrain, s.n, provPlaces[l]!.some((pl) => pl.pop >= cfg.terrain.urbanMinPop));
      source = [...s.admins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => adminKeys[a - 1]!);
    }
    // Mittpunkten måste ligga i provinsen; annars närmaste egna pixel.
    const at = (x: number, y: number) => label.data[Math.min(H - 1, Math.max(0, Math.round(y))) * W + ((Math.round(x) % W) + W) % W];
    if (at(cx, cy) !== l) {
      let bd = Infinity, bx = cx, by = cy;
      const step = Math.max(1, Math.floor(Math.sqrt(s.n) / 50));
      for (let y = s.minY; y <= s.maxY; y += step) for (let x = s.minX; x <= s.maxX; x += step) {
        if (label.data[y * W + x] !== l) continue;
        const d = wrapDx(x - cx) ** 2 + (y - cy) ** 2;
        if (d < bd) { bd = d; bx = x; by = y; }
      }
      cx = bx; cy = by;
    }
    provs.push({
      label: l, id: uniqueId(name, sea ? "sea_" : ""), name, sea, owner: sea ? null : tags[provOwner[l]!]!,
      area: Math.round(s.area), cityPop, x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10, terrain, tier, source,
    });
  }
  // Index: land sorterat efter id, sedan hav sorterat efter id. 0 = sjö/tomrum.
  provs.sort((a, b) => (a.sea !== b.sea ? (a.sea ? 1 : -1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const labelToIndex = new Int32Array(P);
  const byLabel = new Map<number, (typeof provs)[number]>();
  provs.forEach((p, i) => { labelToIndex[p.label] = i + 1; byLabel.set(p.label, p); });
  log(`${provs.filter((p) => !p.sea).length} landprovinser, ${provs.filter((p) => p.sea).length} havszoner`);

  const out = join(OUT_ROOT, cfg.id);
  mkdirSync(out, { recursive: true });
  const idxAt = (gx: number, gy: number) => {
    const x = ((gx % W) + W) % W, y = Math.min(H - 1, Math.max(0, gy));
    const l = label.data[y * W + x]!;
    return l >= 0 ? labelToIndex[l]! : 0;
  };

  // --- Tiles ------------------------------------------------------------------------------
  const T = cfg.tileSize;
  const tilesX = Math.ceil(W / T), tilesY = Math.ceil(H / T);
  const tiles: { x: number; y: number; file: string; ox: number; oy: number; w: number; h: number }[] = [];
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const ox = tx * T - 1, oy = ty * T - 1;
      const w = Math.min(T, W - tx * T) + 2, h = Math.min(T, H - ty * T) + 2;
      const png = new PNG({ width: w, height: h });
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const idx = idxAt(ox + x, oy + y);
        const o = (y * w + x) * 4;
        png.data[o] = idx & 255; png.data[o + 1] = (idx >> 8) & 255; png.data[o + 2] = (idx >> 16) & 255; png.data[o + 3] = 255;
      }
      const file = `tile_${tx}_${ty}.png`;
      writeFileSync(join(out, file), PNG.sync.write(png, { colorType: 6 }));
      tiles.push({ x: tx, y: ty, file, ox, oy, w, h });
    }
  }
  log(`${tiles.length} tiles`);

  // --- Översikt (index i 1/n upplösning) och terrängtextur ----------------------------------
  const OS = cfg.overviewScale;
  const ow = Math.ceil(W / OS), oh = Math.ceil(H / OS);
  {
    const png = new PNG({ width: ow, height: oh });
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const idx = idxAt(x * OS + (OS >> 1), y * OS + (OS >> 1));
      const o = (y * ow + x) * 4;
      png.data[o] = idx & 255; png.data[o + 1] = (idx >> 8) & 255; png.data[o + 2] = (idx >> 16) & 255; png.data[o + 3] = 255;
    }
    writeFileSync(join(out, "overview.png"), PNG.sync.write(png, { colorType: 6 }));
  }
  const TS = 4;
  {
    const tw = Math.ceil(W / TS), th = Math.ceil(H / TS);
    const png = new PNG({ width: tw, height: th });
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const gx = Math.min(W - 1, x * TS + 2), gy = Math.min(H - 1, y * TS + 2);
      const o = (y * tw + x) * 4;
      png.data[o] = terrainPx[gy * W + gx]!; png.data[o + 1] = 0; png.data[o + 2] = 0; png.data[o + 3] = 255;
    }
    writeFileSync(join(out, "terrain.png"), PNG.sync.write(png));
  }
  log("översikt och terräng skrivna");

  // --- Floder ---------------------------------------------------------------------------------
  const projection = Object.assign((p: Position) => project(p[0], p[1]), {}) as never;
  const rivers = buildRivers((await loadGeoJson("ne_10m_rivers_lake_centerlines")) as never, projection, cfg.terrain as never, [-180, -90, 180, 90], W, H);
  writeFileSync(join(out, "rivers.json"), JSON.stringify({ rivers }));
  const riverNb = new Map<number, Set<string>>();
  for (const p of provs) {
    if (p.sea) continue;
    for (const nl of nbSets[p.label]!) {
      const q = byLabel.get(nl);
      if (!q || q.sea || nl < p.label) continue;
      if (Math.abs(p.x - q.x) > W / 2) continue;
      if (riverBetween(rivers, p, q)) {
        (riverNb.get(p.label) ?? riverNb.set(p.label, new Set()).get(p.label)!).add(q.id);
        (riverNb.get(q.label) ?? riverNb.set(q.label, new Set()).get(q.label)!).add(p.id);
      }
    }
  }
  log(`${rivers.length} flodlinjer`);

  // --- Sund ---------------------------------------------------------------------------------------
  const landAt = (lon: number, lat: number) => {
    const [x0, y0] = project(lon, lat);
    for (let r = 0; r <= 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const l = label.data[Math.min(H - 1, Math.max(0, Math.round(y0) + dy)) * W + (((Math.round(x0) + dx) % W) + W) % W]!;
      if (l >= 0 && l < landCount) return l;
    }
    return -1;
  };
  const straits: { note: string; a: string; b: string }[] = [];
  for (const s of cfg.straits) {
    const a = landAt(...s.a), b = landAt(...s.b);
    if (a < 0 || b < 0 || a === b) { console.warn(`[mapgen] VARNING: sundet ${s.note} hittar inte två olika landprovinser`); continue; }
    if (nbSets[a]!.has(b)) continue; // redan grannar på land
    nbSets[a]!.add(b); nbSets[b]!.add(a);
    straits.push({ note: s.note, a: byLabel.get(a)!.id, b: byLabel.get(b)!.id });
  }
  log(`${straits.length} sund`);

  // --- Gränslinjer (land–land), förberäknade som vektorer ------------------------------------------
  const borders = buildBorders(W, H, label.data, labelToIndex, landCount);
  writeFileSync(join(out, "borders.json"), JSON.stringify(borders));
  log(`${borders.pairs.length} gränslinjer`);

  // --- provinces.json -------------------------------------------------------------------------------
  const idOf = (l: number) => byLabel.get(l)!.id;
  const json = {
    id: cfg.id,
    name: cfg.name,
    generatedBy: "tools/mapgen (world.ts)",
    source: "Natural Earth 10m (public domain): admin-1, lakes, populated places, geography regions, marine areas, rivers",
    width: W,
    height: H,
    kmPerPixel: Math.round(kmPerPxAt50 * 1000) / 1000,
    projection: { type: "miller", latMin: cfg.latMin, latMax: cfg.latMax, wrapX: true },
    tileSize: T,
    tiles,
    overview: { file: "overview.png", scale: OS },
    terrainTexture: { file: "terrain.png", scale: TS, classes: Object.keys(TERRAIN_CLASS) },
    borders: "borders.json",
    owners: tags,
    straits,
    provinces: provs.map((p, i) => {
      const nbs = [...nbSets[p.label]!];
      const land = nbs.filter((l) => l < landCount).map(idOf).sort();
      const sea = nbs.filter((l) => l >= landCount).map(idOf).sort();
      const s = st[p.label]!;
      return {
        index: i + 1,
        id: p.id,
        name: p.name,
        kind: p.sea ? "sea" : "land",
        ...(p.sea ? {} : { owner1939: p.owner }),
        areaKm2: p.area,
        cityPop: p.cityPop,
        x: p.x,
        y: p.y,
        lon: Math.round(lonAtX(p.x) * 100) / 100,
        lat: Math.round(latAtY(p.y) * 100) / 100,
        bbox: [s.minX, s.minY, s.maxX, s.maxY],
        coastal: !p.sea && sea.length > 0,
        neighbors: p.sea ? sea : land,
        seaNeighbors: p.sea ? land : sea,
        terrain: p.terrain ?? "plains",
        tier: p.tier,
        riverNeighbors: [...(riverNb.get(p.label) ?? [])].sort(),
        source: p.source,
      };
    }),
  };
  writeFileSync(join(out, "provinces.json"), JSON.stringify(json));

  // --- Förhandsvisning ---------------------------------------------------------------------------------
  const S = 8;
  const pw = Math.ceil(W / S), ph = Math.ceil(H / S);
  const preview = new PNG({ width: pw, height: ph });
  const ownerColor = tags.map((_, i) => {
    const h = (i * 137.508) % 360;
    const c = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.62 - 0.22 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [c(0), c(8), c(4)];
  });
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const gx = x * S, gy = Math.min(H - 1, y * S);
    const l = label.data[gy * W + gx]!;
    const o = (y * pw + x) * 4;
    let rgb = [190, 205, 215];
    if (l >= 0 && l < landCount) rgb = ownerColor[provOwner[l]!]!;
    else if (l >= landCount) rgb = [70, 95, 115];
    const r = label.data[gy * W + ((gx + S) % W)]!, d = gy + S < H ? label.data[(gy + S) * W + gx]! : l;
    if (l >= 0 && (r !== l || d !== l)) rgb = rgb.map((v) => v * 0.65);
    preview.data[o] = rgb[0]!; preview.data[o + 1] = rgb[1]!; preview.data[o + 2] = rgb[2]!; preview.data[o + 3] = 255;
  }
  writeFileSync(join(out, "preview.png"), PNG.sync.write(preview));

  // --- Sammanfattning ------------------------------------------------------------------------------------
  const byTier = new Map<string, number[]>();
  for (const p of provs) {
    const k = `${p.sea ? "hav" : "land"} ${p.tier}`;
    (byTier.get(k) ?? byTier.set(k, []).get(k)!).push(p.area);
  }
  for (const [k, areas] of [...byTier.entries()].sort()) {
    areas.sort((a, b) => a - b);
    log(`${k}: ${areas.length} st, median ${Math.round(areas[areas.length >> 1]!)} km²`);
  }
  const terr = new Map<string, number>();
  for (const p of provs) if (!p.sea) terr.set(p.terrain!, (terr.get(p.terrain!) ?? 0) + 1);
  log(`terräng: ${[...terr.entries()].map(([t, n]) => `${t} ${n}`).join(", ")}`);
  log(`klart → ${out}`);
}

/**
 * Gränslinjer mellan landprovinser som vektorer: pixelkanter kedjas ihop till linjer,
 * trappstegen jämnas ut och linjen förenklas. Koordinater ×2 som heltal.
 */
function buildBorders(W: number, H: number, label: Int32Array, labelToIndex: Int32Array, landCount: number) {
  const VW = W + 1;
  const edges = new Map<number, number[]>();
  const add = (a: number, b: number, v0: number, v1: number) => {
    const k = a < b ? a * 65536 + b : b * 65536 + a;
    let l = edges.get(k);
    if (!l) edges.set(k, (l = []));
    l.push(v0, v1);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const la = label[i]!;
      if (la < 0 || la >= landCount) continue;
      const a = labelToIndex[la]!;
      const lr = label[x < W - 1 ? i + 1 : i - W + 1]!;
      if (lr >= 0 && lr < landCount && lr !== la) add(a, labelToIndex[lr]!, y * VW + x + 1, (y + 1) * VW + x + 1);
      if (y + 1 < H) {
        const ld = label[i + W]!;
        if (ld >= 0 && ld < landCount && ld !== la) add(a, labelToIndex[ld]!, (y + 1) * VW + x, (y + 1) * VW + x + 1);
      }
    }
  }
  const pairs: [number, number, number[][]][] = [];
  for (const [k, list] of edges) {
    const lines: number[][] = [];
    for (const line of chain(list)) {
      const pts = chaikin(simplify(smooth(line.map((v) => [v % VW, Math.floor(v / VW)] as [number, number])), 1.1));
      lines.push(pts.flatMap(([x, y]) => [Math.round(x * 2), Math.round(y * 2)]));
    }
    pairs.push([Math.floor(k / 65536), k % 65536, lines]);
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { scale: 2, pairs };
}

function chain(list: number[]): number[][] {
  const n = list.length / 2;
  const byVertex = new Map<number, number[]>();
  for (let i = 0; i < n; i++) for (const v of [list[2 * i]!, list[2 * i + 1]!]) {
    const l = byVertex.get(v);
    if (l) l.push(i); else byVertex.set(v, [i]);
  }
  const used = new Uint8Array(n);
  const other = (e: number, v: number) => (list[2 * e] === v ? list[2 * e + 1]! : list[2 * e]!);
  const walk = (v: number, out: number[]) => {
    let cur = v;
    for (;;) {
      const next = byVertex.get(cur)!.find((e) => !used[e]);
      if (next === undefined) return;
      used[next] = 1;
      cur = other(next, cur);
      out.push(cur);
    }
  };
  const degree = (e: number) => Math.min(byVertex.get(list[2 * e]!)!.length, byVertex.get(list[2 * e + 1]!)!.length);
  const lines: number[][] = [];
  for (const e of [...Array(n).keys()].sort((a, b) => degree(a) - degree(b))) {
    if (used[e]) continue;
    used[e] = 1;
    const fwd = [list[2 * e]!, list[2 * e + 1]!];
    walk(fwd[1]!, fwd);
    const back: number[] = [];
    walk(fwd[0]!, back);
    lines.push([...back.reverse(), ...fwd]);
  }
  return lines;
}

function smooth(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i + 1 < pts.length; i++) out.push([(pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2]);
  out.push(pts[pts.length - 1]!);
  return out;
}

function chaikin(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i]!, [bx, by] = pts[i + 1]!;
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

function simplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop()!;
    const [ax, ay] = pts[i0]!, [bx, by] = pts[i1]!;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1, bestD = eps;
    for (let i = i0 + 1; i < i1; i++) {
      const d = Math.abs((pts[i]![0] - ax) * dy - (pts[i]![1] - ay) * dx) / len;
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i0, best], [best, i1]); }
  }
  return pts.filter((_, i) => keep[i]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
