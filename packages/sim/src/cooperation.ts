/**
 * Samarbete mellan allierade (design-diplomati-2, steg 4):
 *
 * - **Expeditionsstyrkor:** en nation lånar ut divisioner till en allierad (samma fraktion, eller
 *   herre och lydstat). Mottagaren blir ägare: den styr, försörjer och fyller på divisionerna
 *   (AI eller spelare). `unit.lentFrom` minns långivaren, som kan kalla hem dem när de inte strider.
 *   De går hem av sig själva om alliansen upphör eller mottagaren utplånas.
 * - **Militär kontroll:** fraktionsledaren (eller en herre över sin lydstat) tar befälet över en
 *   AI-styrd medlems divisioner, flottor och flyg. Ordrarna utförs i medlemmens namn; AI:n sköter
 *   fortfarande dess produktion, forskning och diplomati. Upphör när medlemmen lämnar, får en
 *   spelare, eller ledaren inte längre är en spelare.
 * - **Ritningar:** ge en allierad en teknik man har (10 poäng, den får den klar direkt), eller be om
 *   en (10 poäng, förfrågan som AI:n bedömer; factions.ts).
 */
import { allied, factionOf } from "./factions.js";
import { detach } from "./leaders.js";
import { afterTerritoryChange } from "./peace.js";
import { masterOf } from "./puppets.js";
import { diploCostBlocker, payDiplo } from "./relations.js";
import { grantBlocker, grantTech, nationModel, researchOf } from "./research.js";
import type { GameState, NationTag, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

const name = (state: GameState, t: NationTag) => state.nations[t]?.name ?? t;
const alive = (state: GameState, t: NationTag) => !!state.nations[t] && !state.capitulated.includes(t);

/** Samma fraktion, eller herre och lydstat. */
export function partners(state: GameState, a: NationTag, b: NationTag): boolean {
  return a !== b && (allied(state, a, b) || masterOf(state, a) === b || masterOf(state, b) === a);
}

function inBattle(state: GameState, id: UnitId): boolean {
  return Object.values(state.battles).some((b) => b.attackers.includes(id) || b.defenders.includes(id));
}

// --- Expeditionsstyrkor ---------------------------------------------------------------------------

export function lendBlocker(state: GameState, issuer: NationTag, to: NationTag, unitIds: UnitId[]): string | null {
  if (!alive(state, to) || to === issuer) return "Unknown nation";
  if (!partners(state, issuer, to)) return "Only allies and puppets can receive expeditionary forces";
  if (unitIds.length === 0) return "No divisions selected";
  for (const id of unitIds) {
    const u = state.units[id];
    if (!u || u.owner !== issuer) return "That division is not yours";
    if (u.lentFrom) return `${u.name} is on loan from ${name(state, u.lentFrom)}`;
    if (u.landing || u.airdrop) return `${u.name} is in transit`;
    if (inBattle(state, id)) return `${u.name} is in combat`;
    const c = state.provinces[u.location]?.controller;
    if (!c || !(c === issuer || c === to || allied(state, to, c))) return `${u.name} must stand on friendly ground`;
  }
  return null;
}

/** Order: låna ut divisioner till en allierad. */
export function lendUnits(state: GameState, issuer: NationTag, to: NationTag, unitIds: UnitId[], events: SimEvent[]): string | null {
  const err = lendBlocker(state, issuer, to, unitIds);
  if (err) return err;
  detach(state, unitIds);
  for (const id of unitIds) {
    const u = state.units[id]!;
    // Behåll långivarens modell (mottagaren uppgraderar efter sin egen nivå).
    u.model ??= nationModel(state, issuer, u.type);
    u.owner = to;
    u.lentFrom = issuer;
    u.path = [];
    u.progress = 0;
    delete u.waitUntil;
  }
  events.push({ type: "unitsLent", from: issuer, to, count: unitIds.length });
  return null;
}

export function recallBlocker(state: GameState, issuer: NationTag, unitIds: UnitId[]): string | null {
  if (unitIds.length === 0) return "No divisions selected";
  for (const id of unitIds) {
    const u = state.units[id];
    if (!u || u.lentFrom !== issuer) return "That division is not on loan from you";
    if (u.landing || u.airdrop) return `${u.name} is in transit`;
    if (inBattle(state, id)) return `${u.name} is in combat`;
  }
  return null;
}

function giveBack(state: GameState, ids: UnitId[]) {
  detach(state, ids);
  for (const id of ids) {
    const u = state.units[id]!;
    u.owner = u.lentFrom!;
    delete u.lentFrom;
    delete u.volunteer;
    u.path = [];
    u.progress = 0;
    delete u.waitUntil;
  }
}

/** Order: kalla hem utlånade divisioner. */
export function recallUnits(state: GameState, issuer: NationTag, unitIds: UnitId[], events: SimEvent[]): string | null {
  const err = recallBlocker(state, issuer, unitIds);
  if (err) return err;
  const to = state.units[unitIds[0]!]!.owner;
  giveBack(state, unitIds);
  events.push({ type: "unitsRecalled", from: issuer, to, count: unitIds.length });
  return null;
}

/** Utlånade divisioner hos `tag` går hem (anropas innan `tag` utplånas). */
export function returnLentUnits(state: GameState, tag: NationTag) {
  const ids = Object.keys(state.units)
    .sort()
    .filter((id) => {
      const u = state.units[id]!;
      return u.owner === tag && u.lentFrom && alive(state, u.lentFrom);
    });
  if (ids.length) giveBack(state, ids);
}

// --- Militär kontroll -----------------------------------------------------------------------------

/** Får `issuer` ge order till `owner`s divisioner, flottor och flyg? */
export function canCommand(state: GameState, issuer: NationTag, owner: NationTag): boolean {
  return owner === issuer || state.militaryControl?.[owner] === issuer;
}

/** Ska AI:n sköta nationens krigsmakt? Inte för spelare, utplånade, eller under en spelares kontroll. */
export function militaryAI(state: GameState, tag: NationTag): boolean {
  if (state.humanNations.includes(tag) || state.capitulated.includes(tag)) return false;
  const c = state.militaryControl?.[tag];
  return !c || !state.humanNations.includes(c);
}

function mayControl(state: GameState, issuer: NationTag, target: NationTag): boolean {
  const f = factionOf(state, issuer);
  return (f?.leader === issuer && f.members.includes(target)) || masterOf(state, target) === issuer;
}

export function controlBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (!alive(state, target) || target === issuer) return "Unknown nation";
  if (state.humanNations.includes(target)) return `${name(state, target)} is played by someone else`;
  if (!mayControl(state, issuer, target)) return "Only the faction leader (or a puppet's master) can take military control";
  const c = state.militaryControl?.[target];
  if (c) return c === issuer ? "Already under your control" : `Under ${name(state, c)}'s control`;
  return null;
}

