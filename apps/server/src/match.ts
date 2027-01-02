import { historyView, type HistoryPoint, allied, applyOrder, buildingsOf, economyView, marketOf, researchView, fogView, knownBuildingsAt, rememberBuildings, SPEED_MS_PER_TICK, step, visionOf, type FogView, type GameState, type KnownBuildings, type Province, type SimEvent, type Speed, type Unit, type Vision } from "@otw/sim";
import { diplomacyOf, type ClientMessage, type PlayerInfo, type ServerMessage, type StatePatch } from "@otw/protocol";
import { openSave } from "./restore.js";
import { cleanName, deleteSave, findSave, importSave, isAutosave, listSaves, saveName, writeAutosave, writeBackup, writeSave } from "./saves.js";
import { readFileSync } from "node:fs";

/** Autosave var 10:e speldag. */
const AUTOSAVE_HOURS = 10 * 24;

export interface Connection {
  id: string;
  player: PlayerInfo | null;
  send(msg: ServerMessage): void;
  /** Utvecklarläget: krigsdimman avslagen för den här anslutningen. */
  noFog?: boolean;
}

/** Utvecklarläget (krigsdimma av/på i spelmenyn). Stängs av med DEV_TOOLS=0 när spelet ska ut till spelare. */
const DEV_TOOLS = process.env.DEV_TOOLS !== "0";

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
  private sentControllers = new Map<string, string>();
  private sentWars = "";
  private sentOwners = new Map<string, string>();
  private sentPending = "";
  private sentCrises = "";
  private sentModifiers = "";
  private sentDealings = "";
  private sentPolicies = "";
  /** Befälhavarnas föränderliga värden (erfarenhet, skicklighet, grad, avsättning) per id. */
  private sentLeaders = new Map<string, string>();
  private sentCapitulated = "";
  private sentPeace = "";
  private sentTrades = "";
  private market: NonNullable<GameState["market"]> = {};
  private marketDay = -1;
  private sentHumans = "";
  private sentMarket = "";
  private sentNations = "";
  private sentDiplomacy = "";
  private sentAirLog: unknown = undefined;
  private sentAirSupport: unknown = undefined;
  private sentSeaControl: unknown = null;
  private sentNavalReach: unknown = null;
  private sentWeather: unknown = null;
  private sentSupply = new Map<string, Record<string, number>>();
  private sentTick = -1;
  /** Det som senast skickades av den del som skiljer sig mellan spelarna (krigsdimma), per vy. */
  private viewers = new Map<string, ViewerSent>();
  /** Vyerna räknas om när tiden gått eller en order getts. */
  private viewCache = new Map<string, { tick: number; version: number; view: FogView; vision: Vision | null; buildings: Map<string, BuildingEntry> }>();
  private orderVersion = 0;
  /** Läget som senast sparades av spelaren eller laddades (tick och ordernummer). */
  private clean = "";
  /** Har partiet autosparats sedan det startades eller laddades? */
  private autosaved = false;

  constructor(
    private state: GameState,
    private mapId: string,
    private scenarioId: string,
    /** Laddar ett annat scenario (lobbyns val), eller ett felmeddelande. */
    private scenarioLoader: { list: () => { id: string; name: string; startDate: string }[]; load: (id: string) => { state: GameState; mapId: string } | string },
  ) {
    // Matchen startar pausad tills någon trycker play.
    this.pausedBy.add("lobby");
    this.clean = this.progress();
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
    // Den som pausat och försvinner lämnar spelet pausat, men vem som helst får starta det igen.
    const who = conn?.player?.nation ?? id;
    if (this.pausedBy.delete(who)) this.pausedBy.add("lobby");
    if (conn?.player) {
      this.updateHumans();
      // Ingen spelare kvar: stanna, annars spelar AI:n vidare med spelarens nation.
      if (this.players().length === 0) this.pausedBy.add("lobby");
      this.broadcastPlayers();
    }
    this.restartClock();
    this.broadcastClock();
  }

  /** Simuleringen behöver veta vilka nationer som har en mänsklig spelare (för events). */
  private updateHumans() {
    this.state.humanNations = [...new Set(this.players().map((p) => p.nation))].sort();
  }

  private progress() {
    return `${this.state.tick}:${this.orderVersion}`;
  }
  /** Har partiet gått vidare sedan det startades, laddades eller sparades? */
  get dirty(): boolean {
    return this.progress() !== this.clean;
  }

  /** Finns någon annan spelare i partiet? Då får man inte byta, hämta eller ta bort spel. */
  private othersIn(conn: Connection): boolean {
    return [...this.connections.values()].some((c) => c !== conn && c.player);
  }

  /** Byter parti (sparfil eller nytt scenario): alla kommer till lobbyn, och klockan står still. */
  private replace(next: { state: GameState; mapId: string; scenarioId: string }) {
    if (this.dirty) writeBackup(this.scenarioId, this.mapId, this.state);
    this.state = next.state;
    this.state.humanNations = [];
    this.mapId = next.mapId;
    this.scenarioId = next.scenarioId;
    this.pending = [];
    this.market = {};
    this.marketDay = -1;
    this.viewers.clear();
    this.viewCache.clear();
    this.orderVersion += 1;
    this.clean = this.progress();
    this.autosaved = false;
    this.pausedBy = new Set(["lobby"]);
    this.restartClock();
    this.markAllSent();
    for (const c of this.connections.values()) {
      c.player = null;
      c.noFog = false;
    }
    for (const c of this.connections.values()) this.sendWelcome(c, true);
    this.broadcastClock();
  }

  /** Sparar spelet. Returnerar filnamnet. */
  save(name = saveName(this.state)): string {
    return writeSave(name, this.scenarioId, this.mapId, this.state);
  }

  autosave(): string {
    const file = writeAutosave(this.scenarioId, this.mapId, this.state, !this.autosaved);
    this.autosaved = true;
    return file;
  }

  handle(conn: Connection, msg: ClientMessage) {
    switch (msg.type) {
      case "join": {
        if (!this.state.nations[msg.nation]) return conn.send({ type: "error", message: "Unknown nation" });
        const taken = [...this.connections.values()].some((c) => c !== conn && c.player?.nation === msg.nation);
        if (taken) return conn.send({ type: "error", message: "That nation is already taken" });
        conn.player = { name: msg.name || "Player", nation: msg.nation };
        // Med fler spelare gäller krigsdimman alla.
        if (this.othersIn(conn)) for (const c of this.connections.values()) if (c.noFog) {
          c.noFog = false;
          if (c !== conn) this.sendWelcome(c);
        }
        this.updateHumans();
        this.sendWelcome(conn);
        this.broadcastPlayers();
        return;
      }
      case "order": {
        if (!conn.player) return conn.send({ type: "orderRejected", reason: "Choose a nation first" });
        const result = applyOrder(this.state, conn.player.nation, msg.order);
        if (!result.ok) return conn.send({ type: "orderRejected", reason: result.reason });
        this.orderVersion += 1; // t.ex. ett flyguppdrag spanar direkt
        if (result.events) this.pending.push(...result.events);
        this.flush(); // visa ordern direkt, även när spelet är pausat
        return;
      }
      case "save": {
        const name = msg.name?.trim() ? cleanName(msg.name) : saveName(this.state);
        if (!name) return conn.send({ type: "error", message: "Choose another name for the save" });
        if (isAutosave(name)) return conn.send({ type: "error", message: "That name is used by the autosave" });
        try {
          this.save(name);
          this.clean = this.progress();
          this.broadcast({ type: "notice", text: `Game saved (${name})` });
          conn.send({ type: "saves", saves: listSaves(), note: `Saved as ${name}` });
        } catch (err) {
          console.error(err);
          conn.send({ type: "error", message: "Could not save the game" });
        }
        return;
      }
      case "listSaves":
        return conn.send({ type: "saves", saves: listSaves() });
      case "loadSave":
      case "deleteSave":
      case "downloadSave": {
        if (this.othersIn(conn)) return conn.send({ type: "error", message: "Not while other players are in the game" });
        const file = findSave(msg.name);
        if (!file) return conn.send({ type: "error", message: "That saved game no longer exists" });
        try {
          if (msg.type === "downloadSave") return conn.send({ type: "saveFile", name: msg.name, data: readFileSync(file, "utf8") });
          if (msg.type === "deleteSave") {
            deleteSave(msg.name);
            return conn.send({ type: "saves", saves: listSaves(), note: `Deleted ${msg.name}` });
          }
          this.replace(openSave(file));
        } catch (err) {
          console.error(err);
          conn.send({ type: "error", message: msg.type === "loadSave" ? "This save cannot be loaded: it is damaged or from another version" : "The file could not be read" });
        }
        return;
      }
      case "uploadSave": {
        try {
          const name = importSave(msg.name, msg.data);
          conn.send({ type: "saves", saves: listSaves(), note: `Added ${name}` });
        } catch (err) {
          console.error(String(err));
          conn.send({ type: "error", message: `${msg.name.slice(0, 60)} is not a saved game` });
        }
        return;
      }
      case "dev": {
        if (!DEV_TOOLS) return conn.send({ type: "error", message: "Developer tools are switched off on this server" });
        if (!conn.player) return conn.send({ type: "error", message: "Choose a nation first" });
        if (!msg.fog && this.othersIn(conn)) return conn.send({ type: "error", message: "Not while other players are in the game" });
        conn.noFog = !msg.fog;
        return this.sendWelcome(conn);
      }
      case "chat": {
        // Chatt mellan spelarna: skickas till alla anslutna, sparas inte.
        if (!conn.player) return conn.send({ type: "error", message: "Choose a nation first" });
        const text = msg.text.trim().slice(0, 300);
        if (!text) return;
        this.broadcast({ type: "chat", from: conn.player.name, nation: conn.player.nation, text, tick: this.state.tick });
        return;
      }
      case "chooseScenario": {
        if (!this.canChooseScenario()) return conn.send({ type: "error", message: "The scenario can only be changed before anyone has joined" });
        const loaded = this.scenarioLoader.load(msg.scenario);
        if (typeof loaded === "string") return conn.send({ type: "error", message: loaded });
        this.replace({ ...loaded, scenarioId: msg.scenario });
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
      try {
        this.pending.push(...step(this.state));
      } catch (err) {
        // Ett fel i simuleringen får inte fälla servern: stanna, så att spelaren kan ladda en sparning.
        console.error("Fel i simuleringen:", err);
        this.pausedBy.add("error");
        this.clean = this.progress(); // det halvräknade läget ska inte sparas
        this.restartClock();
        this.broadcastClock();
        this.broadcast({ type: "notice", text: "The simulation hit an error and stopped. Load the latest autosave to go on." });
        return;
      }
      if (this.state.tick % AUTOSAVE_HOURS === 0) {
        try {
          this.autosave();
        } catch (err) {
          console.error("Autosave misslyckades:", err);
        }
      }
    }, SPEED_MS_PER_TICK[this.speed]);
  }

  private markAllSent() {
    this.sentControllers = new Map(Object.values(this.state.provinces).map((p) => [p.id, p.controller]));
    this.sentSeaControl = this.state.seaControl;
    this.sentNavalReach = this.state.navalReach;
    this.sentWeather = this.state.weather;
    this.sentWars = JSON.stringify(this.state.wars);
    this.sentOwners = new Map(Object.values(this.state.provinces).map((p) => [p.id, p.owner]));
    this.sentPending = JSON.stringify(this.state.pendingEvents);
    this.sentCrises = JSON.stringify(this.state.commandCrises ?? []);
    this.sentModifiers = JSON.stringify(this.state.modifiers ?? []);
    this.sentPolicies = JSON.stringify(this.state.policies ?? {});
    this.sentLeaders = new Map(Object.values(this.state.leaders ?? {}).map((l) => [l.id, leaderSig(l)]));
    this.sentCapitulated = JSON.stringify(this.state.capitulated);
    this.sentPeace = JSON.stringify(this.state.peaceOffers);
    this.sentTrades = JSON.stringify(this.state.trades ?? []);
    this.market = marketOf(this.state);
    this.marketDay = Math.floor(this.state.tick / 24);
    this.sentHumans = this.state.humanNations.join(",");
    this.sentMarket = JSON.stringify(this.market);
    this.sentNations = JSON.stringify(this.state.nations);
    this.sentDiplomacy = JSON.stringify(diplomacyOf(this.state));
    this.sentSupply = new Map(Object.entries(this.state.supply ?? {}));
    this.sentTick = this.state.tick;
  }

  private makePatch(): StatePatch | null {
    const patch: StatePatch = { tick: this.state.tick, units: [], removedUnits: [], provinces: [], events: this.pending };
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
      if (this.state.navalReach !== this.sentNavalReach) {
        patch.navalReach = this.state.navalReach ?? {};
        this.sentNavalReach = this.state.navalReach;
      }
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
    const crises = JSON.stringify(this.state.commandCrises ?? []);
    if (crises !== this.sentCrises) {
      patch.commandCrises = this.state.commandCrises ?? [];
      this.sentCrises = crises;
    }
    for (const l of Object.values(this.state.leaders ?? {})) {
      const sig = leaderSig(l);
      if (this.sentLeaders.get(l.id) !== sig) {
        (patch.leaders ??= []).push(l);
        this.sentLeaders.set(l.id, sig);
      }
    }
    // Eventens modifierare och reglagen (events kan flytta dem).
    const dealings = JSON.stringify([this.state.embargoes ?? [], this.state.lendLease ?? []]);
    if (dealings !== this.sentDealings) {
      patch.embargoes = this.state.embargoes ?? [];
      patch.lendLease = this.state.lendLease ?? [];
      this.sentDealings = dealings;
    }
    const mods = JSON.stringify(this.state.modifiers ?? []);
    if (mods !== this.sentModifiers) {
      patch.modifiers = this.state.modifiers ?? [];
      this.sentModifiers = mods;
    }
    const pol = JSON.stringify(this.state.policies ?? {});
    if (pol !== this.sentPolicies) {
      patch.policies = this.state.policies ?? {};
      this.sentPolicies = pol;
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
    const humans = this.state.humanNations.join(",");
    if (humans !== this.sentHumans) {
      patch.humanNations = this.state.humanNations;
      this.sentHumans = humans;
    }
    // Marknaden (offentligt utbud och efterfrågan) räknas om en gång per speldag.
    const day = Math.floor(this.state.tick / 24);
    if (day !== this.marketDay) {
      this.marketDay = day;
      this.market = marketOf(this.state);
      const json = JSON.stringify(this.market);
      if (json !== this.sentMarket) {
        patch.market = this.market;
        this.sentMarket = json;
      }
    }
    const nations = JSON.stringify(this.state.nations);
    if (nations !== this.sentNations) {
      patch.nations = this.state.nations;
      this.sentNations = nations;
    }
    if (this.state.airSupport !== this.sentAirSupport) {
      patch.airEffects = { airSupport: this.state.airSupport ?? {}, interdiction: this.state.interdiction ?? {} };
      this.sentAirSupport = this.state.airSupport;
    }
    if (this.state.airLog !== this.sentAirLog) {
      patch.airLog = this.state.airLog ?? [];
      this.sentAirLog = this.state.airLog;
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
      patch.commandCrises !== undefined ||
      patch.leaders !== undefined ||
      patch.capitulated !== undefined ||
      patch.peaceOffers !== undefined ||
      patch.trades !== undefined ||
      patch.market !== undefined ||
      patch.humanNations !== undefined ||
      patch.nations !== undefined ||
      patch.diplomacy !== undefined ||
      patch.airLog !== undefined ||
      patch.airEffects !== undefined ||
      patch.seaControl !== undefined ||
      patch.weather !== undefined ||
      patch.provinces.length > 0 ||
      patch.wars !== undefined ||
      patch.events.length > 0 ||
      this.sentTick !== this.state.tick;
    this.sentTick = this.state.tick;
    return changed ? patch : null;
  }

  private flush() {
    const base = this.makePatch();
    const events = this.pending;
    this.pending = [];
    const keys = new Set([...this.connections.values()].map(viewKey));
    for (const k of [...this.viewers.keys()]) if (!keys.has(k)) this.viewers.delete(k);
    for (const key of keys) {
      const part = this.viewerPart(key);
      const evs = this.visibleEvents(key, events);
      if (!base && !part && evs.length === 0) continue;
      const msg: ServerMessage = {
        type: "patch",
        ...(base ?? { tick: this.state.tick, provinces: [] }),
        units: [],
        removedUnits: [],
        ...(part ?? {}),
        events: evs,
      };
      for (const c of this.connections.values()) if (viewKey(c) === key) c.send(msg);
    }
  }

  /** Vyn för en spelad nation (krigsdimma) eller hela läget ("*": lobbyn utan nation). */
  private viewFor(key: string): { view: FogView; vision: Vision | null; buildings: Map<string, BuildingEntry> } {
    const hit = this.viewCache.get(key);
    if (hit && hit.tick === this.state.tick && hit.version === this.orderVersion) return hit;
    let out: { view: FogView; vision: Vision | null; buildings: Map<string, BuildingEntry> };
    if (key === "*") {
      out = {
        view: {
          units: this.state.units,
          fleets: this.state.fleets ?? {},
          wings: this.state.wings ?? {},
          sightings: [],
          battles: this.state.battles,
          seaBattles: this.state.seaBattles ?? {},
        },
        vision: null,
        buildings: buildingEntries(this.state, null),
      };
    } else {
      const vision = visionOf(this.state, key);
      // Underrättelser om byggen: minns det spelaren ser, och visa senast känt läge för resten.
      rememberBuildings(this.state, vision);
      out = { view: fogView(this.state, key, vision), vision, buildings: buildingEntries(this.state, vision) };
    }
    this.viewCache.set(key, { tick: this.state.tick, version: this.orderVersion, ...out });
    return out;
  }

  /** Arméerna som vyn får se: egna och allierades. */
  private armiesFor(key: string): NonNullable<GameState["armies"]> {
    const all = this.state.armies ?? {};
    if (key === "*") return all;
    return Object.fromEntries(Object.entries(all).filter(([, a]) => a.owner === key || allied(this.state, key, a.owner)));
  }

  /** Flygkommandona som vyn får se: egna och allierades. */
  private airCommandsFor(key: string): NonNullable<GameState["airCommands"]> {
    const all = this.state.airCommands ?? {};
    if (key === "*") return all;
    return Object.fromEntries(Object.entries(all).filter(([, a]) => a.owner === key || allied(this.state, key, a.owner)));
  }

  /** Ändringar i vyns enheter, flottor, flottiljer, strider, sjöslag, observationer och arméer. */
  private viewerPart(key: string): Partial<StatePatch> | null {
    const { view } = this.viewFor(key);
    let sent = this.viewers.get(key);
    if (!sent) this.viewers.set(key, (sent = emptySent()));
    const part: Partial<StatePatch> & { units: Unit[]; removedUnits: string[] } = { units: [], removedUnits: [] };
    let changed = false;
    for (const u of Object.values(view.units)) {
      const sig = unitSignature(u);
      if (sent.units.get(u.id) !== sig) {
        part.units.push(u);
        sent.units.set(u.id, sig);
      }
    }
    for (const id of [...sent.units.keys()]) {
      if (!view.units[id]) {
        part.removedUnits.push(id);
        sent.units.delete(id);
      }
    }
    for (const f of Object.values(view.fleets)) {
      const sig = JSON.stringify(f);
      if (sent.fleets.get(f.id) !== sig) {
        (part.fleets ??= []).push(f);
        sent.fleets.set(f.id, sig);
      }
    }
    for (const id of [...sent.fleets.keys()]) {
      if (!view.fleets[id]) {
        (part.fleetsRemoved ??= []).push(id);
        sent.fleets.delete(id);
      }
    }
    for (const w of Object.values(view.wings)) {
      const sig = wingSignature(w);
      if (sent.wings.get(w.id) !== sig) {
        (part.wings ??= []).push(w);
        sent.wings.set(w.id, sig);
      }
    }
    for (const id of [...sent.wings.keys()]) {
      if (!view.wings[id]) {
        (part.wingsRemoved ??= []).push(id);
        sent.wings.delete(id);
      }
    }
    const battles = JSON.stringify(view.battles);
    if (battles !== sent.battles) {
      part.battles = view.battles;
      sent.battles = battles;
      changed = true;
    }
    const seaBattles = JSON.stringify(view.seaBattles);
    if (seaBattles !== sent.seaBattles) {
      part.seaBattles = view.seaBattles;
      sent.seaBattles = seaBattles;
      changed = true;
    }
    const sightings = JSON.stringify(view.sightings);
    if (sightings !== sent.sightings) {
      part.sightings = view.sightings;
      sent.sightings = sightings;
      changed = true;
    }
    for (const [id, b] of this.viewFor(key).buildings) {
      const sig = buildingSig(b);
      if (sent.buildings.get(id) !== sig) {
        (part.buildings ??= []).push(b);
        sent.buildings.set(id, sig);
        changed = true;
      }
    }
    // Ekonomi och forskning: hela för egna, allierade och dem man läser med kodknäckning.
    const econ = this.economyFor(key);
    if (econ.economyJson !== sent.economy) {
      part.economy = econ.economy;
      sent.economy = econ.economyJson;
      changed = true;
    }
    if (econ.researchJson !== sent.research) {
      part.research = econ.research;
      sent.research = econ.researchJson;
      changed = true;
    }
    const logistics = this.logisticsFor(key);
    const logisticsJson = JSON.stringify(logistics);
    if (logisticsJson !== sent.logistics) {
      part.logistics = logistics;
      sent.logistics = logisticsJson;
      changed = true;
    }
    const history = this.state.history ?? [];
    if (history.length > sent.history) {
      part.history = this.historyFor(key, sent.history);
      sent.history = history.length;
      changed = true;
    }
    const armies = this.armiesFor(key);
    const airCommands = this.airCommandsFor(key);
    const armiesJson = JSON.stringify([armies, airCommands]);
    if (armiesJson !== sent.armies) {
      part.armies = armies;
      part.airCommands = airCommands;
      sent.armies = armiesJson;
      changed = true;
    }
    changed ||= part.units.length > 0 || part.removedUnits.length > 0 || !!part.fleets || !!part.fleetsRemoved || !!part.wings || !!part.wingsRemoved;
    return changed ? part : null;
  }

  /** Statistikens mätpunkter från och med `from`, med det som vyn får se. */
  private historyFor(key: string, from = 0): HistoryPoint[] {
    const points = (this.state.history ?? []).slice(from);
    return key === "*" ? points : points.map((p) => historyView(this.state, key, p));
  }

  private econCache = new Map<string, { tick: number; version: number; economy: NonNullable<GameState["economy"]>; research: NonNullable<GameState["research"]>; economyJson: string; researchJson: string }>();

  /** Ekonomi och forskning som vyn ser (intel.ts), cachat per tick. */
  private economyFor(key: string) {
    const hit = this.econCache.get(key);
    if (hit && hit.tick === this.state.tick && hit.version === this.orderVersion) return hit;
    const economy = key === "*" ? (this.state.economy ?? {}) : economyView(this.state, key);
    const research = key === "*" ? (this.state.research ?? {}) : researchView(this.state, key);
    const out = { tick: this.state.tick, version: this.orderVersion, economy, research, economyJson: JSON.stringify(economy), researchJson: JSON.stringify(research) };
    this.econCache.set(key, out);
    return out;
  }

  /** Järnväg och evakuering för vyn: egna och allierades tåg, egna evakueringar, alla spårbyten. */
  private logisticsFor(key: string): NonNullable<StatePatch["logistics"]> {
    const friend = (t: string) => key === "*" || t === key || allied(this.state, key, t);
    const railTransit: NonNullable<StatePatch["logistics"]>["railTransit"] = {};
    for (const [id, t] of Object.entries(this.state.railTransit ?? {})) if (friend(t.unit.owner)) railTransit[id] = t;
    return {
      railTransit,
      evacuations: (this.state.evacuations ?? []).filter((e) => key === "*" || e.owner === key),
      regauge: this.state.regauge ?? {},
    };
  }

  /** Händelser som vyn får se: egna och allierades, och främmande där man har kontakt eller ser enheten. */
  private visibleEvents(key: string, events: SimEvent[]): SimEvent[] {
    if (key === "*" || events.length === 0) return events;
    const { view, vision } = this.viewFor(key);
    const friend = (t: string) => t === key || allied(this.state, key, t);
    return events.filter((e) => {
      const x = e as { owner?: string; nation?: string; unitId?: string; province?: string; place?: string };
      const who = x.owner ?? x.nation;
      if (who && friend(who)) return true;
      if (x.unitId) return !!view.units[x.unitId] || this.state.units[x.unitId] === undefined && !!x.province && vision?.dist.get(x.province) === 0;
      const where = x.province ?? x.place;
      if (where && vision) return vision.dist.get(where) === 0 || vision.radar.has(where);
      return true;
    });
  }

  private sendWelcome(conn: Connection, replaced = false) {
    this.flush(); // så att snapshot och efterföljande patchar hänger ihop
    // Krigsdimma: snapshot och patchar för spelarens nation innehåller bara det den ser.
    const key = viewKey(conn);
    const { view, buildings } = this.viewFor(key);
    const armies = this.armiesFor(key);
    const airCommands = this.airCommandsFor(key);
    const provinces: Record<string, Province> = {};
    for (const [id, p] of Object.entries(this.state.provinces)) provinces[id] = withBuildings(p, buildings.get(id)!);
    this.viewers.set(key, {
      buildings: new Map([...buildings].map(([id, b]) => [id, buildingSig(b)])),
      logistics: JSON.stringify(this.logisticsFor(key)),
      economy: this.economyFor(key).economyJson,
      research: this.economyFor(key).researchJson,
      units: new Map(Object.values(view.units).map((u) => [u.id, unitSignature(u)])),
      fleets: new Map(Object.values(view.fleets).map((f) => [f.id, JSON.stringify(f)])),
      wings: new Map(Object.values(view.wings).map((w) => [w.id, wingSignature(w)])),
      battles: JSON.stringify(view.battles),
      seaBattles: JSON.stringify(view.seaBattles),
      sightings: JSON.stringify(view.sightings),
      armies: JSON.stringify([armies, airCommands]),
      history: this.state.history?.length ?? 0,
    });
    conn.send({
      type: "welcome",
      mapId: this.mapId,
      you: conn.player,
      snapshot: { ...this.state, history: this.historyFor(key), provinces, knownBuildings: undefined, ...this.logisticsFor(key), economy: this.economyFor(key).economy, research: this.economyFor(key).research, market: this.market, units: view.units, fleets: view.fleets, wings: view.wings, battles: view.battles, seaBattles: view.seaBattles, sightings: view.sightings, armies, airCommands },
      speed: this.speed,
      paused: this.pausedBy.size > 0,
      players: this.players(),
      scenarioId: this.scenarioId,
      scenarios: this.canChooseScenario() ? this.scenarioLoader.list() : [],
      ...(replaced ? { replaced: true } : {}),
      ...(DEV_TOOLS ? { dev: { fog: !conn.noFog } } : {}),
    });
  }

  /** Ett nytt parti kan startas i lobbyn när ingen är med i spelet (det pågående sparas undan). */
  private canChooseScenario(): boolean {
    return this.players().length === 0;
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

/** Vilken vy en anslutning får: spelarens nation, eller hela läget i lobbyn. */
function viewKey(c: Connection): string {
  return c.noFog ? "*" : (c.player?.nation ?? "*");
}

interface ViewerSent {
  economy: string;
  research: string;
  logistics: string;
  buildings: Map<string, string>;
  units: Map<string, string>;
  fleets: Map<string, string>;
  wings: Map<string, string>;
  battles: string;
  seaBattles: string;
  sightings: string;
  armies: string;
  /** Antal mätpunkter som skickats. */
  history: number;
}

function emptySent(): ViewerSent {
  return { economy: "", research: "", logistics: "", buildings: new Map(), units: new Map(), fleets: new Map(), wings: new Map(), battles: "", seaBattles: "", sightings: "", armies: "", history: 0 };
}

/** En provins byggen som vyn ser dem (patchen `buildings`). */
type BuildingEntry = NonNullable<StatePatch["buildings"]>[number];

/**
 * Byggena per provins för vyn: infrastruktur, industri och bombskador som de är; befästningar,
 * flygbaser, luftvärn och radar i främmande land som senast kända (`seen` = tick, 0 = förkrigsuppgifter).
 */
function buildingEntries(state: GameState, vision: Vision | null): Map<string, BuildingEntry> {
  const out = new Map<string, BuildingEntry>();
  for (const p of Object.values(state.provinces)) {
    const k: KnownBuildings = vision ? knownBuildingsAt(state, vision, p) : buildingsOf(p);
    out.set(p.id, {
      id: p.id,
      fort: k.fort ?? 0,
      infra: p.infra,
      industry: p.industry ?? 0.5,
      ...(k.airBase ? { airBase: k.airBase } : {}),
      ...(k.aa ? { aa: k.aa } : {}),
      ...(k.radar ? { radar: k.radar } : {}),
      // Marinbaser är kända för alla.
      ...(p.navalBase ? { navalBase: p.navalBase } : {}),
      ...((p.portWrecked ?? 0) > state.tick ? { portWrecked: p.portWrecked } : {}),
      ...(p.bombed ? { bombed: p.bombed } : {}),
      ...(p.airBaseHit ? { airBaseHit: p.airBaseHit } : {}),
      ...(k.tick !== undefined ? { seen: k.tick } : {}),
      ...(p.gauge ? { gauge: p.gauge } : {}),
      // Oroligheter och partisaner (dissent.ts); motståndet i hela procent.
      ...(p.unrest ? { unrest: true } : {}),
      ...(p.resistance && p.resistance >= 1 ? { resistance: Math.round(p.resistance) } : {}),
    });
  }
  return out;
}

function buildingSig(b: BuildingEntry): string {
  return `${b.fort}|${b.infra}|${b.industry}|${b.airBase ?? 0}|${b.aa ?? 0}|${b.radar ?? 0}|${b.navalBase ?? 0}|${b.portWrecked ?? 0}|${b.bombed ?? 0}|${b.airBaseHit ?? 0}|${b.seen ?? ""}|${b.gauge ?? ""}|${b.unrest ? 1 : 0}|${b.resistance ?? 0}`;
}

/** Provinsen med vyns byggen (för snapshoten). */
function withBuildings(p: Province, b: BuildingEntry): Province {
  const { fort: _f, airBase: _a, aa: _aa, radar: _r, seenTick: _s, resistance: _res, ...rest } = p;
  return {
    ...rest,
    ...(b.fort ? { fort: b.fort } : {}),
    ...(b.airBase ? { airBase: b.airBase } : {}),
    ...(b.aa ? { aa: b.aa } : {}),
    ...(b.radar ? { radar: b.radar } : {}),
    ...(b.seen !== undefined ? { seenTick: b.seen } : {}),
    ...(b.resistance ? { resistance: b.resistance } : {}),
  };
}

/** Flottiljen skickas när organisation eller styrka ändrats med en hel enhet, eller annat ändrats. */
function wingSignature(w: { id: string; base: string; command?: string; name: string; strength: number; org: number; rebase?: unknown; mission?: unknown; type: string }): string {
  return `${w.base}|${w.command ?? ""}|${w.name}|${w.type}|${Math.round(w.strength)}|${Math.round(w.org)}|${JSON.stringify(w.rebase ?? null)}|${JSON.stringify(w.mission ?? null)}`;
}

/** Det som ändras på en befälhavare under spelet (command.ts). */
function leaderSig(l: { xp?: number; skill: number; rankBonus?: number; relievedUntil?: number; killed?: boolean; captured?: boolean; outOfFavour?: boolean; xpSpent?: number; purged?: boolean; purgedUntil?: number }): string {
  return `${Math.floor(l.xp ?? 0)}|${l.skill}|${l.rankBonus ?? 0}|${l.relievedUntil ?? ""}|${l.killed ? 1 : 0}|${l.captured ? 1 : 0}|${l.outOfFavour ? 1 : 0}|${l.xpSpent ?? 0}|${l.purged ? 1 : 0}|${l.purgedUntil ?? ""}`;
}
