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
import { addWar, atWar } from "./diplomacy.js";
import { addMember, declareWar, factionOf, hasGuarantee, neutralityOf, pactBetween, removeMember, setNeutrality } from "./factions.js";
import { afterTerritoryChange, annexNation } from "./peace.js";
import { capitulationStatus } from "./capitulation.js";
import { changeRelation, relationOf } from "./relations.js";
import { detach } from "./leaders.js";
import { nationModel } from "./research.js";
import { deployLocation, economyOf, frontDistances } from "./production.js";
import { nextRandom } from "./rng.js";
import { addModifier } from "./modifiers.js";
import type { Condition, Effect, EventDef, GameState, NationTag, PendingEvent, ProvinceId, UnitId } from "./state.js";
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
  if ("date_before" in c) {
    const ms = Date.parse(`${startDate}T00:00:00Z`) + state.tick * 3_600_000;
    return ms < Date.parse(`${c.date_before}T00:00:00Z`);
  }
  if ("capital_lost" in c) {
    const cap = state.nations[c.capital_lost.nation]?.capital;
    return !!cap && state.provinces[cap]?.controller !== c.capital_lost.nation;
  }
  if ("territory_below" in c) {
    const st = capitulationStatus(state, c.territory_below.nation);
    return st.owned > 0 && st.share < c.territory_below.share;
  }
  if ("capitulated" in c) return state.capitulated.includes(c.capitulated.nation);
  if ("exists" in c) return nationExists(state, c.exists.nation);
  if ("at_war_any" in c) return state.wars.some(([a, b]) => a === c.at_war_any.nation || b === c.at_war_any.nation);
  if ("at_peace" in c) return !state.wars.some(([a, b]) => a === c.at_peace.nation || b === c.at_peace.nation);
  if ("controls_all" in c) return c.controls_all.provinces.every((p) => state.provinces[p]?.controller === c.controls_all.nation);
  if ("controls_count" in c) return c.controls_count.provinces.filter((p) => state.provinces[p]?.controller === c.controls_count.nation).length >= c.controls_count.min;
  if ("event_option" in c) {
    const { event, option, nation } = c.event_option;
    return Object.entries(state.eventChoices ?? {}).some(([k, v]) => v === option && (nation ? k === `${event}:${nation}` : k.startsWith(`${event}:`)));
  }
  if ("dissent_above" in c) return (state.economy[c.dissent_above.nation]?.dissent ?? 0) > c.dissent_above.value;
  if ("relation_above" in c) return relationOf(state, c.relation_above.a, c.relation_above.b) > c.relation_above.value;
  if ("relation_below" in c) return relationOf(state, c.relation_below.a, c.relation_below.b) < c.relation_below.value;
  return false;
}

/** Nationen finns: inte vilande, inte kapitulerad och äger land. */
export function nationExists(state: GameState, tag: NationTag): boolean {
  const n = state.nations[tag];
  if (!n || n.dormant || state.capitulated.includes(tag)) return false;
  return Object.values(state.provinces).some((p) => p.owner === tag);
}

/** Provinserna byter ägare (och kontroll); returnerar de som faktiskt bytte. */
function moveProvinces(state: GameState, ids: ProvinceId[], to: NationTag, events: SimEvent[]): ProvinceId[] {
  const moved: ProvinceId[] = [];
  for (const id of ids) {
    const p = state.provinces[id];
    if (!p || (p.owner === to && p.controller === to)) continue;
    const from = p.owner;
    p.owner = to;
    p.controller = to;
    moved.push(id);
    events.push({ type: "provinceTransferred", province: p.id, from, to });
  }
  return moved;
}

