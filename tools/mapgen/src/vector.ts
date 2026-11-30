/**
 * Gemensamma hjälpfunktioner för kartgeneratorn: namn till id och gränslinjer som vektorer
 * (pixelkanter → linjer → utjämnade och förenklade).
 */

export function slugify(name: string): string {
  const special: Record<string, string> = { ł: "l", Ł: "l", ø: "o", Ø: "o", æ: "ae", Æ: "ae", ß: "ss", đ: "d", Đ: "d", ı: "i" };
  return name
    .replace(/[łŁøØæÆßđĐı]/g, (c) => special[c]!)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/**
 * Gränslinjer mellan landprovinser som vektorer, ur ett indexraster (0 = ingen provins).
 * Kartan går runt i öst–väst. Koordinater ×2 som heltal.
 */
export function buildBordersFromIndex(W: number, H: number, index: Uint32Array, isLand: (idx: number) => boolean) {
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
      const a = index[i]!;
      if (!a || !isLand(a)) continue;
      const r = index[x < W - 1 ? i + 1 : i - W + 1]!;
      if (r && r !== a && isLand(r)) add(a, r, y * VW + x + 1, (y + 1) * VW + x + 1);
      if (y + 1 < H) {
        const d = index[i + W]!;
        if (d && d !== a && isLand(d)) add(a, d, (y + 1) * VW + x, (y + 1) * VW + x + 1);
      }
    }
  }
  return linesFromEdges(edges, VW);
}

/** Kedjar, jämnar ut och förenklar kanterna per provinspar (nyckel a·65536 + b). */
export function linesFromEdges(edges: Map<number, number[]>, VW: number) {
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

export function chain(list: number[]): number[][] {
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

export function smooth(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i + 1 < pts.length; i++) out.push([(pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2]);
  out.push(pts[pts.length - 1]!);
  return out;
}

export function chaikin(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i]!, [bx, by] = pts[i + 1]!;
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

export function simplify(pts: [number, number][], eps: number): [number, number][] {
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
