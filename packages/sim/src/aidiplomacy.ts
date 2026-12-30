/**
 * AI:ns diplomati (plan/design-ai.md § 3 steg 5). En gång i veckan för nationer utan spelare.
 *
 * - **Expeditionsstyrkor:** en nation i krig vars divisioner saknar landväg till fronten och som
 *   inte själv kan skeppa dem (lastförmåga under en division) lånar ut dem till den partner
 *   (fraktion, herre eller lydstat) i krig mot samma fiende som har störst lastförmåga – som
 *   Kanadas, Australiens och Nya Zeelands divisioner under brittiskt befäl. Bara divisioner i
 *   hemlandet (inte kolonierna), LEND_SHARE av alla; resten stannar som hemförsvar. Bara om
 *   mottagaren är större och når fronten med transporter härifrån (Kanada till Storbritannien, inte Australien
 *   till Egypten: de australiska divisionerna stannar hemma). Mottagaren skeppar dem till fronten (amphibai.ts).
 * - **Ritningar:** en stormakt (minst BLUEPRINT_MIN_IC) med poäng över reserven ger varje vecka den
 *   största mindre partner som slåss mot samma fiende en ny modell av något partnern har (äldst först):
 *   Tyskland till Italien, Ungern och Rumänien, Storbritannien till Frankrike och samväldet.
 * - **Krav på territorium:** bara utan historisk AI (med historisk AI styr eventen vad AI:n vill:
 *   München, Wienskiljedomen, Bessarabien). AI:n kräver sina kärnor och anspråk när en AI-nation
 *   klart skulle säga ja enligt sin egen bedömning (minst DEMAND_MARGIN), eller av en spelare när den själv är minst
 *   DEMAND_HUMAN_RATIO gånger så stark i IC.
 * - **Militär kontroll** tar AI:n inte: den behövs bara när en spelare vill styra en AI-allierad.
 * - **Handel med spelare** sköts i trade.ts (runAITrade): en AI-nation som inte får tag på en
 *   råvara av andra AI-nationer frågar en spelare som har den över.
 */
import { giveBlueprint, lendUnits, partners } from "./cooperation.js";
import { airDistanceKm } from "./air.js";
import { atWar } from "./diplomacy.js";
import { canDock } from "./naval.js";
import { demandBlocker, demandTerritory, evaluate } from "./factions.js";
import { fleetCapacity } from "./landing.js";
import { frontDistances } from "./production.js";
import { claimableProvinces, masterOf, puppetsOf } from "./puppets.js";
import { diploCost, diploPointsOf } from "./relations.js";
import { grantBlocker, researchOf } from "./research.js";
import type { DiploRequest, GameState, NationTag, Technology } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Veckodagen och timmen då AI:n sköter diplomatin. */
const AI_DIPLO_HOUR = 9;
/** Andel av de strandade divisionerna som lånas ut. */
export const LEND_SHARE = 0.75;
/** En större makt lånar bara ut en kår (Italien 1941 gav annars bort tre fjärdedelar av sin armé). */
const LEND_SHARE_MAJOR = 0.15;
const LEND_MAJOR_IC = 40;
/** Diplomatiska poäng som AI:n sparar (till krav) innan den ger bort ritningar. */
const BLUEPRINT_RESERVE = 30;
/** Bara nationer med minst så här mycket industri ger bort ritningar (stormakterna). */
const BLUEPRINT_MIN_IC = 50;
/** Ett krav mot en spelare ställs bara av den som är så här många gånger starkare i IC. */
const DEMAND_HUMAN_RATIO = 2;
/** Ett krav mot en AI-nation ställs bara när dess bedömning ger minst så här mycket (ett klart ja). */
const DEMAND_MARGIN = 30;

const enemiesOf = (state: GameState, tag: NationTag) => state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : []));
const liftOf = (state: GameState, tag: NationTag) =>
  Object.values(state.fleets ?? {}).filter((f) => f.owner === tag).reduce((n, f) => n + fleetCapacity(state, f), 0);

/** Partner: samma fraktion, herre eller lydstat. */
function partnersOf(state: GameState, tag: NationTag): NationTag[] {
  const out = new Set<NationTag>();
  for (const f of state.factions ?? []) if (f.members.includes(tag)) f.members.forEach((m) => out.add(m));
  puppetsOf(state, tag).forEach((p) => out.add(p));
  const m = masterOf(state, tag);
  if (m) out.add(m);
  out.delete(tag);
  return [...out].filter((t) => !state.capitulated.includes(t) && partners(state, tag, t)).sort();
}

export function runAIDiplomacy(state: GameState, events: SimEvent[]) {
  if (state.tick % (7 * 24) !== AI_DIPLO_HOUR) return;
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.humanNations.includes(tag) || state.capitulated.includes(tag)) continue;
    lendStranded(state, tag, events);
    shareBlueprint(state, tag, events);
    if (state.settings?.historicalAI === false) demandClaims(state, tag, events);
  }
}

