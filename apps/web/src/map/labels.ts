/**
 * Landsnamn i bakgrunden, i HoI2-anda: stora, glesa versaler som följer landets
 * huvudriktning med en lätt båge. Räknas ut från de provinser nationen kontrollerar
 * (sammanhängande områden) och ritas i kartkoordinater, så de skalar med zoomen.
 */
import type { GameState } from "@otw/sim";
import { coarseIndex, type LoadedMap, type MapMeta } from "./mapData.js";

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
  /** Förskjutning vinkelrätt mot axeln. */
  c: number;
  /** Teckenstorlek i kartpixlar. */
  size: number;
  /** Mittpunkt längs huvudaxeln. */
  u0: number;
}

/** Områden mindre än detta får inget namn (km²). */
const MIN_AREA_KM2 = 12000;
/** Max lutning (grader) – brantare text blir svårläst. */
const MAX_ANGLE = 40;

export function computeCountryLabels(state: GameState, map: LoadedMap): CountryLabel[] {
  const meta = map.meta;
  const MW = meta.width;
  const unwrap = (x: number, ref: number) => (map.wrapX ? ref + ((((x - ref) % MW) + MW * 1.5) % MW) - MW / 2 : x);
  // Kontrollant per provinsindex, för att se om texten hamnar över ett annat land.
  const ctrlByIndex = map.indexToId.map((id) => (id ? state.provinces[id]?.controller ?? "" : ""));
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
    // Sammanhängande områden. Namnet hamnar i första hand på området med huvudstaden
    // (Frankrike, inte Algeriet), annars på det största som får plats.
    const set = new Set(ids);
    const seen = new Set<string>();
    const comps: { ids: string[]; area: number }[] = [];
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
      if (area >= MIN_AREA_KM2) comps.push({ ids: comp, area });
    }
    const capital = nation.capital ?? "";
    comps.sort((p, q) => Number(q.ids.includes(capital)) - Number(p.ids.includes(capital)) || q.area - p.area);
    for (const { ids: best } of comps.slice(0, 3)) {
      // Viktat medelvärde och kovarians (vikt = yta).
      // Världskartan går runt: lägg alla punkter på samma sida om kartans kant som den största provinsen.
      const ref = metaById.get([...best].sort((a, b) => (metaById.get(b)?.areaKm2 ?? 0) - (metaById.get(a)?.areaKm2 ?? 0))[0]!)!.x;
      const pts = best.map((id) => {
        const m = metaById.get(id)!;
        const bw = m.bbox[2] - m.bbox[0] + 1, bh = m.bbox[3] - m.bbox[1] + 1;
        // Bboxens mitt i stället för stadens läge, så att formen blir rättvisande (utom när
        // provinsen går över kartans kant). Vikt och radie i kartpixlar (projektionen är inte ytriktig).
        const cx = bw > MW / 2 ? m.x : (m.bbox[0] + m.bbox[2]) / 2;
        const w = Math.min(bw, MW / 2) * bh * 0.65;
        return { x: unwrap(cx, ref), y: (m.bbox[1] + m.bbox[3]) / 2, w, r: Math.sqrt(w / Math.PI) };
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
      const clampA = (x: number) => Math.max(-lim, Math.min(lim, x));
      angle = clampA(angle);

      // Kandidater: huvudriktningen (med och utan båge), lite vriden, och vågrät.
      const deg = Math.PI / 180;
      const angles = [...new Set([angle, clampA(angle + 15 * deg), clampA(angle - 15 * deg), 0].map((x) => Math.round(x * 1000) / 1000))];
      const text = nation.name.toUpperCase();
      const frames = angles.flatMap((ang, i) => {
        const f = frame(pts, mx, my, ang, text);
        return i === 0 ? [f, { ...f, label: { ...f.label, a: 0, b: 0 } }] : [{ ...f, label: { ...f.label, a: 0, b: 0 } }];
      });
      // Fler kandidater: rak text centrerad på de största provinserna (för långsmala eller
      // oregelbundna länder, där mitten av hela området inte ligger i landet).
      const big = [...pts].sort((p, q) => q.w - p.w).slice(0, 30);
      const cap = frames[0]!.label.size;
      for (const ang of [...new Set([angles[0]!, 0])]) {
        for (const p of big) {
          frames.push({ label: { text, cx: p.x, cy: p.y, ex: Math.cos(ang), ey: Math.sin(ang), a: 0, b: 0, c: 0, size: cap, u0: 0 }, L: 0, H: 0, fixed: true });
        }
      }
      const placed = fitLabel(frames, tag, map, ctrlByIndex);
      if (placed) {
        labels.push(placed);
        break;
      }
    }
  }
  return labels;
}

