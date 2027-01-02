import {
  dissentCombatFactor,
  dissentIcFactor,
  dissentRecruitFactor,
  fleetOilUse,
  lawOf,
  MOBILIZATION,
  officerCoverage,
  officerGrowth,
  ownNeed,
  RESOURCE_NAMES,
  RESOURCES,
  techFactor,
  wingOilUse,
  type GameState,
  type NationTag,
  type Resource,
} from "@otw/sim";
import { formatManpower } from "./ProductionPanel.js";
import { ResourceIcon } from "./map/MapCanvas.js";
import { TipRow, TopTip } from "./TopTip.js";
import { DISSENT_DRIVERS, dissentText } from "./ConsumerGoods.js";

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

/** Dagar tills lagret är slut med dagens underskott; null när det inte krymper. */
export function daysLeft(state: GameState, you: NationTag, r: Resource): number | null {
  const stock = state.economy?.[you]?.stock?.[r] ?? 0;
  const need = ownNeed(state, you, r);
  // Tomt lager: förbrukningen är redan nedskuren till det som kommer in, så nettot ser ut som noll.
  if (need > 0.05 && stock < need * 0.5 && resourceFlow(state, you, r).net < 0.05) return 0;
  const net = resourceFlow(state, you, r).net;
  return net < -0.05 ? stock / -net : null;
}

/** "45 days", eller år när det är långt dit. */
const longTime = (d: number) => (d >= 730 ? `${Math.round(d / 365)} years` : `${Math.floor(d)} days`);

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

