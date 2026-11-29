/**
 * Landsnamn i bakgrunden, i HoI2-anda: stora, glesa versaler som följer landets
 * huvudriktning med en lätt båge. Räknas ut från de provinser nationen kontrollerar
 * (sammanhängande områden) och ritas i kartkoordinater, så de skalar med zoomen.
 */
import type { GameState } from "@otw/sim";
import type { MapMeta } from "./mapData.js";

export interface CountryLabel {
  text: string;
  /** Mittpunkt och axlar i kartkoordinater. */
  cx: number;
  cy: number;
  ex: number; // huvudaxel (enhetsvektor)
  ey: number;
  /** Bågen: v = a·u² + b·u (u längs huvudaxeln, v vinkelrätt). */
  a: number;
  b: number;
  /** Teckenstorlek i kartpixlar. */
  size: number;
  /** Mittpunkt längs huvudaxeln. */
  u0: number;
}

/** Områden mindre än detta får inget namn (km²). */
const MIN_AREA_KM2 = 12000;
/** Max lutning (grader) – brantare text blir svårläst. */
const MAX_ANGLE = 40;

export function computeCountryLabels(state: GameState, meta: MapMeta & { kmPerPixel?: number }): CountryLabel[] {
  const kmPerPx = meta.kmPerPixel ?? 0.75;
  const metaById = new Map(meta.provinces.map((p) => [p.id, p]));
  const byNation = new Map<string, string[]>();
  for (const p of Object.values(state.provinces)) {
    const list = byNation.get(p.controller) ?? [];
    list.push(p.id);
    byNation.set(p.controller, list);
  }

  const labels: CountryLabel[] = [];
  for (const [tag, ids] of [...byNation].sort(([a], [b]) => a.localeCompare(b))) {
    const nation = state.nations[tag];
    if (!nation) continue;
    // Sammanhängande områden; namnet hamnar på det största.
    const set = new Set(ids);
    const seen = new Set<string>();
    let best: string[] = [];
    let bestArea = 0;
    for (const start of ids) {
      if (seen.has(start)) continue;
      const comp: string[] = [];
      const queue = [start];
      seen.add(start);
      while (queue.length) {
        const cur = queue.pop()!;
        comp.push(cur);
        for (const n of state.provinces[cur]!.neighbors) {
          if (set.has(n) && !seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
        }
      }
      const area = comp.reduce((s, id) => s + (metaById.get(id)?.areaKm2 ?? 0), 0);
      if (area > bestArea) {
        bestArea = area;
        best = comp;
      }
    }
    if (bestArea < MIN_AREA_KM2) continue;

    // Viktat medelvärde och kovarians (vikt = yta).
    const pts = best.map((id) => {
      const m = metaById.get(id)!;
      // Använd bboxens mitt i stället för stadens läge, så att formen blir rättvisande.
      return { x: (m.bbox[0] + m.bbox[2]) / 2, y: (m.bbox[1] + m.bbox[3]) / 2, w: m.areaKm2, r: Math.sqrt(m.areaKm2 / Math.PI) / kmPerPx };
    });
    const W = pts.reduce((s, p) => s + p.w, 0);
    const mx = pts.reduce((s, p) => s + p.x * p.w, 0) / W;
    const my = pts.reduce((s, p) => s + p.y * p.w, 0) / W;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of pts) {
      sxx += p.w * (p.x - mx) ** 2;
      syy += p.w * (p.y - my) ** 2;
      sxy += p.w * (p.x - mx) * (p.y - my);
    }
    let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    // Läs alltid från vänster till höger och inte för brant.
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    const lim = (MAX_ANGLE * Math.PI) / 180;
    angle = Math.max(-lim, Math.min(lim, angle));
    const ex = Math.cos(angle), ey = Math.sin(angle);
    const nx = -ey, ny = ex;

    // Utsträckning längs och tvärs axeln.
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    const uv = pts.map((p) => {
      const u = (p.x - mx) * ex + (p.y - my) * ey;
      const v = (p.x - mx) * nx + (p.y - my) * ny;
      umin = Math.min(umin, u - p.r);
      umax = Math.max(umax, u + p.r);
      vmin = Math.min(vmin, v - p.r);
      vmax = Math.max(vmax, v + p.r);
      return { u, v, w: p.w };
    });
    const L = umax - umin;
    const H = vmax - vmin;

    // Båge: minsta kvadrat för v = a·u² + b·u + c.
    let a = 0, b = 0;
    if (uv.length >= 3) {
      const s = { n: 0, u: 0, u2: 0, u3: 0, u4: 0, v: 0, uv: 0, u2v: 0 };
      for (const q of uv) {
        const w = q.w;
        s.n += w; s.u += w * q.u; s.u2 += w * q.u ** 2; s.u3 += w * q.u ** 3; s.u4 += w * q.u ** 4;
        s.v += w * q.v; s.uv += w * q.u * q.v; s.u2v += w * q.u ** 2 * q.v;
      }
      const sol = solve3([
        [s.u4, s.u3, s.u2, s.u2v],
        [s.u3, s.u2, s.u, s.uv],
        [s.u2, s.u, s.n, s.v],
      ]);
      if (sol) {
        [a, b] = sol;
        // Begränsa bågen så att den inte blir en "banan".
        const half = L / 2;
        const maxSag = H * 0.18;
        if (Math.abs(a) * half * half > maxSag) a = (Math.sign(a) * maxSag) / (half * half);
        b = Math.max(-0.25, Math.min(0.25, b));
      }
    }

    const text = nation.name.toUpperCase();
    // Bredd per tecken ≈ 0,72·storlek + spärrning 0,45·storlek.
    const size = Math.min(H * 0.42, (L * 0.78) / (text.length * 1.17));
    if (size < 14) continue;
    labels.push({ text, cx: mx, cy: my, ex, ey, a, b, size, u0: (umin + umax) / 2 });
  }
  return labels;
}

