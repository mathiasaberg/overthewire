/**
 * Kapitulation. En nation ger upp när huvudstaden är ockuperad och den kontrollerar
 * mindre än en viss andel (35 %) av sina egna provinser.
 *
 * Kapitulation är annektering genom erövring:
 * - Provinser som fortfarande kontrolleras av nationen tas över av den fiende som står
 *   närmast (räknat i steg genom landet), så att landet delas längs fronterna.
 * - Varje ockupant blir ägare till det den håller. Land som nationen själv ockuperade
 *   lämnas tillbaka till ägarna.
 * - Nationen upphör: krigen med den tar slut och dess enheter upplöses.
 */
import { atWar } from "./diplomacy.js";
import { afterTerritoryChange, eliminateNation } from "./peace.js";
import type { GameState, NationTag } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Under denna andel kontrollerade egna provinser (med fallen huvudstad) kapitulerar man. */
export const CAPITULATION_THRESHOLD = 0.35;

export function checkCapitulations(state: GameState, events: SimEvent[]) {
  for (const tag of Object.keys(state.nations).sort()) {
    const nation = state.nations[tag]!;
    if (!nation.capital || state.capitulated.includes(tag)) continue;
    const capital = state.provinces[nation.capital];
    if (!capital || capital.controller === tag) continue;
    if (!state.wars.some(([a, b]) => a === tag || b === tag)) continue;

    const owned = Object.values(state.provinces).filter((p) => p.owner === tag);
    const held = owned.filter((p) => p.controller === tag);
    if (owned.length === 0 || held.length / owned.length >= CAPITULATION_THRESHOLD) continue;

    capitulate(state, tag, events);
  }
}

function capitulate(state: GameState, tag: NationTag, events: SimEvent[]) {
  // Vem håller mest av nationens land?
  const occupiers = new Map<NationTag, number>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner === tag && p.controller !== tag && atWar(state, tag, p.controller)) {
      occupiers.set(p.controller, (occupiers.get(p.controller) ?? 0) + 1);
    }
  }
  const main = [...occupiers.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];

  // Fördela kvarvarande provinser till närmaste ockupant (BFS från ockuperade provinser).
  const nearest = new Map<string, NationTag>();
  const queue: string[] = [];
  for (const pid of Object.keys(state.provinces).sort()) {
    const p = state.provinces[pid]!;
    if (p.owner === tag && p.controller !== tag && atWar(state, tag, p.controller)) {
      nearest.set(pid, p.controller);
      queue.push(pid);
    }
  }
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of state.provinces[cur]!.neighbors) {
      const np = state.provinces[n];
      if (!np || nearest.has(n) || np.controller !== tag) continue;
      nearest.set(n, nearest.get(cur)!);
      queue.push(n);
    }
  }
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.controller === tag && p.owner !== tag) {
      p.controller = p.owner; // ockuperat land lämnas tillbaka
      continue;
    }
    if (p.controller === tag) {
      const to = nearest.get(p.id) ?? main;
      if (to) p.controller = to;
    }
    if (p.owner === tag && p.controller !== tag) {
      p.owner = p.controller;
    }
  }
  events.push({ type: "capitulated", nation: tag, to: main ?? null });
  eliminateNation(state, tag, main ?? null, events, true);
  afterTerritoryChange(state);
}
