/**
 * Kapitulation. Nationens styrka mäts i provinsvärde (1 per kärnprovins, 0,25 per koloni,
 * plus segerpoäng, se provinceValue). En nation ger upp när
 * - huvudstaden är ockuperad och den kontrollerar mindre än 35 % av värdet av sitt land, eller
 * - den kontrollerar mindre än 15 % av värdet även om huvudstaden står kvar (sammanbrott).
 *
 * Kapitulation är annektering genom erövring:
 * - Provinser som fortfarande kontrolleras av nationen tas över av den fiende som står
 *   närmast (räknat i steg genom landet), så att landet delas längs fronterna.
 * - Behåller nationen land som ingen ockupant når över land (kolonier över havet, minst
 *   ARMISTICE_MIN_VALUE) blir det i stället vapenstillestånd: fred, ockupanterna behåller
 *   hemlandet, och nationen lever vidare som neutral med resten (Vichyfrankrike).
 * - Varje ockupant blir ägare till det den håller. Land som nationen själv ockuperade
 *   lämnas tillbaka till ägarna.
 * - Nationen upphör: krigen med den tar slut och dess enheter upplöses.
 */
import { dissentCapitulation } from "./dissent.js";
import { atWar } from "./diplomacy.js";
import { factionOf, removeMember, setNeutrality } from "./factions.js";
import { masterOf } from "./puppets.js";
import { afterTerritoryChange, eliminateNation, heldValue, knockedOutStatus, ownedValue, provinceValue, signPeace, withLedger } from "./peace.js";
import { detach } from "./leaders.js";
import type { GameState, NationTag } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Under denna andel av provinsvärdet (med fallen huvudstad) kapitulerar man. */
export const CAPITULATION_THRESHOLD = 0.35;
/** Under denna andel kapitulerar man även med huvudstaden kvar. */
export const COLLAPSE_THRESHOLD = 0.15;

/** Gränsen för en nation som måste slås ut innan den ger upp (peace.ts: knockedOutStatus). */
export const LAST_STAND_THRESHOLD = 0.03;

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
  // Med värdeliggaren påslagen (peace.ts: withLedger) utan ett varv över alla provinser.
  const owned = ownedValue(state, tag);
  const held = heldValue(state, tag, tag);
  // Den ursprungliga huvudstaden räknas, också när regeringen flyttat (events.ts: maintainCapitals):
  // Frankrike ger upp när Paris och två tredjedelar av landet är borta, fast regeringen sitter i Bordeaux.
  const cap = state.nations[tag]?.homeCapital ?? state.nations[tag]?.capital;
  const capitalLost = !!cap && state.provinces[cap]?.controller !== tag;
  // Missnöjet höjer gränsen: ett trött folk ger upp tidigare (dissent.ts).
  // I ett inbördeskrig slåss man till sista provinsen (Madrid 1936: regeringen flyttade till
  // Valencia); bara sammanbrottsgränsen gäller.
  const civil = !!state.civilWars?.some(([a, b]) => a === tag || b === tag);
  // En nation som först måste slås ut (Sovjet) ger inte upp för att huvudstaden faller: den söker
  // fred när den är utslagen (peace.ts) eller slåss vidare tills den bryter samman.
  const ko = knockedOutStatus(state, tag);
  const holdsOut = !!ko;
  // Innan den är utslagen (Leningrad håller ut) ger den inte upp alls så länge något land finns kvar.
  if (ko && !ko.done) return { held, owned, share: owned > 0 ? held / owned : 1, capitalLost, threshold: LAST_STAND_THRESHOLD };
  const threshold = (capitalLost && !civil && !holdsOut ? CAPITULATION_THRESHOLD : COLLAPSE_THRESHOLD) + dissentCapitulation(state, tag);
  return { held, owned, share: owned > 0 ? held / owned : 1, capitalLost, threshold };
}

