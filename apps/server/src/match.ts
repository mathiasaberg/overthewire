import { applyOrder, SPEED_MS_PER_TICK, step, type GameState, type SimEvent, type Speed, type Unit } from "@otw/sim";
import { diplomacyOf, type ClientMessage, type PlayerInfo, type ServerMessage, type StatePatch } from "@otw/protocol";
import { saveName, writeSave } from "./saves.js";

/** Autosave var 30:e speldag. */
const AUTOSAVE_HOURS = 30 * 24;

export interface Connection {
  id: string;
  player: PlayerInfo | null;
  send(msg: ServerMessage): void;
}

/** Hur ofta ändringar skickas ut till klienterna, oberoende av spelhastighet. */
const BROADCAST_MS = 100;

/**
 * En match = ett spelparti. Äger simuleringen och klockan.
 * Klienter får en full snapshot när de ansluter och därefter patchar med det som ändrats.
 */
/**
 * Det som avgör om en enhet skickas i en patch. Organisation och styrka ändras lite varje timme
 * för många enheter; de skickas bara när de ändrats märkbart (eller något annat ändrats), så att
 * patcharna hålls små med ~1 000 enheter.
 */
function unitSignature(u: Unit): string {
  return JSON.stringify({ ...u, org: Math.round(u.org), strength: Math.round(u.strength) });
}

export class Match {
  private speed: Speed = 2;
  private pausedBy = new Set<string>();
  private pending: SimEvent[] = [];
  private connections = new Map<string, Connection>();
  private tickTimer: NodeJS.Timeout | null = null;
  private broadcastTimer: NodeJS.Timeout;

  // Det som senast skickades, för att räkna ut patchar.
  private sentUnits = new Map<string, string>();
  private sentControllers = new Map<string, string>();
  private sentBattles = "";
  private sentWars = "";
  private sentOwners = new Map<string, string>();
  private sentPending = "";
  private sentCapitulated = "";
  private sentPeace = "";
  private sentTrades = "";
  private sentEconomy = "";
  private sentNations = "";
  private sentDiplomacy = "";
  private sentResearch = "";
  private sentArmies = "";
  private sentBuildings = new Map<string, string>();
  private sentFleets = new Map<string, string>();
  private sentWings = new Map<string, string>();
  private sentAirLog: unknown = undefined;
  private sentAirSupport: unknown = undefined;
  private sentSeaBattles = "{}";
  private sentSeaControl: unknown = null;
  private sentWeather: unknown = null;
  private sentSupply = new Map<string, Record<string, number>>();
  private sentTick = -1;

  constructor(
    private state: GameState,
    private mapId: string,
    private scenarioId: string,
  ) {
    // Matchen startar pausad tills någon trycker play.
    this.pausedBy.add("lobby");
    this.markAllSent();
    this.broadcastTimer = setInterval(() => this.flush(), BROADCAST_MS);
  }

  connect(conn: Connection) {
    this.connections.set(conn.id, conn);
    this.sendWelcome(conn);
  }

  disconnect(id: string) {
    const conn = this.connections.get(id);
    this.connections.delete(id);
    if (conn?.player) {
      this.updateHumans();
      this.broadcastPlayers();
    }
  }

  /** Simuleringen behöver veta vilka nationer som har en mänsklig spelare (för events). */
  private updateHumans() {
    this.state.humanNations = [...new Set(this.players().map((p) => p.nation))].sort();
  }

  /** Sparar spelet. Returnerar filnamnet. */
  save(name = saveName(this.state)): string {
    return writeSave(name, this.scenarioId, this.mapId, this.state);
  }

