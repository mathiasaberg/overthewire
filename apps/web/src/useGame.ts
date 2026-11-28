import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, PlayerInfo, ServerMessage } from "@otw/protocol";
import type { GameState, SimEvent } from "@otw/sim";

export type ConnStatus = "connecting" | "open" | "closed";

export interface GameView {
  status: ConnStatus;
  state: GameState | null;
  mapId: string | null;
  you: PlayerInfo | null;
  players: PlayerInfo[];
  speed: number;
  paused: boolean;
  pausedBy: string[];
  lastError: string | null;
  send: (msg: ClientMessage) => void;
}

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? `ws://${window.location.hostname}:8787`;

function applyEvents(state: GameState, tick: number, events: SimEvent[]): GameState {
  const next: GameState = { ...state, tick, units: { ...state.units } };
  for (const e of events) {
    if (e.type === "unitMoved") {
      const u = next.units[e.unitId];
      if (!u) continue;
      next.units[e.unitId] = { ...u, location: e.to, path: u.path.slice(1), progress: 0 };
    } else if (e.type === "unitProgress") {
      const u = next.units[e.unitId];
      if (u) next.units[e.unitId] = { ...u, progress: e.progress };
    }
  }
  return next;
}

/** WebSocket-anslutning med automatisk återanslutning (viktigt på mobilnät). */
export function useGame(): GameView {
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [state, setState] = useState<GameState | null>(null);
  const [mapId, setMapId] = useState<string | null>(null);
  const [you, setYou] = useState<PlayerInfo | null>(null);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [clock, setClock] = useState({ speed: 2, paused: true, pausedBy: [] as string[] });
  const [lastError, setLastError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Felmeddelanden försvinner av sig själva efter en stund.
  useEffect(() => {
    if (!lastError) return;
    const t = setTimeout(() => setLastError(null), 3000);
    return () => clearTimeout(t);
  }, [lastError]);
  const joinRef = useRef<ClientMessage | null>(null);

  useEffect(() => {
    let retry = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const open = () => {
      setStatus("connecting");
      const ws = new WebSocket(SERVER_URL);
      wsRef.current = ws;
      // Händelser från en gammal socket (t.ex. efter React StrictMode eller återanslutning) ignoreras.
      const current = () => wsRef.current === ws;
      ws.onopen = () => {
        if (!current()) return;
        retry = 0;
        setStatus("open");
        // Återanslut till samma nation efter tapp.
        if (joinRef.current) ws.send(JSON.stringify(joinRef.current));
      };
      ws.onmessage = (ev) => {
        if (!current()) return;
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        switch (msg.type) {
          case "welcome":
            setState(msg.snapshot);
            setMapId(msg.mapId);
            setYou(msg.you);
            setPlayers(msg.players);
            setClock((c) => ({ ...c, speed: msg.speed, paused: msg.paused }));
            break;
          case "events":
            setState((s) => (s ? applyEvents(s, msg.tick, msg.events) : s));
            break;
          case "clock":
            setClock({ speed: msg.speed, paused: msg.paused, pausedBy: msg.pausedBy });
            break;
          case "players":
            setPlayers(msg.players);
            break;
          case "orderRejected":
            setLastError(msg.reason);
            break;
          case "error":
            setLastError(msg.message);
            break;
        }
      };
      ws.onclose = () => {
        if (stopped || !current()) return;
        setStatus("closed");
        timer = setTimeout(open, Math.min(1000 * 2 ** retry++, 10_000));
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (msg.type === "join") joinRef.current = msg;
    setLastError(null);
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setLastError("Inte ansluten till servern – försöker igen …");
  }, []);

  return { status, state, mapId, you, players, ...clock, lastError, send };
}