/** En vilande nation vaknar: huvudstaden flyttas till dess eget land om den ligger utanför. */
function wake(state: GameState, tag: NationTag) {
  const n = state.nations[tag];
  if (!n) return;
  delete n.dormant;
  if (!n.capital || state.provinces[n.capital]?.owner !== tag) {
    const own = Object.values(state.provinces).filter((p) => p.owner === tag).sort((a, b) => (b.victoryPoints ?? 0) - (a.victoryPoints ?? 0) || a.id.localeCompare(b.id));
    if (own[0]) n.capital = own[0].id;
  }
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
  } else if ("add_dissent" in e) {
    if (state.nations[e.add_dissent.nation]) {
      const econ = economyOf(state, e.add_dissent.nation);
      econ.dissent = Math.max(0, Math.min(100, (econ.dissent ?? 0) + e.add_dissent.amount));
    }
  } else if ("relations" in e) {
    changeRelation(state, e.relations.a, e.relations.b, e.relations.amount);
  } else if ("transfer_provinces" in e) {
    if (moveProvinces(state, e.transfer_provinces.provinces, e.transfer_provinces.to, events).length) afterTerritoryChange(state);
  } else if ("release_nation" in e) {
    const { nation: tag, provinces } = e.release_nation;
    moveProvinces(state, provinces, tag, events);
    wake(state, tag);
    afterTerritoryChange(state);
  } else if ("civil_war" in e) {
    civilWar(state, e.civil_war.rebel, e.civil_war.from, e.civil_war.provinces, e.civil_war.units ?? 0.5, events);
  } else if ("create_faction" in e) {
    const f = e.create_faction;
    state.factions ??= [];
    if (!state.factions.some((x) => x.id === f.id)) {
      state.factions.push({ id: f.id, name: f.name, leader: f.leader, members: [], color: f.color ?? "#5a5a5a" });
      addMember(state, f.leader, f.id, events);
      for (const m of f.members ?? []) if (m !== f.leader) addMember(state, m, f.id, events);
    }
  } else if ("expeditionary" in e) {
    sendVolunteers(state, e.expeditionary.from, e.expeditionary.to, e.expeditionary.divisions, e.expeditionary.types, events);
  } else if ("leaders_purged" in e) {
    const ids = purgeLeaders(state, e.leaders_purged);
    if (ids.length) events.push({ type: "leadersPurged", nation: e.leaders_purged.nation, leaders: ids, released: ids.filter((id) => state.leaders![id]!.purgedUntil !== undefined) });
  } else if ("sea_redeploy" in e) {
    seaRedeploy(state, e.sea_redeploy.nation, e.sea_redeploy.divisions, e.sea_redeploy.days, events);
  } else if ("modifier" in e) {
    const m = e.modifier;
    if (state.nations[m.nation]) addModifier(state, { nation: m.nation, key: m.key, amount: m.amount, days: m.days, name: m.name, ...(m.fade ? { fade: true } : {}) });
  } else if ("fire_event" in e) {
    const def = state.events.find((d) => d.id === e.fire_event);
    if (def) for (const n of def.fire_for) fireEvent(state, def, n, events);
  }
  void nation;
}

/**
 * Överskeppning (t.ex. Japans divisioner till fastlandet 1937): upp till `divisions` divisioner
 * som saknar landväg till fronten (öarna) lämnar kartan och kommer efter `days` dagar fram till
 * den egna provins som ligger närmast fronten, som tåget i railway.ts. Abstrakt sjötransport,
 * eftersom AI:n ännu inte kan sköta transportflottor (AI-landstigning väntar).
 */
function seaRedeploy(state: GameState, tag: NationTag, count: number, days: number, events: SimEvent[]) {
  const toFront = frontDistances(state, tag);
  const dest = deployLocation(state, tag);
  if (!dest || !toFront.has(dest)) return;
  const fighting = new Set(Object.values(state.battles ?? {}).flatMap((b) => [...b.attackers, ...b.defenders]));
  const stranded = Object.values(state.units)
    .filter((u) => u.owner === tag && !u.lentFrom && !u.rail && !fighting.has(u.id) && !toFront.has(u.location))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, count);
  if (!stranded.length) return;
  detach(state, stranded.map((u) => u.id));
  for (const u of stranded) {
    delete state.units[u.id];
    u.path = [];
    (state.railTransit ??= {})[u.id] = { unit: u, from: u.location, to: dest, departTick: state.tick, arriveTick: state.tick + Math.round(days * 24) };
  }
  void events;
}

type PurgeSpec = Extract<Effect, { leaders_purged: unknown }>["leaders_purged"];

/**
 * Utrensning: alla i listan, eller `count` dragna med lott (viktat). Bara befälhavare som finns
 * och tjänstgör hos nationen räknas. En andel (`return_chance`) fängslas och kommer tillbaka.
 * Returnerar de utrensade.
 */
export function purgeLeaders(state: GameState, spec: PurgeSpec): string[] {
  const pool = spec.leaders.filter((id) => {
    const l = state.leaders?.[id];
    return l && l.nation === spec.nation && !l.purged && !l.killed && !l.captured;
  });
  let chosen = pool;
  if (spec.count !== undefined && spec.count < pool.length) {
    const left = [...pool];
    chosen = [];
    while (chosen.length < spec.count && left.length) {
      const w = left.map((id) => spec.weights?.[id] ?? 1);
      let r = nextRandom(state) * w.reduce((a, b) => a + b, 0);
      let i = 0;
      while (i < left.length - 1 && r >= w[i]!) r -= w[i++]!;
      chosen.push(left.splice(i, 1)[0]!);
    }
  }
  for (const id of chosen) {
    const l = state.leaders![id]!;
    l.purged = true;
    if (spec.return_chance && nextRandom(state) < spec.return_chance) l.purgedUntil = state.tick + Math.round((spec.return_days ?? 900) * 24);
  }
  return chosen;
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
  (state.eventChoices ??= {})[pending.key] = option.id;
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
      // Vilande nationer får events först när de finns (utom det som väcker dem, som skickas till den gamla).
      if (state.nations[nation]!.dormant) continue;
      if (!checkCondition(state, def.trigger, state.startDate)) continue;
      const mtth = def.mean_time_to_happen_days;
      // Sannolikhet per dag så att medelväntetiden blir mtth dagar.
      if (mtth <= 0 || nextRandom(state) < 1 / mtth) fireEvent(state, def, nation, events);
    }
  }
}

