import { useEffect, useState } from "react";
import { consumerDemand, idleCapacityFactor, MAX_CONSUMER_SHARE, warEconomyOf, type GameState, type NationTag, type Order } from "@otw/sim";

/** Vad som driver missnöjet, i spelarens ord. */
export const DISSENT_DRIVERS: Record<string, string> = {
  consumer: "Consumer goods",
  food: "Food shortage",
  bombing: "Bombing",
  losses: "Lost divisions",
  landings: "Failed landings",
  territory: "Lost territory",
  conquest: "Conquests and victories",
  decay: "Slow recovery (faster in peace)",
};

export function dissentText(d: number): string {
  if (d >= 75) return "near revolt";
  if (d >= 50) return "unrest";
  if (d >= 25) return "discontent";
  if (d >= 10) return "grumbling";
  return "calm";
}

/** Konsumtionsvaror och missnöje i produktionsfönstret (dissent.ts). */
export function ConsumerGoods({ state, you, onOrder }: { state: GameState; you: NationTag; onOrder: (o: Order) => void }) {
  const econ = state.economy?.[you];
  const demand = consumerDemand(state, you);
  const share = econ?.consumerShare ?? demand;
  const [draft, setDraft] = useState(Math.round(share * 100));
  useEffect(() => setDraft(Math.round(share * 100)), [share]);
  const commit = (pct: number) => {
    const v = Math.max(0, Math.min(MAX_CONSUMER_SHARE * 100, Math.round(pct)));
    setDraft(v);
    if (v !== Math.round(share * 100)) onOrder({ type: "setConsumerGoods", share: v / 100 });
  };
  const dissent = econ?.dissent ?? 0;
  const drivers = Object.entries(econ?.dissentDrivers ?? {}).filter(([, v]) => Math.abs(v) >= 0.005);
  const government = state.nations[you]?.government === "democracy" ? "a democracy" : "an authoritarian state";
  const war = state.wars.some(([a, b]) => a === you || b === you);
  return (
    <>
      <h3>Consumer goods and dissent</h3>
      <div className="icline">
        <strong>{econ?.consumerGoods ?? 0} IC</strong>
        <span className="icsub">
          to consumer goods yesterday · the people expect {Math.round(demand * 100)}% ({econ?.consumerNeed ?? 0} IC) as {government}
          {war ? " at war" : " at peace"}
        </span>
      </div>
      <div className="icline">
        <strong>War economy {Math.round(warEconomyOf(state, you) * 100)}%</strong>
        <span className="icsub">
          {war
            ? "converting to war production: the people expect fewer consumer goods as it rises"
            : "the peacetime level is set by rearmament programmes and events"}
          {(state.nations[you]?.idleCapacity ?? 0) > 0 &&
            ` · idle capacity put to work: +${Math.round((idleCapacityFactor(state, you) - 1) * 100)}% industry (up to +${Math.round((state.nations[you]!.idleCapacity ?? 0) * 100)}%)`}
        </span>
      </div>
      <div className="consumerctl">
        <input
          type="range"
          min={0}
          max={MAX_CONSUMER_SHARE * 100}
          step={1}
          value={draft}
          aria-label="Share of industry to consumer goods"
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={() => commit(draft)}
          onKeyUp={() => commit(draft)}
        />
        <span className="consumerpct">{draft}%</span>
        <button className="small" disabled={Math.round(demand * 100) === Math.round(share * 100)} onClick={() => commit(demand * 100)}>
          Match demand
        </button>
      </div>
      <div className={`icline${dissent >= 50 ? " warn" : ""}`}>
        <strong>Dissent {Math.round(dissent)}%</strong>
        <span className="icsub">
          {dissentText(dissent)}
          {drivers.length > 0 && " · yesterday: "}
          {drivers.map(([k, v], i) => (
            <span key={k} className={v > 0 ? "lossy" : "gainy"}>
              {i > 0 && ", "}
              {DISSENT_DRIVERS[k] ?? k} {v > 0 ? "+" : "−"}
              {Math.abs(v).toFixed(2)}
            </span>
          ))}
        </span>
      </div>
      <p className="prodnote">
        Consumer goods come out of industry before supplies. At war the economy converts step by step (about two
        thirds of the way in a year and a half), and the expected share falls with it. Too few raise dissent, more than expected lowers it. So do
        food shortages, bombing, lost divisions and lost land; victories and conquests calm the people. Dissent weakens
        the troops and their recovery (up to −40%), industry (−25%) and recruitment (−50%), makes surrender come sooner,
        and from 50% provinces without troops may rise in unrest.
      </p>
    </>
  );
}
