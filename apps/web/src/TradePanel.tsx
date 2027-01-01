import { useMemo, useState } from "react";
import {
  exportable,
  MIN_TRADE,
  ownNeed,
  RESOURCE_NAMES,
  RESOURCES,
  resourceBalance,
  atWar,
  deliveryBlocker,
  SMALL_NATION_IC,
  SMALL_TRADE_IC,
  tradeRoute,
  TRADE_PRICE,
  type GameState,
  type NationTag,
  type Order,
  type Resource,
} from "@otw/sim";
import { ResourceIcon } from "./map/MapCanvas.js";

const fmt = (v: number) => (Math.abs(v) >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));

/** Råvaror: produktion, förbrukning, lager och handelsavtal. */
export function TradePanel({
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
  const [resource, setResource] = useState<Resource>("ore");
  const [buy, setBuy] = useState(true);
  // Byteshandel: betala (eller få betalt) med en annan råvara i stället för IC.
  const [payWith, setPayWith] = useState<Resource | "ic">("ic");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const trades = state.trades ?? [];
  const day = Math.floor(state.tick / 24);

  // Möjliga partner för vald råvara (räknas om en gång per speldag).
  const { partners, blocked } = useMemo(() => {
    const out: { tag: NationTag; name: string; amount: number; route: string }[] = [];
    const blocked: { tag: NationTag; name: string; why: string }[] = [];
    for (const tag of Object.keys(state.nations).sort()) {
      if (tag === you || state.capitulated.includes(tag) || state.humanNations.includes(tag)) continue;
      // Med dold ekonomi kommer utbudet från serverns offentliga marknad.
      const m = state.market?.[tag]?.[resource];
      const amount = state.market
        ? buy
          ? (m?.sell ?? 0)
          : (m?.want ?? 0)
        : buy
          ? exportable(state, tag, resource)
          : Math.max(0, -resourceBalance(state, tag, resource));
      if (amount < MIN_TRADE) continue;
      const route = buy ? tradeRoute(state, tag, you) : tradeRoute(state, you, tag);
      const why = atWar(state, tag, you) ? null : deliveryBlocker(state, buy ? tag : you, buy ? you : tag, resource);
      if (why) blocked.push({ tag, name: state.nations[tag]!.name, why });
      if (!route || why) continue;
      out.push({ tag, name: state.nations[tag]!.name, amount, route });
    }
    return { partners: out.sort((a, b) => b.amount - a.amount).slice(0, 12), blocked };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, resource, buy, you, trades.length]);

  const barter = payWith !== "ic" && payWith !== resource ? payWith : null;
  // Samma marknadsvärde, avrundat uppåt (köper vi) eller nedåt (säljer vi) till en tiondel.
  const barterAmount = (n: number) => {
    if (!barter) return 0;
    const v = (n * TRADE_PRICE[resource]) / TRADE_PRICE[barter];
    return buy ? Math.ceil(v * 10 - 1e-9) / 10 : Math.floor(v * 10 + 1e-9) / 10;
  };
  const short = (["coal", "ore", "rare", "oil"] as const).filter((r) => {
    const need = ownNeed(state, you, r);
    return need > 0 && (econ?.stock?.[r] ?? 0) < need;
  });

  return (
    <div className="prodpanel mainpanel" role="dialog" aria-label="Resources and trade">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Resources &amp; trade</h2>
      {/* Två fasta spalter: läget till vänster, nya avtal till höger, så att kontrollerna inte flyttar sig. */}
      <div className="panelbody tradecols">
      <div className="tradecol">
      {econ && (econ.industryFactor ?? 1) < 0.999 && (
        <p className="prodnote warn">
          Industry runs at {Math.round((econ.industryFactor ?? 1) * 100)}%: not enough{" "}
          {short.map((r) => RESOURCE_NAMES[r].toLowerCase()).join(" and ") || "raw materials"}.
          {short.length === 1 && short[0] === "rare" && " Substitutes keep at least 60% of industry running without strategic materials."}
        </p>
      )}
      {econ && (econ.oilFactor ?? 1) < 0.999 && (
        <p className="prodnote warn">
          Oil is short: motorized and armored divisions get {Math.round((econ.oilFactor ?? 1) * 100)}% of their fuel and
          move and fight worse.
        </p>
      )}
      {econ && (econ.foodFactor ?? 1) < 0.999 && (
        <p className="prodnote warn">
          Food is short: only {Math.round((econ.foodFactor ?? 1) * 100)}% of the population is fed. Fewer recruits come
          forward, and a long famine shrinks the population.
        </p>
      )}
      <table className="restable">
        <thead>
          <tr>
            <th />
            <th title="Produced per day in our provinces (and occupied land at half)">Made</th>
            <th title="Used per day: industry, fuel for divisions, ships, aircraft and the civilian economy, or food for the population">Used</th>
            <th title="Imports minus exports per day">Trade</th>
            <th>Stock</th>
          </tr>
        </thead>
        <tbody>
          {RESOURCES.map((r) => {
            const synth = r === "oil" ? (econ?.synthProduced ?? 0) : r === "rare" ? (econ?.synthRareProduced ?? 0) : 0;
            const made = (econ?.resProduced?.[r] ?? 0) + synth;
            const used = econ?.resUsed?.[r] ?? 0;
            let net = 0;
            for (const t of trades) {
              if (t.resource !== r) continue;
              if (t.importer === you) net += t.delivered ?? t.amount;
              // Exportören skickar hela lasten; det som rädare sänker kommer aldrig fram.
              if (t.exporter === you) net -= t.delivered !== undefined ? t.delivered / (1 - (t.lost ?? 0)) : t.amount;
            }
            const stock = econ?.stock?.[r] ?? 0;
            const need = ownNeed(state, you, r);
            const days = need > 0 ? stock / need : Infinity;
            return (
              <tr key={r}>
                <th>
                  <ResourceIcon resource={r} /> {RESOURCE_NAMES[r]}
                </th>
                <td>
                  {fmt(made)}
                  {synth > 0 && <span className="icsub"> (synth. {fmt(synth)})</span>}
                </td>
                <td>{fmt(used)}</td>
                <td className={net < 0 ? "neg" : net > 0 ? "pos" : ""}>{net === 0 ? "–" : (net > 0 ? "+" : "") + fmt(net)}</td>
                <td className={days < 30 ? "warn" : ""}>
                  {Math.floor(stock).toLocaleString("en-US")}
                  {Number.isFinite(days) && <span className="icsub"> · {days > 999 ? "999+" : Math.floor(days)} d</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="prodnote">
        Industry uses per IC and day: 1 coal, 0.5 iron ore, 0.1 strategic materials. Oil fuels motorized and armored
        divisions. Food feeds the population: one unit per million people and day. Resources come from provinces
        connected to the homeland.
      </p>

      {(() => {
        // Handelsstopp och lån och arrende som berör oss (events).
        const n = (t: string) => state.nations[t]?.name ?? t;
        const lines = [
          ...(state.embargoes ?? []).filter((e) => e.from === you || e.to === you).map((e) => `${n(e.from)} embargoes ${e.resources?.map((r) => r).join(", ") ?? "all trade"} to ${n(e.to)}`),
          ...(state.lendLease ?? []).filter((l) => l.from === you || l.to === you).map((l) => `Lend-Lease: ${n(l.from)} → ${n(l.to)}, ${Math.round(l.share * 100)}% of industry${l.delivered !== undefined ? ` (${l.delivered} IC arriving a day)` : ""}`),
        ];
        return lines.length ? (
          <>
            <h3>Embargoes and Lend-Lease</h3>
            <ul className="prodqueue">{lines.map((t) => <li key={t}>{t}</li>)}</ul>
          </>
        ) : null;
      })()}
      <h3>Trade agreements</h3>
      {trades.filter((t) => t.importer === you || t.exporter === you).length === 0 ? (
        <p className="prodnote">No trade agreements.</p>
      ) : (
        <ul className="prodqueue">
          {trades
            .filter((t) => t.importer === you || t.exporter === you)
            .map((t) => {
              const imp = t.importer === you;
              const other = imp ? t.exporter : t.importer;
              return (
                <li key={t.id}>
                  <ResourceIcon resource={t.resource} />
                  <span className="qname">
                    {imp ? "Buy" : "Sell"} {fmt(t.amount)} {RESOURCE_NAMES[t.resource].toLowerCase()} {imp ? "from" : "to"}{" "}
                    {state.nations[other]?.name ?? other}
                    {t.route && (
                      <span className={`traderoute${t.lost ? " lossy" : ""}`} title={t.route === "sea" ? "Shipped by sea; enemy raiders along the route sink part of the cargo" : "Overland"}>
                        {" "}
                        · {t.route === "sea" ? "by sea" : "overland"}
                        {t.lost ? ` · ${Math.round(t.lost * 100)}% sunk` : ""}
                      </span>
                    )}
                  </span>
                  {t.payResource ? (
                    <span className="tcost" title={imp ? "Barter: we pay with raw materials" : "Barter: they pay with raw materials"}>
                      {imp ? "−" : "+"}
                      {fmt(t.payAmount ?? 0)} {RESOURCE_NAMES[t.payResource].toLowerCase()}
                    </span>
                  ) : (
                    <span className="tcost" title={imp ? "We pay in industrial goods" : "They pay in industrial goods"}>
                      {imp ? "−" : "+"}
                      {t.price} IC
                    </span>
                  )}
                  <button title="Cancel agreement" onClick={() => onOrder({ type: "cancelTrade", tradeId: t.id })}>
                    ✕
                  </button>
                </li>
              );
            })}
        </ul>
      )}

      </div>
      <div className="tradecol">
      <h3>New agreement</h3>
      <div className="lawpick five">
        {RESOURCES.map((r) => (
          <button key={r} className={r === resource ? "on" : ""} onClick={() => setResource(r)}>
            {RESOURCE_NAMES[r].replace("Strategic materials", "Strategic")}
          </button>
        ))}
        <button className={buy ? "on" : ""} onClick={() => setBuy((b) => !b)} title="Switch between buying and selling">
          {buy ? "Buying" : "Selling"}
        </button>
      </div>
      <label className="paywith" title="Barter, like the clearing agreements of the time: pay (or be paid) with another raw material of the same market value instead of industrial goods">
        {buy ? "Pay with" : "Be paid in"}{" "}
        <select value={payWith} onChange={(e) => setPayWith(e.target.value as Resource | "ic")}>
          <option value="ic">industrial goods (IC)</option>
          {RESOURCES.filter((r) => r !== resource).map((r) => (
            <option key={r} value={r}>
              {RESOURCE_NAMES[r].toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      {blocked.length > 0 && (
        <details className="prodnote">
          <summary>
            {blocked.length} more {blocked.length === 1 ? "nation" : "nations"} would {buy ? "sell" : "buy"} but cannot
          </summary>
          <ul>
            {blocked.map((b) => (
              <li key={b.tag}>
                {b.name}: {b.why}
              </li>
            ))}
          </ul>
        </details>
      )}
      {partners.length === 0 ? (
        <p className="prodnote">
          {buy ? "Nobody we can reach has" : "Nobody we can reach needs"} {RESOURCE_NAMES[resource].toLowerCase()}
          {buy ? " to spare." : "."}
        </p>
      ) : (
        <ul className="prodtypes">
          {partners.map((p) => {
            const value = amounts[p.tag] ?? fmt(p.amount);
            const n = Number(value);
            return (
              <li key={p.tag}>
                <span className="qname">
                  {p.name} <span className="icsub">· {buy ? "sells" : "needs"} up to {fmt(p.amount)}/d · by {p.route}</span>
                </span>
                <input
                  className="tradeamt"
                  type="number"
                  min={MIN_TRADE}
                  step="0.5"
                  value={value}
                  onChange={(e) => setAmounts((a) => ({ ...a, [p.tag]: e.target.value }))}
                  aria-label="Amount per day"
                />
                <span className="tcost">
                  {!Number.isFinite(n)
                    ? "–"
                    : barter
                      ? `${fmt(barterAmount(n))} ${RESOURCE_NAMES[barter].toLowerCase()}/d`
                      : `${Math.round(n * TRADE_PRICE[resource] * 100) / 100} IC/d`}
                </span>
                <button
                  disabled={!(n >= MIN_TRADE)}
                  onClick={() =>
                    onOrder({ type: "proposeTrade", partner: p.tag, resource, amount: n, buy, ...(barter ? { payResource: barter, payAmount: barterAmount(n) } : {}) })
                  }
                >
                  {buy ? "Buy" : "Sell"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <h3>Small purchase requests</h3>
      <div className="lawpick" role="radiogroup" aria-label="Small purchase requests">
        {(["decline", "accept", "ask"] as const).map((m) => {
          const on = (state.nations[you]?.smallTrades ?? "decline") === m;
          return (
            <button key={m} role="radio" aria-checked={on} className={on ? "on" : ""} onClick={() => !on && onOrder({ type: "smallTrades", mode: m })}>
              {{ decline: "Decline", accept: "Accept", ask: "Ask me" }[m]}
            </button>
          );
        })}
      </div>
      <p className="prodnote">
        Requests worth less than {SMALL_TRADE_IC} IC a day, or from small nations (under {SMALL_NATION_IC} IC) that are not our friends. Accept sells
        only what we have to spare, at the market price. Allies always reach your desk.
      </p>
      <PlayerTrade state={state} you={you} onOrder={onOrder} />
      <p className="prodnote">
        The buyer pays in industrial goods (IC per day). Trade goes by sea along a route through waters the enemy does not
        hold (see the Naval map, B); enemy raiders on the way sink part of the cargo. Without a sea route it goes overland,
        through land not held by either side&apos;s enemies. War between the partners ends the agreement.
        At war, the stronger navy stops all shipping to and from its enemies (contraband), except in a neutral partner&apos;s own coastal
        waters, and whoever holds the Suez, Panama and Kiel Canals or the Danish, Turkish and Gibraltar straits decides who passes.
      </p>
      </div>
      </div>
    </div>
  );
}

/** Handel med andra spelare: förslag med eget pris (0 = gåva), som den andra spelaren svarar på. */
function PlayerTrade({ state, you, onOrder }: { state: GameState; you: NationTag; onOrder: (o: Order) => void }) {
  const players = state.humanNations.filter((t) => t !== you && !state.capitulated.includes(t)).sort();
  const [partner, setPartner] = useState("");
  const [resource, setResource] = useState<Resource>("oil");
  const [buy, setBuy] = useState(true);
  const [amount, setAmount] = useState("5");
  const [price, setPrice] = useState("");
  const [payWith, setPayWith] = useState<Resource | "ic">("ic");
  if (players.length === 0) return null;
  const barter = payWith !== "ic" && payWith !== resource ? payWith : null;
  const n = Number(amount);
  const market = Number.isFinite(n) ? Math.round(n * TRADE_PRICE[resource] * 100) / 100 : 0;
  const p = price === "" ? market : Number(price);
  const to = partner || players[0]!;
  const route = buy ? tradeRoute(state, to, you) : tradeRoute(state, you, to);
  const err = !(n >= MIN_TRADE) ? `The smallest trade is ${MIN_TRADE} per day` : !(p >= 0) ? "Invalid price" : deliveryBlocker(state, buy ? to : you, buy ? you : to, resource);
  return (
    <>
      <h3>Trade with players</h3>
      <div className="playertrade">
        <select value={to} onChange={(e) => setPartner(e.target.value)} aria-label="Player">
          {players.map((t) => (
            <option key={t} value={t}>
              {state.nations[t]?.name ?? t}
            </option>
          ))}
        </select>
        <button className="small" onClick={() => setBuy((b) => !b)} title="Switch between buying and selling">
          {buy ? "Buy" : "Sell"}
        </button>
        <input className="tradeamt" type="number" min={MIN_TRADE} step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount per day" />
        <select value={resource} onChange={(e) => setResource(e.target.value as Resource)} aria-label="Resource">
          {RESOURCES.map((r) => (
            <option key={r} value={r}>
              {RESOURCE_NAMES[r].toLowerCase()}
            </option>
          ))}
        </select>
        <span>per day for</span>
        <input
          className="tradeamt"
          type="number"
          min={0}
          step="0.1"
          placeholder={String(barter ? Math.round((market / TRADE_PRICE[barter]) * 10) / 10 : market)}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          aria-label="Price per day"
          title={barter ? "Amount per day; empty = same market value" : `IC per day; empty = market price (${market}); 0 = a gift`}
        />
        <select value={payWith} onChange={(e) => setPayWith(e.target.value as Resource | "ic")} aria-label="Paid in">
          <option value="ic">IC</option>
          {RESOURCES.filter((r) => r !== resource).map((r) => (
            <option key={r} value={r}>
              {RESOURCE_NAMES[r].toLowerCase()}
            </option>
          ))}
        </select>
        <span>/d</span>
        <button
          disabled={!!err}
          title={err ?? `They have 14 days to answer${route ? ` · by ${route}` : ""}`}
          onClick={() => {
            const payAmount = price === "" ? Math.round((market / TRADE_PRICE[barter ?? resource]) * 10) / 10 : Number(price);
            onOrder({ type: "proposeTrade", partner: to, resource, amount: n, buy, ...(barter ? { payResource: barter, payAmount } : { price: p }) });
          }}
        >
          Propose
        </button>
      </div>
    </>
  );
}
