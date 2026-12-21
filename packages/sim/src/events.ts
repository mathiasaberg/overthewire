/**
 * Event-motorn. Events är data (YAML i packages/data) och utvärderas en gång per speldag.
 *
 * - Ett event avfyras för varje nation i `fire_for` när villkoret är uppfyllt, efter en slumpad
 *   väntetid (mean time to happen). Varje event avfyras högst en gång per nation.
 * - Spelas nationen av en människa hamnar eventet i `pendingEvents` tills spelaren väljer,
 *   eller tills tidsfristen gått ut – då väljer AI:n.
 * - AI:n väljer det historiska alternativet om "Historisk AI" är på, annars slumpat
 *   enligt `ai_weight` (oftast det historiska).
 */
import { shiftPolicy } from "./policy.js";
import { atWar } from "./diplomacy.js";
import { addMember, declareWar, factionOf, hasGuarantee, neutralityOf, pactBetween, removeMember, setNeutrality } from "./factions.js";
import { afterTerritoryChange, annexNation } from "./peace.js";
import { nextRandom } from "./rng.js";
import type { Condition, Effect, EventDef, GameState, NationTag, PendingEvent } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Så lång tid en spelare har på sig att välja (speltimmar). */
export const EVENT_DEADLINE_HOURS = 14 * 24;

export function checkCondition(state: GameState, c: Condition, startDate: string): boolean {
  if ("all" in c) return c.all.every((x) => checkCondition(state, x, startDate));
  if ("any" in c) return c.any.some((x) => checkCondition(state, x, startDate));
  if ("not" in c) return !checkCondition(state, c.not, startDate);
  if ("date_after" in c) {
    const ms = Date.parse(`${startDate}T00:00:00Z`) + state.tick * 3_600_000;
    return ms >= Date.parse(`${c.date_after}T00:00:00Z`);
  }
  if ("flag" in c) return !!state.flags[c.flag];
  if ("controls" in c) return state.provinces[c.controls.province]?.controller === c.controls.nation;
  if ("at_war" in c) return atWar(state, c.at_war.a, c.at_war.b);
  if ("event_fired" in c) return Object.keys(state.firedEvents).some((k) => k.startsWith(`${c.event_fired}:`));
  if ("in_faction" in c) return factionOf(state, c.in_faction.nation)?.id === c.in_faction.faction;
  if ("neutrality_below" in c) return neutralityOf(state, c.neutrality_below.nation) <= c.neutrality_below.max;
  return false;
}

function applyEffect(state: GameState, nation: NationTag, e: Effect, events: SimEvent[]) {
  if ("set_flag" in e) {
    state.flags[e.set_flag] = true;
  } else if ("declare_war" in e) {
    // Utan neutralitetskrav, men med kallelser till fraktionskamrater.
    declareWar(state, e.declare_war.attacker, e.declare_war.defender, events, !!e.declare_war.no_calls);
  } else if ("transfer_province" in e) {
    const p = state.provinces[e.transfer_province.province];
    if (p) {
      const from = p.owner;
      p.owner = e.transfer_province.to;
      p.controller = e.transfer_province.to;
      events.push({ type: "provinceTransferred", province: p.id, from, to: p.owner });
      afterTerritoryChange(state); // trupper som inte längre får stå där flyttas hem
    }
  } else if ("annex" in e) {
    annexNation(state, e.annex.nation, e.annex.by, events);
  } else if ("allow_offensive" in e) {
    const { nation: n, against } = e.allow_offensive;
    state.aiHold = (state.aiHold ?? []).filter((h) => !(h.nation === n && h.against === against));
  } else if ("add_synthetic_oil" in e) {
    const econ = state.economy?.[e.add_synthetic_oil.nation];
    if (econ) econ.syntheticOil = (econ.syntheticOil ?? 0) + e.add_synthetic_oil.amount;
  } else if ("add_synthetic_rare" in e) {
    const econ = state.economy?.[e.add_synthetic_rare.nation];
    if (econ) econ.syntheticRare = (econ.syntheticRare ?? 0) + e.add_synthetic_rare.amount;
  } else if ("set_mobilization" in e) {
    const econ = state.economy?.[e.set_mobilization.nation];
    if (econ) econ.mobilization = e.set_mobilization.law;
  } else if ("hold_offensive" in e) {
    const { nation: n, against, firm, defensive } = e.hold_offensive;
    state.aiHold = (state.aiHold ?? []).filter((h) => !(h.nation === n && h.against === against));
    state.aiHold.push({ nation: n, against, ...(firm ? { firm: true } : {}), ...(defensive ? { defensive: true } : {}) });
  } else if ("join_faction" in e) {
    addMember(state, e.join_faction.nation, e.join_faction.faction, events);
  } else if ("leave_faction" in e) {
    removeMember(state, e.leave_faction.nation, events, "left");
  } else if ("policy" in e) {
    shiftPolicy(state, e.policy.nation, e.policy.slider, e.policy.amount, events);
  } else if ("set_neutrality" in e) {
    setNeutrality(state, e.set_neutrality.nation, e.set_neutrality.value);
  } else if ("add_neutrality" in e) {
    setNeutrality(state, e.add_neutrality.nation, neutralityOf(state, e.add_neutrality.nation) + e.add_neutrality.amount);
  } else if ("casus_belli" in e) {
    const { nation: n, against } = e.casus_belli;
    if (!state.casusBelli?.some(([a, b]) => a === n && b === against)) (state.casusBelli ??= []).push([n, against]);
  } else if ("non_aggression_pact" in e) {
    const { a, b } = e.non_aggression_pact;
    if (a !== b && !pactBetween(state, a, b)) (state.pacts ??= []).push(a < b ? { a, b } : { a: b, b: a });
  } else if ("end_pact" in e) {
    const { a, b } = e.end_pact;
    if (state.pacts) state.pacts = state.pacts.filter((p) => !((p.a === a && p.b === b) || (p.a === b && p.b === a)));
  } else if ("guarantee" in e) {
    const { guarantor, target } = e.guarantee;
    if (!hasGuarantee(state, guarantor, target)) (state.guarantees ??= []).push([guarantor, target]);
  } else if ("end_guarantee" in e) {
    const { guarantor, target } = e.end_guarantee;
    if (state.guarantees) state.guarantees = state.guarantees.filter(([g, t]) => !(g === guarantor && t === target));
  } else if ("grant_access" in e) {
    const { guest, host } = e.grant_access;
    if (guest !== host && !state.access?.some(([g, h]) => g === guest && h === host)) (state.access ??= []).push([guest, host]);
  } else if ("revoke_access" in e) {
    const { guest, host } = e.revoke_access;
    if (state.access) state.access = state.access.filter(([g, h]) => !(g === guest && h === host));
    afterTerritoryChange(state);
  } else if ("fire_event" in e) {
    const def = state.events.find((d) => d.id === e.fire_event);
    if (def) for (const n of def.fire_for) fireEvent(state, def, n, events);
  }
  void nation;
}

