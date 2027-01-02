import { recordHistory } from "./history.js";
import { dailyRelations } from "./relations.js";
import { maintainAdmirals, runAIAdmirals } from "./admirals.js";
import { maintainAirCommands, runAIAirCommands } from "./aircommands.js";
import { holdFactor, runCommand, snapshotBattles } from "./command.js";
import { dailyDissent, dissentCombatFactor, noteDissentEvents } from "./dissent.js";
import { dailyPolicy, policyOrgFactor } from "./policy.js";
import { expireModifiers, modifierFactor } from "./modifiers.js";
import { runEvacuations } from "./evacuation.js";
import { runRailways, runRegauging } from "./railway.js";
import { dailyCooperation } from "./cooperation.js";
import { harshWinter, updateWeather, WINTER_ATTRITION, WINTER_TECH } from "./weather.js";
import { runAI } from "./ai.js";
import { runAIDiplomacy } from "./aidiplomacy.js";
import { checkCapitulations } from "./capitulation.js";
import { keepArmiesTogether, leaderOrgRecovery, maintainArmies, runAIArmies } from "./leaders.js";
import { evictFleets, moveFleets } from "./naval.js";
import { processLandings, wreckPort, landingLoss } from "./landing.js";
import { computeSeaControl } from "./seacontrol.js";
import { runNavalAI } from "./navalai.js";
import { runAmphibAI } from "./amphibai.js";
import { runAirAI } from "./airai.js";
import { runParadropAI, runParadrops, type ParadropEvent } from "./paradrop.js";
import { dailyWings, moveWings, type AirEvent } from "./air.js";
import { runAirWar, type AirWarEvent } from "./airwar.js";
import { recoverShips, repairShips, resolveSeaBattles, type SeaEvent } from "./seabattle.js";
import { loseOfficers, officerOrgFactor } from "./officers.js";
import { brigadeOf, ENTRENCH_DAYS, inBattle, resolveBattles, trainingOf } from "./combat.js";
import { maintainCapitals, processEvents } from "./events.js";
import { processPeace, runAIPeace } from "./peace.js";
import { reinforceRate, runEconomy } from "./production.js";
import { atWar, canEnter, isHostile } from "./diplomacy.js";
import { allied, processDiplo } from "./factions.js";
import { stepHours } from "./pathfinding.js";
import { statsOf } from "./research.js";
import type { CrisisKind, CrisisOption, DiploRequest, GameState, NationTag, PolicySlider, Province, ProvinceId, Trade, UnitId, BuildingKind } from "./state.js";
import { HOURS_PER_DAY } from "./time.js";
import { computeSupply, supplyAt } from "./supply.js";

/**
 * Händelser som uppstår under en tick. Används för notiser och logg.
 * (Tillståndet synkas separat: servern skickar ändrade enheter/provinser som patchar.)
 */
