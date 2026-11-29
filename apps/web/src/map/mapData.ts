/** Laddar en genererad karta (provinces.json + ID-tiles) i webbläsaren. */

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
  areaKm2: number;
  /** Invånare i provinsens största ort (0 om ingen). */
  cityPop?: number;
  x: number;
  y: number;
  bbox: [number, number, number, number];
  coastal: boolean;
  terrain?: string;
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
}

export interface LoadedMap {
  meta: MapMeta;
  /** Avkodade tile-bilder, i samma ordning som meta.tiles. */
  bitmaps: ImageBitmap[];
  /** Terrängklass per pixel i låg upplösning (R-kanalen), om kartan har en. */
  terrain: ImageBitmap | null;
  /** Floder som Path2D i kartkoordinater (stora och små för sig). */
  rivers: { major: Path2D; minor: Path2D } | null;
  /** Provinsindex per kartpixel (0 = vatten). Används för att se vad spelaren tryckte på. */
  indexRaster: Uint16Array;
  indexToId: string[];
  idToIndex: Map<string, number>;
}

const MAP_BASE = import.meta.env.VITE_MAP_BASE ?? "/maps";

export async function loadMap(mapId: string): Promise<LoadedMap> {
  const meta = (await (await fetch(`${MAP_BASE}/${mapId}/provinces.json`)).json()) as MapMeta;
  const bitmaps = await Promise.all(
    meta.tiles.map(async (t) => {
      const blob = await (await fetch(`${MAP_BASE}/${mapId}/${t.file}`)).blob();
      // Ingen färghantering eller förmultiplicering – pixelvärdena är data, inte färger.
      return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    }),
  );

  const terrain = meta.terrainTexture
    ? await fetch(`${MAP_BASE}/${mapId}/${meta.terrainTexture.file}`)
        .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
        .then((b) => createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" }))
        .catch(() => null)
    : null;
  const rivers = await fetch(`${MAP_BASE}/${mapId}/rivers.json`)
    .then((r) => (r.ok ? (r.json() as Promise<{ rivers: RiverLine[] }>) : null))
    .then((d) => {
      if (!d) return null;
      const major = new Path2D(), minor = new Path2D();
      for (const r of d.rivers) {
        const path = r.major ? major : minor;
        for (let i = 0; i + 1 < r.points.length; i += 2) {
          if (i === 0) path.moveTo(r.points[0]!, r.points[1]!);
          else path.lineTo(r.points[i]!, r.points[i + 1]!);
        }
      }
      return { major, minor };
    })
    .catch(() => null);

  const indexRaster = new Uint16Array(meta.width * meta.height);
  const maxIndex = meta.provinces.length;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  meta.tiles.forEach((t, i) => {
    canvas.width = t.w;
    canvas.height = t.h;
    ctx.drawImage(bitmaps[i]!, 0, 0);
    const px = ctx.getImageData(0, 0, t.w, t.h).data;
    // Hoppa över 1 px-marginalen.
    for (let y = 1; y < t.h - 1; y++) {
      const gy = t.oy + y;
      if (gy < 0 || gy >= meta.height) continue;
      for (let x = 1; x < t.w - 1; x++) {
        const gx = t.ox + x;
        if (gx < 0 || gx >= meta.width) continue;
        const o = (y * t.w + x) * 4;
        const idx = px[o]! | (px[o + 1]! << 8) | (px[o + 2]! << 16);
        indexRaster[gy * meta.width + gx] = idx <= maxIndex ? idx : 0;
      }
    }
  });
  canvas.width = canvas.height = 0;

  const indexToId = [""];
  const idToIndex = new Map<string, number>();
  for (const p of meta.provinces) {
    indexToId[p.index] = p.id;
    idToIndex.set(p.id, p.index);
  }
  return { meta, bitmaps, terrain, rivers, indexRaster, indexToId, idToIndex };
}

export function provinceAt(map: LoadedMap, wx: number, wy: number): string | null {
  const x = Math.floor(wx), y = Math.floor(wy);
  if (x < 0 || y < 0 || x >= map.meta.width || y >= map.meta.height) return null;
  const idx = map.indexRaster[y * map.meta.width + x]!;
  return idx ? map.indexToId[idx]! : null;
}