interface Frame {
  label: CountryLabel;
  L: number;
  H: number;
  /** Bara exakt detta läge (inga förskjutningar). */
  fixed?: boolean;
}

/** Axel, utsträckning, båge och största storlek för en given textriktning. */
function frame(pts: { x: number; y: number; w: number; r: number }[], mx: number, my: number, angle: number, text: string): Frame {
  const ex = Math.cos(angle), ey = Math.sin(angle);
  const nx = -ey, ny = ex;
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
  // Bredd per tecken ≈ 0,72·storlek + spärrning 0,45·storlek.
  const size = Math.min(H * 0.42, (L * 0.78) / (text.length * 1.17));
  return { label: { text, cx: mx, cy: my, ex, ey, a, b, c: 0, size, u0: (umin + umax) / 2 }, L, H };
}

const MIN_SIZE = 14;
/** Andel av textens yta som får ligga över ett annat land (eller utanför kartan). */
const MAX_FOREIGN = 0.02;
/** Minst så här stor andel ska ligga över eget land (resten får vara hav). */
const MIN_OWN = 0.7;

/**
 * Krymper, flyttar och vrider texten tills den håller sig inom landet: provar minskande
 * storlekar och för varje storlek några riktningar och förskjutningar runt mitten.
 * Den största storlek som får plats vinner; vid lika föredras huvudriktningen nära mitten.
 */
function fitLabel(frames: Frame[], tag: string, map: LoadedMap, ctrl: string[]): CountryLabel | null {
  const offsets: [number, number][] = [];
  for (const du of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]) for (const dv of [0, 0.12, -0.12, 0.25, -0.25]) offsets.push([du, dv]);
  offsets.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
  const maxSize = Math.max(...frames.map((f) => f.label.size));
  // Först de vanliga lägena; de fasta lägena (på de största provinserna) bara om inget får plats.
  for (const pass of [frames.filter((f) => !f.fixed), frames.filter((f) => f.fixed)]) {
  for (let size = maxSize; size >= MIN_SIZE; size *= 0.9) {
    let best: { l: CountryLabel; score: number } | null = null;
    pass.forEach((f, fi) => {
      if (f.label.size < size) return; // texten får inte plats längs den här riktningen
      for (const [du, dv] of f.fixed ? [[0, 0] as [number, number]] : offsets) {
        const l = { ...f.label, size, u0: f.label.u0 + du * f.L, c: dv * f.H };
        const { own, foreign } = coverage(l, tag, map, ctrl);
        if (foreign > MAX_FOREIGN || own < MIN_OWN) continue;
        const score = own - (f.fixed ? 0.15 : 0.04 * fi) - 0.1 * Math.hypot(du, dv);
        if (!best || score > best.score) best = { l, score };
      }
    });
    if (best) return (best as { l: CountryLabel }).l;
  }
  }
  return null;
}

let measureCtx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number[]>();
const LABEL_FONT = (size: number) => `600 ${size}px Georgia, "Times New Roman", serif`;

/** Bokstävernas lägen längs bågen: mittpunkt, bredd och lutning per tecken. */
function layout(l: CountryLabel, ctx: CanvasRenderingContext2D) {
  const spacing = l.size * 0.45;
  const chars = [...l.text];
  let unit = widthCache.get(l.text);
  if (!unit) {
    ctx.font = LABEL_FONT(100);
    unit = chars.map((ch) => ctx.measureText(ch).width / 100);
    widthCache.set(l.text, unit);
  }
  const widths = unit.map((w) => w * l.size);
  const total = widths.reduce((s, w) => s + w, 0) + spacing * (widths.length - 1);
  let u = l.u0 - total / 2;
  const nx = -l.ey, ny = l.ex;
  return chars.map((ch, i) => {
    const w = widths[i]!;
    const uc = u + w / 2;
    u += w + spacing;
    const v = l.a * uc * uc + l.b * uc + l.c;
    return {
      ch,
      w,
      x: l.cx + uc * l.ex + v * nx,
      y: l.cy + uc * l.ey + v * ny,
      rot: Math.atan2(l.ey, l.ex) + Math.atan(2 * l.a * uc + l.b),
    };
  });
}

