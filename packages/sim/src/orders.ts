import { addWar } from "./diplomacy.js";
import { chooseEventOption } from "./events.js";
import { findPath } from "./pathfinding.js";
import { proposePeace, respondPeace } from "./peace.js";
import { cancelProduction, prioritizeProduction, queueProduction, setSupplyTarget } from "./production.js";
import { setMobilization } from "./manpower.js";
import { cancelTrade, proposeTrade } from "./trade.js";
import type { GameState, MobilizationLaw, NationTag, ProvinceId, Resource, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

export type Order =
  | { type: "move"; unitId: UnitId; target: ProvinceId }
  | { type: "halt"; unitId: UnitId }
  | { type: "declareWar"; target: NationTag }
  | { type: "eventChoice"; key: string; option: string }
  | { type: "proposePeace"; target: NationTag; demands: ProvinceId[]; concessions: ProvinceId[] }
  | { type: "respondPeace"; offerId: string; accept: boolean }
  | { type: "queueProduction"; unitType: string; count: number }
  | { type: "cancelProduction"; itemId: string }
  | { type: "prioritizeProduction"; itemId: string }
  | { type: "setMobilization"; law: MobilizationLaw }
  | { type: "setSupplyTarget"; days: number }
  | { type: "proposeTrade"; partner: NationTag; resource: Resource; amount: number; buy: boolean }
  | { type: "cancelTrade"; tradeId: string };

export type OrderResult = { ok: true; events?: SimEvent[] } | { ok: false; reason: string };

/**
 * Validerar och verkställer en order från en nation.
 * Servern anropar detta när en spelare skickar en order; klienten skickar aldrig state, bara ordrar.
 * Meddelanden (reason) visas för spelaren och skrivs därför på engelska.
 */
export function applyOrder(state: GameState, issuer: NationTag, order: Order): OrderResult {
  if (state.capitulated.includes(issuer)) return { ok: false, reason: "Your nation has capitulated" };
  if (order.type === "eventChoice") {
    const events: SimEvent[] = [];
    const err = chooseEventOption(state, issuer, order.key, order.option, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "proposePeace") {
    const events: SimEvent[] = [];
    const err = proposePeace(state, { from: issuer, to: order.target, demands: order.demands, concessions: order.concessions }, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "respondPeace") {
    const events: SimEvent[] = [];
    const err = respondPeace(state, issuer, order.offerId, order.accept, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "queueProduction" || order.type === "cancelProduction" || order.type === "prioritizeProduction") {
    const err =
      order.type === "queueProduction"
        ? queueProduction(state, issuer, order.unitType, order.count)
        : order.type === "cancelProduction"
          ? cancelProduction(state, issuer, order.itemId)
          : prioritizeProduction(state, issuer, order.itemId);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "proposeTrade" || order.type === "cancelTrade") {
    const events: SimEvent[] = [];
    const err =
      order.type === "proposeTrade"
        ? proposeTrade(state, issuer, order.partner, order.resource, order.amount, order.buy, events)
        : cancelTrade(state, issuer, order.tradeId, events);
    return err ? { ok: false, reason: err } : { ok: true, events };
  }
  if (order.type === "setSupplyTarget") {
    const err = setSupplyTarget(state, issuer, order.days);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "setMobilization") {
    const err = setMobilization(state, issuer, order.law);
    return err ? { ok: false, reason: err } : { ok: true };
  }
  if (order.type === "declareWar") {
    if (order.target === issuer) return { ok: false, reason: "You cannot declare war on yourself" };
    if (state.capitulated.includes(order.target)) return { ok: false, reason: "That nation has capitulated" };
    if (!state.nations[order.target]) return { ok: false, reason: "Unknown nation" };
    if (!addWar(state, issuer, order.target)) return { ok: false, reason: "Already at war" };
    return { ok: true, events: [{ type: "warDeclared", attacker: issuer, defender: order.target }] };
  }

  const unit = state.units[order.unitId];
  if (!unit) return { ok: false, reason: "Unknown unit" };
  if (unit.owner !== issuer) return { ok: false, reason: "That unit is not yours" };

  switch (order.type) {
    case "halt":
      unit.path = [];
      unit.progress = 0;
      return { ok: true };
    case "move": {
      const path = findPath(state, unit, order.target);
      if (!path) return { ok: false, reason: "No route there" };
      // Behåll framsteg om första steget är detsamma som innan (t.ex. omdirigering längre fram).
      if (path[0] !== unit.path[0]) unit.progress = 0;
      unit.path = path;
      return { ok: true };
    }
  }
}
