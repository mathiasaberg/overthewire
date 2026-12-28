/**
 * Kapitulation. Nationens styrka mäts i provinsvärde (1 per kärnprovins, 0,25 per koloni,
 * plus segerpoäng, se provinceValue). En nation ger upp när
 * - huvudstaden är ockuperad och den kontrollerar mindre än 35 % av värdet av sitt land, eller
 * - den kontrollerar mindre än 15 % av värdet även om huvudstaden står kvar (sammanbrott).
 *
 * Kapitulation är annektering genom erövring:
 * - Provinser som fortfarande kontrolleras av nationen tas över av den fiende som står
 *   närmast (räknat i steg genom landet), så att landet delas längs fronterna. Det som ingen
 *   ockupant når över land (kolonier över havet) går till fraktionsledaren om den är i krig med
 *   segraren, annars till segraren.
 * - Varje ockupant blir ägare till det den håller. Land som nationen själv ockuperade
 *   lämnas tillbaka till ägarna.
 * - Nationen upphör: krigen med den tar slut och dess enheter upplöses.
 */
import { dissentCapitulation } from "./dissent.js";
import { atWar } from "./diplomacy.js";
import { factionOf } from "./factions.js";
import { afterTerritoryChange, eliminateNation, provinceValue } from "./peace.js";
import type { GameState, NationTag } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Under denna andel av provinsvärdet (med fallen huvudstad) kapitulerar man. */
export const CAPITULATION_THRESHOLD = 0.35;
/** Under denna andel kapitulerar man även med huvudstaden kvar. */
export const COLLAPSE_THRESHOLD = 0.15;

export interface CapitulationStatus {
  /** Värdet av det egna landet som nationen själv kontrollerar. */
  held: number;
  /** Värdet av allt nationen äger. */
  owned: number;
  /** held / owned (1 om nationen inte äger något). */
  share: number;
  capitalLost: boolean;
  /** Andelen nationen kapitulerar under just nu. */
  threshold: number;
}

/** Hur nära kapitulation en nation är. */
export function capitulationStatus(state: GameState, tag: NationTag): CapitulationStatus {
  let held = 0, owned = 0;
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag) continue;
    const v = provinceValue(state, p);
    owned += v;
    if (p.controller === tag) held += v;
  }
  const cap = state.nations[tag]?.capital;
  const capitalLost = !!cap && state.provinces[cap]?.controller !== tag;
  // Missnöjet höjer gränsen: ett trött folk ger upp tidigare (dissent.ts).
  // I ett inbördeskrig slåss man till sista provinsen (Madrid 1936: regeringen flyttade till
  // Valencia); bara sammanbrottsgränsen gäller.
  const civil = !!state.civilWars?.some(([a, b]) => a === tag || b === tag);
  const threshold = (capitalLost && !civil ? CAPITULATION_THRESHOLD : COLLAPSE_THRESHOLD) + dissentCapitulation(state, tag);
  return { held, owned, share: owned > 0 ? held / owned : 1, capitalLost, threshold };
}

export function checkCapitulations(state: GameState, events: SimEvent[]) {
  for (const tag of Object.keys(state.nations).sort()) {
    const nation = state.nations[tag]!;
    if (!nation.capital || state.capitulated.includes(tag)) continue;
    if (!state.wars.some(([a, b]) => a === tag || b === tag)) continue;
    const st = capitulationStatus(state, tag);
    if (st.owned === 0 || st.share >= st.threshold) continue;
    capitulate(state, tag, events);
  }
}

function capitulate(state: GameState, tag: NationTag, events: SimEvent[]) {
  // Vem håller mest av nationens land (efter värde, så den som tagit huvudstaden väger tungt)?
  const occupiers = new Map<NationTag, number>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner === tag && p.controller !== tag && atWar(state, tag, p.controller)) {
      occupiers.set(p.controller, (occupiers.get(p.controller) ?? 0) + provinceValue(state, p));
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
  // Det som ingen ockupant når över land (kolonierna över havet) fortsätter kriget med de allierade:
  // det går till fraktionsledaren om den är i krig med segraren (Franska Ekvatorialafrika och
  // Belgiska Kongo med de allierade 1940, Nederländska Ostindien 1940–42). Förr fick Tyskland hela
  // det franska imperiet och skeppade 40 divisioner till Sudan och Brittiska Guyana.
  const f = factionOf(state, tag);
  const heir = f && f.leader !== tag && !state.capitulated.includes(f.leader) && main && atWar(state, f.leader, main) ? f.leader : main;
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.controller === tag && p.owner !== tag) {
      p.controller = p.owner; // ockuperat land lämnas tillbaka
      continue;
    }
    if (p.controller === tag) {
      const to = nearest.get(p.id) ?? heir;
      if (to) p.controller = to;
    }
    if (p.owner === tag && p.controller !== tag) {
      p.owner = p.controller;
    }
  }
  // Segern sänker missnöjet hos alla som låg i krig med nationen (dissent.ts).
  for (const [a, b] of state.wars) {
    const foe = a === tag ? b : b === tag ? a : null;
    const econ = foe ? state.economy?.[foe] : undefined;
    if (econ) econ.victories = (econ.victories ?? 0) + 1;
  }
  events.push({ type: "capitulated", nation: tag, to: main ?? null });
  eliminateNation(state, tag, main ?? null, events, true);
  afterTerritoryChange(state);
}