/** Toppradens siffror: industri, missnöje, arbetskraft och råvaror med förändring per dag. Klick öppnar respektive fönster. */
export function ResourceBar({ state, you, onTrade, onProduction }: { state: GameState; you: NationTag; onTrade: () => void; onProduction: () => void }) {
  const econ = state.economy?.[you];
  if (!econ) return null;
  const growth = econ.manpowerGrowth ?? 0;
  const dissent = econ.dissent ?? 0;
  const drivers = Object.entries(econ.dissentDrivers ?? {}).filter(([, v]) => Math.abs(v) >= 0.005);
  const dDelta = drivers.reduce((s, [, v]) => s + v, 0);
  const pc = (f: number) => `${Math.round(f * 100)}%`;
  const r1 = (n: number) => `${Math.round(n * 10) / 10}`;
  const consumer = Math.min(econ.ic, econ.consumerGoods ?? 0);
  const warShare = econ.ic > 0 ? 1 - consumer / econ.ic : 0;
  const officers = econ.officers;
  const coverage = officerCoverage(state, you);
  return (
    <div className="resbar" aria-label="Industry and stockpiles">
      <TopTip
        className={`resitem${(econ.industryFactor ?? 1) < 0.999 ? " low" : ""}`}
        label={`Industry: ${Math.round(econ.ic)} IC`}
        onClick={onProduction}
        tip={
          <>
            <h4>Industry: {r1(econ.ic)} IC</h4>
            {(econ.industryFactor ?? 1) < 0.999 && <TipRow label="Raw material shortage" value={`×${(econ.industryFactor ?? 1).toFixed(2)}`} tone="neg" />}
            {dissent >= 1 && <TipRow label="Dissent" value={`×${dissentIcFactor(state, you).toFixed(2)}`} tone="neg" />}
            {econ.warEconomy !== undefined && <TipRow label="Converted to war economy" value={pc(econ.warEconomy)} />}
            <p>Used yesterday</p>
            <TipRow label="Consumer goods" value={r1(consumer)} />
            <TipRow label="Supplies" value={r1(econ.supplyProduced ?? 0)} />
            {(state.research?.[you]?.icSpent ?? 0) > 0 && <TipRow label="Research" value={r1(state.research![you]!.icSpent!)} />}
            <TipRow label="Production" value={r1(econ.production)} />
            <TipRow label="Unused" value={r1(econ.unused)} tone={econ.unused > 0.5 ? "neg" : undefined} />
          </>
        }
      >
        <IndustryIcon />
        <span className="resnums">
          <span className="resval">{Math.round(econ.ic)}</span>
          <span className={`resdelta${econ.unused > 0.5 ? " neg" : ""}`}>{econ.unused > 0.5 ? `${Math.round(econ.unused)} idle` : `${pc(warShare)} war`}</span>
        </span>
      </TopTip>
      <TopTip
        className={`resitem dissent${dissent >= 50 ? " high" : dissent >= 25 ? " low" : ""}`}
        label={`Dissent: ${Math.round(dissent)}%`}
        onClick={onProduction}
        tip={
          <>
            <h4>
              Dissent: {Math.round(dissent)}% ({dissentText(dissent)})
            </h4>
            {drivers.map(([k, v]) => (
              <TipRow key={k} label={DISSENT_DRIVERS[k] ?? k} value={`${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} a day`} tone={v > 0 ? "neg" : "pos"} />
            ))}
            {drivers.length === 0 && <p>Nothing moved it yesterday.</p>}
            <p>What it costs us</p>
            <TipRow label="Combat strength" value={`×${dissentCombatFactor(state, you).toFixed(2)}`} />
            <TipRow label="Industry" value={`×${dissentIcFactor(state, you).toFixed(2)}`} />
            <TipRow label="Recruits" value={`×${dissentRecruitFactor(state, you).toFixed(2)}`} />
          </>
        }
      >
        <DissentIcon />
        <span className="resnums">
          <span className="resval">{Math.round(dissent)}%</span>
          <span className={`resdelta${dDelta > 0.005 ? " neg" : dDelta < -0.005 ? " pos" : ""}`}>{dDelta > 0.005 ? "+" : dDelta < -0.005 ? "−" : "±"}{Math.abs(dDelta) < 0.005 ? "0" : Math.abs(dDelta).toFixed(2)}</span>
        </span>
      </TopTip>
      <TopTip
        className={`resitem${officers !== undefined && coverage < 0.8 ? " low" : ""}`}
        label={`Manpower: ${formatManpower(econ.manpower ?? 0)}`}
        onClick={onProduction}
        tip={
          <>
            <h4>Manpower: {formatManpower(econ.manpower ?? 0)}</h4>
            <TipRow label="Recruits" value={`${signed(growth * 1000)} a day`} tone="pos" />
            <TipRow label="Mobilization" value={MOBILIZATION[lawOf(state, you)].name} />
            {(econ.reinforceFunding ?? 1) < 0.999 && <TipRow label="Losses being replaced" value={pc(econ.reinforceFunding)} tone="neg" />}
            {officers !== undefined && (
              <>
                <h4>Officers: {pc(coverage)} of the posts</h4>
                <TipRow label="Serving" value={`${r1(officers)}k`} />
                <TipRow label="Needed" value={`${r1(econ.officerNeed ?? 0)}k`} />
                <TipRow label="From the schools" value={`+${Math.round(officerGrowth(state, you, econ) * 1000)} a day`} tone="pos" />
                <TipRow label="Reserve officers" value={`${r1(econ.officerReserve ?? 0)}k`} />
                {coverage < 0.8 && <p>Too few officers: orders take longer and the divisions fight worse.</p>}
              </>
            )}
          </>
        }
      >
        <ManpowerIcon />
        <span className="resnums">
          <span className="resval">{compact((econ.manpower ?? 0) * 1000)}</span>
          <span className={`resdelta${growth > 0.05 ? " pos" : ""}`}>{signed(growth * 1000)}</span>
        </span>
      </TopTip>
      {RESOURCES.map((r) => {
        const f = resourceFlow(state, you, r);
        const stock = econ.stock?.[r] ?? 0;
        const need = ownNeed(state, you, r);
        const days = need > 0 ? stock / need : Infinity;
        const left = daysLeft(state, you, r);
        const low = days < 30 || (left !== null && left < 90);
        const synth = r === "oil" ? (econ.synthProduced ?? 0) : r === "rare" ? (econ.synthRareProduced ?? 0) : 0;
        const lost = (state.trades ?? []).filter((t) => t.importer === you && t.resource === r && t.delivered !== undefined).reduce((n, t) => n + t.delivered! / (1 - (t.lost ?? 0)) - t.delivered!, 0);
        return (
          <TopTip
            key={r}
            className={`resitem${low ? " low" : ""}`}
            label={`${RESOURCE_NAMES[r]}: ${Math.round(stock)}`}
            onClick={onTrade}
            tip={
              <>
                <h4>
                  {RESOURCE_NAMES[r]}: {Math.round(stock).toLocaleString("en-US")}
                </h4>
                {left !== null && <TipRow label="Runs out with today's deficit" value={left < 1 ? "now" : `in ${longTime(left)}`} tone={left < 90 ? "neg" : undefined} />}
                {Number.isFinite(days) && <TipRow label="Covers our use without income" value={`${days > 999 ? "999+" : Math.floor(days)} days`} />}
                <TipRow label={r === "food" ? "Harvest" : r === "oil" ? "Wells" : "Mines"} value={signed(f.made - synth)} />
                {synth > 0.05 && <TipRow label="Synthetic (from coal)" value={signed(synth)} />}
                {Math.abs(f.trade) >= 0.05 && <TipRow label="Trade" value={signed(f.trade)} tone={f.trade > 0 ? "pos" : "neg"} />}
                {lost >= 0.05 && <TipRow label="Sunk on the way to us" value={compact(lost)} tone="neg" />}
                {r === "oil" ? <OilUse state={state} you={you} used={f.used} /> : <TipRow label={r === "food" ? "Eaten" : "Used by industry"} value={signed(-f.used)} />}
                <TipRow label="Change per day" value={signed(f.net)} tone={f.net > 0.05 ? "pos" : f.net < -0.05 ? "neg" : undefined} />
              </>
            }
          >
            <ResourceIcon resource={r} size={12} />
            <span className="resnums">
              <span className="resval">{compact(stock)}</span>
              <span className={`resdelta${f.net > 0.05 ? " pos" : f.net < -0.05 ? " neg" : ""}`}>
                {signed(f.net)}
                {left !== null && ` · ${left >= 730 ? `${Math.round(left / 365)}y` : `${Math.floor(left)}d`}`}
              </span>
            </span>
          </TopTip>
        );
      })}
    </div>
  );
}