/** Order: ta befälet över en AI-allierads krigsmakt. */
export function takeControl(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = controlBlocker(state, issuer, target);
  if (err) return err;
  (state.militaryControl ??= {})[target] = issuer;
  events.push({ type: "controlChanged", nation: target, controller: issuer });
  return null;
}

/** Order: lämna tillbaka befälet. */
export function releaseControl(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  if (state.militaryControl?.[target] !== issuer) return "You do not control their forces";
  delete state.militaryControl[target];
  events.push({ type: "controlChanged", nation: target, controller: null });
  return null;
}

// --- Ritningar ------------------------------------------------------------------------------------

export function giveBlueprintBlocker(state: GameState, issuer: NationTag, target: NationTag, tech: string): string | null {
  if (!alive(state, target) || target === issuer) return "Unknown nation";
  if (!partners(state, issuer, target)) return "Only allies and puppets can share blueprints";
  if (!researchOf(state, issuer).done.includes(tech)) return "You do not have that technology";
  return grantBlocker(state, target, tech) ?? diploCostBlocker(state, issuer, null, "blueprint");
}

/** Order: ge en allierad en ritning. Den får tekniken klar direkt. */
export function giveBlueprint(state: GameState, issuer: NationTag, target: NationTag, tech: string, events: SimEvent[]): string | null {
  const err = giveBlueprintBlocker(state, issuer, target, tech);
  if (err) return err;
  payDiplo(state, issuer, null, "blueprint");
  grantTech(state, target, tech, events);
  events.push({ type: "blueprintGiven", from: issuer, to: target, tech });
  return null;
}

// --- Daglig upprensning ---------------------------------------------------------------------------

/** Lån och kontroll som inte längre gäller upphör (anropas en gång per dag). */
export function dailyCooperation(state: GameState, events: SimEvent[]) {
  let moved = false;
  const back: UnitId[] = [];
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    if (!u.lentFrom) continue;
    if (!alive(state, u.lentFrom)) delete u.lentFrom; // långivaren finns inte längre: divisionen stannar
    // Frivilliga stannar utan allians så länge mottagaren är i krig.
    else if (u.volunteer && state.wars.some(([a, b]) => a === u.owner || b === u.owner)) continue;
    else if (!partners(state, u.lentFrom, u.owner) && !u.landing && !u.airdrop) back.push(id);
  }
  if (back.length) {
    const byPair = new Map<string, number>();
    for (const id of back) {
      const u = state.units[id]!;
      const k = `${u.lentFrom}|${u.owner}`;
      byPair.set(k, (byPair.get(k) ?? 0) + 1);
    }
    giveBack(state, back);
    for (const [k, count] of byPair) {
      const [from, to] = k.split("|") as [NationTag, NationTag];
      events.push({ type: "unitsRecalled", from, to, count });
    }
    moved = true;
  }
  for (const [target, c] of Object.entries(state.militaryControl ?? {})) {
    if (!alive(state, target) || state.humanNations.includes(target) || !state.humanNations.includes(c) || !mayControl(state, c, target)) {
      delete state.militaryControl![target];
      events.push({ type: "controlChanged", nation: target, controller: null });
    }
  }
  if (moved) afterTerritoryChange(state);
}
