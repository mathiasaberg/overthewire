/** Påminnelser i toppraden: sådant som väntar på spelaren. Klick öppnar fönstret eller väljer trupperna. */
import type { ReactNode } from "react";
import { researchSlots, RESOURCE_NAMES, RESOURCES, supplyAt, type GameState, type NationTag, type Unit, type UnitId } from "@otw/sim";
import { daysLeft, resourceFlow } from "./ResourceBar.js";
import { TipRow, TopTip } from "./TopTip.js";

export type AlertPanel = "production" | "trade" | "research" | "armies" | "politics";
interface Alert {
  id: string;
  label: string;
  /** Rött = brådskande, gult = att göra. */
  urgent?: boolean;
  count?: number;
  icon: ReactNode;
  tip: ReactNode;
  panel?: AlertPanel;
  units?: UnitId[];
}
const STOCK_WARN_DAYS = 90;
const STOCK_URGENT_DAYS = 30;
const LOW_SUPPLY = 0.4;
const IDLE_MIN_IC = 1;
const ROWS = 8;

const unitRows = (state: GameState, units: Unit[], value: (u: Unit) => string) => (
  <>
    {units.slice(0, ROWS).map((u) => (
      <TipRow key={u.id} label={`${u.name} · ${state.provinces[u.location]?.name ?? state.seaZones?.[u.location]?.name ?? ""}`} value={value(u)} />
    ))}
    {units.length > ROWS && <p>and {units.length - ROWS} more</p>}
  </>
);

function alertsOf(state: GameState, you: NationTag): Alert[] {
  const out: Alert[] = [];
  const econ = state.economy?.[you];
  const res = state.research?.[you];
  const mine = Object.values(state.units).filter((u) => u.owner === you);
  const cut = mine.filter((u) => u.cutSince !== undefined).sort((a, b) => a.cutSince! - b.cutSince!);
  if (cut.length) {
    out.push({
      id: "cut",
      label: `${cut.length} division${cut.length === 1 ? "" : "s"} cut off`,
      urgent: true,
      count: cut.length,
      icon: <path d="M6 1.2 A4.8 4.8 0 1 1 5.9 1.2 M6 3.6 v3 M6 8 v1" />,
      tip: <>{unitRows(state, cut, (u) => `${Math.floor((state.tick - u.cutSince!) / 24)} days`)}<p>Click to select them.</p></>,
      units: cut.map((u) => u.id),
    });
  }
  const hungry = mine.filter((u) => u.cutSince === undefined && supplyAt(state, u) < LOW_SUPPLY).sort((a, b) => supplyAt(state, a) - supplyAt(state, b));
  if (hungry.length) {
    out.push({
      id: "supply",
      label: `${hungry.length} division${hungry.length === 1 ? "" : "s"} short of supplies`,
      count: hungry.length,
      icon: <path d="M1.5 4 L6 1.5 L10.5 4 V9 L6 11 L1.5 9 z M1.5 4 L6 6.2 L10.5 4 M6 6.2 V11" />,
      tip: <>{unitRows(state, hungry, (u) => `${Math.round(supplyAt(state, u) * 100)}%`)}<p>Click to select them.</p></>,
      units: hungry.map((u) => u.id),
    });
  }
  if (econ) {
    const short = RESOURCES.map((r) => ({ r, days: daysLeft(state, you, r), net: resourceFlow(state, you, r).net })).filter((x) => x.days !== null && x.days < STOCK_WARN_DAYS).sort((a, b) => a.days! - b.days!);
    if (short.length) {
      out.push({
        id: "stock",
        label: `${RESOURCE_NAMES[short[0]!.r]} runs out in ${Math.floor(short[0]!.days!)} days`,
        urgent: short[0]!.days! < STOCK_URGENT_DAYS,
        count: short.length,
        icon: <path d="M3 1.5 h6 v9 h-6 z M3 4 h6 M3 8 h6" />,
        tip: <>{short.map((x) => <TipRow key={x.r} label={RESOURCE_NAMES[x.r]} value={x.days! < 1 ? "empty" : `${Math.floor(x.days!)} days`} tone="neg" />)}<p>With today's deficit. Click for trade.</p></>,
        panel: "trade",
      });
    }
    if (econ.unused > Math.max(IDLE_MIN_IC, econ.ic * 0.02)) {
      out.push({
        id: "idle",
        label: `${Math.round(econ.unused)} IC idle`,
        icon: <path d="M1 10.5 V6 L4 4 V6 L7 4 V6 L8.3 5 V1.5 H10.3 V10.5 z" />,
        tip: <p>Industry without work: {Math.round(econ.unused)} of {Math.round(econ.ic)} IC. Click to order something.</p>,
        panel: "production",
      });
    }
  }
  if (res) {
    const free = researchSlots(state, you) - res.active.length;
    if (free > 0) {
      out.push({
        id: "research",
        label: `${free} free research slot${free === 1 ? "" : "s"}`,
        count: free,
        icon: <path d="M4.5 1 h3 M5 1 v3.5 L1.8 10 q-0.3 1 0.7 1 h7 q1 0 0.7 -1 L7 4.5 V1 M3.4 7.5 h5.2" />,
        tip: <p>Click to choose what to research.</p>,
        panel: "research",
      });
    }
  }
  const armies = Object.values(state.armies ?? {}).filter((a) => a.owner === you && !a.leader);
  const air = Object.values(state.airCommands ?? {}).filter((a) => a.owner === you && !a.leader);
  const posts = [...armies, ...air];
  // Bara när det finns någon att utse.
  const spare = Object.values(state.leaders ?? {}).some((l) => l.nation === you);
  if (armies.length && spare) {
    out.push({
      id: "leader",
      label: `${armies.length} arm${armies.length === 1 ? "y" : "ies"} without a commander`,
      count: armies.length,
      icon: <path d="M6 1 L7.5 4.3 L11 4.7 L8.4 7.1 L9.1 10.6 L6 8.8 L2.9 10.6 L3.6 7.1 L1 4.7 L4.5 4.3 z" />,
      tip: <>{posts.slice(0, ROWS).map((a) => <TipRow key={a.id} label={a.name} value="none" />)}{posts.length > ROWS && <p>and {posts.length - ROWS} more</p>}<p>Click for Forces.</p></>,
      panel: "armies",
    });
  }
  return out;
}

export function Alerts({ state, you, onPanel, onUnits }: { state: GameState; you: NationTag; onPanel: (p: AlertPanel) => void; onUnits: (ids: UnitId[]) => void }) {
  const list = alertsOf(state, you);
  if (!list.length) return null;
  return (
    <div className="alerts" role="group" aria-label="Needs your attention">
      {list.map((a) => (
        <TopTip key={a.id} className={`alertbtn${a.urgent ? " urgent" : ""}`} label={a.label} onClick={() => (a.units ? onUnits(a.units) : a.panel && onPanel(a.panel))} tip={<><h4>{a.label}</h4>{a.tip}</>}>
          <svg width="16" height="16" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" strokeLinecap="round">{a.icon}</svg>
          {(a.count ?? 0) > 1 && <span>{a.count}</span>}
        </TopTip>
      ))}
    </div>
  );
}
