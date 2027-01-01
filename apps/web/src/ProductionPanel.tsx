import { planeSpriteUrl, shipSpriteUrl } from "./shipSprites.js";
import { useState } from "react";
import {
  buildBlocker,
  modelName,
  nationModel,
  buildCost,
  itemCost,
  techFactor,
  deployLocation,
  industryOf,
  lawOf,
  manpowerCost,
  SUPPLY_TARGETS,
  MOBILIZATION,
  MOBILIZATION_LAWS,
  type GameState,
  type NationTag,
  type Order,
  BUILDINGS,
  shipyard,
  airfield,
  SERIAL_CLASSES,
  COMBINED_ARMS_BONUS,
  TRAINING_LEVELS,
  TRAINING_ORDER,
  commandDelay,
  depotAllowance,
  coordinationBonus,
  officerCoverage,
  officerGrowth,
  pilotFuel,
  pilotTraining,
  surprised,
  trainingLevelOf,
  trainingOf,
  serialCap,
  serialCostFactor,
  serialLevel,
  type SerialSkill,
} from "@otw/sim";

/** IC från handel per dag (positivt för export, negativt för import). */
function tradeIc(state: GameState, you: NationTag): number {
  let v = 0;
  for (const t of state.trades ?? []) {
    const paid = t.amount > 0 ? (t.price * (t.delivered ?? t.amount)) / t.amount : 0;
    if (t.importer === you) v -= paid;
    if (t.exporter === you) v += paid;
  }
  return v;
}

/** Arbetskraft i tusental, som "1,234k" eller "2.1M". */
export function formatManpower(k: number): string {
  if (k >= 10000) return `${(k / 1000).toFixed(1)}M`;
  if (k >= 10) return `${Math.floor(k).toLocaleString("en-US")}k`;
  return `${Math.floor(k * 10) / 10}k`;
}
import { SymbolIcon } from "./map/MapCanvas.js";
import { TypeComparison } from "./UnitView.js";
import { ConsumerGoods } from "./ConsumerGoods.js";

