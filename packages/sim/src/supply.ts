/**
 * Försörjning (förenklad, inspirerad av HoI2 men inte en kopia).
 *
 * För varje nation räknas en försörjningsnivå 0–1 per provins den kontrollerar:
 *  - "Hemland" = egna provinser (ägda och kontrollerade) som hänger ihop med huvudstaden.
 *    Är huvudstaden förlorad räknas allt eget land som hemland, men med sänkt nivå.
 *  - Från hemlandet sprids försörjning genom provinser nationen kontrollerar (även ockuperat
 *    land). Nivån sjunker med antal steg från hemlandet – långa framstötar tappar fart.
 *  - Provinser som inte går att nå från hemlandet (inringade) får 0.
 *
 * Effekter (i tick.ts och combat.ts):
 *  - organisation återhämtas i takt med försörjningen; utan försörjning sjunker den,
 *  - styrka fylls bara på med god försörjning och minskar utan försörjning,
 *  - stridskraften sjunker med dålig försörjning.
 */
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";

/** Nivå som funktion av antal steg från hemlandet. */
const LEVEL_BY_HOPS = [1, 1, 1, 0.85, 0.7, 0.55, 0.4];
const FAR_LEVEL = 0.3;
/** Tak för försörjningen om huvudstaden är förlorad. */
const NO_CAPITAL_CAP = 0.6;

export function computeSupply(state: GameState) {
  const nations = new Set<NationTag>(state.humanNations);
  for (const u of Object.values(state.units)) nations.add(u.owner);
  const result: Record<NationTag, Record<ProvinceId, number>> = {};
  for (const tag of [...nations].sort()) {
    if (state.capitulated.includes(tag)) continue;
    result[tag] = nationSupply(state, tag);
  }
  state.supply = result;
}

function nationSupply(state: GameState, tag: NationTag): Record<ProvinceId, number> {
  const provinces = state.provinces;
  const controlled = (pid: ProvinceId) => provinces[pid]?.controller === tag;
  const isHome = (pid: ProvinceId) => controlled(pid) && provinces[pid]!.owner === tag;
  const capital = state.nations[tag]?.capital;
  const capitalHeld = !!capital && isHome(capital);

  // 1. Hemland.
  const home = new Set<ProvinceId>();
  if (capitalHeld) {
    const queue = [capital!];
    home.add(capital!);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const n of provinces[cur]!.neighbors) {
        if (!home.has(n) && isHome(n)) {
          home.add(n);
          queue.push(n);
        }
      }
    }
  } else {
    for (const pid of Object.keys(provinces).sort()) if (isHome(pid)) home.add(pid);
  }
  const cap = capital && !capitalHeld ? NO_CAPITAL_CAP : 1;

  // 2. Spridning genom kontrollerade provinser.
  const hops = new Map<ProvinceId, number>();
  const queue: ProvinceId[] = [];
  for (const pid of [...home].sort()) {
    hops.set(pid, 0);
    queue.push(pid);
  }
  while (queue.length) {
    const cur = queue.shift()!;
    const d = hops.get(cur)!;
    for (const n of provinces[cur]!.neighbors) {
      if (hops.has(n) || !controlled(n)) continue;
      hops.set(n, d + 1);
      queue.push(n);
    }
  }

  const levels: Record<ProvinceId, number> = {};
  for (const pid of Object.keys(provinces).sort()) {
    if (!controlled(pid)) continue;
    const d = hops.get(pid);
    const level = d === undefined ? 0 : (LEVEL_BY_HOPS[d] ?? FAR_LEVEL);
    levels[pid] = Math.round(Math.min(level, cap) * 100) / 100;
  }
  return levels;
}

/** Försörjningsnivå 0–1 där enheten står (0 om den står på mark nationen inte kontrollerar). */
export function supplyAt(state: GameState, unit: Unit): number {
  return state.supply?.[unit.owner]?.[unit.location] ?? 0;
}

/** Stridskraftsfaktor av försörjning: full försörjning 1, ingen försörjning 0,5. */
export function supplyCombatFactor(state: GameState, unit: Unit): number {
  return 0.5 + 0.5 * supplyAt(state, unit);
}
