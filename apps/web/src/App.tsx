import { useCallback, useState } from "react";
import { dateAt, formatDate, type Order, type Speed } from "@otw/sim";
import { MapCanvas } from "./map/MapCanvas.js";
import { useGame } from "./useGame.js";

export function App() {
  const game = useGame();
  const [name, setName] = useState("");
  const [joining, setJoining] = useState<string | null>(null);
  const { state, you, send } = game;
  const onOrder = useCallback((order: Order) => send({ type: "order", order }), [send]);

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
        {joining && !game.lastError && <p>Joining as {joining}…</p>}
        {game.lastError && <p className="error">{game.lastError}</p>}
        <p className="status">
          Server: {game.status === "open" ? "connected" : game.status === "connecting" ? "connecting…" : "disconnected"}
        </p>
      </div>
    );
  }

  const date = formatDate(dateAt(state.startDate, state.tick));
  return (
    <div className="game">
      <header className="topbar">
        <span className="flag" style={{ background: state.nations[you.nation]?.color }} />
        <strong>{state.nations[you.nation]?.name}</strong>
        <span className="date">{date}</span>
        <span className={`conn conn-${game.status}`} title={`Anslutning: ${game.status}`} />
      </header>

      {game.mapId && <MapCanvas mapId={game.mapId} state={state} you={you.nation} onOrder={onOrder} />}

      <footer className="clockbar">
        <button
          className="pause"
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
        {game.paused && game.pausedBy.length > 0 && (
          <span className="pausedby">Paused by: {game.pausedBy.join(", ")}</span>
        )}
      </footer>
      {game.lastError && <div className="toast">{game.lastError}</div>}
    </div>
  );
}
