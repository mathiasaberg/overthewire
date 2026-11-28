import { applyOrder, SPEED_MS_PER_TICK, step, type GameState, type SimEvent, type Speed } from "@otw/sim";
import type { ClientMessage, PlayerInfo, ServerMessage } from "@otw/protocol";

export interface Connection {
  id: string;
  player: PlayerInfo | null;
  send(msg: ServerMessage): void;
}

/** Hur ofta händelser skickas ut till klienterna, oberoende av spelhastighet. */
const BROADCAST_MS = 100;

/**
 * En match = ett spelparti. Äger simuleringen och klockan.
 * Fas 0: en match per serverprocess, ingen persistens än.
 */
export class Match {
  private speed: Speed = 2;
  private pausedBy = new Set<string>();
  private pending: SimEvent[] = [];
  private connections = new Map<string, Connection>();
  private tickTimer: NodeJS.Timeout | null = null;
  private broadcastTimer: NodeJS.Timeout;

  constructor(
    private state: GameState,
    private mapId: string,
  ) {
    // Matchen startar pausad tills någon trycker play.
    this.pausedBy.add("lobby");
    this.broadcastTimer = setInterval(() => this.flush(), BROADCAST_MS);
  }

  connect(conn: Connection) {
    this.connections.set(conn.id, conn);
    this.sendWelcome(conn);
  }

  disconnect(id: string) {
    const conn = this.connections.get(id);
    this.connections.delete(id);
    if (conn?.player) this.broadcastPlayers();
  }

  handle(conn: Connection, msg: ClientMessage) {
    switch (msg.type) {
      case "join": {
        if (!this.state.nations[msg.nation]) return conn.send({ type: "error", message: "Unknown nation" });
        const taken = [...this.connections.values()].some(
          (c) => c !== conn && c.player?.nation === msg.nation,
        );
        if (taken) return conn.send({ type: "error", message: "That nation is already taken" });
        conn.player = { name: msg.name || "Player", nation: msg.nation };
        this.sendWelcome(conn);
        this.broadcastPlayers();
        return;
      }
      case "order": {
        if (!conn.player) return conn.send({ type: "orderRejected", reason: "Choose a nation first" });
        const result = applyOrder(this.state, conn.player.nation, msg.order);
        if (!result.ok) return conn.send({ type: "orderRejected", reason: result.reason });
        // Ny väg påverkar UI direkt: skicka ny snapshot av enheten via en full welcome tills diff-format för ordrar finns.
        this.broadcastSnapshot();
        return;
      }
      case "setSpeed":
        this.speed = msg.speed;
        this.restartClock();
        return this.broadcastClock();
      case "setPaused": {
        const who = conn.player?.nation ?? conn.id;
        if (msg.paused) this.pausedBy.add(who);
        else {
          this.pausedBy.delete(who);
          this.pausedBy.delete("lobby");
        }
        this.restartClock();
        return this.broadcastClock();
      }
    }
  }

  private restartClock() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    if (this.pausedBy.size > 0) return;
    this.tickTimer = setInterval(() => {
      this.pending.push(...step(this.state));
    }, SPEED_MS_PER_TICK[this.speed]);
  }

  private flush() {
    if (this.pending.length === 0 && this.pausedBy.size > 0) return;
    const events = this.pending;
    this.pending = [];
    this.broadcast({ type: "events", tick: this.state.tick, events });
  }

  private sendWelcome(conn: Connection) {
    conn.send({
      type: "welcome",
      mapId: this.mapId,
      you: conn.player,
      snapshot: this.state,
      speed: this.speed,
      paused: this.pausedBy.size > 0,
      players: this.players(),
    });
  }

  private broadcastSnapshot() {
    this.flush();
    for (const c of this.connections.values()) this.sendWelcome(c);
  }

  private broadcastClock() {
    this.broadcast({
      type: "clock",
      speed: this.speed,
      paused: this.pausedBy.size > 0,
      pausedBy: [...this.pausedBy],
    });
  }

  private broadcastPlayers() {
    this.broadcast({ type: "players", players: this.players() });
  }

  private players(): PlayerInfo[] {
    return [...this.connections.values()].flatMap((c) => (c.player ? [c.player] : []));
  }

  private broadcast(msg: ServerMessage) {
    for (const c of this.connections.values()) c.send(msg);
  }

  dispose() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    clearInterval(this.broadcastTimer);
  }
}
