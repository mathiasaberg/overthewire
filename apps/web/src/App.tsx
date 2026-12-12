import { useCallback, useEffect, useRef, useState } from "react";
import { dateAt, formatDate, researchSlots, type Order, type Speed } from "@otw/sim";
import { DiplomacyPanel, IncomingDiplo } from "./DiplomacyPanel.js";
import { ResearchPanel } from "./ResearchPanel.js";
import { EventDialog } from "./EventDialog.js";
import { IncomingPeace, PeaceDialog } from "./PeaceDialog.js";
import { formatManpower, ProductionPanel } from "./ProductionPanel.js";
import { TradePanel } from "./TradePanel.js";
import { MapCanvas } from "./map/MapCanvas.js";
import { useGame, type LogEntry } from "./useGame.js";

export function App() {
  const game = useGame();
  const [name, setName] = useState("");
  const [joining, setJoining] = useState<string | null>(null);
  const [peaceWith, setPeaceWith] = useState<string | null>(null);
  const [panel, setPanel] = useState<"production" | "trade" | "diplomacy" | "research" | null>(null);
  const prodOpen = panel === "production";
  const tradeOpen = panel === "trade";
  const diploOpen = panel === "diplomacy";
  const researchOpen = panel === "research";
  const { state, you, send } = game;
  const onOrder = useCallback((order: Order) => send({ type: "order", order }), [send]);

  // Tangentbord: blanksteg = paus, 1–5 = hastighet (som i HoI2).
  const pausedRef = useRef(game.paused);
  pausedRef.current = game.paused;
  const joinedRef = useRef(false);
  joinedRef.current = !!you;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!joinedRef.current || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === " ") {
        e.preventDefault();
        send({ type: "setPaused", paused: !pausedRef.current });
      } else if (e.key === "p" || e.key === "P") {
        setPanel((o) => (o === "production" ? null : "production"));
      } else if (e.key === "t" || e.key === "T") {
        setPanel((o) => (o === "trade" ? null : "trade"));
      } else if (e.key === "f" || e.key === "F") {
        setPanel((o) => (o === "research" ? null : "research"));
      } else if (e.key === "n" || e.key === "N") {
        setPanel((o) => (o === "diplomacy" ? null : "diplomacy"));
      } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
        send({ type: "setSpeed", speed: Number(e.key) as Speed });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [send]);

  if (!state) {
    return <div className="center">Connecting to server… ({game.status})</div>;
  }

  if (!you) {
    const taken = new Set(game.players.map((p) => p.nation));
    return (
      <div className="center join">
        <h1>Over the Wire</h1>
        <p>Choose your nation</p>
        <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} />
        {(() => {
          const all = Object.values(state.nations);
          const button = (n: (typeof all)[number], small = false) => (
            <button
              key={n.tag}
              className={small ? "small" : ""}
              disabled={taken.has(n.tag)}
              style={{ borderColor: n.color }}
              onClick={() => {
                setJoining(n.name);
                game.send({ type: "join", nation: n.tag, name: name.trim() || "Player" });
              }}
            >
              {n.name}
              {taken.has(n.tag) ? " (taken)" : ""}
            </button>
          );
          const others = all.filter((n) => !n.playable);
          return (
            <>
              <div className="nations">{all.filter((n) => n.playable).map((n) => button(n))}</div>
              {others.length > 0 && (
                <details className="others">
                  <summary>Other nations ({others.length}) – for testing</summary>
                  <div className="nations grid">{others.map((n) => button(n, true))}</div>
                </details>
              )}
            </>
          );
        })()}
        <p className="status">Nations without a player are controlled by the AI.</p>
        {joining && !game.lastError && <p>Joining as {joining}…</p>}
        {game.lastError && <p className="error">{game.lastError}</p>}
        <p className="status">
          Server: {game.status === "open" ? "connected" : game.status === "connecting" ? "connecting…" : "disconnected"}
        </p>
      </div>
    );
  }

  const date = formatDate(dateAt(state.startDate, state.tick));
  const enemies = state.wars
    .filter(([a, b]) => a === you.nation || b === you.nation)
    .map(([a, b]) => (a === you.nation ? b : a));
  const hasEvent = state.pendingEvents.some((p) => p.nation === you.nation);
  return (
    <div className="game">
      <header className="topbar">
        <span className="flag" style={{ background: state.nations[you.nation]?.color }} />
        <strong>{state.nations[you.nation]?.name}</strong>
        {enemies.length > 0 && (
          <span className="wars">
            At war with{" "}
            {enemies.map((t) => (
              <button key={t} className="warchip" onClick={() => setPeaceWith(t)} title={`Negotiate peace with ${state.nations[t]?.name}`}>
                {state.nations[t]?.name ?? t}
              </button>
            ))}
          </span>
        )}
        <span className="date">{date}</span>
        <span className={`conn conn-${game.status}`} title={`Connection: ${game.status}`} />
      </header>

      <div className="mainarea">
        {game.mapId && <MapCanvas mapId={game.mapId} state={state} you={you.nation} onOrder={onOrder} />}
        <EventLog entries={game.log} tick={state.tick} startDate={state.startDate} />
        <EventDialog state={state} you={you.nation} onOrder={onOrder} />
        {!hasEvent && <IncomingPeace state={state} you={you.nation} onOrder={onOrder} />}
        {!hasEvent && !state.peaceOffers.some((o) => o.to === you.nation) && (
          <IncomingDiplo state={state} you={you.nation} onOrder={onOrder} />
        )}
        {prodOpen && <ProductionPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {researchOpen && <ResearchPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {diploOpen && <DiplomacyPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {tradeOpen && <TradePanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {peaceWith && enemies.includes(peaceWith) && (
          <PeaceDialog key={peaceWith} state={state} you={you.nation} target={peaceWith} onOrder={onOrder} onClose={() => setPeaceWith(null)} />
        )}
        {state.capitulated.includes(you.nation) && (
          <div className="capitulated">{state.nations[you.nation]?.name} has capitulated.</div>
        )}
      </div>

      <footer className="clockbar">
        <button
          className="pause"
          title="Pause / resume (Space)"
          onClick={() => game.send({ type: "setPaused", paused: !game.paused })}
        >
          {game.paused ? "▶︎" : "❚❚"}
        </button>
        {([1, 2, 3, 4, 5] as Speed[]).map((s) => (
          <button
            key={s}
            className={game.speed === s ? "active" : ""}
            onClick={() => game.send({ type: "setSpeed", speed: s })}
          >
            {s}
          </button>
        ))}
        <button className={`prodbtn ${prodOpen ? "active" : ""}`} onClick={() => setPanel((o) => (o === "production" ? null : "production"))} title="Production (P)">
          Production <span className="ic">{state.economy?.[you.nation]?.ic ?? "–"} IC</span>
          <span className="ic mp" title="Manpower">{formatManpower(state.economy?.[you.nation]?.manpower ?? 0)}</span>
          {(state.economy?.[you.nation]?.unused ?? 0) > 0.5 && <span className="idle" title="Industry is standing idle" />}
        </button>
        <button className={`prodbtn ${tradeOpen ? "active" : ""}`} onClick={() => setPanel((o) => (o === "trade" ? null : "trade"))} title="Resources and trade (T)">
          Trade
          {((state.economy?.[you.nation]?.industryFactor ?? 1) < 0.999 || (state.economy?.[you.nation]?.oilFactor ?? 1) < 0.999) && (
            <span className="idle short" title="Short of raw materials" />
          )}
        </button>
        <button className={`prodbtn ${researchOpen ? "active" : ""}`} onClick={() => setPanel((o) => (o === "research" ? null : "research"))} title="Research (F)">
          Research
          {state.research?.[you.nation] &&
            (state.research[you.nation]!.active.length < researchSlots(state, you.nation)) && (
              <span className="idle short" title="A research slot is free" />
            )}
        </button>
        <button className={`prodbtn ${diploOpen ? "active" : ""}`} onClick={() => setPanel((o) => (o === "diplomacy" ? null : "diplomacy"))} title="Diplomacy (N)">
          Diplomacy
          {(state.diploRequests ?? []).some((r) => r.to === you.nation) && <span className="idle short" title="A request is waiting for your answer" />}
        </button>
        <button className="save" onClick={() => game.send({ type: "save" })} title="Save game">
          Save
        </button>
        {game.paused && game.pausedBy.length > 0 && (
          <span className="pausedby">Paused by: {game.pausedBy.join(", ")}</span>
        )}
      </footer>
      {game.lastError && <div className="toast">{game.lastError}</div>}
    </div>
  );
}

/** De senaste händelserna. Nya notiser syns tydligt en stund och tonar sedan ner. */
function EventLog({ entries, tick, startDate }: { entries: LogEntry[]; tick: number; startDate: string }) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;
  const shown = open ? entries.slice(0, 12) : entries.slice(0, 3);
  return (
    <div className={`eventlog ${open ? "open" : ""}`} onClick={() => setOpen((o) => !o)}>
      {shown.map((e) => (
        <div key={e.id} className={`logentry ${e.tone} ${tick - e.tick > 48 && !open ? "old" : ""}`}>
          <span className="logdate">{shortDate(startDate, e.tick)}</span> {e.text}
        </div>
      ))}
    </div>
  );
}

function shortDate(startDate: string, tick: number) {
  const d = dateAt(startDate, tick);
  return `${d.day}/${d.month}`;
}
