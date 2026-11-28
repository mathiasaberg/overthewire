/**
 * Enkel, deterministisk polygonrasterisering (scanline, even-odd) utan kantutjämning.
 * Pixel (x, y) fylls om dess mittpunkt (x+0.5, y+0.5) ligger inuti polygonen.
 * Delade kanter mellan grannpolygoner fördelas därför exakt utan glapp eller överlapp.
 */

export type Ring = [number, number][];

export class Raster {
  readonly data: Int32Array;
  constructor(readonly width: number, readonly height: number, fill = 0) {
    this.data = new Int32Array(width * height).fill(fill);
  }
  get(x: number, y: number) {
    return this.data[y * this.width + x]!;
  }
}

/**
 * Fyller en polygon (yttre ring + hål) med `value`.
 * `shouldWrite` kan begränsa vilka pixlar som skrivs (t.ex. bara land).
 */
export function fillPolygon(
  target: Raster,
  rings: Ring[],
  value: number,
  shouldWrite?: (index: number) => boolean,
) {
  // Samla kanter.
  const edges: { x0: number; y0: number; x1: number; y1: number }[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a[1] === b[1]) continue;
      edges.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] });
      minY = Math.min(minY, a[1], b[1]);
      maxY = Math.max(maxY, a[1], b[1]);
    }
  }
  if (edges.length === 0) return;
  const yStart = Math.max(0, Math.floor(minY - 0.5));
  const yEnd = Math.min(target.height - 1, Math.ceil(maxY - 0.5));

  // Sortera kanter på min-y så vi kan hålla en aktiv lista.
  const sorted = edges
    .map((e) => (e.y0 < e.y1 ? e : { x0: e.x1, y0: e.y1, x1: e.x0, y1: e.y0 }))
    .sort((a, b) => a.y0 - b.y0);
  let next = 0;
  let active: typeof sorted = [];
  const xs: number[] = [];

  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    while (next < sorted.length && sorted[next]!.y0 <= sy) active.push(sorted[next++]!);
    active = active.filter((e) => e.y1 > sy);
    xs.length = 0;
    for (const e of active) {
      if (e.y0 <= sy && e.y1 > sy) {
        xs.push(e.x0 + ((sy - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0));
      }
    }
    xs.sort((a, b) => a - b);
    const row = y * target.width;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.max(0, Math.ceil(xs[i]! - 0.5));
      const xb = Math.min(target.width - 1, Math.ceil(xs[i + 1]! - 0.5) - 1);
      for (let x = xa; x <= xb; x++) {
        const idx = row + x;
        if (!shouldWrite || shouldWrite(idx)) target.data[idx] = value;
      }
    }
  }
}