/**
 * Inbördeskrig: den vilande nationen `rebel` tar provinserna och en andel av `from`s förband i dem
 * (var n:te efter id), och de två hamnar i krig. Förband som inte går över flyttas hem.
 */
function civilWar(state: GameState, rebel: NationTag, from: NationTag, provinces: ProvinceId[], share: number, events: SimEvent[]) {
  if (!state.nations[rebel] || !state.nations[from]) return;
  const set = new Set(provinces.filter((p) => state.provinces[p]?.owner === from));
  const there = Object.keys(state.units)
    .sort()
    .filter((id) => state.units[id]!.owner === from && set.has(state.units[id]!.location));
  const defect: UnitId[] = [];
  there.forEach((id, i) => {
    if (Math.floor((i + 1) * share) > Math.floor(i * share)) defect.push(id);
  });
  detach(state, defect);
  for (const id of defect) {
    const u = state.units[id]!;
    u.model ??= nationModel(state, from, u.type);
    u.owner = rebel;
    u.path = [];
    u.progress = 0;
    delete u.waitUntil;
    delete u.group;
  }
  // Arbetskraft och förråd delas efter befolkningen i de provinser som går över.
  const pop = (tag: NationTag) => Object.values(state.provinces).reduce((sum, p) => sum + (p.owner === tag ? (p.population ?? 0) : 0), 0);
  const total = pop(from);
  const moved = [...set].reduce((sum, pid) => sum + (state.provinces[pid]!.population ?? 0), 0);
  if (total > 0 && moved > 0) {
    const f = moved / total;
    const a = economyOf(state, from), b = economyOf(state, rebel);
    const mp = (a.manpower ?? 0) * f, sup = (a.supplies ?? 0) * f;
    a.manpower = (a.manpower ?? 0) - mp;
    b.manpower = (b.manpower ?? 0) + mp;
    a.supplies = (a.supplies ?? 0) - sup;
    b.supplies = (b.supplies ?? 0) + sup;
  }
  moveProvinces(state, [...set], rebel, events);
  // Förband som stannar lojala tar sig till närmaste egna provins.
  for (const id of there) {
    const u = state.units[id];
    if (!u || u.owner !== from) continue;
    const home = nearestControlled(state, u.location, from);
    if (home) {
      u.location = home;
      u.path = [];
      u.progress = 0;
    }
  }
  wake(state, rebel);
  addWar(state, rebel, from);
  events.push({ type: "warDeclared", attacker: rebel, defender: from });
  afterTerritoryChange(state);
}

/** Typer som skickas som frivilliga, i den ordning de väljs om inget annat anges. */
const VOLUNTEER_TYPES = ["armor", "light_armor", "motorized", "infantry", "mountain", "cavalry"];

/** Frivilliga (Condorlegionen): förband som inte strider flyttas till mottagarens land som lån. */
function sendVolunteers(state: GameState, from: NationTag, to: NationTag, n: number, types: string[] | undefined, events: SimEvent[]) {
  if (!nationExists(state, from) || !nationExists(state, to) || n <= 0) return;
  const order = types?.length ? types : VOLUNTEER_TYPES;
  const busy = new Set(Object.values(state.battles).flatMap((b) => [...b.attackers, ...b.defenders]));
  const pool = Object.values(state.units)
    .filter((u) => u.owner === from && !u.lentFrom && !u.landing && !u.airdrop && !busy.has(u.id) && order.includes(u.type))
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.id.localeCompare(b.id))
    .slice(0, n);
  if (!pool.length) return;
  const cap = state.nations[to]?.capital;
  const dest =
    cap && state.provinces[cap]?.controller === to
      ? cap
      : Object.values(state.provinces).filter((p) => p.controller === to).sort((a, b) => a.id.localeCompare(b.id))[0]?.id;
  if (!dest) return;
  detach(state, pool.map((u) => u.id));
  for (const u of pool) {
    u.model ??= nationModel(state, from, u.type);
    u.owner = to;
    u.lentFrom = from;
    u.volunteer = true;
    u.location = dest;
    u.path = [];
    u.progress = 0;
    delete u.waitUntil;
    delete u.group;
    delete u.rail;
  }
  events.push({ type: "unitsLent", from, to, count: pool.length });
}

/** Närmaste provins (i steg längs grannarna) som `tag` kontrollerar. */
function nearestControlled(state: GameState, start: ProvinceId, tag: NationTag): ProvinceId | null {
  const seen = new Set([start]);
  let frontier = [start];
  while (frontier.length) {
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      for (const n of state.provinces[id]?.neighbors ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        if (state.provinces[n]?.controller === tag) return n;
        next.push(n);
      }
    }
    frontier = next.sort();
  }
  return null;
}
