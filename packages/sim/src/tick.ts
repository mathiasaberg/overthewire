import { runAI } from "./ai.js";
import { checkCapitulations } from "./capitulation.js";
import { inBattle, resolveBattles } from "./combat.js";
import { processEvents } from "./events.js";
import { atWar, canEnter, isHostile } from "./diplomacy.js";
import { stepHours } from "./pathfinding.js";
import type { GameState, NationTag, ProvinceId, UnitId } from "./state.js";
import { HOURS_PER_DAY } from "./time.js";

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
  | { type: "unitDestroyed"; unitId: UnitId; owner: NationTag; name: string; province: ProvinceId; encircled?: boolean }
  | { type: "attackStalled"; unitId: UnitId; province: ProvinceId }
  | { type: "warDeclared"; attacker: NationTag; defender: NationTag }
  | { type: "eventFired"; key: string; eventId: string; nation: NationTag }
  | { type: "eventResolved"; key: string; eventId: string; nation: NationTag; option: string }
  | { type: "provinceTransferred"; province: ProvinceId; from: NationTag; to: NationTag }
  | { type: "capitulated"; nation: NationTag; to: NationTag | null }
  | { type: "newDay"; tick: number };

/** Organisation som återhämtas per timme utanför strid. */
const ORG_RECOVERY_FRIENDLY = 1.5;
const ORG_RECOVERY_HOSTILE = 0.5;
/** Styrka som fylls på per timme i eget, kontrollerat land (förenklat tills försörjning finns). */
const REINFORCE = 0.05;

/** Kör en tick (en speltimme). Muterar state och returnerar händelserna. */
export function step(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  state.tick += 1;

  // 0. AI ger order till nationer utan spelare.
  runAI(state);

  // 1. Strider.
  resolveBattles(state, events);

  // 2. Rörelse. Sorterad iteration för determinism.
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id];
    if (!unit) continue;
    const next = unit.path[0];
    if (next === undefined) continue;
    const from = state.provinces[unit.location];
    const target = state.provinces[next];
    const type = state.unitTypes[unit.type];
    if (!from || !target || !type || !canEnter(state, unit.owner, target)) {
      unit.path = [];
      unit.progress = 0;
      continue;
    }
    // Står det fiender i målprovinsen väntar vi – striden avgörs i steg 1 nästa timme.
    const blocked = Object.values(state.units).some(
      (o) => o.location === next && atWar(state, unit.owner, o.owner),
    );
    if (blocked) continue;

    unit.progress += 1;
    if (unit.progress < (stepHours(state, unit, from, target) ?? 1)) continue;

    unit.location = next;
    unit.path.shift();
    unit.progress = 0;
    events.push({ type: "unitMoved", unitId: id, from: from.id, to: next });
    if (isHostile(state, unit.owner, target)) {
      const previous = target.controller;
      target.controller = unit.owner;
      events.push({ type: "provinceCaptured", province: next, by: unit.owner, from: previous });
    }
  }

  // 3. Återhämtning utanför strid.
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    if (inBattle(state, id)) continue;
    const type = state.unitTypes[unit.type]!;
    const here = state.provinces[unit.location];
    const friendly = here?.controller === unit.owner;
    unit.org = Math.min(type.maxOrg, unit.org + (friendly ? ORG_RECOVERY_FRIENDLY : ORG_RECOVERY_HOSTILE));
    if (friendly && here?.owner === unit.owner) unit.strength = Math.min(100, unit.strength + REINFORCE);
  }

  // 4. Events och kapitulationer.
  const newDay = state.tick % HOURS_PER_DAY === 0;
  processEvents(state, events, newDay);
  if (newDay) {
    checkCapitulations(state, events);
    events.push({ type: "newDay", tick: state.tick });
  }
  return events;
}
