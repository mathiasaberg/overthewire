/**
 * Laddar en genererad karta i webbläsaren.
 *
 * Två lägen:
 *  - Små kartor (utan översikt, t.ex. baltic_test): alla tiles laddas direkt och hela
 *    provinsrastret hålls i minnet.
 *  - Stora kartor (med overview.png, t.ex. world): en översikt i låg upplösning laddas
 *    direkt; tiles i full upplösning laddas efter behov när man zoomar in, och de som inte
 *    använts på länge släpps igen. Gränslinjer kommer förberäknade från borders.json.
 *
 * Världskartan går runt i öst–väst (`wrapX`): x och x + width är samma plats.
 *
 * Bilderna avkodas i en bakgrundstråd (tileWorker.ts) så att huvudtråden inte hackar.
 */
import { decodePixels, type Decoded } from "./decode.js";
import { smoothLine } from "./borders.js";

export interface MapTile {
  x: number;
  y: number;
  file: string;
  /** Tile-bildens origo i kartkoordinater (inklusive 1 px marginal, alltså tx*T-1). */
  ox: number;
  oy: number;
  w: number;
  h: number;
}

export interface MapProvince {
  index: number;
  id: string;
  name: string;
  /** "sea" för havszoner (bara världskartan). */
  kind?: "land" | "sea";
  areaKm2: number;
  /** Invånare i provinsens största ort (0 om ingen). */
  cityPop?: number;
  x: number;
  y: number;
  lon?: number;
  lat?: number;
  bbox: [number, number, number, number];
  coastal: boolean;
  terrain?: string;
  /** Ägare 1939 enligt kartan (världskartan; scenariot kan ändra). */
  owner1939?: string | null;
  /** Täthetsnivå S/A/B/C (världskartan). */
  tier?: string;
  neighbors?: string[];
  seaNeighbors?: string[];
  /** Plats för namnet: [[mitt x, mitt y, halv bredd, halv höjd]] i kartpixlar, inom provinsen och fritt från counters. */
  label?: number[][];
}

export interface RiverLine {
  name: string;
  major: boolean;
  points: number[];
}

export interface MapMeta {
  id: string;
  width: number;
  height: number;
  kmPerPixel: number;
  tileSize: number;
  tiles: MapTile[];
  provinces: MapProvince[];
  terrainTexture?: { file: string; scale: number; classes: string[] };
  overview?: { file: string; scale: number };
  borders?: string;
  projection?: { type: string; wrapX?: boolean };
}

/** Provinsindex per pixel i en viss upplösning (scale = kartpixlar per rasterpixel). */
export interface IndexRaster {
  data: Uint16Array;
  w: number;
  h: number;
  scale: number;
}

export interface TileState {
  /** Texturdata (RG8) tills renderaren laddat upp den till grafikkortet (sedan släpps den). */
  pending: Decoded | null;
  /** Provinsindex per pixel (utan marginal). Satt så länge tilen är laddad. */
  raster: Uint16Array | null;
  loading: Promise<void> | null;
  lastUsed: number;
}

export interface BorderData {
  scale: number;
  pairs: [number, number, number[][]][];
}

export interface LoadedMap {
  meta: MapMeta;
  /** Kartan går runt i öst–väst. */
  wrapX: boolean;
  tiles: TileState[];
  /** Översikt (stora kartor): bild för renderaren och index för klick och landsnamn. */
  overview: { width: number; height: number; rg: Uint8Array; raster: IndexRaster } | null;
  /** Hela provinsrastret (bara små kartor). */
  full: IndexRaster | null;
  /** Terrängklass per pixel i låg upplösning (R-kanalen), om kartan har en. */
  terrain: ImageBitmap | null;
  /** Floder som Path2D i kartkoordinater (stora och små för sig). */
  rivers: { major: Path2D; minor: Path2D } | null;
  /** Förberäknade gränslinjer (stora kartor). */
  borders: BorderData | null;
  indexToId: string[];
  idToIndex: Map<string, number>;
  /** 1 för havszoner, per index. */
  isSea: Uint8Array;
  /** Anropas när en tile laddats klart (för omritning). */
  onTileLoaded?: () => void;
  /** Frågesträng som läggs till filnamnen (t.ex. "?v=…" efter en ändring i editorn). */
  query: string;
  /** Största provinsindex (index kan ha luckor efter ändringar i editorn). */
  maxIndex: number;
}

const MAP_BASE = import.meta.env.VITE_MAP_BASE ?? "/maps";
/**
 * Högst så här många tiles i full upplösning hålls laddade samtidigt. På dator räcker det till
 * hela världskartan (18 tiles, cirka 450 MB grafik- och arbetsminne); på telefon färre.
 */