function solve3(m: number[][]): [number, number, number] | null {
  const A = m.map((r) => [...r]);
  for (let i = 0; i < 3; i++) {
    let piv = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[piv]![i]!)) piv = r;
    if (Math.abs(A[piv]![i]!) < 1e-9) return null;
    [A[i], A[piv]] = [A[piv]!, A[i]!];
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const f = A[r]![i]! / A[i]![i]!;
      for (let c = i; c < 4; c++) A[r]![c]! -= f * A[i]![c]!;
    }
  }
  return [A[0]![3]! / A[0]![0]!, A[1]![3]! / A[1]![1]!, A[2]![3]! / A[2]![2]!];
}

/**
 * Ritar landsnamnen. `ctx` ska ha en transform från kartkoordinater till skärm (skala = zoom).
 */
export function drawCountryLabels(ctx: CanvasRenderingContext2D, labels: CountryLabel[], zoom: number) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const l of labels) {
    const screenSize = l.size * zoom;
    if (screenSize < 9) continue;
    // Tona ut när texten blir väldigt stor (inzoomat) – då är den mest i vägen.
    const alpha = screenSize > 260 ? 0 : screenSize > 150 ? 0.32 * (1 - (screenSize - 150) / 110) : 0.32;
    if (alpha <= 0.01) continue;
    ctx.fillStyle = `rgba(32, 26, 16, ${alpha})`;
    ctx.font = `600 ${l.size}px Georgia, "Times New Roman", serif`;
    const spacing = l.size * 0.45;
    const widths = [...l.text].map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((s, w) => s + w, 0) + spacing * (widths.length - 1);
    let u = l.u0 - total / 2;
    const nx = -l.ey, ny = l.ex;
    [...l.text].forEach((ch, i) => {
      const w = widths[i]!;
      const uc = u + w / 2;
      const v = l.a * uc * uc + l.b * uc;
      const x = l.cx + uc * l.ex + v * nx;
      const y = l.cy + uc * l.ey + v * ny;
      const tangent = Math.atan(2 * l.a * uc + l.b);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(l.ey, l.ex) + tangent);
      if (ch !== " ") ctx.fillText(ch, 0, 0);
      ctx.restore();
      u += w + spacing;
    });
  }
  ctx.restore();
}

/** Ritar huvudstäder (stjärna) och större städer (punkt, storlek efter folkmängd). */
export function drawCities(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  meta: MapMeta,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }) => boolean,
  zoom: number,
) {
  const capitals = new Set(Object.values(state.nations).flatMap((n) => (n.capital ? [n.capital] : [])));
  ctx.save();
  for (const p of meta.provinces) {
    const isCapital = capitals.has(p.id);
    const pop = p.cityPop ?? 0;
    if (!isCapital && (pop < 300_000 || zoom < 0.3)) continue;
    const s = toScreen(p.x, p.y);
    if (!visible(s)) continue;
    if (isCapital) {
      star(ctx, s.x, s.y, zoom < 0.3 ? 6 : 8);
    } else {
      const r = pop >= 1_500_000 ? 4.5 : pop >= 700_000 ? 3.5 : 2.6;
      ctx.fillStyle = "#2b2a24";
      ctx.strokeStyle = "#efe6cf";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(s.x - r, s.y - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = "#e8c547";
  ctx.strokeStyle = "#2b2a24";
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
}
