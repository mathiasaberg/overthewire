import {
  buildCost,
  deployLocation,
  industryOf,
  lawOf,
  manpowerCost,
  MAX_REINFORCE_SHARE,
  MOBILIZATION,
  MOBILIZATION_LAWS,
  type GameState,
  type NationTag,
  type Order,
} from "@otw/sim";

/** Arbetskraft i tusental, som "1,234k" eller "2.1M". */
export function formatManpower(k: number): string {
  if (k >= 10000) return `${(k / 1000).toFixed(1)}M`;
  if (k >= 10) return `${Math.floor(k).toLocaleString("en-US")}k`;
  return `${Math.floor(k * 10) / 10}k`;
}
import { SymbolIcon } from "./map/MapCanvas.js";

/** Produktion: industrikapacitet, hur den fördelas, kön och vad man kan bygga. */
export function ProductionPanel({
  state,
  you,
  onOrder,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  onOrder: (o: Order) => void;
  onClose: () => void;
}) {
  const econ = state.economy?.[you];
  const color = state.nations[you]?.color ?? "#777";
  const industry = industryOf(state, you);
  const ic = econ?.ic ?? Math.round(industry.total * 10) / 10;
  const reinforce = econ?.reinforce ?? 0;
  const production = econ?.production ?? 0;
  const unused = econ?.unused ?? ic;
  const pct = (x: number) => `${ic > 0 ? (100 * x) / ic : 0}%`;
  const where = deployLocation(state, you);
  const types = Object.values(state.unitTypes).sort((a, b) => buildCost(state, a.id).cost - buildCost(state, b.id).cost);
  const queue = econ?.queue ?? [];
  const manpower = econ?.manpower ?? 0;
  const law = lawOf(state, you);
  const atWar = state.wars.some(([a, b]) => a === you || b === you);

  return (
    <div className="prodpanel" role="dialog" aria-label="Production">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Production</h2>

      <div className="icline">
        <strong>{ic} IC</strong>
        <span className="icsub">
          {Math.round(industry.owned)} from our provinces
          {industry.occupied > 0.05 && ` + ${Math.round(industry.occupied * 10) / 10} from occupied land`}
          {MOBILIZATION[law].icFactor !== 1 && `, ×${MOBILIZATION[law].icFactor} for mobilization`}
        </span>
      </div>
      <div className="icbar" title="How industry was used yesterday">
        <div className="seg reinforce" style={{ width: pct(reinforce) }} />
        <div className="seg production" style={{ width: pct(production) }} />
        <div className="seg unused" style={{ width: pct(unused) }} />
      </div>
      <div className="iclegend">
        <span>
          <i className="reinforce" /> Reinforcement {reinforce}
        </span>
        <span>
          <i className="production" /> Production {production}
        </span>
        <span className={unused > 0.5 ? "warn" : ""}>
          <i className="unused" /> Unused {unused}
        </span>
      </div>
      {econ && econ.reinforceFunding < 0.999 && (
        <p className="prodnote warn">
          {(econ.manpowerFunding ?? 1) <= econ.reinforceFunding + 1e-6
            ? `Not enough manpower to replace losses: reinforcement runs at ${Math.round(econ.reinforceFunding * 100)}% speed.`
            : `Losses exceed what industry can replace: reinforcement runs at ${Math.round(econ.reinforceFunding * 100)}% speed (at most ${MAX_REINFORCE_SHARE * 100}% of industry goes to reinforcement).`}
        </p>
      )}

      <h3>Manpower</h3>
      <div className="icline">
        <strong>{formatManpower(manpower)}</strong>
        <span className="icsub">
          +{formatManpower(econ?.manpowerGrowth ?? 0)} men per day from our population
        </span>
      </div>
      <div className="lawpick" role="radiogroup" aria-label="Mobilization">
        {MOBILIZATION_LAWS.map((l) => {
          const info = MOBILIZATION[l];
          const blocked = !!info.warOnly && !atWar;
          return (
            <button
              key={l}
              role="radio"
              aria-checked={l === law}
              className={l === law ? "on" : ""}
              disabled={blocked}
              title={`${(info.rate * 100).toFixed(2).replace(/0$/, "")}% of the population per year · industry ×${info.icFactor}${blocked ? " · only at war" : ""}`}
              onClick={() => l !== law && onOrder({ type: "setMobilization", law: l })}
            >
              {info.name}
            </button>
          );
        })}
      </div>
      <p className="prodnote">
        Higher mobilization brings more recruits but takes workers from the factories. Colonies contribute a small share,
        occupied land none.
      </p>

      <h3>Queue</h3>
      {queue.length === 0 ? (
        <p className="prodnote">{unused > 0.5 ? "Nothing in production – industry is standing idle." : "Nothing in production."}</p>
      ) : (
        <ul className="prodqueue">
          {queue.map((q, i) => {
            const t = state.unitTypes[q.type];
            const { cost } = buildCost(state, q.type);
            const left = Math.max(0, cost - q.progress);
            const eta = q.progress >= cost - 1e-6 ? "waiting to deploy" : q.daily > 0 ? `~${Math.ceil(left / q.daily)} d` : "not started";
            return (
              <li key={q.id}>
                <SymbolIcon symbol={t?.symbol ?? "infantry"} color={color} />
                <span className="qname">{t?.name ?? q.type}</span>
                <span className="qbar">
                  <span style={{ width: `${Math.min(100, (100 * q.progress) / cost)}%` }} />
                </span>
                <span className="qeta">{eta}</span>
                <button title="Move to top" disabled={i === 0} onClick={() => onOrder({ type: "prioritizeProduction", itemId: q.id })}>
                  ↑
                </button>
                <button title="Cancel (industry already spent is lost, manpower returns)" onClick={() => onOrder({ type: "cancelProduction", itemId: q.id })}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h3>Build</h3>
      <ul className="prodtypes">
        {types.map((t) => {
          const { cost, days } = buildCost(state, t.id);
          const mp = manpowerCost(state, t.id);
          const short = (n: number) => (manpower < mp * n ? `Not enough manpower (${mp * n}k needed)` : undefined);
          return (
            <li key={t.id}>
              <SymbolIcon symbol={t.symbol} color={color} />
              <span className="qname">{t.name}</span>
              <span className="tcost" title="Cost in IC-days · manpower · shortest build time">
                {cost} IC·d · {mp}k men · min {days} d
              </span>
              <button disabled={!!short(1)} title={short(1)} onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 1 })}>
                +1
              </button>
              <button disabled={!!short(5)} title={short(5)} onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 5 })}>
                +5
              </button>
            </li>
          );
        })}
      </ul>
      <p className="prodnote">
        Each order takes at most cost ÷ build time IC per day, so several divisions are built in parallel. New divisions
        deploy in {where ? state.provinces[where]?.name : "– (no safe province!)"} and need a few days to organise.
      </p>
    </div>
  );
}