export function checkCapitulations(state: GameState, events: SimEvent[]) {
  // Värdeliggaren (peace.ts) gäller bara medan ingen kapitulerar: hitta nästa i tur med den, och
  // låt kapitulationen (som ändrar ägarskap) gå utan den. Samma ordning som förut (efter tagg).
  let from = "";
  for (;;) {
    const next = withLedger(state, () =>
      Object.keys(state.nations).sort().find((tag) => {
        if (tag <= from) return false;
        const nation = state.nations[tag]!;
        if (!nation.capital || state.capitulated.includes(tag)) return false;
        if (!state.wars.some(([a, b]) => a === tag || b === tag)) return false;
        const st = capitulationStatus(state, tag);
        return st.owned > 0 && st.share < st.threshold;
      }),
    );
    if (!next) return;
    capitulate(state, next, events);
    from = next;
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
  // Vapenstillestånd i stället för kapitulation när nationen behåller land som ingen ockupant når
  // över land (kolonierna över havet): den sluter fred, ockupanterna behåller det de håller och
  // resten av hemlandet, och den lever vidare som neutral med imperiet (Vichyfrankrike 1940). Förr
  // fick Tyskland hela det franska imperiet och skeppade ett 60-tal divisioner till Afrika och
  // Sydamerika i stället för österut.
  const rump = Object.keys(state.provinces).filter((id) => {
    const p = state.provinces[id]!;
    // Erövrat land räknas inte (Tyskland levde annars vidare i det ockuperade Norge 1943).
    return p.owner === tag && p.controller === tag && !nearest.has(id) && (p.core === undefined || p.core === tag);
  });
  const rumpValue = rump.reduce((v, id) => v + provinceValue(state, state.provinces[id]!), 0);
  // Tyskland kapitulerar helt: inget vapenstillestånd med en rest av landet. En lydstat förhandlar
  // inte själv: dess rest går samma väg som resten.
  if (main && !masterOf(state, tag) && !state.nations[tag]?.peaceRule?.surrenderOnly && rump.length && rumpValue >= ARMISTICE_MIN_VALUE) {
    armistice(state, tag, nearest, rump, events);
    return;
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

/** Värdet (provinceValue) av det oåtkomliga landet som räcker för ett vapenstillestånd. */
export const ARMISTICE_MIN_VALUE = 3;

/** Vapenstillestånd (se capitulate): fred med alla fiender, nationen behåller `rump`. */
function armistice(state: GameState, tag: NationTag, nearest: Map<string, NationTag>, rump: string[], events: SimEvent[]) {
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.controller === tag && p.owner !== tag) p.controller = p.owner;
    else if (p.owner === tag && p.controller !== tag) p.owner = p.controller;
    else if (p.owner === tag && nearest.has(id)) p.owner = p.controller = nearest.get(id)!;
  }
  if (factionOf(state, tag)) removeMember(state, tag, events, "separatePeace");
  const foes = state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])).sort();
  for (const foe of foes) signPeace(state, { from: foe, to: tag, demands: [], concessions: [] }, events);
  // Ny huvudstad: den värdefullaste provinsen som är kvar.
  const n = state.nations[tag]!;
  n.homeCapital = undefined;
  n.capital = [...rump].sort((a, b) => provinceValue(state, state.provinces[b]!) - provinceValue(state, state.provinces[a]!) || a.localeCompare(b))[0];
  setNeutrality(state, tag, 85);
  // Samma utfall som lägeseventet om en vapenstilleståndsregering (events/situations.yaml), så
  // att events som väntar på det (Indokina, Aufmarsch Ost) ser det.
  (state.eventChoices ??= {})[`armistice_government:${tag}`] = "armistice";
  events.push({ type: "armistice", nation: tag });
  afterTerritoryChange(state);
}

/** Nationens divisioner i hemlandet utöver `keep` upplöses (krigsfångar; arbetskraften är förlorad). */
export function disbandAtHome(state: GameState, tag: NationTag, keep: number) {
  const home = Object.values(state.units)
    .filter((u) => u.owner === tag && state.provinces[u.location] && !state.provinces[u.location]!.colonial)
    .sort((a, b) => b.strength - a.strength || (a.id < b.id ? -1 : 1));
  const gone = home.slice(keep).map((u) => u.id);
  detach(state, gone);
  for (const id of gone) delete state.units[id];
}

/**
 * Vapenstillestånd med demarkationslinje (händelsen The Armistice at Compiègne): nationen får
 * tillbaka `keep` och de kolonier som fienden höll, resten av hemlandet går till ockupanterna.
 */
export function partitionArmistice(state: GameState, tag: NationTag, by: NationTag, keep: string[], army: number, events: SimEvent[]) {
  if (!state.nations[tag] || !atWar(state, tag, by)) return;
  disbandAtHome(state, tag, army);
  const free = new Set(keep.filter((id) => state.provinces[id]?.owner === tag));
  const ceded = new Map<string, NationTag>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag) continue;
    if (free.has(p.id) || p.colonial) {
      if (atWar(state, tag, p.controller)) p.controller = tag;
    } else if (p.controller === tag) ceded.set(p.id, by);
  }
  const rump = free.size ? [...free] : Object.keys(state.provinces).filter((id) => state.provinces[id]!.owner === tag && !ceded.has(id));
  if (rump.length) armistice(state, tag, ceded, rump, events);
}