export type SimEvent =
  | { type: "unitMoved"; unitId: UnitId; from: ProvinceId; to: ProvinceId }
  | { type: "provinceCaptured"; province: ProvinceId; by: NationTag; from: NationTag }
  | { type: "battleStarted"; province: ProvinceId }
  | { type: "battleEnded"; province: ProvinceId; winner: "attackers" | "defenders" }
  | { type: "unitRetreated"; unitId: UnitId; from: ProvinceId; to: ProvinceId }
  | { type: "unitDestroyed"; unitId: UnitId; owner: NationTag; name: string; province: ProvinceId; encircled?: boolean; landing?: boolean }
  | { type: "tradeSigned"; trade: Trade }
  | { type: "tradeEnded"; trade: Trade; reason: "cancelled" | "war" | "route" | "embargo" }
  | { type: "attackStalled"; unitId: UnitId; province: ProvinceId }
  | { type: "warDeclared"; attacker: NationTag; defender: NationTag }
  | { type: "eventFired"; key: string; eventId: string; nation: NationTag }
  | { type: "eventResolved"; key: string; eventId: string; nation: NationTag; option: string; bind?: Record<string, NationTag> }
  | { type: "provinceTransferred"; province: ProvinceId; from: NationTag; to: NationTag }
  | { type: "capitulated"; nation: NationTag; to: NationTag | null }
  | { type: "dissentHigh"; nation: NationTag }
  | { type: "leaderLost"; nation: NationTag; leader: string; army: string; reason: string }
  | { type: "leaderImproved"; nation: NationTag; leader: string; skill: number }
  | { type: "capitalMoved"; nation: NationTag; from: ProvinceId; to: ProvinceId }
  | { type: "exileFormed"; nation: NationTag; host: NationTag; divisions: number; manpower: number }
  | { type: "leadersPurged"; nation: NationTag; leaders: string[]; released: string[] }
  | { type: "commandCrisis"; id: string; nation: NationTag }
  | { type: "crisisResolved"; id: string; nation: NationTag; kind: CrisisKind; leader: string; option: CrisisOption }
  | { type: "armySurrendered"; nation: NationTag; army: string; name: string }
  | { type: "policyChanged"; nation: NationTag; slider: PolicySlider; value: number }
  | { type: "governmentChanged"; nation: NationTag; from: string; to: string }
  | { type: "unrest"; nation: NationTag; province: ProvinceId }
  | { type: "armistice"; nation: NationTag }
  | { type: "peaceProposed"; offerId: string; from: NationTag; to: NationTag }
  | { type: "peaceRejected"; offerId: string; from: NationTag; to: NationTag; reason: "declined" | "expired" }
  | { type: "peaceSigned"; from: NationTag; to: NationTag; gained: number; lost: number }
  | { type: "nationAnnexed"; nation: NationTag; by: NationTag | null }
  | { type: "unitDeployed"; unitId: UnitId; owner: NationTag; name: string; province: ProvinceId }
  | { type: "diploRequest"; request: DiploRequest }
  | {
      type: "diploAnswered";
      request: DiploRequest;
      accepted: boolean;
      /** AI:ns skäl (för svarsrutan). */
      reasons?: { text: string; value: number }[];
      relationChange?: number;
      relation?: number;
    }
  | { type: "influenced"; from: NationTag; to: NationTag; change: number; relation: number }
  | { type: "unitsLent"; from: NationTag; to: NationTag; count: number }
  | { type: "railArrived"; unitId: UnitId; owner: NationTag; name: string; province: ProvinceId }
  | { type: "railCancelled"; unitId: UnitId; owner: NationTag; name: string; to: ProvinceId }
  | { type: "evacuationStarted"; owner: NationTag; from: ProvinceId; to: ProvinceId; ic: number }
  | { type: "evacuationLost"; owner: NationTag; province: ProvinceId; ic: number }
  | { type: "evacuationDone"; owner: NationTag; from: ProvinceId; to: ProvinceId }
  | { type: "unitsRecalled"; from: NationTag; to: NationTag; count: number }
  | { type: "controlChanged"; nation: NationTag; controller: NationTag | null }
  | { type: "blueprintGiven"; from: NationTag; to: NationTag; tech: string }
  | { type: "puppetCreated"; puppet: NationTag; master: NationTag }
  | { type: "puppetReleased"; puppet: NationTag; master: NationTag }
  | { type: "nationLiberated"; nation: NationTag; by: NationTag }
  | { type: "factionJoined"; nation: NationTag; faction: string }
  | { type: "factionLeft"; nation: NationTag; faction: string; reason: "left" | "separatePeace" }
  | { type: "pactCancelled"; by: NationTag; other: NationTag; endsTick: number }
  | { type: "pactEnded"; a: NationTag; b: NationTag }
  | { type: "guaranteeChanged"; guarantor: NationTag; target: NationTag; given: boolean }
  | { type: "accessRevoked"; guest: NationTag; host: NationTag }
  | { type: "techResearched"; nation: NationTag; tech: string }
  | { type: "brigadeAttached"; unitId: UnitId; owner: NationTag; brigade: string }
  | { type: "shipLaunched"; fleetId: string; owner: NationTag; name: string; province: ProvinceId }
  | { type: "buildingCompleted"; owner: NationTag; province: ProvinceId; kind: BuildingKind; level: number }
  | SeaEvent
  | AirEvent
  | AirWarEvent
  | ParadropEvent
  | { type: "newDay"; tick: number };

/** Tar provinsen om den är fientlig (en allierads land som befrias återgår till ägaren). */
export function captureIfHostile(state: GameState, by: NationTag, target: Province, events: SimEvent[]) {
  if (!isHostile(state, by, target)) return;
  const previous = target.controller;
  const owner = target.owner;
  target.controller = owner !== by && !state.capitulated.includes(owner) && allied(state, owner, by) ? owner : by;
  events.push({ type: "provinceCaptured", province: target.id, by, from: previous });
  wreckPort(state, target, by, previous);
  // Den som förlorar eget land släpper (icke-fast) återhållsamhet mot angriparen.
  if (target.owner === previous && state.aiHold?.length) {
    state.aiHold = state.aiHold.filter((h) => h.firm || h.defensive || !(h.nation === previous && h.against === by));
  }
}

/** Organisation som återhämtas per timme utanför strid, vid full försörjning. */
const ORG_RECOVERY = 1.5;
/** Organisation som går förlorad per timme helt utan försörjning. */
const ORG_DECAY_UNSUPPLIED = 0.4;
/** Styrka som går förlorad per timme helt utan försörjning (≈ 2 per dag). */
const ATTRITION_UNSUPPLIED = 0.08;
/**
 * Divisionerna bär med sig förråd: den första tiden utan försörjning slits de bara med den här
 * andelen, sedan allt mer tills förråden är slut. Det ger tid för utbrytning och undsättning.
 */
