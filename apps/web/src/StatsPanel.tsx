/** Statistik över tid för stormakterna (history.ts): linjediagram med hårkors, förklaring och tabell. */
import { useRef, useState } from "react";
import { dateAt, HISTORY_METRICS, HISTORY_NATIONS, historyValues, type GameState, type HistoryMetric, type HistoryPoint, type NationTag } from "@otw/sim";
import { Flag } from "./Flag.js";

/** Fast färg per nation, prövad mot fönstrets papper (färgblindhet och kontrast); aldrig efter plats i listan. */
const COLORS: Record<NationTag, string> = { USA: "#257de0", ENG: "#e0601f", ITA: "#009a7c", JAP: "#c78400", FRA: "#d9608f", CHI: "#008a17", GER: "#6a4ce2", SOV: "#d93a3b" };
const OWN = "#2b2a24";
const colorOf = (t: NationTag) => COLORS[t] ?? OWN;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const W = 760, H = 320, L = 52, R = 110, T = 14, B = 28;

export function StatsPanel({ state, you, reveal, onClose }: { state: GameState; you: NationTag; reveal: boolean; onClose: () => void }) {
  const [metric, setMetric] = useState<HistoryMetric>("ic");
  const [off, setOff] = useState<NationTag[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  // Dagens värde läggs sist, så att kurvan når fram till nu.
  const now: HistoryPoint = { tick: state.tick, nations: {} };
  const tags = [...new Set([...HISTORY_NATIONS, you])].filter((t) => state.nations[t]);
  for (const t of tags) {
    const v = historyValues(state, t);
    if (!v) continue;
    now.nations[t] = state.economy?.[t]?.hidden ? { ic: v.ic } : v;
  }
  const past = state.history ?? [];
  const points = [...past.filter((p) => p.tick < state.tick), now];
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  const date = (tick: number) => {
    const d = dateAt(state.startDate, tick);
    return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
  };
  const known = tags.filter((t) => points.some((p) => p.nations[t]?.[metric] !== undefined));
  const shown = known.filter((t) => !off.includes(t));
  const t0 = points[0]!.tick, t1 = Math.max(points[points.length - 1]!.tick, t0 + 24);
  const top = niceMax(Math.max(1, ...points.flatMap((p) => shown.map((t) => p.nations[t]?.[metric] ?? 0))));
  const x = (tick: number) => L + ((tick - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - (v / top) * (H - T - B);
  // Manpower lagras i tusental.
  const fmt = (v: number) => (metric === "manpower" ? (v >= 1000 ? `${(v / 1000).toFixed(1)}M` : `${v}k`) : v.toLocaleString("en-US"));
  const labels = spread(shown.flatMap((t) => {
    const v = points[points.length - 1]!.nations[t]?.[metric];
    return v === undefined ? [] : [{ t, y: y(v) }];
  }));
  const at = hover === null ? null : points[hover];
  const move = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const tick = t0 + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (t1 - t0);
    let best = 0;
    points.forEach((p, i) => Math.abs(p.tick - tick) < Math.abs(points[best]!.tick - tick) && (best = i));
    setHover(best);
  };
  return (
    <div className="prodpanel mainpanel statspanel" role="dialog" aria-label="Statistics">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Statistics</h2>
      <div className="statstabs" role="tablist" aria-label="Measure">
        {(Object.keys(HISTORY_METRICS) as HistoryMetric[]).map((m) => (
          <button key={m} role="tab" aria-selected={m === metric} className={m === metric ? "on" : ""} onClick={() => setMetric(m)}>
            {HISTORY_METRICS[m]}
          </button>
        ))}
      </div>
      <div className="statslegend" role="group" aria-label="Nations">
        {known.map((t) => (
          <button key={t} aria-pressed={!off.includes(t)} className={off.includes(t) ? "off" : ""} onClick={() => setOff((o) => (o.includes(t) ? o.filter((z) => z !== t) : [...o, t]))} title={off.includes(t) ? "Show" : "Hide"}>
            <i style={{ background: colorOf(t) }} /> <Flag state={state} tag={t} /> {name(t)}
          </button>
        ))}
      </div>
      {past.length < 2 && <p className="prodnote">A new point is added every ten days, so the curves need a little time to grow.</p>}
      <div className="statschart">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${HISTORY_METRICS[metric]} over time`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(top * f)} y2={y(top * f)} stroke="#2b2a24" strokeOpacity={f ? 0.14 : 0.5} />
              <text x={L - 7} y={y(top * f) + 4} textAnchor="end">
                {fmt(Math.round(top * f))}
              </text>
            </g>
          ))}
          {ticks(state.startDate, t0, t1).map((k) => (
            <g key={k.tick}>
              <line x1={x(k.tick)} x2={x(k.tick)} y1={H - B} y2={H - B + 4} stroke="#2b2a24" strokeOpacity={0.5} />
              <text x={x(k.tick)} y={H - 9} textAnchor="middle">
                {k.label}
              </text>
            </g>
          ))}
          {at && <line x1={x(at.tick)} x2={x(at.tick)} y1={T} y2={H - B} stroke="#2b2a24" strokeOpacity={0.45} />}
          {shown.map((t) => (
            <path key={t} d={line(points, t, metric, x, y)} fill="none" stroke={colorOf(t)} strokeWidth={t === you ? 3.2 : 2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {(at ? [at] : points.slice(-1)).flatMap((p) => shown.map((t) => p.nations[t]?.[metric] !== undefined && <circle key={t} cx={x(p.tick)} cy={y(p.nations[t]![metric]!)} r={4} fill={colorOf(t)} stroke="#efe6cf" strokeWidth={2} />))}
          {labels.map((l) => (
            <text key={l.t} x={W - R + 9} y={l.y + 4} fontWeight={l.t === you ? 700 : 400}>
              {name(l.t)}
            </text>
          ))}
        </svg>
      </div>
      <div className="statschart">
      <table className="restable statstable">
        <caption>
          {date((at ?? now).tick)}
          {!at && " (now)"}
        </caption>
        <thead>
          <tr>
            <th>Nation</th>
            {(Object.keys(HISTORY_METRICS) as HistoryMetric[]).map((m) => (
              <th key={m} className={m === metric ? "on" : ""}>
                {HISTORY_METRICS[m]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tags.map((t) => {
            const v = (at ?? now).nations[t];
            return (
              <tr key={t}>
                <td>
                  <Flag state={state} tag={t} /> {name(t)}
                </td>
                {(Object.keys(HISTORY_METRICS) as HistoryMetric[]).map((m) => {
                  const n = v?.[m];
                  return <td key={m}>{n === undefined ? (v ? "?" : "–") : m === "manpower" ? (n >= 1000 ? `${(n / 1000).toFixed(1)}M` : `${n}k`) : n.toLocaleString("en-US")}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="prodnote">
        {reveal ? "Fog of war is off: everything is shown." : "Industry is public knowledge. The rest is known only for us and our allies (?)."} Divisions lost counts those destroyed, disbanded or handed over since the start.
      </p>
    </div>
  );
}

function line(points: HistoryPoint[], t: NationTag, m: HistoryMetric, x: (n: number) => number, y: (n: number) => number): string {
  let d = "", pen = false;
  for (const p of points) {
    const v = p.nations[t]?.[m];
    if (v === undefined) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(p.tick).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** Jämnt tak för axeln, delbart med fyra. */
function niceMax(v: number): number {
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10]) if (f * mag >= v) return Math.max(4, f * mag);
  return v;
}

/** Datummärken: månader i början, sedan kvartal och år. */
function ticks(startDate: string, t0: number, t1: number): { tick: number; label: string }[] {
  const start = Date.parse(startDate);
  const months = (t1 - t0) / 720;
  const every = months <= 8 ? 1 : months <= 24 ? 3 : months <= 48 ? 6 : 12;
  const out: { tick: number; label: string }[] = [];
  const d = new Date(start + t0 * 36e5);
  for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); ; m++) {
    const tick = (Date.UTC(y, m, 1) - start) / 36e5;
    if (tick > t1) break;
    const mm = ((m % 12) + 12) % 12, yy = y + Math.floor(m / 12);
    if (tick >= t0 && mm % every === 0) out.push({ tick, label: every === 12 || mm === 0 ? `${yy}` : MONTHS[mm]! });
  }
  return out;
}

/** Skjuter isär etiketterna så att de inte krockar. */
function spread(l: { t: NationTag; y: number }[]): { t: NationTag; y: number }[] {
  const out = [...l].sort((a, b) => a.y - b.y).map((o) => ({ ...o }));
  for (let i = 1; i < out.length; i++) out[i]!.y = Math.max(out[i]!.y, out[i - 1]!.y + 14);
  const over = out.length ? out[out.length - 1]!.y - (H - B) : 0;
  if (over > 0) {
    out[out.length - 1]!.y -= over;
    for (let i = out.length - 2; i >= 0; i--) out[i]!.y = Math.min(out[i]!.y, out[i + 1]!.y - 14);
  }
  return out;
}
