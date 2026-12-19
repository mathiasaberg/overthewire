/**
 * Vädersymboler i stil med WMO:s stationsmodell (väderkartornas symboler): samma figurer på kartan
 * (canvas, Path2D) och i panelerna (SVG). Grönt för regn och snö, rött för åska, brunt för sand.
 * Figurerna är ritade i en ruta om 40 × 40 med mitten i (20, 20).
 */
import type { RegionWeather, WeatherKind } from "@otw/sim";

export type WeatherSymbol = WeatherKind | "sandstorm";

interface Stroke {
  d: string;
  color: string;
  /** Fylld figur (annars bara linje). */
  fill?: string;
  width?: number;
  dash?: number[];
}

const GREEN = "#2e8b3e";
const RED = "#c0392b";
const BROWN = "#9a6b32";
const INK = "#4a463c";
const PAPER = "#e9dfc3";

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;

export const SYMBOLS: Record<WeatherSymbol, Stroke[]> = {
  clear: [{ d: circle(20, 20, 9), color: "#8c8470", width: 1.5, dash: [2, 3] }],
  overcast: [
    { d: circle(20, 20, 10), color: INK, fill: PAPER, width: 2 },
    { d: "M20 10 A10 10 0 0 1 20 30 Z", color: INK, fill: INK, width: 0.5 },
  ],
  rain: [
    { d: circle(11, 20, 5.5), color: GREEN, fill: GREEN, width: 0.5 },
    { d: circle(29, 20, 5.5), color: GREEN, fill: GREEN, width: 0.5 },
  ],
  storm: [{ d: "M10 35 L10 5 L26 5 L16 21 L30 35 M30 35 L22 34 M30 35 L29 27", color: RED, width: 2.6 }],
  snow: [{ d: "M20 9 L20 31 M10 14 L30 26 M10 26 L30 14", color: GREEN, width: 2.6 }],
  blizzard: [{ d: "M20 35 L20 5 M13 12 L20 5 L27 12 M9 17 L31 17 M9 25 L31 25", color: GREEN, width: 2.6 }],
  sandstorm: [{ d: "M26 9 C14 5 10 17 20 20 C30 23 26 35 14 31 M2 20 L38 20 M31 14 L38 20 L31 26", color: BROWN, width: 2.6 }],
};

export const SYMBOL_NAMES: Record<WeatherSymbol, string> = {
  clear: "Clear",
  overcast: "Overcast",
  rain: "Rain",
  storm: "Storm",
  snow: "Snow",
  blizzard: "Blizzard",
  sandstorm: "Sandstorm",
};

/** Symbolen för regionens väder (storm i öken är sandstorm). */
export function symbolOf(r: RegionWeather): WeatherSymbol {
  return r.weather === "storm" && r.climate === "desert" ? "sandstorm" : r.weather;
}

/** Visas på kartan: bara väder som påverkar spelet (inte klart och mulet). */
export function shownOnMap(s: WeatherSymbol): boolean {
  return s !== "clear" && s !== "overcast";
}

const pathCache = new Map<string, Path2D>();
function path2d(d: string): Path2D {
  let p = pathCache.get(d);
  if (!p) pathCache.set(d, (p = new Path2D(d)));
  return p;
}

/** Ritar symbolen med mitten i (x, y) och storleken `size` px, med en ljus kant (och ev. en pappersrund bakom). */
export function drawWeatherSymbol(ctx: CanvasRenderingContext2D, s: WeatherSymbol, x: number, y: number, size: number, opts: { disc?: boolean } = {}) {
  const k = size / 40;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(k, k);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // En rund "väderstation" av papper bakom symbolen, så att den läses även ovanpå trupperna.
  if (opts.disc) {
    ctx.beginPath();
    ctx.arc(20, 20, 24, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(236, 228, 204, 0.93)";
    ctx.fill();
    ctx.strokeStyle = "rgba(90, 82, 62, 0.7)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Ljus kant först, så att symbolen syns mot alla färger.
  for (const st of SYMBOLS[s]) {
    ctx.strokeStyle = "rgba(250, 246, 232, 0.9)";
    ctx.lineWidth = (st.width ?? 2) + 4;
    ctx.setLineDash([]);
    ctx.stroke(path2d(st.d));
  }
  for (const st of SYMBOLS[s]) {
    const p = path2d(st.d);
    if (st.fill) {
      ctx.fillStyle = st.fill;
      ctx.fill(p);
    }
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width ?? 2;
    ctx.setLineDash(st.dash ?? []);
    ctx.stroke(p);
  }
  ctx.restore();
}

/** Symbolen som liten SVG för paneler och teckenförklaring. */
export function WeatherIcon({ symbol, size = 16, title }: { symbol: WeatherSymbol; size?: number; title?: string }) {
  return (
    <svg className="wxicon" width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={title ?? SYMBOL_NAMES[symbol]}>
      <title>{title ?? SYMBOL_NAMES[symbol]}</title>
      {SYMBOLS[symbol].map((st, i) => (
        <path
          key={i}
          d={st.d}
          fill={st.fill ?? "none"}
          stroke={st.color}
          strokeWidth={st.width ?? 2}
          strokeDasharray={st.dash?.join(" ")}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
