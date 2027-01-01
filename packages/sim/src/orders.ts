import { haltFleet, mergeFleets, moveFleet, renameFleet, setFleetMission, splitFleet } from "./naval.js";
import { disembark, embark } from "./landing.js";
import { paradrop } from "./paradrop.js";
import { rebaseWing, renameWing } from "./air.js";
import { recallWing, setAirMission } from "./airwar.js";
import { addToArmy, armyOf, assignCommanders, createArmy, disbandArmy, removeFromArmy, renameArmy, setArmyLeader } from "./leaders.js";
import {
  cancelPact,
  declareWar,
  giveGuarantee,
  inviteToFaction,
  leaveFaction,
  proposePact,
  requestAccess,
  requestJoin,
  respondDiplo,
  revokeAccess,
  revokeGuarantee,
  warBlocker, influenceNation, offerAlliance, demandTerritory, requestBlueprint, requestPlayerTrade } from "./factions.js";
import { liberateNation, releasePuppet } from "./puppets.js";
import { cancelEvacuation, evacuateIndustry } from "./evacuation.js";
import { orderRail } from "./railway.js";
import { setRallyPoint } from "./production.js";
import { giveBlueprint, lendUnits, recallUnits, releaseControl, takeControl } from "./cooperation.js";
import { prioritizeResearch, queueResearch, unqueueResearch } from "./research.js";
import { chooseEventOption } from "./events.js";
import { findPath, pathHours, stepHours } from "./pathfinding.js";
import { proposePeace, respondPeace } from "./peace.js";
import { consumerBlocker, setConsumerShare } from "./dissent.js";
import { movePolicy, policyBlocker } from "./policy.js";
import { setFleetAdmiral } from "./admirals.js";
import { promoteLeader, relieveLeader, resolveCrisis } from "./command.js";
import { createAirCommand, disbandAirCommand, renameAirCommand, setAirCommander, setWingCommand } from "./aircommands.js";
import { cancelProduction, economyOf, prioritizeProduction, queueBrigade, queueBuilding, queueProduction, setSupplyTarget } from "./production.js";
import { setMobilization } from "./manpower.js";
import { setOccupation } from "./occupation.js";
import type { OccupationPolicy } from "./state.js";
import { departTick, setTrainingLevel } from "./officers.js";
import type { TrainingLevel } from "./state.js";
import { cancelTrade, proposeTrade, TRADE_PRICE } from "./trade.js";
import type { AirMissionType, BuildingKind, CrisisOption, FleetMission, GameState, MobilizationLaw, NationTag, PolicySlider, ProvinceId, Resource, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

export type Order =
  | { type: "move"; unitId: UnitId; target: ProvinceId; /** Samordnad ankomst: tick då enheten ska nå målet. */ arriveTick?: number }
  /** En armé (divisioner i samma provins) går som en enhet: samma väg, varje steg samtidigt i den långsammastes takt. */
  | { type: "moveGroup"; unitIds: UnitId[]; target: ProvinceId; arriveTick?: number }
  | { type: "halt"; unitId: UnitId }
  | { type: "railMove"; unitId: UnitId; target: ProvinceId }
  | { type: "setRallyPoint"; province: ProvinceId | null }
  | { type: "evacuateIndustry"; province: ProvinceId; to: ProvinceId }
  | { type: "cancelEvacuation"; id: string }
  | { type: "declareWar"; target: NationTag }
  | { type: "eventChoice"; key: string; option: string }
  | { type: "proposePeace"; target: NationTag; demands: ProvinceId[]; concessions: ProvinceId[]; forFaction?: boolean; puppet?: boolean }
  | { type: "respondPeace"; offerId: string; accept: boolean }
  | { type: "queueProduction"; unitType: string; count: number; brigade?: string }
  | { type: "queueBrigade"; brigade: string; unitId: UnitId }
  | { type: "cancelProduction"; itemId: string }
  | { type: "prioritizeProduction"; itemId: string }
  | { type: "setMobilization"; law: MobilizationLaw }
  | { type: "setSupplyTarget"; days: number }
  | { type: "setTraining"; level: TrainingLevel }
  | { type: "setOccupation"; policy: OccupationPolicy }
  | { type: "setConsumerGoods"; share: number }
  | { type: "setPolicy"; slider: PolicySlider; dir: number }
  | { type: "setFleetAdmiral"; fleetId: string; leaderId: string | null }
  | { type: "promoteLeader"; leaderId: string }
  | { type: "relieveLeader"; leaderId: string }
  | { type: "resolveCrisis"; id: string; option: CrisisOption }
  | { type: "createAirCommand"; wingIds: string[]; name?: string }
  | { type: "setWingCommand"; wingIds: string[]; commandId: string | null }
  | { type: "renameAirCommand"; commandId: string; name: string }
  | { type: "disbandAirCommand"; commandId: string }
  | { type: "setAirCommander"; commandId: string; leaderId: string | null }
  | { type: "proposeTrade"; partner: NationTag; resource: Resource; amount: number; buy: boolean; /** Bara mellan spelare: IC per dag (0 = gåva); standard marknadspris. */ price?: number; /** Byteshandel: betala med en annan råvara. */ payResource?: Resource; payAmount?: number }
  | { type: "cancelTrade"; tradeId: string }
  | { type: "joinFaction"; faction: string }
  | { type: "inviteFaction"; target: NationTag }
  | { type: "influence"; target: NationTag }
  | { type: "offerAlliance"; target: NationTag }
  | { type: "demandTerritory"; target: NationTag }
  | { type: "releasePuppet"; target: NationTag }
  | { type: "liberate"; target: NationTag }
  | { type: "leaveFaction" }
  | { type: "lendUnits"; unitIds: UnitId[]; to: NationTag }
  | { type: "recallUnits"; unitIds: UnitId[] }
  | { type: "takeControl"; target: NationTag }
  | { type: "releaseControl"; target: NationTag }
  | { type: "giveBlueprint"; target: NationTag; tech: string }
  | { type: "requestBlueprint"; target: NationTag; tech: string }
  | { type: "respondDiplo"; requestId: string; accept: boolean }
  | { type: "queueResearch"; tech: string }
  | { type: "unqueueResearch"; tech: string }
  | { type: "prioritizeResearch"; tech: string }
  | { type: "requestAccess"; target: NationTag }
  | { type: "revokeAccess"; guest: NationTag }
  | { type: "proposePact"; target: NationTag }
  | { type: "cancelPact"; target: NationTag }
  | { type: "guarantee"; target: NationTag }
  | { type: "revokeGuarantee"; target: NationTag }
  | { type: "createArmy"; name: string; unitIds: UnitId[] }
  | { type: "renameArmy"; armyId: string; name: string }
  | { type: "disbandArmy"; armyId: string }
  | { type: "addToArmy"; armyId: string; unitIds: UnitId[] }
  | { type: "removeFromArmy"; unitIds: UnitId[] }
  | { type: "setArmyLeader"; armyId: string; leaderId: string | null }
  /** Staben sätter befälhavare för alla divisioner och arméer som saknar; `auto` slår av eller på att det sker varje dag. */
  | { type: "assignCommanders"; auto?: boolean }
  /** Små köpförfrågningar från AI-nationer: fråga, godta eller avböj av sig själv. */
  | { type: "smallTrades"; mode: "ask" | "accept" | "decline" }
  | { type: "queueBuilding"; kind: BuildingKind; province: ProvinceId }
  | { type: "moveFleet"; fleetId: string; to: ProvinceId }
  | { type: "haltFleet"; fleetId: string }
  | { type: "setFleetMission"; fleetId: string; mission: FleetMission }
  | { type: "renameFleet"; fleetId: string; name: string }
  | { type: "mergeFleets"; fleetId: string; intoId: string }
  | { type: "splitFleet"; fleetId: string; shipIds: string[]; name?: string }
  | { type: "embark"; fleetId: string; unitIds: UnitId[] }
  | { type: "disembark"; fleetId: string; province: ProvinceId }
  | { type: "rebaseWing"; wingId: string; to: ProvinceId }
  | { type: "renameWing"; wingId: string; name: string }
  | { type: "airMission"; wingId: string; mission: AirMissionType; target: ProvinceId; days: number }
  | { type: "recallWing"; wingId: string }
  | { type: "paradrop"; unitId: UnitId; target: ProvinceId };

export type OrderResult = { ok: true; events?: SimEvent[] } | { ok: false; reason: string };

/**
 * Validerar och verkställer en order från en nation.
 * Servern anropar detta när en spelare skickar en order; klienten skickar aldrig state, bara ordrar.
 * Meddelanden (reason) visas för spelaren och skrivs därför på engelska.
 */
/** Militära ordrar (divisioner, arméer, flottor, flyg) som kan ges under militär kontroll. */
const MILITARY_ORDERS = new Set<Order["type"]>([
  "move", "moveGroup", "halt", "railMove", "paradrop", "createArmy", "renameArmy", "disbandArmy", "addToArmy", "removeFromArmy", "setArmyLeader",
  "moveFleet", "haltFleet", "setFleetMission", "renameFleet", "mergeFleets", "splitFleet", "embark", "disembark",
  "rebaseWing", "renameWing", "airMission", "recallWing",
]);

/** Ägaren till det en militär order gäller (division, armé, flotta eller flygflottilj). */
function orderSubject(state: GameState, order: Order): NationTag | undefined {
  const o = order as { unitId?: UnitId; unitIds?: UnitId[]; armyId?: string; fleetId?: string; wingId?: string };
  if (o.fleetId) return state.fleets?.[o.fleetId]?.owner;
  if (o.wingId) return state.wings?.[o.wingId]?.owner;
  if (o.armyId) return state.armies?.[o.armyId]?.owner;
  const u = o.unitId ?? o.unitIds?.[0];
  return u ? state.units[u]?.owner : undefined;
}

export function applyOrder(state: GameState, issuer: NationTag, order: Order): OrderResult {
  // Militär kontroll: ordern utförs i den kontrollerade nationens namn.
  if (MILITARY_ORDERS.has(order.type) && state.militaryControl) {
    const subject = orderSubject(state, order);
    if (subject && subject !== issuer && state.militaryControl[subject] === issuer) return applyOrder(state, subject, order);
  }
  if (state.capitulated.includes(issuer)) return { ok: false, reason: "Your nation has capitulated" };
  if (order.type === "setRallyPoint") {
    const err = setRallyPoint(state, issuer, order.province);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "railMove") {
    const err = orderRail(state, issuer, order.unitId, order.target);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "evacuateIndustry" || order.type === "cancelEvacuation") {
    const events: SimEvent[] = [];
    const err = order.type === "evacuateIndustry" ? evacuateIndustry(state, issuer, order.province, order.to, events) : cancelEvacuation(state, issuer, order.id);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "lendUnits" || order.type === "recallUnits") {
    const events: SimEvent[] = [];
    const err = order.type === "lendUnits" ? lendUnits(state, issuer, order.to, order.unitIds, events) : recallUnits(state, issuer, order.unitIds, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "takeControl" || order.type === "releaseControl") {
    const events: SimEvent[] = [];
    const err = (order.type === "takeControl" ? takeControl : releaseControl)(state, issuer, order.target, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "giveBlueprint" || order.type === "requestBlueprint") {
    const events: SimEvent[] = [];
    const err = (order.type === "giveBlueprint" ? giveBlueprint : requestBlueprint)(state, issuer, order.target, order.tech, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "resolveCrisis") {
    const events: SimEvent[] = [];
    const err = resolveCrisis(state, issuer, order.id, order.option, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "eventChoice") {
    const events: SimEvent[] = [];
    const err = chooseEventOption(state, issuer, order.key, order.option, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "proposePeace") {
    const events: SimEvent[] = [];
    const err = proposePeace(state, { from: issuer, to: order.target, demands: order.demands, concessions: order.concessions, ...(order.forFaction ? { forFaction: true } : {}), ...(order.puppet ? { puppet: true } : {}) }, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "respondPeace") {
    const events: SimEvent[] = [];
    const err = respondPeace(state, issuer, order.offerId, order.accept, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "smallTrades") {
    const nation = state.nations[issuer];
    if (!nation) return { ok: false, reason: "Unknown nation" };
    if (order.mode === "decline") delete nation.smallTrades;
    else nation.smallTrades = order.mode;
    return { ok: true };
  }
  if (order.type === "assignCommanders") {
    const nation = state.nations[issuer];
    if (!nation) return { ok: false, reason: "Unknown nation" };
    if (order.auto !== undefined) {
      if (order.auto) nation.autoCommand = true;
      else delete nation.autoCommand;
    }
    if (order.auto === false) return { ok: true, events: [] };
    if (assignCommanders(state, issuer) === 0 && order.auto === undefined) return { ok: false, reason: "Every division already has a commander" };
    return { ok: true, events: [] };
  }
  if (
    order.type === "createArmy" ||
    order.type === "renameArmy" ||
    order.type === "disbandArmy" ||
    order.type === "addToArmy" ||
    order.type === "removeFromArmy" ||
    order.type === "setArmyLeader"
  ) {
    const err =
      order.type === "createArmy"
        ? createArmy(state, issuer, order.name, order.unitIds)
        : order.type === "renameArmy"
          ? renameArmy(state, issuer, order.armyId, order.name)
          : order.type === "disbandArmy"
            ? disbandArmy(state, issuer, order.armyId)
            : order.type === "addToArmy"
              ? addToArmy(state, issuer, order.armyId, order.unitIds)
              : order.type === "removeFromArmy"
                ? removeFromArmy(state, issuer, order.unitIds)
                : setArmyLeader(state, issuer, order.armyId, order.leaderId);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (
    order.type === "moveFleet" ||
    order.type === "haltFleet" ||
    order.type === "setFleetMission" ||
    order.type === "renameFleet" ||
    order.type === "mergeFleets" ||
    order.type === "splitFleet"
  ) {
    const err =
      order.type === "moveFleet"
        ? moveFleet(state, issuer, order.fleetId, order.to)
        : order.type === "haltFleet"
          ? haltFleet(state, issuer, order.fleetId)
          : order.type === "setFleetMission"
            ? setFleetMission(state, issuer, order.fleetId, order.mission)
            : order.type === "renameFleet"
              ? renameFleet(state, issuer, order.fleetId, order.name)
              : order.type === "mergeFleets"
                ? mergeFleets(state, issuer, order.fleetId, order.intoId)
                : splitFleet(state, issuer, order.fleetId, order.shipIds, order.name);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "airMission") {
    const err = setAirMission(state, issuer, order.wingId, order.mission, order.target, order.days);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "recallWing") {
    const err = recallWing(state, issuer, order.wingId);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "rebaseWing") {
    const err = rebaseWing(state, issuer, order.wingId, order.to);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "renameWing") {
    const err = renameWing(state, issuer, order.wingId, order.name);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "paradrop") {
    const err = paradrop(state, issuer, order.unitId, order.target);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "embark") {
    const err = embark(state, issuer, order.fleetId, order.unitIds);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "disembark") {
    const events: SimEvent[] = [];
    const err = disembark(state, issuer, order.fleetId, order.province, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "queueBuilding") {
    const err = queueBuilding(state, issuer, order.kind, order.province);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "queueBrigade") {
    const err = queueBrigade(state, issuer, order.brigade, order.unitId);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (order.type === "queueProduction" || order.type === "cancelProduction" || order.type === "prioritizeProduction") {
    const err =
      order.type === "queueProduction"
        ? queueProduction(state, issuer, order.unitType, order.count, order.brigade)
        : order.type === "cancelProduction"
          ? cancelProduction(state, issuer, order.itemId)
          : prioritizeProduction(state, issuer, order.itemId);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "proposeTrade" || order.type === "cancelTrade") {
    const events: SimEvent[] = [];
    const err =
      order.type === "proposeTrade"
        ? state.humanNations.includes(order.partner)
          ? requestPlayerTrade(state, issuer, order.partner, order.resource, order.amount, order.buy, order.price ?? order.amount * TRADE_PRICE[order.resource], events, barterOf(order))
          : proposeTrade(state, issuer, order.partner, order.resource, order.amount, order.buy, events, barterOf(order))
        : cancelTrade(state, issuer, order.tradeId, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "setOccupation") {
    const err = setOccupation(state, issuer, order.policy);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "setTraining") {
    const err = setTrainingLevel(state, issuer, order.level);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "setSupplyTarget") {
    const err = setSupplyTarget(state, issuer, order.days);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "createAirCommand" || order.type === "setWingCommand" || order.type === "renameAirCommand" || order.type === "disbandAirCommand" || order.type === "setAirCommander") {
    const err =
      order.type === "createAirCommand"
        ? createAirCommand(state, issuer, order.wingIds, order.name)
        : order.type === "setWingCommand"
          ? setWingCommand(state, issuer, order.wingIds, order.commandId)
          : order.type === "renameAirCommand"
            ? renameAirCommand(state, issuer, order.commandId, order.name)
            : order.type === "disbandAirCommand"
              ? disbandAirCommand(state, issuer, order.commandId)
              : setAirCommander(state, issuer, order.commandId, order.leaderId);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "promoteLeader" || order.type === "relieveLeader") {
    const err = order.type === "promoteLeader" ? promoteLeader(state, issuer, order.leaderId) : relieveLeader(state, issuer, order.leaderId);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "setFleetAdmiral") {
    const err = setFleetAdmiral(state, issuer, order.fleetId, order.leaderId);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "setPolicy") {
    const err = policyBlocker(state, issuer, order.slider, order.dir);
    if (err) return { ok: false, reason: err };
    const events: SimEvent[] = [];
    movePolicy(state, issuer, order.slider, order.dir, events);
    return { ok: true, events };
  }
  if (order.type === "setConsumerGoods") {
    const err = consumerBlocker(order.share);
    if (err) return { ok: false, reason: err };
    setConsumerShare(economyOf(state, issuer), order.share);
    return { ok: true };
  }
  if (order.type === "setMobilization") {
    const err = setMobilization(state, issuer, order.law);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "declareWar") {
    const err = warBlocker(state, issuer, order.target);
    if (err) return { ok: false, reason: err };
    const events: SimEvent[] = [];
    declareWar(state, issuer, order.target, events);
    return { ok: true, events };
  }
  if (order.type === "queueResearch" || order.type === "unqueueResearch" || order.type === "prioritizeResearch") {
    const err =
      order.type === "queueResearch"
        ? queueResearch(state, issuer, order.tech)
        : order.type === "unqueueResearch"
          ? unqueueResearch(state, issuer, order.tech)
          : prioritizeResearch(state, issuer, order.tech);
    return err ? { ok: false, reason: err } : { ok: true, events: [] };
  }
  if (
    order.type === "requestAccess" ||
    order.type === "revokeAccess" ||
    order.type === "proposePact" ||
    order.type === "cancelPact" ||
    order.type === "guarantee" ||
    order.type === "revokeGuarantee"
  ) {
    const events: SimEvent[] = [];
    const err =
      order.type === "requestAccess"
        ? requestAccess(state, issuer, order.target, events)
        : order.type === "revokeAccess"
          ? revokeAccess(state, issuer, order.guest, events)
          : order.type === "proposePact"
            ? proposePact(state, issuer, order.target, events)
            : order.type === "cancelPact"
              ? cancelPact(state, issuer, order.target, events)
              : order.type === "guarantee"
                ? giveGuarantee(state, issuer, order.target, events)
                : revokeGuarantee(state, issuer, order.target, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "influence" || order.type === "offerAlliance" || order.type === "demandTerritory" || order.type === "releasePuppet" || order.type === "liberate") {
    const events: SimEvent[] = [];
    const fn = { influence: influenceNation, offerAlliance, demandTerritory, releasePuppet, liberate: liberateNation }[order.type];
    const err = fn(state, issuer, order.target, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "joinFaction" || order.type === "inviteFaction" || order.type === "leaveFaction" || order.type === "respondDiplo") {
    const events: SimEvent[] = [];
    const err =
      order.type === "joinFaction"
        ? requestJoin(state, issuer, order.faction, events)
        : order.type === "inviteFaction"
          ? inviteToFaction(state, issuer, order.target, events)
          : order.type === "leaveFaction"
            ? leaveFaction(state, issuer, events)
            : respondDiplo(state, issuer, order.requestId, order.accept, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }

  if (order.type === "moveGroup") {
    const err = moveGroup(state, issuer, order.unitIds, order.target, order.arriveTick);
    return err ? { ok: false, reason: err } : { ok: true };
  }

  const unit = state.units[order.unitId];
  if (!unit) return { ok: false, reason: "Unknown unit" };
  if (unit.owner !== issuer) return { ok: false, reason: "That unit is not yours" };

  switch (order.type) {
    case "halt": {
      // Hela armén stannar (en armé står alltid i en provins).
      const army = armyOf(state, unit.id);
      for (const id of army ? army.units : [unit.id]) {
        const u = state.units[id];
        if (!u || u.location !== unit.location) continue;
        u.airdrop = undefined; // avbryter ett fallskärmshopp som inte hunnit iväg
        delete u.rail; // avbryter en strategisk omgruppering som inte hunnit rulla iväg
        u.waitUntil = undefined;
        delete u.group;
        u.path = [];
        u.progress = 0;
      }
      return { ok: true };
    }
    case "move": {
      // En division i en armé går inte ensam: hela armén går som en enhet (moveGroup).
      const army = armyOf(state, unit.id);
      if (army) {
        const ids = army.units.filter((id) => state.units[id]?.location === unit.location);
        const err = moveGroup(state, issuer, ids, order.target, order.arriveTick);
        return err ? { ok: false, reason: err } : { ok: true };
      }
      if (unit.airdrop) return { ok: false, reason: "The division is boarding transport planes (halt to cancel the drop)" };
      delete unit.rail; // en vanlig marschorder ersätter en omgruppering som inte rullat iväg
      delete unit.group;
      const path = findPath(state, unit, order.target);
      if (!path) return { ok: false, reason: "No route there" };
      // Samordnad ankomst: vänta med avfärden så att enheten når fram vid arriveTick.
      const hours = Math.ceil(pathHours(state, unit, path));
      // Ordern ska också nå fram till förbandet (ledningstempot, officers.ts).
      const depart = departTick(state, unit);
      unit.waitUntil = order.arriveTick !== undefined && order.arriveTick - state.tick > hours ? Math.max(order.arriveTick - hours, depart ?? 0) : depart;
      // Behåll framsteg om första steget är detsamma som innan (t.ex. omdirigering längre fram).
      if (path[0] !== unit.path[0] || unit.waitUntil !== undefined) unit.progress = 0;
      unit.path = path;
      return { ok: true };
    }
  }
}

/** Byteshandelns betalning i en handelsorder, om den finns. */
function barterOf(o: { payResource?: Resource; payAmount?: number }): { resource: Resource; amount: number } | undefined {
  return o.payResource && o.payAmount ? { resource: o.payResource, amount: o.payAmount } : undefined;
}

/**
 * Marschorder för en armé som går som en enhet (HoI2): alla divisioner (i samma provins) får den
 * långsammastes väg och tar varje steg samtidigt (tick.ts väntar på den långsammaste i gruppen).
 */
export function moveGroup(state: GameState, issuer: NationTag, unitIds: UnitId[], target: ProvinceId, arriveTick?: number): string | null {
  const units = unitIds.map((id) => state.units[id]).filter((u): u is NonNullable<typeof u> => !!u);
  if (units.length === 0) return "Unknown unit";
  if (units.some((u) => u.owner !== issuer)) return "That unit is not yours";
  if (units.some((u) => u.airdrop)) return "A division is boarding transport planes (halt to cancel the drop)";
  if (new Set(units.map((u) => u.location)).size > 1) return "An army moves together only from one province";
  // Den långsammastes väg (längst restid till målet).
  let path: ProvinceId[] | null = null;
  let hours = -1;
  for (const u of units) {
    const p = findPath(state, u, target);
    if (!p) return `${u.name} has no route there`;
    const h = groupPathHours(state, units, p);
    if (h > hours) {
      hours = h;
      path = p;
    }
  }
  state.nextMoveGroup ??= 1;
  const group = `g${state.nextMoveGroup++}`;
  const departs = units.map((u) => departTick(state, u)).filter((t): t is number => t !== undefined);
  const depart = departs.length ? Math.max(...departs) : undefined;
  const wait = arriveTick !== undefined && arriveTick - state.tick > hours ? Math.max(arriveTick - Math.ceil(hours), depart ?? 0) : depart;
  for (const u of units) {
    delete u.rail;
    u.path = [...path!];
    u.progress = 0;
    u.group = group;
    u.waitUntil = wait;
  }
  return null;
}

/** Restiden längs en väg när varje steg tar så lång tid som för den långsammaste i gruppen. */
function groupPathHours(state: GameState, units: Unit[], path: ProvinceId[]): number {
  let h = 0;
  let from = state.provinces[units[0]!.location];
  for (const pid of path) {
    const to = state.provinces[pid];
    if (!from || !to) break;
    h += Math.max(...units.map((u) => stepHours(state, u, from!, to) ?? 0));
    from = to;
  }
  return h;
}