const MAX_TILES = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 10 : 18;

// --- Avkodning i bakgrundstrådar ------------------------------------------------
const workers: Worker[] = [];
const waiting = new Map<number, { resolve: (d: Decoded) => void; reject: (e: Error) => void }>();
let nextJob = 1;
let workersBroken = typeof Worker !== "function" || typeof OffscreenCanvas !== "function";

function worker(): Worker {
  if (workers.length < 2) {
    const w = new Worker(new URL("./tileWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Partial<Decoded> & { id: number; error?: string }>) => {
      const job = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (!job) return;
      const d = e.data;
      if (d.error || !d.raster || !d.rg) job.reject(new Error(d.error ?? "decode failed"));
      else job.resolve({ width: d.width!, height: d.height!, raster: d.raster, rg: d.rg });
    };
    w.onerror = () => {
      // Kan inte starta (t.ex. äldre webbläsare): allt som väntar görs om på huvudtråden.
      workersBroken = true;
      for (const [id, job] of waiting) {
        waiting.delete(id);
        job.reject(new Error("worker failed"));
      }
    };
    workers.push(w);
    return w;
  }
  return workers[nextJob % workers.length]!;
}

/** Hämtar och avkodar en indexbild – i en bakgrundstråd när webbläsaren klarar det. */
async function fetchDecoded(url: string, margin: number, maxIndex: number): Promise<Decoded> {
  if (!workersBroken) {
    try {
      const id = nextJob++;
      return await new Promise<Decoded>((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        worker().postMessage({ id, url: new URL(url, location.href).href, margin, maxIndex });
      });
    } catch {
      // T.ex. äldre Safari utan 2D i OffscreenCanvas: gör resten på huvudtråden.
      workersBroken = true;
    }
  }
  const bitmap = await fetchBitmap(url);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const c2d = canvas.getContext("2d", { willReadFrequently: true })!;
  c2d.drawImage(bitmap, 0, 0);
  const out = decodePixels(c2d.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height, margin, maxIndex);
  canvas.width = canvas.height = 0;
  bitmap.close();
  return out;
}

async function fetchBitmap(url: string): Promise<ImageBitmap> {
  const blob = await (await fetch(url)).blob();
  // Ingen färghantering eller förmultiplicering – pixelvärdena är data, inte färger.
  return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
}

/** Avkodar RGB-index ur en bild (utan marginal om `margin` = 1). */

export async function loadMap(mapId: string, version?: number): Promise<LoadedMap> {
  const base = `${MAP_BASE}/${mapId}`;
  const q = version ? `?v=${version}` : "";
  const meta = (await (await fetch(`${base}/provinces.json${q}`)).json()) as MapMeta;
  const maxIndex = meta.provinces.reduce((m, p) => Math.max(m, p.index), 0);

  const terrainP = meta.terrainTexture
    ? fetchBitmap(`${base}/${meta.terrainTexture.file}${q}`).catch(() => null)
    : Promise.resolve(null);
  const riversP = fetch(`${base}/rivers.json${q}`)
    .then((r) => (r.ok ? (r.json() as Promise<{ rivers: RiverLine[] }>) : null))
    .then((d) => {
      if (!d) return null;
      const major = new Path2D(), minor = new Path2D();
      for (const r of d.rivers) {
        const path = r.major ? major : minor;
        const pts: [number, number][] = [];
        for (let i = 0; i + 1 < r.points.length; i += 2) pts.push([r.points[i]!, r.points[i + 1]!]);
        // Utjämnade kurvor i stället för raka bitar.
        smoothLine(pts).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
      }
      return { major, minor };
    })
    .catch(() => null);
  const bordersP = meta.borders
    ? fetch(`${base}/${meta.borders}${q}`).then((r) => (r.ok ? (r.json() as Promise<BorderData>) : null)).catch(() => null)
    : Promise.resolve(null);

  const tiles: TileState[] = meta.tiles.map(() => ({ pending: null, raster: null, loading: null, lastUsed: 0 }));
  let overview: LoadedMap["overview"] = null;
  let full: IndexRaster | null = null;

  if (meta.overview) {
    const d = await fetchDecoded(`${base}/${meta.overview.file}${q}`, 0, maxIndex);
    overview = { width: d.width, height: d.height, rg: d.rg, raster: { data: d.raster, w: d.width, h: d.height, scale: meta.overview.scale } };
  } else {
    // Liten karta: allt direkt.
    const data = new Uint16Array(meta.width * meta.height);
    await Promise.all(
      meta.tiles.map(async (t, i) => {
        const d = await fetchDecoded(`${base}/${t.file}${q}`, 1, maxIndex);
        const r = d.raster;
        tiles[i] = { pending: d, raster: r, loading: null, lastUsed: 0 };
        const w = t.w - 2;
        for (let y = 0; y < t.h - 2; y++) {
          const gy = t.oy + 1 + y;
          if (gy < 0 || gy >= meta.height) continue;
          data.set(r.subarray(y * w, y * w + Math.min(w, meta.width - (t.ox + 1))), gy * meta.width + t.ox + 1);
        }
      }),
    );
    full = { data, w: meta.width, h: meta.height, scale: 1 };
  }

  const indexToId = [""];
  const idToIndex = new Map<string, number>();
  const isSea = new Uint8Array(maxIndex + 1);
  for (const p of meta.provinces) {
    indexToId[p.index] = p.id;
    idToIndex.set(p.id, p.index);
    if (p.kind === "sea") isSea[p.index] = 1;
  }
  const [terrain, rivers, borders] = await Promise.all([terrainP, riversP, bordersP]);
  return {
    meta,
    wrapX: !!meta.projection?.wrapX,
    tiles,
    overview,
    full,
    terrain,
    rivers,
    borders,
    indexToId,
    idToIndex,
    isSea,
    query: q,
    maxIndex,
  };
}

/** Ser till att en tile i full upplösning laddas (stora kartor). Släpper de äldsta vid behov. */
export function requestTile(map: LoadedMap, i: number, now: number) {
  const t = map.tiles[i]!;
  t.lastUsed = now;
  if (t.raster || t.loading || map.full) return;
  const info = map.meta.tiles[i]!;
  t.loading = fetchDecoded(`${MAP_BASE}/${map.meta.id}/${info.file}${map.query}`, 1, map.maxIndex)
    .then((d) => {
      t.pending = d;
      t.raster = d.raster;
      t.loading = null;
      const loaded = map.tiles.map((x, j) => [x, j] as const).filter(([x]) => x.raster);
      if (loaded.length > MAX_TILES) {
        loaded.sort((a, b) => a[0].lastUsed - b[0].lastUsed);
        for (const [old] of loaded.slice(0, loaded.length - MAX_TILES)) {
          old.pending = null;
          old.raster = null;
        }
      }
      map.onTileLoaded?.();
    })
    .catch(() => {
      t.loading = null;
    });
}

/** x inom kartan (för kartor som går runt). */
export function wrapX(map: LoadedMap, x: number): number {
  if (!map.wrapX) return x;
  const W = map.meta.width;
  return ((x % W) + W) % W;
}

/** Provinsindex vid en kartkoordinat, i bästa tillgängliga upplösning (0 = vatten/okänt). */
export function indexAt(map: LoadedMap, wx: number, wy: number): number {
  const x = Math.floor(wrapX(map, wx)), y = Math.floor(wy);
  const { width: W, height: H, tileSize: T } = map.meta;
  if (x < 0 || y < 0 || x >= W || y >= H) return 0;
  if (map.full) return map.full.data[y * W + x]!;
  const ti = map.meta.tiles.findIndex((t) => t.x === Math.floor(x / T) && t.y === Math.floor(y / T));
  const tile = ti >= 0 ? map.tiles[ti] : undefined;
  if (tile?.raster) {
    const info = map.meta.tiles[ti]!;
    return tile.raster[(y - info.oy - 1) * (info.w - 2) + (x - info.ox - 1)]!;
  }
  const o = map.overview!.raster;
  return o.data[Math.min(o.h - 1, Math.floor(y / o.scale)) * o.w + Math.min(o.w - 1, Math.floor(x / o.scale))]!;
}

export function provinceAt(map: LoadedMap, wx: number, wy: number): string | null {
  const idx = indexAt(map, wx, wy);
  return idx ? map.indexToId[idx]! : null;
}

/** Ett grovt index för hela kartan (för landsnamn): översikten, eller hela rastret. */
export function coarseIndex(map: LoadedMap): IndexRaster {
  return map.overview?.raster ?? map.full!;
}

/** Tile-index och läge i tilens raster för en kartpixel, eller null om tilen inte är laddad. */
export function tilePixel(map: LoadedMap, wx: number, wy: number): { tile: number; offset: number } | null {
  const x = Math.floor(wrapX(map, wx)), y = Math.floor(wy);
  const { width: W, height: H, tileSize: T } = map.meta;
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const ti = map.meta.tiles.findIndex((t) => t.x === Math.floor(x / T) && t.y === Math.floor(y / T));
  const tile = ti >= 0 ? map.tiles[ti] : undefined;
  if (!tile?.raster) return null;
  const info = map.meta.tiles[ti]!;
  return { tile: ti, offset: (y - info.oy - 1) * (info.w - 2) + (x - info.ox - 1) };
}