/** Expeditionsstyrkor: divisioner som inte når fronten och inte kan skeppas lånas till en partner. */
function lendStranded(state: GameState, tag: NationTag, events: SimEvent[]) {
  const enemies = enemiesOf(state, tag);
  if (enemies.length === 0 || liftOf(state, tag) >= 1) return;
  const toFront = frontDistances(state, tag);
  const fighting = new Set<string>();
  for (const b of Object.values(state.battles)) for (const id of [...b.attackers, ...b.defenders]) fighting.add(id);
  const own = Object.values(state.units)
    .filter((u) => u.owner === tag && !u.lentFrom && !u.landing && !u.airdrop && !fighting.has(u.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  // Bara från hemlandet: kolonialgarnisonerna (Kongo, Nederländska Ostindien) stannar.
  const stranded = own.filter((u) => {
    const p = state.provinces[u.location];
    return !toFront.has(u.location) && p?.owner === tag && !p.colonial;
  });
  if (stranded.length === 0) return;
  // Mottagaren: en partner i krig mot samma fiende som kan skeppa (störst lastförmåga).
  const ic = (t: NationTag) => state.economy?.[t]?.ic ?? 0;
  const to = partnersOf(state, tag)
    // Till en större partner (dominionerna till Storbritannien), inte tvärtom: Ostpreussens
    // garnison lånas inte ut till Francos Spanien.
    .filter((p) => enemies.some((e) => atWar(state, p, e)) && ic(p) > ic(tag))
    .map((p) => ({ p, lift: liftOf(state, p) }))
    .filter((x) => x.lift >= 1)
    .sort((a, b) => b.lift - a.lift || a.p.localeCompare(b.p))[0]?.p;
  if (!to) return;
  // Bara om mottagaren kan skeppa dem till fronten: en hamn med landväg till dess front inom
  // transporternas räckvidd från en egen hamn (Halifax–Storbritannien, inte Sydney–Egypten).
  const range = state.shipTypes?.transport?.range ?? 0;
  const theirFront = frontDistances(state, to);
  const homePorts = Object.keys(state.provinces).filter((id) => state.provinces[id]!.navalBase && state.provinces[id]!.controller === tag);
  const docks = [...theirFront.keys()].filter((id) => canDock(state, to, id));
  if (!homePorts.some((h) => docks.some((d) => airDistanceKm(state, h, d) <= range))) return;
  // Hemförsvaret räknas på alla egna divisioner som inte redan är utlånade (fast andel).
  const lent = Object.values(state.units).filter((u) => u.lentFrom === tag).length;
  const share = ic(tag) >= LEND_MAJOR_IC ? LEND_SHARE_MAJOR : LEND_SHARE;
  // Hemförsvaret räknas på hela armén, så att utlåningen inte fortsätter vecka efter vecka.
  const lend = stranded.slice(0, Math.max(0, Math.floor((own.length + lent) * share) - (ic(tag) >= LEND_MAJOR_IC ? lent : 0)));
  if (lend.length) lendUnits(state, tag, to, lend.map((u) => u.id), events);
}

/** Ritningar: en teknik i veckan till en partner som slåss mot samma fiende. */
function shareBlueprint(state: GameState, tag: NationTag, events: SimEvent[]) {
  const enemies = enemiesOf(state, tag);
  if (enemies.length === 0 || !state.technologies) return;
  if (diploPointsOf(state, tag) < diploCost(state, tag, "blueprint") + BLUEPRINT_RESERVE) return;
  const done = researchOf(state, tag).done;
  if (done.length === 0) return;
  // Den största partnern först (Italien före Ungern), och bara tekniker som ger partnern en ny
  // modell av något den har: annars skulle tekniken spridas i kedja mellan småstaterna.
  const ic = (t: NationTag) => state.economy?.[t]?.ic ?? 0;
  if (ic(tag) < BLUEPRINT_MIN_IC) return;
  for (const p of partnersOf(state, tag).sort((a, b) => ic(b) - ic(a) || a.localeCompare(b))) {
    // Den starkare hjälper den svagare (Sovjet 1941 fick vapen genom lån och uthyrning, inte ritningar).
    if (!enemies.some((e) => atWar(state, p, e)) || ic(p) >= ic(tag)) continue;
    const owned = new Set<string>();
    for (const u of Object.values(state.units)) if (u.owner === p) owned.add(u.type);
    for (const w of Object.values(state.wings ?? {})) if (w.owner === p) owned.add(w.type);
    for (const f of Object.values(state.fleets ?? {})) if (f.owner === p) for (const sh of f.ships) owned.add(sh.type);
    const useful = (t: Technology) =>
      !!t.model && t.effects.some((e) => ("units" in e && e.units !== "all" ? e.units : "ships" in e ? e.ships : "air" in e ? e.air : []).some((x) => owned.has(x)));
    const options = done
      .map((id) => state.technologies![id]!)
      .filter((t) => t && useful(t) && grantBlocker(state, p, t.id) === null)
      .sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1));
    if (options.length && giveBlueprint(state, tag, p, options[0]!.id, events) === null) return;
  }
}

/** Krav på kärnor och anspråk när läget är gynnsamt (bara utan historisk AI). */
function demandClaims(state: GameState, tag: NationTag, events: SimEvent[]) {
  if (diploPointsOf(state, tag) < diploCost(state, tag, "demand")) return;
  const targets = new Set<NationTag>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag && (p.core === tag || p.claims?.includes(tag))) targets.add(p.owner);
  }
  const ic = (t: NationTag) => state.economy?.[t]?.ic ?? 0;
  for (const target of [...targets].sort()) {
    if (demandBlocker(state, tag, target) !== null) continue;
    if (state.humanNations.includes(target)) {
      if (ic(tag) < DEMAND_HUMAN_RATIO * Math.max(1, ic(target))) continue;
    } else {
      const provinces = claimableProvinces(state, tag, target);
      const probe = { id: "probe", kind: "demand", from: tag, to: target, faction: "", provinces, createdTick: state.tick, expiresTick: state.tick } as DiploRequest;
      if (evaluate(state, probe).score < DEMAND_MARGIN) continue;
    }
    if (demandTerritory(state, tag, target, events) === null) return;
  }
}