const CARRIED_SUPPLY_WEAR = 0.25;
const CARRIED_SUPPLY_DAYS = 14;

/** Kör en tick (en speltimme). Muterar state och returnerar händelserna. */
export function step(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  state.tick += 1;
  // Vädret: en gång per dag (och första gången).
  if (!state.weather || state.tick % HOURS_PER_DAY === 1) updateWeather(state);
  // Sjöherraväldet räknas om en gång per dag (och första gången).
  if (!state.seaControl || state.tick % HOURS_PER_DAY === 1) computeSeaControl(state);

  // 0. Försörjning räknas om, sedan ger AI:n order till nationer utan spelare.
  maintainCapitals(state, events);
  computeSupply(state); // räknas bara om när territorium, krig eller nationer ändrats
  runAI(state, events);
  runAIArmies(state);
  runAIAdmirals(state);
  runAIAirCommands(state);
  runNavalAI(state);
  runAmphibAI(state, events);
  runAirAI(state);
  runParadropAI(state);

  // 1. Strider (deltagarna noteras först för befälhavarnas erfarenhet, command.ts).
  const battlesBefore = snapshotBattles(state);
  resolveBattles(state, events);

  // 1a. Järnvägen: avgångar, köer och framkomster för strategisk omgruppering.
  runRailways(state, events);

  // 1b. Landstigningar: trupper går iland när kusten är fri, eller ombord igen.
  processLandings(state, events);

  // 2a. Flottorna rör sig mellan havszoner och hamnar.
  moveFleets(state);
  // 2b. Sjöslag: upptäckt och strid i havszonerna, sedan återhämtning utanför strid.
  resolveSeaBattles(state, events);
  recoverShips(state);
  // 2c. Flyget: ombaseringar och återhämtning på baserna.
  moveWings(state);
  // Fartygen vet sin ägare (tekniker per nation, se research.ts: shipStats).
  for (const f of Object.values(state.fleets ?? {})) for (const sh of f.ships) if (sh.owner !== f.owner) sh.owner = f.owner;
  runAirWar(state, events);
  // 2d. Fallskärmshopp som når fram.
  runParadrops(state, events);

  // 2. Rörelse. Sorterad iteration för determinism.
  // Vilka nationer har enheter i varje provins (uppdateras när enheter flyttar).
  const occupants = new Map<ProvinceId, Map<NationTag, number>>();
  const addOccupant = (pid: ProvinceId, tag: NationTag, d: number) => {
    let m = occupants.get(pid);
    if (!m) occupants.set(pid, (m = new Map()));
    const n = (m.get(tag) ?? 0) + d;
    if (n > 0) m.set(tag, n);
    else m.delete(tag);
  };
  for (const u of Object.values(state.units)) addOccupant(u.location, u.owner, 1);
  // Marschgrupper (arméer som går som en enhet): varje steg tar så lång tid som för den långsammaste
  // i gruppen som står på samma plats och ska till samma provins.
  const groupHours = new Map<string, number>();
  for (const u of Object.values(state.units)) {
    if (!u.group || u.path.length === 0) continue;
    const from = state.provinces[u.location];
    const to = state.provinces[u.path[0]!];
    if (!from || !to || !state.unitTypes[u.type]) continue;
    const key = `${u.group}|${u.location}|${u.path[0]}`;
    groupHours.set(key, Math.max(groupHours.get(key) ?? 0, stepHours(state, u, from, to) ?? 1));
  }
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id];
    if (!unit || unit.landing) continue; // landstigning sköts av processLandings
    const next = unit.path[0];
    if (next === undefined) {
      if (unit.group) delete unit.group;
      continue;
    }
    // Samordnad ankomst: väntar på sin avfärd.
    if (unit.waitUntil !== undefined) {
      if (state.tick < unit.waitUntil) continue;
      unit.waitUntil = undefined;
    }
    const from = state.provinces[unit.location];
    const target = state.provinces[next];
    const type = state.unitTypes[unit.type] ? statsOf(state, unit) : undefined;
    if (!from || !target || !type || !canEnter(state, unit.owner, target)) {
      unit.path = [];
      unit.progress = 0;
      continue;
    }
    // Står det fiender i målprovinsen väntar vi – striden avgörs i steg 1 nästa timme.
    const here = occupants.get(next);
    const blocked = !!here && [...here.keys()].some((o) => atWar(state, unit.owner, o));
    if (blocked) continue;

    unit.progress += 1;
    const need = unit.group ? groupHours.get(`${unit.group}|${unit.location}|${next}`) : undefined;
    if (unit.progress < (need ?? stepHours(state, unit, from, target) ?? 1)) continue;

    addOccupant(unit.location, unit.owner, -1);
    addOccupant(next, unit.owner, 1);
    unit.location = next;
    unit.path.shift();
    unit.progress = 0;
    if (unit.path.length === 0) delete unit.group;
    events.push({ type: "unitMoved", unitId: id, from: from.id, to: next });
    captureIfHostile(state, unit.owner, target, events);
  }

  // En armé står alltid i en provins (leaders.ts).
  keepArmiesTogether(state);

  // 3. Försörjning: återhämtning, påfyllning och förslitning.
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    const type = statsOf(state, unit);
    const s = supplyAt(state, unit);
    // Vinterförluster i hård vinter (weather.ts): vinterutrustning tar bort två tredjedelar, utan försörjning dubbelt.
    if (state.weather && !unit.landing && harshWinter(state, unit.location)) {
      const gear = state.research?.[unit.owner]?.done.includes(WINTER_TECH) ? 1 / 3 : 1;
      unit.strength = Math.max(0.5, unit.strength - (WINTER_ATTRITION / HOURS_PER_DAY) * gear * (s <= 0 ? 2 : 1));
    }
    if (s <= 0) {
      // Utan försörjning: organisation och styrka nöts ned, även i strid.
      unit.cutSince ??= state.tick;
      const wear = Math.min(1, CARRIED_SUPPLY_WEAR + ((1 - CARRIED_SUPPLY_WEAR) * (state.tick - unit.cutSince)) / (CARRIED_SUPPLY_DAYS * HOURS_PER_DAY));
      unit.org = Math.max(0, unit.org - ORG_DECAY_UNSUPPLIED * wear * holdFactor(state, id));
      unit.strength = Math.max(0, unit.strength - ATTRITION_UNSUPPLIED * wear);
      if (unit.strength <= 0.5) {
        events.push({ type: "unitDestroyed", unitId: id, owner: unit.owner, name: unit.name, province: unit.location, encircled: true, ...landingLoss(state, unit) });
        loseOfficers(state, unit, 100, true);
        delete state.units[id];
      }
      continue;
    }
    if (unit.cutSince !== undefined) delete unit.cutSince;
    // Nedgrävning: byggs upp när enheten står still (även i försvar), försvinner när den går.
    if (unit.path.length > 0 && !(unit.waitUntil !== undefined && unit.waitUntil > state.tick)) unit.entrench = 0;
    else if ((unit.entrench ?? 0) < 1) {
      const speed = brigadeOf(state, unit)?.entrenchFactor ?? 1;
      unit.entrench = Math.min(1, (unit.entrench ?? 0) + speed / (ENTRENCH_DAYS * HOURS_PER_DAY));
    }
    if (inBattle(state, id)) continue;
    unit.org = Math.min(type.maxOrg, unit.org + ORG_RECOVERY * s * type.morale * leaderOrgRecovery(state, unit) * dissentCombatFactor(state, unit.owner) * policyOrgFactor(state, unit.owner) * modifierFactor(state, unit.owner, "orgRecovery") * officerOrgFactor(state, unit.owner));
    const before = unit.strength;
    unit.strength = Math.min(100, unit.strength + reinforceRate(state, unit, s));
    // Påfyllning späder ut erfarenheten mot nationens utbildning (combat.ts).
    if (unit.strength > before) {
      const training = trainingOf(state, unit.owner);
      const exp = unit.experience ?? 0;
      if (exp !== training) unit.experience = (exp * before + training * (unit.strength - before)) / unit.strength;
    }
  }

  // 4. Events och kapitulationer.
  noteDissentEvents(state, events);
  const newDay = state.tick % HOURS_PER_DAY === 0;
  // Befälhavarnas erfarenhet och kriser (command.ts).
  runCommand(state, events, battlesBefore, newDay);
  processEvents(state, events, newDay);
  processPeace(state, events);
  processDiplo(state, events);
  runAIDiplomacy(state, events);
  if (newDay) {
    dailyRelations(state);
    dailyCooperation(state, events);
    runRegauging(state);
    runEvacuations(state, events);
    maintainArmies(state, events);
    maintainAdmirals(state, events);
    maintainAirCommands(state, events);
    evictFleets(state);
    repairShips(state);
    dailyWings(state, events);
    checkCapitulations(state, events);
    runAIPeace(state, events);
    runEconomy(state, events);
    dailyDissent(state, events);
    dailyPolicy(state);
    expireModifiers(state);
    recordHistory(state);
    events.push({ type: "newDay", tick: state.tick });
  }
  return events;
}
