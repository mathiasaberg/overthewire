import type { GameState, Province, ProvinceId, Terrain } from "./state.js";

const TERRAIN_FACTOR: Record<Terrain, number> = {
  plains: 1,
  urban: 1,
  forest: 1.5,
  hills: 1.5,
  marsh: 2,
  mountain: 2.5,
};

/** Basnivå: timmar att förflytta sig in i en slättprovins med full infrastruktur. */
const BASE_HOURS = 24;

/** Antal timmar det tar att gå in i en provins. */
export function moveCostHours(province: Province): number {
  const infraFactor = 0.5 + province.infra; // 0.5 (ingen infra) – 1.5 (full)
  return Math.ceil((BASE_HOURS * TERRAIN_FACTOR[province.terrain] * 1.5) / infraFactor);
}

/**
 * A* på provinsgrafen. Returnerar vägen exklusive startprovinsen, eller null om ingen väg finns.
 * `canEnter` avgör vilka provinser som får passeras (t.ex. bara egna/allierade, eller fiender i krig).
 */
export function findPath(
  state: GameState,
  from: ProvinceId,
  to: ProvinceId,
  canEnter: (p: Province) => boolean = () => true,
): ProvinceId[] | null {
  if (from === to) return [];
  const goal = state.provinces[to];
  if (!goal || !state.provinces[from] || !canEnter(goal)) return null;

  // Heuristik: avstånd × lägsta möjliga kostnad per avståndsenhet. Kartenheter är godtyckliga,
  // så vi håller den låg (admissible) genom en liten faktor.
  const h = (id: ProvinceId) => {
    const p = state.provinces[id]!;
    return Math.hypot(p.x - goal.x, p.y - goal.y) * 0.01;
  };

  const g = new Map<ProvinceId, number>([[from, 0]]);
  const cameFrom = new Map<ProvinceId, ProvinceId>();
  // Enkel öppen lista; provinsgrafen är liten nog. Byts mot binär heap vid behov.
  const open = new Set<ProvinceId>([from]);

  while (open.size > 0) {
    let current: ProvinceId | undefined;
    let best = Infinity;
    for (const id of open) {
      const f = g.get(id)! + h(id);
      // Tie-break på id för determinism.
      if (f < best || (f === best && current !== undefined && id < current)) {
        best = f;
        current = id;
      }
    }
    if (current === undefined) break;
    if (current === to) {
      const path: ProvinceId[] = [];
      let c: ProvinceId | undefined = to;
      while (c !== undefined && c !== from) {
        path.unshift(c);
        c = cameFrom.get(c);
      }
      return path;
    }
    open.delete(current);
    const cur = state.provinces[current]!;
    for (const nId of cur.neighbors) {
      const n = state.provinces[nId];
      if (!n || !canEnter(n)) continue;
      const tentative = g.get(current)! + moveCostHours(n);
      if (tentative < (g.get(nId) ?? Infinity)) {
        g.set(nId, tentative);
        cameFrom.set(nId, current);
        open.add(nId);
      }
    }
  }
  return null;
}
