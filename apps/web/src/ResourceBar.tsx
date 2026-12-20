import { ownNeed, RESOURCE_NAMES, RESOURCES, type GameState, type NationTag, type Resource } from "@otw/sim";
import { formatManpower } from "./ProductionPanel.js";
import { ResourceIcon } from "./map/MapCanvas.js";

/** Dagens nettoflöde för en råvara: produktion (med syntet) − förbrukning ± handel och byteshandel. */
export function resourceFlow(state: GameState, you: NationTag, r: Resource): { made: number; used: number; trade: number; net: number } {
  const econ = state.economy?.[you];
  const synth = r === "oil" ? (econ?.synthProduced ?? 0) : r === "rare" ? (econ?.synthRareProduced ?? 0) : 0;
  const made = (econ?.resProduced?.[r] ?? 0) + synth;
  const used = econ?.resUsed?.[r] ?? 0;
  let trade = 0;
  for (const t of state.trades ?? []) {
    if (t.resource === r) {
      if (t.importer === you) trade += t.delivered ?? t.amount;
      // Exportören skickar hela lasten; det som rädare sänker kommer aldrig fram.
      if (t.exporter === you) trade -= t.delivered !== undefined ? t.delivered / (1 - (t.lost ?? 0)) : t.amount;
    }
    // Byteshandel: betalningen går åt andra hållet.
    if (t.payResource === r && t.payAmount) {
      if (t.importer === you) trade -= t.payAmount;
      if (t.exporter === you) trade += t.payAmount;
    }
  }
  return { made, used, trade, net: made - used + trade };
}

/** Kort tal för toppraden: 28k, 5.6k, 862, 9.7. */
function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 999_950) return `${(n / 1e6).toFixed(a >= 9_999_500 ? 0 : 1)}M`;
  if (a >= 9999.5) return `${Math.round(n / 1000)}k`;
  if (a >= 999.5) return `${(n / 1000).toFixed(1)}k`;
  if (a >= 99.5) return `${Math.round(n)}`;
  if (a >= 9.95) return n.toFixed(0);
  return n.toFixed(1).replace(/\.0$/, "");
}
function signed(n: number): string {
  if (Math.abs(n) < 0.05) return "±0";
  return (n > 0 ? "+" : "−") + compact(Math.abs(n));
}

/** Toppradens lager: arbetskraft och de fem råvarorna med förändring per dag. Klick öppnar respektive fönster. */
export function ResourceBar({ state, you, onTrade, onProduction }: { state: GameState; you: NationTag; onTrade: () => void; onProduction: () => void }) {
  const econ = state.economy?.[you];
  if (!econ) return null;
  const growth = econ.manpowerGrowth ?? 0;
  return (
    <div className="resbar" aria-label="Stockpiles">
      <button className="resitem" onClick={onProduction} title={`Manpower: ${formatManpower(econ.manpower ?? 0)} available, ${signed(growth * 1000)} recruits per day`}>
        <ManpowerIcon />
        <span className="resnums">
          <span className="resval">{compact((econ.manpower ?? 0) * 1000)}</span>
          <span className={`resdelta${growth > 0.05 ? " pos" : ""}`}>{signed(growth * 1000)}</span>
        </span>
      </button>
      {RESOURCES.map((r) => {
        const f = resourceFlow(state, you, r);
        const stock = econ.stock?.[r] ?? 0;
        const need = ownNeed(state, you, r);
        const days = need > 0 ? stock / need : Infinity;
        const low = days < 30;
        const tip = [
          `${RESOURCE_NAMES[r]}: ${Math.round(stock).toLocaleString("en-US")} in stock${Number.isFinite(days) ? ` (${days > 999 ? "999+" : Math.floor(days)} days)` : ""}`,
          `Made ${compact(f.made)}, used ${compact(f.used)}${Math.abs(f.trade) >= 0.05 ? `, trade ${signed(f.trade)}` : ""} per day`,
          `Change: ${signed(f.net)} per day`,
        ].join("\n");
        return (
          <button key={r} className={`resitem${low ? " low" : ""}`} onClick={onTrade} title={tip}>
            <ResourceIcon resource={r} size={12} />
            <span className="resnums">
              <span className="resval">{compact(stock)}</span>
              <span className={`resdelta${f.net > 0.05 ? " pos" : f.net < -0.05 ? " neg" : ""}`}>{signed(f.net)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ManpowerIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ verticalAlign: "-1px" }}>
      <circle cx="6" cy="3.2" r="2.2" fill="#c9c2ad" />
      <path d="M1.5 11.5 Q1.5 6.3 6 6.3 Q10.5 6.3 10.5 11.5 z" fill="#c9c2ad" />
    </svg>
  );
}
