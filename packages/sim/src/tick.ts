import { moveCostHours } from "./pathfinding.js";
import type { GameState, ProvinceId, UnitId } from "./state.js";
import { HOURS_PER_DAY } from "./time.js";

/** Händelser som uppstår under en tick. Servern skickar dessa som diffar till klienterna. */
export type SimEvent =
  | { type: "unitMoved"; unitId: UnitId; from: ProvinceId; to: ProvinceId }
  | { type: "unitProgress"; unitId: UnitId; progress: number; nextCost: number }
  | { type: "newDay"; tick: number };

/** Kör en tick (en speltimme). Muterar state och returnerar händelserna. */
export function step(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  state.tick += 1;

  // Sorterad iteration för determinism.
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    const next = unit.path[0];
    if (next === undefined) continue;
    const target = state.provinces[next];
    if (!target) {
      unit.path = [];
      continue;
    }
    const cost = moveCostHours(target);
    unit.progress += 1;
    if (unit.progress >= cost) {
      const from = unit.location;
      unit.location = next;
      unit.path.shift();
      unit.progress = 0;
      events.push({ type: "unitMoved", unitId: id, from, to: next });
    } else if (unit.progress % 6 === 0) {
      // Skicka framsteg var 6:e timme räcker för UI:t.
      events.push({ type: "unitProgress", unitId: id, progress: unit.progress, nextCost: cost });
    }
  }

  if (state.tick % HOURS_PER_DAY === 0) events.push({ type: "newDay", tick: state.tick });
  return events;
}