  handle(conn: Connection, msg: ClientMessage) {
    switch (msg.type) {
      case "join": {
        if (!this.state.nations[msg.nation]) return conn.send({ type: "error", message: "Unknown nation" });
        const taken = [...this.connections.values()].some((c) => c !== conn && c.player?.nation === msg.nation);
        if (taken) return conn.send({ type: "error", message: "That nation is already taken" });
        conn.player = { name: msg.name || "Player", nation: msg.nation };
        this.updateHumans();
        this.sendWelcome(conn);
        this.broadcastPlayers();
        return;
      }
      case "order": {
        if (!conn.player) return conn.send({ type: "orderRejected", reason: "Choose a nation first" });
        const result = applyOrder(this.state, conn.player.nation, msg.order);
        if (!result.ok) return conn.send({ type: "orderRejected", reason: result.reason });
        if (result.events) this.pending.push(...result.events);
        this.flush(); // visa ordern direkt, även när spelet är pausat
        return;
      }
      case "save": {
        try {
          const file = this.save();
          this.broadcast({ type: "notice", text: `Game saved (${file.split(/[\\/]/).pop()})` });
        } catch (err) {
          console.error(err);
          conn.send({ type: "error", message: "Could not save the game" });
        }
        return;
      }
      case "chat": {
        // Chatt mellan spelarna: skickas till alla anslutna, sparas inte.
        if (!conn.player) return conn.send({ type: "error", message: "Choose a nation first" });
        const text = msg.text.trim().slice(0, 300);
        if (!text) return;
        this.broadcast({ type: "chat", from: conn.player.name, nation: conn.player.nation, text, tick: this.state.tick });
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
      if (this.state.tick % AUTOSAVE_HOURS === 0) {
        try {
          this.save("autosave");
        } catch (err) {
          console.error("Autosave misslyckades:", err);
        }
      }
    }, SPEED_MS_PER_TICK[this.speed]);
  }

  private markAllSent() {
    this.sentUnits = new Map(Object.values(this.state.units).map((u) => [u.id, unitSignature(u)]));
    this.sentControllers = new Map(Object.values(this.state.provinces).map((p) => [p.id, p.controller]));
    this.sentBattles = JSON.stringify(this.state.battles);
    this.sentSeaBattles = JSON.stringify(this.state.seaBattles ?? {});
    this.sentSeaControl = this.state.seaControl;
    this.sentWeather = this.state.weather;
    this.sentWars = JSON.stringify(this.state.wars);
    this.sentOwners = new Map(Object.values(this.state.provinces).map((p) => [p.id, p.owner]));
    this.sentPending = JSON.stringify(this.state.pendingEvents);
    this.sentCapitulated = JSON.stringify(this.state.capitulated);
    this.sentPeace = JSON.stringify(this.state.peaceOffers);
    this.sentTrades = JSON.stringify(this.state.trades ?? []);
    this.sentEconomy = JSON.stringify(this.state.economy);
    this.sentNations = JSON.stringify(this.state.nations);
    this.sentDiplomacy = JSON.stringify(diplomacyOf(this.state));
    this.sentResearch = JSON.stringify(this.state.research ?? {});
    this.sentArmies = JSON.stringify(this.state.armies ?? {});
    this.sentFleets = new Map(Object.values(this.state.fleets ?? {}).map((f) => [f.id, JSON.stringify(f)]));
    this.sentWings = new Map(Object.values(this.state.wings ?? {}).map((w) => [w.id, wingSignature(w)]));
    this.sentBuildings = new Map(Object.values(this.state.provinces).map((p) => [p.id, buildingSignature(p)]));
    this.sentSupply = new Map(Object.entries(this.state.supply ?? {}));
    this.sentTick = this.state.tick;
  }