/** Oljans förbrukning fördelad på land, hav och luft (landstyrkorna är resten av gårdagens förbrukning). */
function OilUse({ state, you, used }: { state: GameState; you: NationTag; used: number }) {
  const yld = techFactor(state, you, "refining");
  const sea = Object.values(state.fleets ?? {}).reduce((n, f) => (f.owner === you ? n + fleetOilUse(state, f) : n), 0) / yld;
  const air = wingOilUse(state, you) / yld;
  const econ = state.economy?.[you];
  // Förbanden får sitt först: den civila ekonomin får det som blir över.
  const civil = Math.min(econ?.oilCivil ?? 0, Math.max(0, used - Math.max(0, (econ?.oilNeed ?? 0) - (econ?.oilCivil ?? 0))));
  return (
    <>
      <TipRow label="Divisions" value={signed(-Math.max(0, used - sea - air - civil))} />
      {civil > 0 && <TipRow label="Civilian economy" value={signed(-civil)} />}
      <TipRow label="Fleets at sea" value={signed(-sea)} />
      <TipRow label="Aircraft on missions" value={signed(-air)} />
      {yld > 1 && <TipRow label="Refining: fuel from the same crude" value={`+${Math.round((yld - 1) * 100)}%`} tone="pos" />}
    </>
  );
}

function IndustryIcon() {
  // Fabrik med skorsten.
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ verticalAlign: "-1px" }}>
      <path d="M1 11 V6.5 L4 4.5 V6.5 L7 4.5 V6.5 L8.2 5.7 V1 H10.4 V11 z" fill="#c9b27a" />
    </svg>
  );
}

function DissentIcon() {
  // Knuten näve: missnöje.
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ verticalAlign: "-1px" }}>
      <rect x="2.5" y="3" width="7.5" height="5" rx="1.6" fill="#d98c6a" />
      <path d="M2.5 5 h7.5 M5 3 v5 M7.5 3 v5" stroke="#2b2a24" strokeWidth="0.7" />
      <rect x="4" y="7.5" width="4.5" height="4" rx="0.8" fill="#d98c6a" />
    </svg>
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