function fireEvent(state: GameState, def: EventDef, nation: NationTag, events: SimEvent[]) {
  const key = `${def.id}:${nation}`;
  if (state.firedEvents[key] !== undefined || state.capitulated.includes(nation)) return;
  state.firedEvents[key] = state.tick;
  const pending: PendingEvent = {
    key,
    eventId: def.id,
    nation,
    firedTick: state.tick,
    deadlineTick: state.tick + EVENT_DEADLINE_HOURS,
  };
  events.push({ type: "eventFired", key, eventId: def.id, nation });
  if (state.humanNations.includes(nation)) {
    state.pendingEvents.push(pending);
  } else {
    resolveEvent(state, pending, aiChoice(state, def), events);
  }
}

function aiChoice(state: GameState, def: EventDef): string {
  if (state.settings.historicalAI) {
    const historical = def.options.find((o) => o.historical);
    if (historical) return historical.id;
  }
  const total = def.options.reduce((s, o) => s + Math.max(0, o.ai_weight), 0);
  if (total <= 0) return def.options[0]!.id;
  let r = nextRandom(state) * total;
  for (const o of def.options) {
    r -= Math.max(0, o.ai_weight);
    if (r <= 0) return o.id;
  }
  return def.options[def.options.length - 1]!.id;
}

function resolveEvent(state: GameState, pending: PendingEvent, optionId: string, events: SimEvent[]) {
  const def = state.events.find((d) => d.id === pending.eventId);
  const option = def?.options.find((o) => o.id === optionId);
  state.pendingEvents = state.pendingEvents.filter((p) => p.key !== pending.key);
  if (!def || !option) return;
  events.push({ type: "eventResolved", key: pending.key, eventId: def.id, nation: pending.nation, option: option.id });
  for (const e of option.effects) applyEffect(state, pending.nation, e, events);
}

/** En spelare väljer ett alternativ. Returnerar ett felmeddelande (engelska) eller null. */
export function chooseEventOption(state: GameState, issuer: NationTag, key: string, optionId: string, events: SimEvent[]): string | null {
  const pending = state.pendingEvents.find((p) => p.key === key);
  if (!pending) return "That event is no longer pending";
  if (pending.nation !== issuer) return "That event is not yours";
  const def = state.events.find((d) => d.id === pending.eventId);
  if (!def?.options.some((o) => o.id === optionId)) return "Unknown option";
  resolveEvent(state, pending, optionId, events);
  return null;
}

/** Utvärderar events. Anropas varje timme; villkor kontrolleras en gång per speldag. */
export function processEvents(state: GameState, events: SimEvent[], newDay: boolean) {
  // Utgångna val → AI väljer. Även om spelaren har lämnat.
  for (const p of [...state.pendingEvents]) {
    const def = state.events.find((d) => d.id === p.eventId);
    if (!def) continue;
    if (state.tick >= p.deadlineTick || !state.humanNations.includes(p.nation)) {
      resolveEvent(state, p, aiChoice(state, def), events);
    }
  }
  if (!newDay) return;
  for (const def of state.events) {
    for (const nation of def.fire_for) {
      if (state.firedEvents[`${def.id}:${nation}`] !== undefined) continue;
      if (!state.nations[nation] || state.capitulated.includes(nation)) continue;
      if (!checkCondition(state, def.trigger, state.startDate)) continue;
      const mtth = def.mean_time_to_happen_days;
      // Sannolikhet per dag så att medelväntetiden blir mtth dagar.
      if (mtth <= 0 || nextRandom(state) < 1 / mtth) fireEvent(state, def, nation, events);
    }
  }
}