/** Andel provpunkter i texten som ligger i eget land respektive i ett annat land. */
function coverage(l: CountryLabel, tag: string, map: LoadedMap, ctrl: string[]) {
  measureCtx ??= document.createElement("canvas").getContext("2d")!;
  const { width: W, height: Hm } = map.meta;
  const idx = coarseIndex(map);
  const glyphs = layout(l, measureCtx);
  const expected = glyphs.filter((g) => g.ch !== " ").length * 20;
  let own = 0, foreign = 0, total = 0;
  for (const g of glyphs) {
    if (g.ch === " ") continue;
    const cos = Math.cos(g.rot), sin = Math.sin(g.rot);
    const foreignBefore = foreign;
    for (const fu of [-0.5, -0.25, 0, 0.25, 0.5]) {
      for (const fv of [-0.4, -0.13, 0.13, 0.4]) {
        const du = fu * g.w, dv = fv * l.size;
        let x = Math.floor(g.x + du * cos - dv * sin);
        const y = Math.floor(g.y + du * sin + dv * cos);
        if (map.wrapX) x = ((x % W) + W) % W;
        total++;
        if (x < 0 || y < 0 || x >= W || y >= Hm) {
          foreign++; // utanför kartan
          continue;
        }
        const c = ctrl[idx.data[Math.floor(y / idx.scale) * idx.w + Math.floor(x / idx.scale)]!];
        if (!c) continue; // hav
        if (c === tag) own++;
        else foreign++;
      }
    }
    // En enskild bokstav får inte sticka ut i ett grannland, och när det redan står klart
    // att för mycket hamnar utanför behöver resten inte provas.
    if (foreign - foreignBefore >= 2 || foreign > MAX_FOREIGN * expected) return { own: 0, foreign: 1 };
  }
  return { own: own / Math.max(1, total), foreign: foreign / Math.max(1, total) };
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
    const glyphs = layout(l, ctx);
    ctx.font = LABEL_FONT(l.size);
    ctx.fillStyle = `rgba(32, 26, 16, ${alpha})`;
    for (const g of glyphs) {
      if (g.ch === " ") continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      ctx.fillText(g.ch, 0, 0);
      ctx.restore();
    }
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
  // Långt utzoomat (hela världen) visas bara de spelbara nationernas huvudstäder.
  const capitals = new Set(
    Object.values(state.nations).flatMap((n) => (n.capital && (zoom >= 0.12 || n.playable) ? [n.capital] : [])),
  );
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
      ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
    }
  }
  ctx.restore();
}

/**
 * Befästningar: en liten bastion (femhörning) med nivån, till vänster om provinsens mittpunkt.
 * Syns när man zoomat in en bit (samma gräns som städerna).
 */
export function drawForts(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }) => boolean,
  zoom: number,
  /** Hur långt till vänster om mittpunkten ikonen ritas (förbi countern). */
  dx: number,
) {
  if (zoom < 0.3) return;
  ctx.save();
  ctx.font = "bold 9px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of Object.values(state.provinces)) {
    if (!p.fort) continue;
    const c = toScreen(p.x, p.y);
    const s = { x: c.x - dx, y: c.y };
    if (!visible(s)) continue;
    const r = 8;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      ctx.lineTo(s.x + r * Math.cos(a), s.y + r * Math.sin(a));
    }
    ctx.closePath();
    ctx.fillStyle = "#4a4a44";
    ctx.strokeStyle = "#e9e1c8";
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f3ecd8";
    ctx.fillText(String(p.fort), s.x, s.y + 1);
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