const SERIAL_NAMES: Record<SerialSkill, string> = { supplies: "Ammunition and supplies", infantry: "Infantry", vehicles: "Vehicles", aircraft: "Aircraft", ships: "Ships" };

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
  const [compare, setCompare] = useState(false);
  const [showLocked, setShowLocked] = useState(false);
  const [brigadeFor, setBrigadeFor] = useState<Record<string, string>>({});
  const econ = state.economy?.[you];
  const color = state.nations[you]?.color ?? "#777";
  const industry = industryOf(state, you);
  const ic = econ?.ic ?? Math.round(industry.total * 10) / 10;
  const supplyIc = econ?.supplyProduced ?? 0;
  const consumerIc = econ?.consumerGoods ?? 0;
  const production = econ?.production ?? 0;
  const researchIc = state.research?.[you]?.icSpent ?? 0;
  const unused = econ?.unused ?? ic;
  const pct = (x: number) => `${ic > 0 ? (100 * x) / ic : 0}%`;
  const where = deployLocation(state, you);
  // Det nationella namnet för vår senaste modell av typen, om det finns ("Panzer V Panther Ausf. D").
  const nationalLabel = (type: string) => {
    const level = nationModel(state, you, type);
    return level > 0 && modelName(state, type, level, you) !== modelName(state, type, level) ? modelName(state, type, level, you) : null;
  };
  const types = Object.values(state.unitTypes).sort((a, b) => buildCost(state, a.id, you).cost - buildCost(state, b.id, you).cost);
  const queue = econ?.queue ?? [];
  const manpower = econ?.manpower ?? 0;
  const law = lawOf(state, you);
  const atWar = state.wars.some(([a, b]) => a === you || b === you);
  const stock = econ?.supplies ?? 0;
  const used = econ?.supplyUsed ?? 0;
  const dailyUse = used + (econ?.reinforce ?? 0);
  const targetDays = econ?.supplyTargetDays ?? 30;

  return (
    <div className="prodpanel mainpanel" role="dialog" aria-label="Production">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Production</h2>
      <div className="panelbody">

      <div className="icline">
        <strong>{ic} IC</strong>
        <span className="icsub">
          {Math.round(industry.owned)} from our provinces
          {industry.occupied > 0.05 && ` + ${Math.round(industry.occupied * 10) / 10} from occupied land`}
          {MOBILIZATION[law].icFactor !== 1 && `, ×${MOBILIZATION[law].icFactor} for mobilization`}
          {techFactor(state, you, "industry") !== 1 && `, ×${Math.round(techFactor(state, you, "industry") * 100) / 100} from technology`}
          {econ && (econ.industryFactor ?? 1) < 0.999 && `, ×${Math.round((econ.industryFactor ?? 1) * 100) / 100} for raw material shortage`}
          {econ && econ.icBase !== undefined && Math.abs(tradeIc(state, you)) >= 0.05 && `, ${tradeIc(state, you) > 0 ? "+" : ""}${Math.round(tradeIc(state, you) * 10) / 10} from trade`}
        </span>
      </div>
      <div className="icbar" title="How industry was used yesterday">
        <div className="seg consumer" style={{ width: pct(consumerIc) }} />
        <div className="seg supplies" style={{ width: pct(supplyIc) }} />
        <div className="seg research" style={{ width: pct(researchIc) }} />
        <div className="seg production" style={{ width: pct(production) }} />
        <div className="seg unused" style={{ width: pct(unused) }} />
      </div>
      <div className="iclegend">
        <span>
          <i className="consumer" /> Consumer goods {consumerIc}
        </span>
        <span>
          <i className="supplies" /> Supplies {supplyIc}
        </span>
        {researchIc > 0 && (
          <span>
            <i className="research" /> Research {researchIc}
          </span>
        )}
        <span>
          <i className="production" /> Production {production}
        </span>
        <span className={unused > 0.5 ? "warn" : ""}>
          <i className="unused" /> Unused {unused}
        </span>
      </div>

      <ConsumerGoods state={state} you={you} onOrder={onOrder} />

      <h3>Supplies</h3>
      <div className="icline">
        <strong>{Math.floor(stock).toLocaleString("en-US")}</strong>
        <span className="icsub">
          in stock · troops used {used}
          {(econ?.reinforce ?? 0) > 0 && ` + ${econ?.reinforce} for reinforcement`} yesterday
          {dailyUse > 0 && ` · ${Math.floor(stock / dailyUse)} days left`}
        </span>
      </div>
      <div className="lawpick five" role="radiogroup" aria-label="Supply stockpile target">
        {SUPPLY_TARGETS.map((d) => (
          <button
            key={d}
            role="radio"
            aria-checked={d === targetDays}
            className={d === targetDays ? "on" : ""}
            title={d === 0 ? "Produce only what is used each day" : `Build up a stockpile of ${d} days of use`}
            onClick={() => d !== targetDays && onOrder({ type: "setSupplyTarget", days: d })}
          >
            {d === 0 ? "No stock" : `${d} days`}
          </button>
        ))}
      </div>
      <p className="prodnote">
        Industry makes supplies first (what the troops use, plus a tenth of what is missing to the stockpile target);
        the rest goes to production. Reinforcement takes supplies and manpower: infantry mostly men, armour and motorised divisions mostly industry.
      </p>
      <p className="prodnote" title="New divisions are raised in home provinces where the manpower lives (most populous first, spread out), then go by rail to the rally point. Set it from a province's side panel.">
        New divisions are raised in your home provinces and go by rail to{" "}
        {econ?.rallyPoint ? (
          <>
            the rally point <strong>{state.provinces[econ.rallyPoint]?.name ?? econ.rallyPoint}</strong>{" "}
            <button className="small" onClick={() => onOrder({ type: "setRallyPoint", province: null })}>
              Clear
            </button>
          </>
        ) : (
          "a rally point (none set: they stay where they were raised). Choose one in a province's side panel."
        )}
      </p>
      {econ && (econ.upgradeWaiting ?? 0) > 0 && (
        <p className="prodnote">
          Upgrading {econ.upgradeWaiting} {econ.upgradeWaiting === 1 ? "unit" : "units"} to new generations: {econ.upgradeIc ?? 0} IC yesterday (up to a fifth of
          your IC). Units in battle, without supply or on air missions wait.
        </p>
      )}
      {econ && (econ.supplyFactor ?? 1) < 0.999 && (
        <p className="prodnote warn">
          Supplies have run out: the troops receive only {Math.round((econ.supplyFactor ?? 0) * 100)}% of what they need.
        </p>
      )}
      {econ && econ.reinforceFunding < 0.999 && (
        <p className="prodnote warn">
          {(econ.manpowerFunding ?? 1) <= econ.reinforceFunding + 1e-6
            ? `Not enough manpower to replace losses: reinforcement runs at ${Math.round(econ.reinforceFunding * 100)}% speed.`
            : `Not enough supplies to replace losses: reinforcement runs at ${Math.round(econ.reinforceFunding * 100)}% speed, infantry at least 30% while there are men.`}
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
        Higher mobilization brings more recruits but takes workers from the factories. Colonies and annexed peoples
        contribute a small share, occupied land none. The occupation policy (Politics) changes both.
      </p>

      {econ?.officers !== undefined && (
        <>
          <h3>Officers and training</h3>
          <div className={`icline${officerCoverage(state, you) < 0.8 ? " warn" : ""}`}>
            <strong>{Math.round(officerCoverage(state, you) * 100)}% officers</strong>
            <span className="icsub">
              {Math.round(econ.officers * 10) / 10}k for {Math.round((econ.officerNeed ?? 0) * 10) / 10}k posts · +{Math.round(officerGrowth(state, you, econ) * 1000)} a day from the schools. New divisions
              need officers, and lost ones take years to replace.
              {(econ.officerReserve ?? 0) >= 0.1 && ` ${Math.round(econ.officerReserve! * 10) / 10}k reserve officers are called up in a major war.`}
            </span>
          </div>
          <div className="icline">
            <strong>Orders in {commandDelay(state, you)} h</strong>
            <span className="icsub">
              before a standing division moves or attacks{surprised(state, you) && " (the staffs are surprised)"} · combined arms +{Math.round(coordinationBonus(state, you, COMBINED_ARMS_BONUS) * 100)}%.
              Doctrine, radio and officers make it faster.
            </span>
          </div>
          {(econ.depots ?? 0) >= 1 && (
            <div className="icline">
              <strong>{Math.floor(econ.depots!).toLocaleString("en-US")} in the arms depots</strong>
              <span className="icsub">
                {depotAllowance(state, you) > 0
                  ? `open: up to ${Math.round(depotAllowance(state, you))} a day pays for new infantry`
                  : "closed: older weapons for new infantry divisions, handed out only in a major war"}
              </span>
            </div>
          )}
          <div className="lawpick" role="radiogroup" aria-label="Training time">
            {TRAINING_ORDER.map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={l === trainingLevelOf(state, you)}
                className={l === trainingLevelOf(state, you) ? "on" : ""}
                title={`${TRAINING_LEVELS[l].text}. Build time ×${TRAINING_LEVELS[l].time}, replacements ×${TRAINING_LEVELS[l].refill}, new officers ×${TRAINING_LEVELS[l].officers}`}
                onClick={() => l !== trainingLevelOf(state, you) && onOrder({ type: "setTraining", level: l })}
              >
                {TRAINING_LEVELS[l].name}
              </button>
            ))}
          </div>
          <p className="prodnote">
            New soldiers arrive with {Math.round(trainingOf(state, you))} experience, new aircrew with {Math.round(pilotTraining(state, you))}
            {pilotFuel(state, you) < 0.95 && ` (flying schools get ${Math.round(pilotFuel(state, you) * 100)}% of their fuel)`}.
          </p>
        </>
      )}

      {econ?.serial && (
        <>
          <h3>Serial production</h3>
          <div className="serial" title="Factories get better at what they keep building. Experience fades when a class is not built, and grows slowly when more than three types of it are built at once.">
            {([...SERIAL_CLASSES, "supplies"] as SerialSkill[]).map((c) => (
              <span key={c}>
                <b>{SERIAL_NAMES[c]}</b> {Math.round(100 * serialLevel(state, you, c))}%
                <i>
                  <i style={{ width: `${100 * serialLevel(state, you, c)}%` }} />
                </i>
                −{Math.round(100 * (1 - serialCostFactor(state, you, c)))}% cost
              </span>
            ))}
          </div>
          <p className="prodnote">Up to −{Math.round(100 * serialCap(state, you))}% at full experience. Industrial technology and a planned economy raise the limit.</p>
        </>
      )}

      <h3>Queue</h3>
      {queue.length === 0 ? (
        <p className="prodnote">{unused > 0.5 ? "Nothing in production – industry is standing idle." : "Nothing in production."}</p>
      ) : (
        <ul className="prodqueue">
          {queue.map((q, i) => {
            const t = q.attachTo || q.building ? undefined : state.unitTypes[q.type];
            const ship = !q.attachTo && !q.building ? (state.shipTypes?.[q.type] ?? state.airTypes?.[q.type]) : undefined;
            const isAir = !!(!q.attachTo && !q.building && state.airTypes?.[q.type]);
            const b = q.attachTo ? state.brigadeTypes?.[q.type] : q.brigade ? state.brigadeTypes?.[q.brigade] : undefined;
            const { cost } = itemCost(state, q, you);
            const left = Math.max(0, cost - q.progress);
            const eta = q.progress >= cost - 1e-6 ? (q.building ? "finishing" : "waiting to deploy") : q.daily > 0 ? `~${Math.ceil(left / q.daily)} d` : "not started";
            return (
              <li key={q.id}>
                {q.building ? (
                  <span className={`buildicon b-${q.building.kind}`} aria-hidden />
                ) : ship ? (
                  <span className={`shiprole ${isAir ? "air-" : "r-"}${ship.role}`}>{ship.short}</span>
                ) : (
                  <SymbolIcon symbol={t?.symbol ?? state.unitTypes[state.units[q.attachTo ?? ""]?.type ?? ""]?.symbol ?? "infantry"} color={color} />
                )}
                <span className="qname">
                  {q.building
                    ? `${BUILDINGS[q.building.kind].name} in ${state.provinces[q.building.province]?.name ?? q.building.province}`
                    : ship
                      ? ship.name
                    : q.attachTo
                    ? `${b?.name ?? q.type} for ${state.units[q.attachTo]?.name ?? "a lost division"}`
                    : `${t?.name ?? q.type}${b ? ` + ${b.name.replace(/ Brigade$/, "")}` : ""}`}
                  {!q.building && !q.attachTo && nationalLabel(q.type) && <span className="qmodel"> – {nationalLabel(q.type)}</span>}
                </span>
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

      <h3>
        Build{" "}
        <button className="small" onClick={() => setCompare((c) => !c)}>
          {compare ? "Hide comparison" : "Compare types"}
        </button>
      </h3>
      {compare && <TypeComparison state={state} you={you} />}
      <ul className="prodtypes">
        {types.map((t) => {
          const brigade = brigadeFor[t.id] ?? "";
          const c = itemCost(state, { type: t.id, brigade: brigade || undefined }, you);
          const mp = c.manpower;
          const blocked = buildBlocker(state, you, t.id, brigade || undefined);
          const short = (n: number) => blocked ?? (manpower < mp * n ? `Not enough manpower (${mp * n}k needed)` : undefined);
          const options = (t.brigades ?? []).filter((b) => state.brigadeTypes?.[b] && buildBlocker(state, you, t.id, b) === null);
          if (buildBlocker(state, you, t.id) && !showLocked) return null;
          return (
            <li key={t.id} className={buildBlocker(state, you, t.id) ? "locked" : ""}>
              <SymbolIcon symbol={t.symbol} color={color} />
              <span className="qname">{t.name}</span>
              {options.length > 0 && (
                <select
                  className="brigadepick"
                  value={brigade}
                  onChange={(e) => setBrigadeFor((m) => ({ ...m, [t.id]: e.target.value }))}
                  title="Brigade built with the division"
                >
                  <option value="">no brigade</option>
                  {options.map((b) => (
                    <option key={b} value={b}>
                      + {state.brigadeTypes![b]!.name.replace(/ Brigade$/, "")}
                    </option>
                  ))}
                </select>
              )}
              <span className="tcost" title="Cost in IC-days · manpower · shortest build time">
                {Math.round(c.cost)} IC·d · {mp}k men · min {Math.round(c.days)} d
              </span>
              <button
                disabled={!!short(1)}
                title={short(1)}
                onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 1, ...(brigade ? { brigade } : {}) })}
              >
                +1
              </button>
              <button
                disabled={!!short(5)}
                title={short(5)}
                onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 5, ...(brigade ? { brigade } : {}) })}
              >
                +5
              </button>
            </li>
          );
        })}
      </ul>
      {state.shipTypes && (
        <>
          <h3>Ships</h3>
          {shipyard(state, you) ? (
            <ul className="prodtypes">
              {Object.values(state.shipTypes).map((t) => {
                const c = itemCost(state, { type: t.id }, you);
                const blocked = buildBlocker(state, you, t.id);
                const short = blocked ?? (manpower < c.manpower ? `Not enough manpower (${c.manpower}k needed)` : undefined);
                return (
                  <li key={t.id}>
                    <span className={`shiprole r-${t.role}`} title={t.name}>
                      {t.short}
                    </span>
                    <img className="shipsil" src={shipSpriteUrl(t.id)} alt="" />
                    <span className="qname">{t.name}</span>
                    <span className="tcost" title="Cost in IC-days · manpower · shortest build time">
                      {Math.round(c.cost)} IC·d · {c.manpower}k men · min {Math.round(c.days)} d
                    </span>
                    <button disabled={!!short} title={short} onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 1 })}>
                      +1
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="prodnote">You have no naval base to build ships in.</p>
          )}
          <p className="prodnote">New ships are launched in {shipyard(state, you) ? state.provinces[shipyard(state, you)!]?.name : "–"} as a fleet of their own.</p>
        </>
      )}
      {state.airTypes && (
        <>
          <h3>Air wings</h3>
          {airfield(state, you) ? (
            <ul className="prodtypes">
              {Object.values(state.airTypes).map((t) => {
                const c = itemCost(state, { type: t.id }, you);
                const blocked = buildBlocker(state, you, t.id);
                const short = blocked ?? (manpower < c.manpower ? `Not enough manpower (${c.manpower}k needed)` : undefined);
                return (
                  <li key={t.id}>
                    <span className={`shiprole air-${t.role}`} title={t.name}>
                      {t.short}
                    </span>
                    <img className="shipsil planesil" src={planeSpriteUrl(t.id)} alt="" />
                    <span className="qname">{t.name}</span>
                    <span className="tcost" title="Cost in IC-days · manpower · shortest build time">
                      {Math.round(c.cost)} IC·d · {c.manpower}k men · min {Math.round(c.days)} d
                    </span>
                    <button disabled={!!short} title={short} onClick={() => onOrder({ type: "queueProduction", unitType: t.id, count: 1 })}>
                      +1
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="prodnote">You have no air base to station new wings at. Build one from a province.</p>
          )}
          {airfield(state, you) && <p className="prodnote">New wings are stationed at {state.provinces[airfield(state, you)!]?.name}, your largest air base.</p>}
        </>
      )}
      <label className="prodnote showlocked">
        <input type="checkbox" checked={showLocked} onChange={(e) => setShowLocked(e.target.checked)} /> Show types that need technology
      </label>
      <p className="prodnote">
        Each order takes at most cost ÷ build time IC per day, so several divisions are built in parallel. New divisions
        deploy in {where ? state.provinces[where]?.name : "– (no safe province!)"} and need a few days to organise.
      </p>
      </div>
    </div>
  );
}
