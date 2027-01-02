/**
 * Flaggor 1936–45, ritade som enkel SVG i 30×20 (de visas små). Tyskland har de svartvitröda färgerna
 * med ett järnkors i stället för hakkorset, och Sovjet en stjärna (symbolpolicyn i projektplanen).
 */
import type { ReactNode } from "react";
import type { GameState, NationTag } from "@otw/sim";

const R = (x: number, y: number, w: number, h: number, f: string, k?: string) => <rect key={k ?? `${x},${y},${w},${h},${f}`} x={x} y={y} width={w} height={h} fill={f} />;
/** Vågräta ränder; ett tal före färgen ger randens andel. */
const H = (...c: (string | [number, string])[]) => stripes(c, true);
const V = (...c: (string | [number, string])[]) => stripes(c, false);
function stripes(c: (string | [number, string])[], horizontal: boolean): ReactNode {
  const parts = c.map((x) => (typeof x === "string" ? ([1, x] as [number, string]) : x));
  const total = parts.reduce((s, [n]) => s + n, 0);
  let at = 0;
  return parts.map(([n, f], i) => {
    const size = ((horizontal ? 20 : 30) * n) / total;
    const r = horizontal ? R(0, at, 30, size + 0.05, f, `s${i}`) : R(at, 0, size + 0.05, 20, f, `s${i}`);
    at += size;
    return r;
  });
}
const C = (x: number, y: number, r: number, f: string, k = "") => <circle key={`c${x},${y},${r}${k}`} cx={x} cy={y} r={r} fill={f} />;
const P = (d: string, f: string) => <path key={d} d={d} fill={f} />;
function star(x: number, y: number, r: number, f: string, points = 5, inner = 0.4): ReactNode {
  const pts = Array.from({ length: points * 2 }, (_, i) => {
    const a = (Math.PI * i) / points - Math.PI / 2, q = i % 2 ? r * inner : r;
    return `${(x + q * Math.cos(a)).toFixed(2)},${(y + q * Math.sin(a)).toFixed(2)}`;
  });
  return <polygon key={`st${x},${y},${r}`} points={pts.join(" ")} fill={f} />;
}
const crescent = (x: number, y: number, r: number, f: string, bg: string) => [C(x, y, r, f, "m"), C(x + r * 0.35, y, r * 0.8, bg, "n")];
/** Nordiskt kors. */
const nordic = (bg: string, c: string, inner?: string) => [R(0, 0, 30, 20, bg), R(8, 0, 5, 20, c), R(0, 7.5, 30, 5, c), ...(inner ? [R(9.5, 0, 2, 20, inner), R(0, 9, 30, 2, inner)] : [])];
const union = (w = 30, h = 20) => (
  <svg key="uj" x={0} y={0} width={w} height={h} viewBox="0 0 30 20" preserveAspectRatio="none">
    {R(0, 0, 30, 20, "#1f3a7a")}
    <path d="M0 0 L30 20 M30 0 L0 20" stroke="#fff" strokeWidth="4" />
    <path d="M0 0 L30 20 M30 0 L0 20" stroke="#c8202f" strokeWidth="1.6" />
    <path d="M15 0 V20 M0 10 H30" stroke="#fff" strokeWidth="6.6" />
    <path d="M15 0 V20 M0 10 H30" stroke="#c8202f" strokeWidth="4" />
  </svg>
);
const southern = (f: string) => [star(23, 3.5, 1.4, f), star(20, 9, 1.4, f), star(26, 8, 1.4, f), star(23, 16, 1.6, f)];

const RED = "#c8202f", WHITE = "#fff", BLUE = "#1f4fa0", NAVY = "#1f3a7a", GREEN = "#1f7a3d", YELLOW = "#f2c230", BLACK = "#1b1a17", SKY = "#6fb0e0";

