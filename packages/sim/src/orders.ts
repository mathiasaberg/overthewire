import { findPath } from "./pathfinding.js";
import type { GameState, NationTag, ProvinceId, UnitId } from "./state.js";

export type Order =
  | { type: "move"; unitId: UnitId; target: ProvinceId }
  | { type: "halt"; unitId: UnitId };

export type OrderResult = { ok: true } | { ok: false; reason: string };

/**
 * Validerar och verkställer en order från en nation.
 * Servern anropar detta när en spelare skickar en order; klienten skickar aldrig state, bara ordrar.
 */
export function applyOrder(state: GameState, issuer: NationTag, order: Order): OrderResult {
  const unit = state.units[order.unitId];
  if (!unit) return { ok: false, reason: "Okänd enhet" };
  if (unit.owner !== issuer) return { ok: false, reason: "Enheten tillhör inte dig" };

  switch (order.type) {
    case "halt":
      unit.path = [];
      unit.progress = 0;
      return { ok: true };
    case "move": {
      // Fas 0: inga krig än, så enheter får bara röra sig i egna kontrollerade provinser.
      const path = findPath(state, unit.location, order.target, (p) => p.controller === issuer);
      if (!path) return { ok: false, reason: "Ingen väg dit" };
      unit.path = path;
      unit.progress = 0;
      return { ok: true };
    }
  }
}
