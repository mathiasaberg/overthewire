/**
 * Underrättelser: vad en nation ser av andras rörelser.
 *
 * Grundregeln (utan tekniker): man ser vart egna och allierade divisioner är på väg, och vart
 * främmande divisioner är på väg när de står i en provins där man själv har divisioner eller i
 * en grannprovins till en sådan (INTEL_RANGE steg). Det är tänkt som grunden för senare
 * underrättelsetekniker, som kan öka räckvidden och kräva ett övertag på längre avstånd.
 *
 * Än så länge tillämpas regeln i klienten (pilarna på kartan); fiendens fullständiga väg
 * skickas fortfarande till alla. Krigsdimma på serversidan kommer senare.
 */
import { allied } from "./factions.js";
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";

/** Antal provinssteg från egna divisioner där man ser främmande divisioners rörelser. */
export const INTEL_RANGE = 1;

/** Provinser där `viewer` ser främmande divisioners rörelser. */
export function intelProvinces(state: GameState, viewer: NationTag, range = INTEL_RANGE): Set<ProvinceId> {
  const seen = new Set<ProvinceId>();
  let frontier: ProvinceId[] = [];
  for (const u of Object.values(state.units)) {
    if (u.owner === viewer && !seen.has(u.location)) {
      seen.add(u.location);
      frontier.push(u.location);
    }
  }
  for (let step = 0; step < range; step++) {
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      for (const n of state.provinces[id]?.neighbors ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return seen;
}

/** Ser `viewer` vart divisionen är på väg? `seen` från intelProvinces (för att slippa räkna om). */
export function movementVisible(state: GameState, viewer: NationTag, unit: Unit, seen?: Set<ProvinceId>): boolean {
  if (unit.owner === viewer || allied(state, viewer, unit.owner)) return true;
  return (seen ?? intelProvinces(state, viewer)).has(unit.location);
}