  private makePatch(): StatePatch | null {
    const patch: StatePatch = { tick: this.state.tick, units: [], removedUnits: [], provinces: [], events: this.pending };
    for (const u of Object.values(this.state.units)) {
      const json = unitSignature(u);
      if (this.sentUnits.get(u.id) !== json) {
        patch.units.push(u);
        this.sentUnits.set(u.id, json);
      }
    }
    for (const id of [...this.sentUnits.keys()]) {
      if (!this.state.units[id]) {
        patch.removedUnits.push(id);
        this.sentUnits.delete(id);
      }
    }
    for (const p of Object.values(this.state.provinces)) {
      if (this.sentControllers.get(p.id) !== p.controller) {
        patch.provinces.push({ id: p.id, controller: p.controller });
        this.sentControllers.set(p.id, p.controller);
      }
    }
    // Sjöherraväldet byts ut som helhet en gång per dag: skicka när objektet är nytt.
    // Vädret byts ut som helhet en gång per dag.
    if (this.state.weather !== this.sentWeather) {
      patch.weather = this.state.weather ?? {};
      this.sentWeather = this.state.weather;
    }
    if (this.state.seaControl !== this.sentSeaControl) {
      patch.seaControl = this.state.seaControl ?? {};
      this.sentSeaControl = this.state.seaControl;
    }
    const seaBattles = JSON.stringify(this.state.seaBattles ?? {});
    if (seaBattles !== this.sentSeaBattles) {
      patch.seaBattles = this.state.seaBattles ?? {};
      this.sentSeaBattles = seaBattles;
    }
    const battles = JSON.stringify(this.state.battles);
    if (battles !== this.sentBattles) {
      patch.battles = this.state.battles;
      this.sentBattles = battles;
    }
    const wars = JSON.stringify(this.state.wars);
    if (wars !== this.sentWars) {
      patch.wars = this.state.wars;
      patch.warStart = this.state.warStart;
      this.sentWars = wars;
    }
    for (const p of Object.values(this.state.provinces)) {
      if (this.sentOwners.get(p.id) !== p.owner) {
        (patch.owners ??= []).push({ id: p.id, owner: p.owner });
        this.sentOwners.set(p.id, p.owner);
      }
    }
    const pending = JSON.stringify(this.state.pendingEvents);
    if (pending !== this.sentPending) {
      patch.pendingEvents = this.state.pendingEvents;
      this.sentPending = pending;
    }
    const capitulated = JSON.stringify(this.state.capitulated);
    if (capitulated !== this.sentCapitulated) {
      patch.capitulated = this.state.capitulated;
      this.sentCapitulated = capitulated;
    }
    const peace = JSON.stringify(this.state.peaceOffers);
    if (peace !== this.sentPeace) {
      patch.peaceOffers = this.state.peaceOffers;
      this.sentPeace = peace;
    }
    const trades = JSON.stringify(this.state.trades ?? []);
    if (trades !== this.sentTrades) {
      patch.trades = this.state.trades ?? [];
      this.sentTrades = trades;
    }
    const economy = JSON.stringify(this.state.economy);
    if (economy !== this.sentEconomy) {
      patch.economy = this.state.economy;
      this.sentEconomy = economy;
    }
    const nations = JSON.stringify(this.state.nations);
    if (nations !== this.sentNations) {
      patch.nations = this.state.nations;
      this.sentNations = nations;
    }
    const researchJson = JSON.stringify(this.state.research ?? {});
    if (researchJson !== this.sentResearch) {
      patch.research = this.state.research ?? {};
      this.sentResearch = researchJson;
    }
    for (const p of Object.values(this.state.provinces)) {
      const sig = buildingSignature(p);
      if (this.sentBuildings.get(p.id) !== sig) {
        (patch.buildings ??= []).push({ id: p.id, fort: p.fort ?? 0, infra: p.infra, industry: p.industry ?? 0.5, ...(p.airBase ? { airBase: p.airBase } : {}), ...(p.aa ? { aa: p.aa } : {}), ...(p.radar ? { radar: p.radar } : {}), ...(p.bombed ? { bombed: p.bombed } : {}), ...(p.airBaseHit ? { airBaseHit: p.airBaseHit } : {}) });
        this.sentBuildings.set(p.id, sig);
      }
    }
    const fleets = this.state.fleets ?? {};
    for (const f of Object.values(fleets)) {
      const sig = JSON.stringify(f);
      if (this.sentFleets.get(f.id) !== sig) {
        (patch.fleets ??= []).push(f);
        this.sentFleets.set(f.id, sig);
      }
    }
    for (const id of [...this.sentFleets.keys()]) {
      if (!fleets[id]) {
        (patch.fleetsRemoved ??= []).push(id);
        this.sentFleets.delete(id);
      }
    }
    const wings = this.state.wings ?? {};
    for (const w of Object.values(wings)) {
      const sig = wingSignature(w);
      if (this.sentWings.get(w.id) !== sig) {
        (patch.wings ??= []).push(w);
        this.sentWings.set(w.id, sig);
      }
    }
    for (const id of [...this.sentWings.keys()]) {
      if (!wings[id]) {
        (patch.wingsRemoved ??= []).push(id);
        this.sentWings.delete(id);
      }
    }
    if (this.state.airSupport !== this.sentAirSupport) {
      patch.airEffects = { airSupport: this.state.airSupport ?? {}, interdiction: this.state.interdiction ?? {} };
      this.sentAirSupport = this.state.airSupport;
    }
    if (this.state.airLog !== this.sentAirLog) {
      patch.airLog = this.state.airLog ?? [];
      this.sentAirLog = this.state.airLog;
    }
    const armiesJson = JSON.stringify(this.state.armies ?? {});
    if (armiesJson !== this.sentArmies) {
      patch.armies = this.state.armies ?? {};
      this.sentArmies = armiesJson;
    }
    const diplomacy = diplomacyOf(this.state);
    const diplomacyJson = JSON.stringify(diplomacy);
    if (diplomacyJson !== this.sentDiplomacy) {
      patch.diplomacy = diplomacy;
      this.sentDiplomacy = diplomacyJson;
    }
    // computeSupply återanvänder objektet för nationer som inte ändrats, så identitet räcker.
    const supplyNow = this.state.supply ?? {};
    const supplyTags = Object.keys(supplyNow).sort();
    let supplyChanged = supplyTags.length !== this.sentSupply.size;
    for (const tag of supplyTags) {
      if (this.sentSupply.get(tag) !== supplyNow[tag]) {
        (patch.supply ??= {})[tag] = supplyNow[tag]!;
        this.sentSupply.set(tag, supplyNow[tag]!);
        supplyChanged = true;
      }
    }
    if (supplyChanged) {
      for (const tag of [...this.sentSupply.keys()]) if (!(tag in supplyNow)) this.sentSupply.delete(tag);
      patch.supply ??= {};
      patch.supplyNations = supplyTags;
    }
    const changed =
      patch.supply !== undefined ||
      patch.owners !== undefined ||
      patch.pendingEvents !== undefined ||
      patch.capitulated !== undefined ||
      patch.peaceOffers !== undefined ||
      patch.trades !== undefined ||
      patch.economy !== undefined ||
      patch.nations !== undefined ||
      patch.diplomacy !== undefined ||
      patch.research !== undefined ||
      patch.armies !== undefined ||
      patch.buildings !== undefined ||
      patch.fleets !== undefined ||
      patch.fleetsRemoved !== undefined ||
      patch.wings !== undefined ||
      patch.wingsRemoved !== undefined ||
      patch.airLog !== undefined ||
      patch.airEffects !== undefined ||
      patch.seaBattles !== undefined ||
      patch.seaControl !== undefined ||
      patch.weather !== undefined ||
      patch.units.length > 0 ||
      patch.removedUnits.length > 0 ||
      patch.provinces.length > 0 ||
      patch.battles !== undefined ||
      patch.wars !== undefined ||
      patch.events.length > 0 ||
      this.sentTick !== this.state.tick;
    this.sentTick = this.state.tick;
    return changed ? patch : null;
  }

