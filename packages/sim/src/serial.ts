/**
 * Serieproduktion (plan/design-vapenproduktion.md): varje nation blir bättre på det den tillverkar.
 *
 * Fyra slag har var sin vana 0–1 (econ.serial): infanteri, fordon, flyg och fartyg. Vanan stiger
 * medan slaget får minst SERIAL_FULL_SHARE av krigsproduktionen (långsammare vid mindre) och sjunker
 * när det inte tillverkas – den som byter inriktning börjar om. Många olika typer på en gång inom
 * ett slag gör att vanan växer långsammare (Tysklands splittrade program före Speer).
 *
 * Full vana sänker kostnaden med taket: SERIAL_BASE + industritekniken (effekten `serial`: löpande
 * band, flödes- och massproduktion, rationalisering) + planekonomireglaget.
 * Gäller nya förband och påfyllning, för spelare och AI lika.
 *
 * Ammunition och förnödenheter (econ.serial.supplies) är ett eget slag med samma regler: de är den
 * största posten i ett stort krig, och just ammunitionen rationaliserades mest (Tyskland 1942–44).
 * Vanan växer när förbrukningen tar minst SERIAL_FULL_SHARE av industrin, alltså i krig.
 */
import { slider } from "./policy.js";
import { techMods } from "./research.js";
import type { GameState, NationEconomy, NationTag, ProductionItem } from "./state.js";

export type SerialClass = "infantry" | "vehicles" | "aircraft" | "ships";
/** Slagen i statistiken och gränssnittet: de fyra i kön samt ammunition och förnödenheter. */
export type SerialSkill = SerialClass | "supplies";
export const SERIAL_CLASSES: SerialClass[] = ["infantry", "vehicles", "aircraft", "ships"];
/** Kostnadssänkning vid full vana utan tekniker. */
export const SERIAL_BASE = 0.2;
export const SERIAL_PER_PLANNED_STEP = 0.01;
export const SERIAL_MAX_CUT = 0.5;
/** Andel av krigsproduktionen som ger full inlärning. */
export const SERIAL_FULL_SHARE = 0.2;
/** Dagar (tidskonstant) för att bygga upp och tappa vanan. */
export const SERIAL_LEARN_DAYS = 600;
export const SERIAL_FORGET_DAYS = 900;
/** Fler typer än så i samma slag samtidigt saktar inlärningen. */
export const SERIAL_FREE_TYPES = 3;

const VEHICLE_BRIGADES = new Set(["sp_artillery"]);

export function serialClassOf(state: GameState, item: Pick<ProductionItem, "type" | "attachTo" | "building">): SerialClass | null {
  if (item.building) return null;
  if (item.attachTo) return VEHICLE_BRIGADES.has(item.type) ? "vehicles" : "infantry";
  if (state.shipTypes?.[item.type]) return "ships";
  if (state.airTypes?.[item.type]) return "aircraft";
  return (state.unitTypes[item.type]?.oilUse ?? 0) > 0 ? "vehicles" : "infantry";
}

export function serialLevel(state: GameState, tag: NationTag, cls: SerialSkill): number {
  return state.economy?.[tag]?.serial?.[cls] ?? 0;
}
/** Högsta kostnadssänkning (andel) som nationen kan nå. */
export function serialCap(state: GameState, tag: NationTag): number {
  const tech = state.research?.[tag]?.done.length ? techMods(state, tag).serial / 100 : 0;
  const plan = state.policies ? slider(state, tag, "free_market") * SERIAL_PER_PLANNED_STEP : 0;
  return Math.max(0, Math.min(SERIAL_MAX_CUT, SERIAL_BASE + tech + plan));
}
/** Faktor på kostnaden för slaget (1 = ingen vana). */
export function serialCostFactor(state: GameState, tag: NationTag, cls: SerialSkill | null): number {
  const level = cls ? serialLevel(state, tag, cls) : 0;
  return level > 0 ? 1 - level * serialCap(state, tag) : 1;
}

/**
 * Dagens inlärning. `spent` är IC per slag i dag (kön och påfyllningen), `types` antalet olika
 * typer som tillverkades, `supplies` förnödenheternas andel av industrin. Utan econ.serial (ett läge utan scenariodata) sker ingenting.
 */
export function runSerial(econ: NationEconomy, spent: Record<SerialClass, number>, types: Record<SerialClass, number>, supplies = 0) {
  if (!econ.serial) return;
  const total = SERIAL_CLASSES.reduce((s, c) => s + spent[c], 0);
  for (const c of [...SERIAL_CLASSES, "supplies"] as SerialSkill[]) {
    const now = econ.serial[c] ?? 0;
    const share = c === "supplies" ? supplies : total > 0 ? spent[c] / total : 0;
    const i = Math.min(1, share / SERIAL_FULL_SHARE);
    const focus = c !== "supplies" && types[c] > SERIAL_FREE_TYPES ? SERIAL_FREE_TYPES / types[c] : 1;
    const next = now + ((1 - now) * i * focus) / SERIAL_LEARN_DAYS - (now * (1 - i)) / SERIAL_FORGET_DAYS;
    econ.serial[c] = Math.round(Math.max(0, Math.min(1, next)) * 100000) / 100000;
  }
}