const FLAGS: Record<string, ReactNode> = {
  GER: [H(BLACK, WHITE, RED), P("M13.4 4 h3.2 L16 8.6 L20.6 8.4 v3.2 L16 11.4 L16.6 16 h-3.2 L14 11.4 L9.4 11.6 v-3.2 L14 8.6 z", WHITE), P("M14 4.8 h2 L15.4 9.2 L19.8 9 v2 L15.4 10.8 L16 15.2 h-2 L14.6 10.8 L10.2 11 v-2 L14.6 9.2 z", BLACK)],
  SOV: [R(0, 0, 30, 20, "#c3241c"), star(8, 7.5, 6, "#f5c542"), star(8, 7.5, 3.4, "#c3241c")],
  USA: [H(...Array.from({ length: 13 }, (_, i) => (i % 2 ? WHITE : RED))), R(0, 0, 13, 10.8, NAVY), ...[2, 5.4, 8.8].flatMap((y) => [2, 5, 8, 11].map((x) => C(x, y, 0.75, WHITE)))],
  ENG: union(),
  FRA: V(NAVY, WHITE, RED),
  ITA: [V(GREEN, WHITE, RED), P("M12 6 h6 v5 q0 3 -3 4 q-3 -1 -3 -4 z", BLUE), P("M12.7 6.7 h4.6 v4.2 q0 2.3 -2.3 3.2 q-2.3 -0.9 -2.3 -3.2 z", RED), R(14.4, 6.7, 1.2, 7.2, WHITE), R(12.7, 9, 4.6, 1.2, WHITE)],
  JAP: [R(0, 0, 30, 20, WHITE), C(15, 10, 6, "#bf1e2e")],
  CHI: [R(0, 0, 30, 20, RED), R(0, 0, 15, 10, NAVY), star(7.5, 5, 4, WHITE, 12, 0.6), C(7.5, 5, 2, NAVY), C(7.5, 5, 1.6, WHITE, "i")],
  POL: H(WHITE, RED),
  AFG: [V(BLACK, RED, GREEN), C(15, 10, 3, WHITE)],
  ALB: [R(0, 0, 30, 20, RED), P("M15 4 l2 3 l5 -1 l-2 4 l2 3 l-5 0 l-2 4 l-2 -4 l-5 0 l2 -3 l-2 -4 l5 1 z", BLACK)],
  ARG: [H(SKY, WHITE, SKY), C(15, 10, 2, YELLOW)],
  AST: [R(0, 0, 30, 20, NAVY), union(15, 10), star(7.5, 15, 2.4, WHITE, 7, 0.45), ...southern(WHITE)],
  AUS: H(RED, WHITE, RED),
  BEL: V(BLACK, YELLOW, RED),
  BHU: [P("M0 0 H30 L0 20 z", YELLOW), P("M30 0 V20 H0 z", "#d8702a"), P("M6 15 Q12 8 16 11 T25 5 L24 7 Q19 12 15 13 T7 17 z", WHITE)],
  BOL: H(RED, YELLOW, GREEN),
  BRA: [R(0, 0, 30, 20, GREEN), P("M15 2 L28 10 L15 18 L2 10 z", YELLOW), C(15, 10, 4.2, NAVY), P("M11 9 Q15 7.6 19 11 L18.8 12 Q15 9 11 10 z", WHITE)],
  BUL: H(WHITE, GREEN, RED),
  CAN: [R(0, 0, 30, 20, RED), union(15, 10), P("M20 7 h5 v4.5 q0 3 -2.5 4 q-2.5 -1 -2.5 -4 z", WHITE), C(22.5, 10.5, 1.5, GREEN)],
  CHC: [R(0, 0, 30, 20, RED), star(8, 7, 4, YELLOW)],
  CHL: [H(WHITE, RED), R(0, 0, 10, 10, BLUE), star(5, 5, 3, WHITE)],
  COL: H([2, YELLOW], BLUE, RED),
  COS: H([1, NAVY], [1, WHITE], [2, RED], [1, WHITE], [1, NAVY]),
  CUB: [H(BLUE, WHITE, BLUE, WHITE, BLUE), P("M0 0 L14 10 L0 20 z", RED), star(4.8, 10, 3, WHITE)],
  CZE: [H(WHITE, RED), P("M0 0 L15 10 L0 20 z", BLUE)],
  DAN: [R(0, 0, 30, 20, RED), ...[9, 14].flatMap((y) => [R(6.9, y - 2, 1.2, 4, WHITE), R(5.5, y - 0.6, 4, 1.2, WHITE)]), P("M5 6 l0.6 -2.5 l1.2 1.4 l0.7 -1.8 l0.7 1.8 l1.2 -1.4 l0.6 2.5 z", YELLOW)],
  DEN: nordic("#c8202f", WHITE),
  DOM: [R(0, 0, 30, 20, WHITE), R(0, 0, 13, 8, NAVY), R(17, 12, 13, 8, NAVY), R(17, 0, 13, 8, RED), R(0, 12, 13, 8, RED)],
  ECU: [H([2, YELLOW], BLUE, RED), C(15, 9, 2.4, "#8a6a3a")],
  EGY: [R(0, 0, 30, 20, GREEN), ...crescent(13, 10, 5.5, WHITE, GREEN), star(17, 7.4, 1.1, WHITE), star(17, 12.6, 1.1, WHITE), star(19.5, 10, 1.1, WHITE)],
  EST: H("#2f7fc4", BLACK, WHITE),
  ETH: H(GREEN, YELLOW, RED),
  FIN: nordic(WHITE, "#1f4f93"),
  GRE: [H(...Array.from({ length: 9 }, (_, i) => (i % 2 ? WHITE : "#2b6cb0"))), R(0, 0, 11.1, 11.1, "#2b6cb0"), R(4.4, 0, 2.3, 11.1, WHITE), R(0, 4.4, 11.1, 2.3, WHITE)],
  GUA: [V(SKY, WHITE, SKY), C(15, 10, 2, GREEN)],
  GXC: [R(0, 0, 30, 20, RED), R(0, 0, 15, 10, NAVY), star(7.5, 5, 4, WHITE, 12, 0.6), C(7.5, 5, 1.6, WHITE)],
  HAI: [H(NAVY, RED), R(11, 6, 8, 8, WHITE), C(15, 10, 2, GREEN)],
  HOL: H(RED, WHITE, NAVY),
  HON: [H(BLUE, WHITE, BLUE), star(15, 10, 1.1, BLUE), star(11, 8.4, 1.1, BLUE), star(19, 8.4, 1.1, BLUE), star(11, 11.8, 1.1, BLUE), star(19, 11.8, 1.1, BLUE)],
  HUN: [H(RED, WHITE, GREEN), P("M12.8 6.5 h4.4 v4 q0 2.6 -2.2 3.4 q-2.2 -0.8 -2.2 -3.4 z", "#a88432")],
  ICL: nordic("#1f4f93", WHITE, RED),
  IRE: V(GREEN, WHITE, "#e8812e"),
  IRQ: [H(BLACK, WHITE, GREEN), P("M0 0 L9 3.5 V16.5 L0 20 z", RED), star(4, 7, 1.5, WHITE, 7), star(4, 13, 1.5, WHITE, 7)],
  LAT: H([2, "#8c2030"], [1, WHITE], [2, "#8c2030"]),
  LIB: [H(...Array.from({ length: 11 }, (_, i) => (i % 2 ? WHITE : RED))), R(0, 0, 9, 9.1, NAVY), star(4.5, 4.6, 3, WHITE)],
  LIT: H(YELLOW, GREEN, RED),
  LUX: H(RED, WHITE, "#57a5d8"),
  MAN: [R(0, 0, 30, 20, YELLOW), R(0, 0, 13, 2.5, RED), R(0, 2.5, 13, 2.5, BLUE), R(0, 5, 13, 2.5, WHITE), R(0, 7.5, 13, 2.5, BLACK)],
  MEX: [V(GREEN, WHITE, RED), C(15, 10, 2.4, "#8a6a3a")],
  MON: [V(RED, BLUE, RED), star(5, 5, 2.6, YELLOW), R(3.2, 9, 3.6, 6, YELLOW)],
  NEP: [R(0, 0, 30, 20, "#e9dfc6"), P("M6 1 L22 9 H11 L22 19 H6 z", BLUE), P("M7.4 3.2 L17 8 H8.4 L18.6 17.8 H7.4 z", RED), C(10, 14, 1.7, WHITE), C(10, 7, 1.3, WHITE)],
  NIC: [H(BLUE, WHITE, BLUE), P("M15 7.6 l2.6 4.6 h-5.2 z", YELLOW)],
  NOR: nordic("#c8202f", WHITE, "#1f3a7a"),
  NZL: [R(0, 0, 30, 20, NAVY), union(15, 10), ...southern("#d8303f")],
  OMA: R(0, 0, 30, 20, "#b3202c"),
  PAN: [R(0, 0, 30, 20, WHITE), R(15, 0, 15, 10, RED), R(0, 10, 15, 10, BLUE), star(7.5, 5, 2.6, BLUE), star(22.5, 15, 2.6, RED)],
  PAR: [H(RED, WHITE, BLUE), C(15, 10, 2.2, GREEN), C(15, 10, 1.4, WHITE)],
  PER: [H(GREEN, WHITE, RED), C(15, 10, 2.6, YELLOW)],
  PHI: [H(BLUE, RED), P("M0 0 L16 10 L0 20 z", WHITE), star(5.4, 10, 3, YELLOW, 8, 0.5)],
  POR: [V([2, GREEN], [3, RED]), C(12, 10, 4, YELLOW), P("M10.2 7.8 h3.6 v2.8 q0 1.8 -1.8 2.4 q-1.8 -0.6 -1.8 -2.4 z", WHITE)],
  PRU: V(RED, WHITE, RED),
  ROM: V(NAVY, YELLOW, RED),
  SAF: [H("#e8812e", WHITE, NAVY), R(12.5, 8, 5, 4, NAVY), R(12.5, 9.5, 5, 1, WHITE), R(14.5, 8, 1, 4, WHITE)],
  SAL: [H(BLUE, WHITE, BLUE), C(15, 10, 2.2, YELLOW)],
  SAU: [R(0, 0, 30, 20, "#1f6b3a"), R(6, 6, 18, 3.4, WHITE), R(8, 13, 14, 1, WHITE)],
  SHX: [R(0, 0, 30, 20, RED), R(0, 0, 15, 10, NAVY), star(7.5, 5, 4, WHITE, 12, 0.6), C(7.5, 5, 1.6, WHITE)],
  SIA: H([1, RED], [1, WHITE], [2, NAVY], [1, WHITE], [1, RED]),
  SIK: [R(0, 0, 30, 20, RED), star(15, 10, 5, YELLOW, 6)],
  SLK: [H(WHITE, BLUE, RED), P("M6 5.5 h8 v5.5 q0 3.4 -4 4.8 q-4 -1.4 -4 -4.8 z", WHITE), P("M6.7 6.2 h6.6 v4.8 q0 2.8 -3.3 4 q-3.3 -1.2 -3.3 -4 z", RED), R(9.4, 7, 1.2, 6.4, WHITE), R(7.8, 8.2, 4.4, 1, WHITE), R(7.4, 10.2, 5.2, 1, WHITE)],
  SPA: [H([1, RED], [2, YELLOW], [1, RED]), P("M8 7 h4 v4 q0 2 -2 2.8 q-2 -0.8 -2 -2.8 z", "#9a4a2a")],
  SPR: H(RED, YELLOW, "#6a3a86"),
  SWE: nordic("#1f5fa0", "#f2c230"),
  SWI: [R(0, 0, 30, 20, RED), R(13.2, 4.5, 3.6, 11, WHITE), R(9.5, 8.2, 11, 3.6, WHITE)],
  TAN: [R(0, 0, 30, 20, RED), C(15, 10, 4, YELLOW), C(15, 10, 2.8, RED, "i")],
  TIB: [R(0, 0, 30, 20, BLUE), ...[0, 2, 4, 6, 8].map((i) => P(`M15 12 L${i * 3.4 - 1} 0 h3.4 z`, RED)), C(15, 11, 2.6, YELLOW), P("M15 12 L26 20 H4 z", WHITE)],
  TUR: [R(0, 0, 30, 20, RED), ...crescent(11, 10, 5, WHITE, RED), star(17.4, 10, 2.2, WHITE)],
  URU: [H(...Array.from({ length: 9 }, (_, i) => (i % 2 ? BLUE : WHITE))), R(0, 0, 11, 11.1, WHITE), star(5.5, 5.5, 4, YELLOW, 8, 0.5)],
  VEN: [H(YELLOW, BLUE, RED), ...[9.5, 12.2, 15, 17.8, 20.5].map((x, i) => star(x, [11, 9.6, 9.1, 9.6, 11][i]!, 0.9, WHITE))],
  XSM: [R(0, 0, 30, 20, RED), R(0, 0, 15, 10, NAVY), star(7.5, 5, 4, WHITE, 12, 0.6), C(7.5, 5, 1.6, WHITE)],
  YEM: [R(0, 0, 30, 20, RED), R(7, 9, 14, 1.6, WHITE), P("M21 8 l4 1.8 l-4 1.8 z", WHITE), star(8, 4.5, 1.3, WHITE), star(22, 4.5, 1.3, WHITE), star(8, 15.5, 1.3, WHITE), star(22, 15.5, 1.3, WHITE)],
  YUG: H(BLUE, WHITE, RED),
  YUN: [R(0, 0, 30, 20, RED), R(0, 0, 15, 10, NAVY), star(7.5, 5, 4, WHITE, 12, 0.6), C(7.5, 5, 1.6, WHITE)],
};

/** Nationens flagga. `size` är höjden i px; okända nationer får sin kartfärg. */
export function Flag({ state, tag, size = 11 }: { state: GameState; tag: NationTag; size?: number }) {
  // Republikens flagga så länge nationalisterna finns som egen nation (World 1936).
  const art = FLAGS[tag === "SPA" && state.nations.SPN ? "SPR" : tag === "SPN" ? "SPA" : tag];
  return (
    <svg className="natflag" width={size * 1.5} height={size} viewBox="0 0 30 20" aria-hidden="true">
      {art ?? R(0, 0, 30, 20, state.nations[tag]?.color ?? "#777")}
    </svg>
  );
}