  private flush() {
    const patch = this.makePatch();
    this.pending = [];
    if (patch) this.broadcast({ type: "patch", ...patch });
  }

  private sendWelcome(conn: Connection) {
    this.flush(); // så att snapshot och efterföljande patchar hänger ihop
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

  private broadcastClock() {
    this.broadcast({ type: "clock", speed: this.speed, paused: this.pausedBy.size > 0, pausedBy: [...this.pausedBy] });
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

/** Det som provinsbyggen ändrar (för patcharna). */
function buildingSignature(p: { fort?: number; infra: number; industry?: number; airBase?: number; aa?: number; radar?: number; bombed?: number; airBaseHit?: number }): string {
  return `${p.fort ?? 0}|${p.infra}|${p.industry ?? 0.5}|${p.airBase ?? 0}|${p.aa ?? 0}|${p.radar ?? 0}|${p.bombed ?? 0}|${p.airBaseHit ?? 0}`;
}

/** Flottiljen skickas när organisation eller styrka ändrats med en hel enhet, eller annat ändrats. */
function wingSignature(w: { id: string; base: string; name: string; strength: number; org: number; rebase?: unknown; mission?: unknown; type: string }): string {
  return `${w.base}|${w.name}|${w.type}|${Math.round(w.strength)}|${Math.round(w.org)}|${JSON.stringify(w.rebase ?? null)}|${JSON.stringify(w.mission ?? null)}`;
}
