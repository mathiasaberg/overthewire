/**
 * Gränslinjer som vektorer: plockas ut ur provinsrastret en gång när kartan laddats.
 * Används för att rita streckade krigsgränser ovanpå WebGL-kartan (streck kräver en
 * riktning längs linjen, vilket shadern inte har).
 */
import type { LoadedMap } from "./mapData.js";

export interface BorderSet {
  /** Gränsen mellan provinsindex a < b, som Path2D i kartkoordinater. Nyckel: a * 65536 + b. */
  paths: Map<number, Path2D>;
}

const key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);

export function buildBorders(map: LoadedMap): BorderSet {
  // Stora kartor: förberäknade av kartgeneratorn (koordinater × scale).
  if (map.borders) {
    const paths = new Map<number, Path2D>();
    const k = 1 / map.borders.scale;
    for (const [a, b, lines] of map.borders.pairs) {
      const path = new Path2D();
      for (const line of lines) {
        // De förberäknade linjerna är förenklade men kantiga: två omgångar Chaikin jämnar ut dem
        // (ändpunkterna ligger kvar, så att gränserna fortfarande möts i trepunkterna).
        const pts: [number, number][] = [];
        for (let i = 0; i + 1 < line.length; i += 2) pts.push([line[i]! * k, line[i + 1]! * k]);
        smoothLine(pts).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
      }
      paths.set(key(a, b), path);
    }
    return { paths };
  }
  const { width: W, height: H } = map.meta;
  const r = map.full!.data;
  const VW = W + 1; // hörnpunkter per rad
  // Enhetskanter mellan pixlar per provinspar: [x0, y0, x1, y1] i hörnkoordinater.
  const edges = new Map<number, number[]>();
  const add = (a: number, b: number, x0: number, y0: number, x1: number, y1: number) => {
    const k = key(a, b);
    let list = edges.get(k);
    if (!list) edges.set(k, (list = []));
    list.push(y0 * VW + x0, y1 * VW + x1);
  };
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const a = r[row + x]!;
      if (!a) continue;
      if (x + 1 < W) {
        const b = r[row + x + 1]!;
        if (b && b !== a) add(a, b, x + 1, y, x + 1, y + 1);
      }
      if (y + 1 < H) {
        const b = r[row + W + x]!;
        if (b && b !== a) add(a, b, x, y + 1, x + 1, y + 1);
      }
    }
  }

  const paths = new Map<number, Path2D>();
  for (const [k, list] of edges) {
    const path = new Path2D();
    for (const line of chain(list)) {
      const pts = chaikin(simplify(smooth(line.map((v) => [v % VW, Math.floor(v / VW)] as [number, number])), 1.1));
      pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    }
    paths.set(k, path);
  }
  return { paths };
}

/** Kedjar ihop enhetskanter (par av hörnindex) till sammanhängande linjer. */
function chain(list: number[]): number[][] {
  const n = list.length / 2;
  const byVertex = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    for (const v of [list[2 * i]!, list[2 * i + 1]!]) {
      const l = byVertex.get(v);
      if (l) l.push(i);
      else byVertex.set(v, [i]);
    }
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
  const lines: number[][] = [];
  // Börja helst i ändpunkter (en kant), så att linjerna inte bryts mitt i.
  const order = [...Array(n).keys()].sort((a, b) => degree(a) - degree(b));
  function degree(e: number) {
    return Math.min(byVertex.get(list[2 * e]!)!.length, byVertex.get(list[2 * e + 1]!)!.length);
  }
  for (const e of order) {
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

/** Hörnavrundning: mittpunkter på varje segment tar bort pixeltrappan. */
function smooth(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i + 1 < pts.length; i++) {
    out.push([(pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/** Två omgångar Chaikin (gränser och floder från förberäknade linjer). */
export function smoothLine(pts: [number, number][]): [number, number][] {
  return chaikin(chaikin(pts));
}

/** Chaikin-avrundning (en omgång): mjukare kurvor efter förenklingen. */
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

/** Douglas–Peucker. */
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
      const [px, py] = pts[i]!;
      const d = Math.abs((px - ax) * dy - (py - ay) * dx) / len;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([i0, best], [best, i1]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** En sammanslagen Path2D med alla gränser där provinsernas kontrollanter är i krig. */
/**
 * Landgränserna som utjämnade vektorer, uppdelade i nationsgränser (olika ägare) och
 * provinsgränser (samma ägare). Ritas ovanpå WebGL-kartan i stället för shaderns pixelkanter.
 */
export function landBorderPaths(
  borders: BorderSet,
  map: LoadedMap,
  ownerOf: (id: string) => string | undefined,
): { national: Path2D; provincial: Path2D } {
  const national = new Path2D(), provincial = new Path2D();
  for (const [k, path] of borders.paths) {
    const a = map.indexToId[Math.floor(k / 65536)], b = map.indexToId[k % 65536];
    if (!a || !b) continue;
    (ownerOf(a) !== ownerOf(b) ? national : provincial).addPath(path);
  }
  return { national, provincial };
}

/**
 * Fronterna: gränser mellan provinser som hålls av nationer i krig med varandra. Delas i spelarens
 * egna fronter (där spelaren eller en allierad står på ena sidan) och övriga krigs fronter.
 */
export function warBorderPath(
  borders: BorderSet,
  map: LoadedMap,
  controllerOf: (id: string) => string | undefined,
  atWar: (a: string, b: string) => boolean,
  isOurs: (tag: string) => boolean,
): { own: Path2D | null; other: Path2D | null } {
  const own = new Path2D(), other = new Path2D();
  let anyOwn = false, anyOther = false;
  for (const [k, path] of borders.paths) {
    const a = map.indexToId[Math.floor(k / 65536)], b = map.indexToId[k % 65536];
    if (!a || !b) continue;
    const ca = controllerOf(a), cb = controllerOf(b);
    if (!ca || !cb || ca === cb || !atWar(ca, cb)) continue;
    if (isOurs(ca) || isOurs(cb)) {
      own.addPath(path);
      anyOwn = true;
    } else {
      other.addPath(path);
      anyOther = true;
    }
  }
  return { own: anyOwn ? own : null, other: anyOther ? other : null };
}
