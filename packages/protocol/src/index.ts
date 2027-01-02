import { z } from "zod";
import type { Army, Battle, Evacuation, Fleet, Gauge, RailTransit, SeaBattle, SeaControl, Wing, AirCombat, DiploRequest, Faction, GameState, NationResearch, Pact, Nation, NationEconomy, NationTag, PeaceOffer, PendingEvent, Trade, ProvinceId, SimEvent, Unit, UnitId } from "@otw/sim";

/** En sparfil i listan över sparade spel. */
export interface SaveInfo {
  name: string;
  scenario: string;
  /** Speldatumet (ÅÅÅÅ-MM-DD). */
  date: string;
  savedAt: string;
  bytes: number;
  /** Nationer som hade spelare när spelet sparades. */
  nations: string[];
}

/** Meddelanden klient → server. Allt som kommer in valideras med Zod på servern. */
export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), nation: z.string().regex(/^[A-Z]{3}$/), name: z.string().max(32) }),
  z.object({
    type: z.literal("order"),
    order: z.discriminatedUnion("type", [
      z.object({ type: z.literal("move"), unitId: z.string(), target: z.string(), arriveTick: z.number().int().nonnegative().optional() }),
      z.object({ type: z.literal("moveGroup"), unitIds: z.array(z.string()).min(1).max(200), target: z.string(), arriveTick: z.number().int().nonnegative().optional() }),
      z.object({ type: z.literal("halt"), unitId: z.string() }),
      z.object({ type: z.literal("declareWar"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("eventChoice"), key: z.string().max(100), option: z.string().max(100) }),
      z.object({
        type: z.literal("proposePeace"),
        target: z.string().regex(/^[A-Z]{3}$/),
        demands: z.array(z.string().max(64)).max(2000),
        concessions: z.array(z.string().max(64)).max(2000),
        forFaction: z.boolean().optional(),
        puppet: z.boolean().optional(),
      }),
      z.object({ type: z.literal("respondPeace"), offerId: z.string().max(100), accept: z.boolean() }),
      z.object({
        type: z.literal("queueProduction"),
        unitType: z.string().max(40),
        count: z.number().int().min(1).max(10),
        brigade: z.string().max(40).optional(),
      }),
      z.object({ type: z.literal("queueBrigade"), brigade: z.string().max(40), unitId: z.string().max(20) }),
      z.object({ type: z.literal("cancelProduction"), itemId: z.string().max(60) }),
      z.object({ type: z.literal("prioritizeProduction"), itemId: z.string().max(60) }),
      z.object({ type: z.literal("setMobilization"), law: z.enum(["volunteer", "limited", "extensive", "total"]) }),
      z.object({ type: z.literal("setOccupation"), policy: z.enum(["cooperation", "administration", "exploitation"]) }),
      z.object({ type: z.literal("setTraining"), level: z.enum(["rushed", "short", "full", "thorough"]) }),
      z.object({ type: z.literal("setSupplyTarget"), days: z.number().int().min(0).max(365) }),
      z.object({ type: z.literal("setConsumerGoods"), share: z.number().min(0).max(0.5) }),
      z.object({ type: z.literal("setFleetAdmiral"), fleetId: z.string(), leaderId: z.string().nullable() }),
      z.object({ type: z.literal("promoteLeader"), leaderId: z.string().max(40) }),
      z.object({ type: z.literal("relieveLeader"), leaderId: z.string().max(40) }),
      z.object({ type: z.literal("resolveCrisis"), id: z.string().max(20), option: z.enum(["dismiss", "keep", "hold", "fieldMarshal", "breakout", "relieve", "chance", "promote", "decorate"]) }),
      z.object({ type: z.literal("createAirCommand"), wingIds: z.array(z.string()).max(200), name: z.string().max(40).optional() }),
      z.object({ type: z.literal("setWingCommand"), wingIds: z.array(z.string()).max(200), commandId: z.string().nullable() }),
      z.object({ type: z.literal("renameAirCommand"), commandId: z.string(), name: z.string().max(40) }),
      z.object({ type: z.literal("disbandAirCommand"), commandId: z.string() }),
      z.object({ type: z.literal("setAirCommander"), commandId: z.string(), leaderId: z.string().nullable() }),
      z.object({ type: z.literal("setPolicy"), slider: z.enum(["democratic", "political_left", "hawk_dove", "interventionism", "free_market", "standing_army"]), dir: z.number().int().min(-1).max(1) }),
      z.object({
        type: z.literal("proposeTrade"),
        partner: z.string().max(8),
        resource: z.enum(["coal", "ore", "oil", "rare", "food"]),
        amount: z.number().positive().max(10000),
        buy: z.boolean(),
        price: z.number().min(0).max(1000).optional(),
        payResource: z.enum(["coal", "ore", "oil", "rare", "food"]).optional(),
        payAmount: z.number().positive().max(10000).optional(),
      }),
      z.object({ type: z.literal("cancelTrade"), tradeId: z.string().max(40) }),
      z.object({ type: z.literal("joinFaction"), faction: z.string().max(40) }),
      z.object({ type: z.literal("inviteFaction"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("influence"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("offerAlliance"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("demandTerritory"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("releasePuppet"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("liberate"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("setRallyPoint"), province: z.string().max(80).nullable() }),
      z.object({ type: z.literal("railMove"), unitId: z.string().max(20), target: z.string().max(80) }),
      z.object({ type: z.literal("evacuateIndustry"), province: z.string().max(80), to: z.string().max(80) }),
      z.object({ type: z.literal("cancelEvacuation"), id: z.string().max(40) }),
      z.object({ type: z.literal("lendUnits"), to: z.string().regex(/^[A-Z]{3}$/), unitIds: z.array(z.string().max(20)).min(1).max(500) }),
      z.object({ type: z.literal("recallUnits"), unitIds: z.array(z.string().max(20)).min(1).max(500) }),
      z.object({ type: z.literal("takeControl"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("releaseControl"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("giveBlueprint"), target: z.string().regex(/^[A-Z]{3}$/), tech: z.string().max(80) }),
      z.object({ type: z.literal("requestBlueprint"), target: z.string().regex(/^[A-Z]{3}$/), tech: z.string().max(80) }),
      z.object({ type: z.literal("leaveFaction") }),
      z.object({ type: z.literal("respondDiplo"), requestId: z.string().max(60), accept: z.boolean() }),
      z.object({ type: z.literal("queueResearch"), tech: z.string().max(60) }),
      z.object({ type: z.literal("unqueueResearch"), tech: z.string().max(60) }),
      z.object({ type: z.literal("prioritizeResearch"), tech: z.string().max(60) }),
      z.object({ type: z.literal("requestAccess"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("revokeAccess"), guest: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("proposePact"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("cancelPact"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("guarantee"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("revokeGuarantee"), target: z.string().regex(/^[A-Z]{3}$/) }),
      z.object({ type: z.literal("createArmy"), name: z.string().max(60), unitIds: z.array(z.string().max(20)).min(1).max(500) }),
      z.object({ type: z.literal("renameArmy"), armyId: z.string().max(20), name: z.string().max(60) }),
      z.object({ type: z.literal("disbandArmy"), armyId: z.string().max(20) }),
      z.object({ type: z.literal("addToArmy"), armyId: z.string().max(20), unitIds: z.array(z.string().max(20)).min(1).max(500) }),
      z.object({ type: z.literal("removeFromArmy"), unitIds: z.array(z.string().max(20)).min(1).max(500) }),
      z.object({ type: z.literal("assignCommanders"), auto: z.boolean().optional() }),
      z.object({ type: z.literal("smallTrades"), mode: z.enum(["ask", "accept", "decline"]) }),
      z.object({ type: z.literal("setArmyLeader"), armyId: z.string().max(20), leaderId: z.string().max(40).nullable() }),
      z.object({ type: z.literal("queueBuilding"), kind: z.enum(["fort", "infra", "industry", "airbase", "aa", "radar", "port"]), province: z.string().max(64) }),
      z.object({ type: z.literal("moveFleet"), fleetId: z.string().max(20), to: z.string().max(64) }),
      z.object({ type: z.literal("haltFleet"), fleetId: z.string().max(20) }),
      z.object({ type: z.literal("setFleetMission"), fleetId: z.string().max(20), mission: z.enum(["patrol", "raid", "escort", "port"]) }),
      z.object({ type: z.literal("renameFleet"), fleetId: z.string().max(20), name: z.string().max(60) }),
      z.object({ type: z.literal("mergeFleets"), fleetId: z.string().max(20), intoId: z.string().max(20) }),
      z.object({
        type: z.literal("airMission"),
        wingId: z.string().max(20),
        mission: z.enum(["air_superiority", "intercept", "escort", "ground_support", "interdiction", "strategic_bombing", "airbase_strike", "naval_strike"]),
        target: z.string().max(64),
        days: z.number().int().min(1).max(30),
      }),
      z.object({ type: z.literal("recallWing"), wingId: z.string().max(20) }),
      z.object({ type: z.literal("paradrop"), unitId: z.string().max(64), target: z.string().max(64) }),
      z.object({ type: z.literal("rebaseWing"), wingId: z.string().max(20), to: z.string().max(64) }),
      z.object({ type: z.literal("renameWing"), wingId: z.string().max(20), name: z.string().max(60) }),
      z.object({ type: z.literal("embark"), fleetId: z.string().max(20), unitIds: z.array(z.string().max(20)).min(1).max(200) }),
      z.object({ type: z.literal("disembark"), fleetId: z.string().max(20), province: z.string().max(64) }),
      z.object({
        type: z.literal("splitFleet"),
        fleetId: z.string().max(20),
        shipIds: z.array(z.string().max(40)).min(1).max(200),
        name: z.string().max(60).optional(),
      }),
    ]),
  }),
  z.object({ type: z.literal("setSpeed"), speed: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]) }),
  z.object({ type: z.literal("setPaused"), paused: z.boolean() }),
  /** Välj scenario i lobbyn (bara innan någon valt nation och innan spelet startat). */
  z.object({ type: z.literal("chooseScenario"), scenario: z.string().regex(/^[a-z0-9_]+$/) }),
  z.object({ type: z.literal("save"), name: z.string().max(60).optional() }),
  z.object({ type: z.literal("listSaves") }),
  z.object({ type: z.literal("loadSave"), name: z.string().max(80) }),
  z.object({ type: z.literal("deleteSave"), name: z.string().max(80) }),
  z.object({ type: z.literal("downloadSave"), name: z.string().max(80) }),
  /** En sparfil från spelarens dator eller telefon (JSON som text). */
  z.object({ type: z.literal("uploadSave"), name: z.string().max(200), data: z.string().max(60_000_000) }),
  /** Utvecklarläget: krigsdimman av eller på för den egna vyn. */
  z.object({ type: z.literal("dev"), fog: z.boolean() }),
  z.object({ type: z.literal("chat"), text: z.string().min(1).max(300) }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export interface PlayerInfo {
  name: string;
  nation: string;
}

/**
 * Ändringar sedan förra patchen. Enheter skickas som hela objekt (idempotent),
 * så klienten kan bara ersätta dem. Fält som saknas har inte ändrats.
 */
export interface StatePatch {
  tick: number;
  units: Unit[];
  removedUnits: UnitId[];
  provinces: { id: ProvinceId; controller: NationTag }[];
  battles?: Record<ProvinceId, Battle>;
  wars?: [NationTag, NationTag][];
  pendingEvents?: PendingEvent[];
  /** Frågor om befälhavare (command.ts). */
  commandCrises?: GameState["commandCrises"];
  modifiers?: GameState["modifiers"];
  embargoes?: GameState["embargoes"];
  lendLease?: GameState["lendLease"];
  policies?: GameState["policies"];
  /** Befälhavare vars erfarenhet, skicklighet, grad eller tjänst ändrats. */
  leaders?: NonNullable<GameState["leaders"]>[string][];
  capitulated?: NationTag[];
  /** Försörjning för de nationer som ändrats sedan förra patchen. */
  supply?: Record<NationTag, Record<ProvinceId, number>>;
  /** Alla nationer som har försörjning just nu (övriga tas bort), skickas med `supply`. */
  supplyNations?: NationTag[];
  peaceOffers?: PeaceOffer[];
  trades?: Trade[];
  economy?: Record<NationTag, NationEconomy>;
  /** Skickas tillsammans med wars. */
  warStart?: Record<string, number>;
  /** Nationer (t.ex. ny huvudstad efter en fred). */
  nations?: Record<NationTag, Nation>;
  /** Provinser vars ägare ändrats (t.ex. genom events). */
  owners?: { id: ProvinceId; owner: NationTag }[];
  /** Forskning per nation (skickas när något ändrats). */
  research?: Record<NationTag, NationResearch>;
  /** Fraktioner, neutralitet, krigsorsaker och diplomatiska förfrågningar (skickas tillsammans). */
  diplomacy?: DiplomacyPatch;
  /** Provinser vars befästning, infrastruktur eller industri ändrats. */
  /** Byggen som vyn ser dem; `seen` = tick då främmande byggen senast sågs (0 = förkrigsuppgifter, saknas = aktuellt). */
  buildings?: { id: ProvinceId; fort: number; infra: number; industry: number; airBase?: number; aa?: number; radar?: number; navalBase?: number; portWrecked?: number; bombed?: number; airBaseHit?: number; seen?: number; gauge?: Gauge; unrest?: boolean; resistance?: number }[];
  /** Järnväg och evakuering för vyn: egna och allierades tåg, egna evakueringar, spårbyten (alla). */
  /** Offentligt utbud och efterfrågan hos AI-nationerna (trade.ts: marketOf), en gång per dag. */
  market?: NonNullable<GameState["market"]>;
  /** Nationer som spelas av människor (ändras när spelare ansluter eller lämnar). */
  humanNations?: NationTag[];
  logistics?: { railTransit: Record<string, RailTransit>; evacuations: Evacuation[]; regauge: NonNullable<GameState["regauge"]> };
  /** Flottor som ändrats, och id:n för flottor som försvunnit. */
  fleets?: Fleet[];
  fleetsRemoved?: string[];
  /** Ändrade flygflottiljer och borttagna (förlorade). */
  wings?: Wing[];
  wingsRemoved?: string[];
  /** Senaste luftstriderna (hela listan när den ändrats). */
  airLog?: AirCombat[];
  /** Markstöd och förbindelseanfall från senaste insatspasset. */
  airEffects?: { airSupport: GameState["airSupport"]; interdiction: GameState["interdiction"] };
  /** Alla pågående sjöslag (skickas när något ändrats). */
  seaBattles?: Record<ProvinceId, SeaBattle>;
  /** Sjöherravälde per havszon (räknas om dagligen). */
  seaControl?: SeaControl;
  /** Flottornas räckvidd för kontrabandkontrollen (varje vecka). */
  navalReach?: GameState["navalReach"];
  /** Vädret per väderregion (nytt en gång per dag). */
  weather?: GameState["weather"];
  /** Krigsdimma: observationer av främmande trupper som inte identifierats (per spelare). */
  sightings?: GameState["sightings"];
  /** Alla arméer (skickas när något ändrats). */
  armies?: Record<string, Army>;
  /** Flygkommandon (skickas tillsammans med arméerna). */
  airCommands?: GameState["airCommands"];
  /** Nya mätpunkter till statistiken (history.ts). */
  history?: NonNullable<GameState["history"]>;
  /** Händelser för notiser och logg. */
  events: SimEvent[];
}

export interface DiplomacyPatch {
  factions: Faction[];
  neutrality: Record<NationTag, number>;
  casusBelli: [NationTag, NationTag][];
  diploRequests: DiploRequest[];
  pacts: Pact[];
  guarantees: [NationTag, NationTag][];
  access: [NationTag, NationTag][];
  /** Relationer, aggressivitet, diplomatiska poäng och väntan (relations.ts). */
  relations?: Record<string, number>;
  belligerence?: Record<NationTag, number>;
  diploPoints?: Record<NationTag, number>;
  diploCooldown?: Record<string, number>;
  puppets?: Record<NationTag, NationTag>;
  militaryControl?: Record<NationTag, NationTag>;
}

export function diplomacyOf(state: GameState): DiplomacyPatch {
  return {
    factions: state.factions ?? [],
    neutrality: state.neutrality ?? {},
    casusBelli: state.casusBelli ?? [],
    diploRequests: state.diploRequests ?? [],
    pacts: state.pacts ?? [],
    guarantees: state.guarantees ?? [],
    access: state.access ?? [],
    relations: state.relations,
    belligerence: state.belligerence,
    diploPoints: state.diploPoints,
    diploCooldown: state.diploCooldown,
    puppets: state.puppets,
    militaryControl: state.militaryControl,
  };
}

/** Meddelanden server → klient. */
export type ServerMessage =
  | {
      type: "welcome";
      mapId: string;
      you: PlayerInfo | null;
      snapshot: GameState;
      speed: number;
      paused: boolean;
      players: PlayerInfo[];
      /** Scenariot som spelas och de som kan väljas i lobbyn (tomt när det inte går att byta). */
      scenarioId?: string;
      scenarios?: { id: string; name: string; startDate: string }[];
      /** Partiet har bytts (sparfil eller nytt scenario): klienten börjar om i lobbyn. */
      replaced?: boolean;
      /** Utvecklarläget finns på servern; `fog` är krigsdimman i den egna vyn. */
      dev?: { fog: boolean };
    }
  | ({ type: "patch" } & StatePatch)
  | { type: "clock"; speed: number; paused: boolean; pausedBy: string[] }
  | { type: "players"; players: PlayerInfo[] }
  | { type: "orderRejected"; reason: string }
  | { type: "notice"; text: string }
  | { type: "saves"; saves: SaveInfo[]; note?: string }
  | { type: "saveFile"; name: string; data: string }
  | { type: "chat"; from: string; nation: string; text: string; tick: number }
  | { type: "error"; message: string };

export function encode(msg: ServerMessage | ClientMessage): string {
  return JSON.stringify(msg);
}

/** Applicerar en patch på ett state (används av klienten). Returnerar ett nytt state-objekt. */
export function applyPatch(state: GameState, patch: StatePatch): GameState {
  const next: GameState = { ...state, tick: patch.tick };
  if (patch.units.length || patch.removedUnits.length) {
    next.units = { ...state.units };
    for (const u of patch.units) next.units[u.id] = u;
    for (const id of patch.removedUnits) delete next.units[id];
  }
  if (patch.provinces.length) {
    next.provinces = { ...state.provinces };
    for (const p of patch.provinces) {
      const cur = next.provinces[p.id];
      if (cur) next.provinces[p.id] = { ...cur, controller: p.controller };
    }
  }
  if (patch.owners?.length) {
    next.provinces = next.provinces === state.provinces ? { ...state.provinces } : next.provinces;
    for (const p of patch.owners) {
      const cur = next.provinces[p.id];
      if (cur) next.provinces[p.id] = { ...cur, owner: p.owner };
    }
  }
  if (patch.pendingEvents) next.pendingEvents = patch.pendingEvents;
  if (patch.commandCrises) next.commandCrises = patch.commandCrises;
  if (patch.modifiers) next.modifiers = patch.modifiers;
  if (patch.embargoes) next.embargoes = patch.embargoes;
  if (patch.lendLease) next.lendLease = patch.lendLease;
  if (patch.policies) next.policies = patch.policies;
  if (patch.leaders) {
    next.leaders = { ...(next.leaders ?? {}) };
    for (const l of patch.leaders) next.leaders[l.id] = l;
  }
  if (patch.capitulated) next.capitulated = patch.capitulated;
  // Bara nationer vars försörjning ändrats skickas; övriga behålls.
  if (patch.supply) {
    next.supply = { ...state.supply };
    for (const [tag, levels] of Object.entries(patch.supply)) next.supply[tag] = levels;
    if (patch.supplyNations) {
      const keep = new Set(patch.supplyNations);
      for (const tag of Object.keys(next.supply)) if (!keep.has(tag)) delete next.supply[tag];
    }
  }
  if (patch.battles) next.battles = patch.battles;
  if (patch.seaBattles) next.seaBattles = patch.seaBattles;
  if (patch.seaControl) next.seaControl = patch.seaControl;
  if (patch.navalReach) next.navalReach = patch.navalReach;
  if (patch.weather) next.weather = patch.weather;
  if (patch.sightings) next.sightings = patch.sightings;
  if (patch.wars) next.wars = patch.wars;
  if (patch.warStart) next.warStart = patch.warStart;
  if (patch.peaceOffers) next.peaceOffers = patch.peaceOffers;
  if (patch.trades) next.trades = patch.trades;
  if (patch.economy) next.economy = patch.economy;
  if (patch.nations) next.nations = patch.nations;
  if (patch.research) next.research = patch.research;
  if (patch.buildings?.length) {
    next.provinces = next.provinces === state.provinces ? { ...state.provinces } : next.provinces;
    for (const b of patch.buildings) {
      const cur = next.provinces[b.id];
      if (cur) next.provinces[b.id] = { ...cur, fort: b.fort, infra: b.infra, industry: b.industry, airBase: b.airBase, aa: b.aa, radar: b.radar, navalBase: b.navalBase, portWrecked: b.portWrecked, bombed: b.bombed, airBaseHit: b.airBaseHit, seenTick: b.seen, gauge: b.gauge, unrest: b.unrest, resistance: b.resistance };
    }
  }
  if (patch.armies) next.armies = patch.armies;
  if (patch.airCommands) next.airCommands = patch.airCommands;
  if (patch.history) next.history = [...(state.history ?? []), ...patch.history];
  if (patch.market) next.market = patch.market;
  if (patch.humanNations) next.humanNations = patch.humanNations;
  if (patch.logistics) {
    next.railTransit = patch.logistics.railTransit;
    next.evacuations = patch.logistics.evacuations;
    next.regauge = patch.logistics.regauge;
  }
  if (patch.airLog) next.airLog = patch.airLog;
  if (patch.airEffects) {
    next.airSupport = patch.airEffects.airSupport;
    next.interdiction = patch.airEffects.interdiction;
  }
  if (patch.wings?.length || patch.wingsRemoved?.length) {
    const wings = { ...(state.wings ?? {}) };
    for (const w of patch.wings ?? []) wings[w.id] = w;
    for (const id of patch.wingsRemoved ?? []) delete wings[id];
    next.wings = wings;
  }
  if (patch.fleets?.length || patch.fleetsRemoved?.length) {
    const fleets = { ...(state.fleets ?? {}) };
    for (const f of patch.fleets ?? []) fleets[f.id] = f;
    for (const id of patch.fleetsRemoved ?? []) delete fleets[id];
    next.fleets = fleets;
  }
  if (patch.diplomacy) {
    next.factions = patch.diplomacy.factions;
    next.neutrality = patch.diplomacy.neutrality;
    next.casusBelli = patch.diplomacy.casusBelli;
    next.diploRequests = patch.diplomacy.diploRequests;
    next.pacts = patch.diplomacy.pacts;
    next.guarantees = patch.diplomacy.guarantees;
    next.access = patch.diplomacy.access;
    next.relations = patch.diplomacy.relations;
    next.belligerence = patch.diplomacy.belligerence;
    next.diploPoints = patch.diplomacy.diploPoints;
    next.diploCooldown = patch.diplomacy.diploCooldown;
    next.puppets = patch.diplomacy.puppets;
    next.militaryControl = patch.diplomacy.militaryControl;
  }
  return next;
}
