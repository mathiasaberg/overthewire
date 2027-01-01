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
import { afterTerritoryChange, annexNation, CONCEDE_MARGIN, peaceRuleBlocker, signPeace, warScore, withLedger, withoutLedger } from "./peace.js";
import { disbandAtHome, partitionArmistice } from "./capitulation.js";
import { purgeOfficers, surpriseArmy } from "./officers.js";
import { makePuppet, masterOf, puppetsOf } from "./puppets.js";
import { newFleet, shipyard } from "./naval.js";
import { governmentOfNation } from "./policy.js";
import { capitulationStatus } from "./capitulation.js";
import { changeRelation, relationOf } from "./relations.js";
import { detach } from "./leaders.js";
import { grantBlocker, grantTech, nationModel } from "./research.js";
import { deployLocation, economyOf, frontDistances, queueProduction } from "./production.js";
import { nextRandom } from "./rng.js";
import { addModifier } from "./modifiers.js";
import type { Condition, Effect, EventDef, GameState, NationTag, PendingEvent, ProvinceId, Ship, UnitId } from "./state.js";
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
    // Den egentliga huvudstaden, även sedan regeringen flytt (move_capital).
    const n = state.nations[c.capital_lost.nation];
    const cap = n?.homeCapital ?? n?.capital;
    return !!cap && state.provinces[cap]?.controller !== c.capital_lost.nation;
  }
  if ("territory_below" in c) {
    const st = memo(state, `t:${c.territory_below.nation}`, () => capitulationStatus(state, c.territory_below.nation));
    return st.owned > 0 && st.share < c.territory_below.share;
  }
  if ("homeland_lost" in c) {
    const { nation: t, share } = c.homeland_lost;
    const lost = memo(state, `h:${t}`, () => {
      const home = Object.values(state.provinces).filter((p) => p.owner === t && !p.colonial);
      return home.length ? home.filter((p) => atWar(state, t, p.controller)).length / home.length : 0;
    });
    return lost >= share;
  }
  if ("army_ratio_below" in c) {
    const { a, b, ratio } = c.army_ratio_below;
    const size = (t: NationTag) => memo(state, `a:${t}`, () => Object.values(state.units).filter((u) => u.owner === t).length);
    return size(a) < ratio * size(b);
  }
  if ("near_capitulation" in c) {
    const st = memo(state, `t:${c.near_capitulation.nation}`, () => capitulationStatus(state, c.near_capitulation.nation));
    return st.owned > 0 && st.share <= st.threshold + (c.near_capitulation.margin ?? CONCEDE_MARGIN);
  }
  if ("capitulated" in c) return state.capitulated.includes(c.capitulated.nation);
  if ("exists" in c) return nationExists(state, c.exists.nation);
  if ("at_war_any" in c) return state.wars.some(([a, b]) => a === c.at_war_any.nation || b === c.at_war_any.nation);
  if ("may_make_peace" in c) return !peaceRuleBlocker(state, { from: c.may_make_peace.nation, to: c.may_make_peace.with, demands: [], concessions: [] });
  if ("independent" in c) return !masterOf(state, c.independent.nation);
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
  if ("enemy_near" in c) return memo(state, `n:${c.enemy_near.nation}`, () => enemyNear(state, c.enemy_near.nation));
  if ("war_score" in c) {
    const { a, b, below, above } = c.war_score;
    if (!atWar(state, a, b)) return false;
    const s = memo(state, `w:${a}:${b}`, () => warScore(state, a, b));
    return (below === undefined || s < below) && (above === undefined || s > above);
  }
  if ("researched" in c) return !!state.research?.[c.researched.nation]?.done.includes(c.researched.tech);
  if ("army_surrendered" in c) {
    const since = state.tick - c.army_surrendered.days * 24;
    return (state.surrenders?.[c.army_surrendered.nation] ?? []).some((t) => t >= since);
  }
  if ("ic_above" in c) return (state.economy[c.ic_above.nation]?.icBase ?? state.economy[c.ic_above.nation]?.ic ?? 0) > c.ic_above.value;
  if ("in_any_faction" in c) return !!factionOf(state, c.in_any_faction.nation);
  if ("faction_leader" in c) return factionOf(state, c.faction_leader.nation)?.leader === c.faction_leader.nation;
  if ("at_war_days" in c) {
    const { a, b, days } = c.at_war_days;
    if (!atWar(state, a, b)) return false;
    const start = state.warStart[a < b ? `${a}-${b}` : `${b}-${a}`];
    return start !== undefined && state.tick - start >= days * 24;
  }
  if ("policy_above" in c) return (state.policies?.[c.policy_above.nation]?.[c.policy_above.slider] ?? -99) >= c.policy_above.value;
  if ("government_is" in c) {
    const g = governmentOfNation(state, c.government_is.nation);
    return !!g && c.government_is.types.includes(g);
  }
  return false;
}

/** Dyra villkor (krigspoäng, territorium, fiender nära) räknas högst en gång per tick. */
const memoCache = new WeakMap<GameState, { tick: number; values: Map<string, unknown> }>();
function memo<T>(state: GameState, key: string, f: () => T): T {
  let m = memoCache.get(state);
  if (!m || m.tick !== state.tick) memoCache.set(state, (m = { tick: state.tick, values: new Map() }));
  if (!m.values.has(key)) m.values.set(key, f());
  return m.values.get(key) as T;
}

/** Fiendetrupper i eller intill nationens egna kärnprovinser. */
function enemyNear(state: GameState, tag: NationTag): boolean {
  if (!state.wars.some(([a, b]) => a === tag || b === tag)) return false;
  const near = new Set<ProvinceId>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag || (p.core !== undefined && p.core !== tag) || p.colonial) continue;
    near.add(p.id);
    for (const n of p.neighbors) near.add(n);
  }
  return Object.values(state.units).some((u) => near.has(u.location) && atWar(state, tag, u.owner));
}

// --- Lägesevents: platshållare ---------------------------------------------------------

/** Platshållarna i ett lägesevent för en nation (THIS, ENEMY, ENEMY_LEADER, ALLY_LEADER). */
export function eventBinding(state: GameState, nation: NationTag): Record<string, NationTag> {
  const bind: Record<string, NationTag> = { THIS: nation };
  const enemies = state.wars.flatMap(([a, b]) => (a === nation ? [b] : b === nation ? [a] : [])).sort();
  if (enemies.length) {
    // Den som håller huvudstaden, annars den som håller mest av landet, annars den starkaste.
    const cap = state.nations[nation]?.capital;
    const capHolder = cap ? state.provinces[cap]?.controller : undefined;
    let enemy = capHolder && enemies.includes(capHolder) ? capHolder : undefined;
    if (!enemy) {
      const held = new Map<NationTag, number>();
      for (const p of Object.values(state.provinces)) if (p.owner === nation && enemies.includes(p.controller)) held.set(p.controller, (held.get(p.controller) ?? 0) + 1 + (p.victoryPoints ?? 0));
      enemy = [...held.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0];
    }
    enemy ??= [...enemies].sort((x, y) => (state.economy[y]?.ic ?? 0) - (state.economy[x]?.ic ?? 0) || x.localeCompare(y))[0]!;
    bind.ENEMY = enemy;
    bind.ENEMY_LEADER = factionOf(state, enemy)?.leader ?? enemy;
  }
  const f = factionOf(state, nation);
  if (f && f.leader !== nation) bind.ALLY_LEADER = f.leader;
  return bind;
}

/** Byter platshållare (hela strängar) mot nationer; okända blir "—" (finns inte, villkor faller). */
export function bindValue<T>(x: T, bind: Record<string, NationTag> | undefined): T {
  if (!bind) return x;
  if (typeof x === "string") return (/^(THIS|ENEMY|ENEMY_LEADER|ALLY_LEADER)$/.test(x) ? (bind[x] ?? "—") : x) as T;
  if (Array.isArray(x)) return x.map((v) => bindValue(v, bind)) as T;
  if (x && typeof x === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) out[k] = bindValue(v, bind);
    return out as T;
  }
  return x;
}

/** Texten med {THIS}, {ENEMY} … ersatta av nationernas namn (för gränssnittet). */
export function bindText(state: GameState, text: string, bind: Record<string, NationTag> | undefined): string {
  if (!bind) return text;
  return text.replace(/\{(THIS|ENEMY|ENEMY_LEADER|ALLY_LEADER)\}/g, (_, k: string) => (bind[k] ? (state.nations[bind[k]!]?.name ?? bind[k]!) : "the enemy"));
}

/** Nationerna ett event gäller ("*" = alla). */
function fireTargets(state: GameState, def: EventDef): NationTag[] {
  return def.fire_for.includes("*") ? Object.keys(state.nations).sort() : def.fire_for;
}

/** Har eventet platshållare (är ett lägesevent)? */
const usesBinding = new WeakMap<EventDef, boolean>();
function isBound(def: EventDef): boolean {
  let v = usesBinding.get(def);
  if (v === undefined) {
    v = def.fire_for.includes("*") || /"(THIS|ENEMY|ENEMY_LEADER|ALLY_LEADER)"/.test(JSON.stringify([def.trigger, def.options]));
    usesBinding.set(def, v);
  }
  return v;
}

/** Nationen finns: inte vilande, inte kapitulerad och äger land. */
export function nationExists(state: GameState, tag: NationTag): boolean {
  const n = state.nations[tag];
  if (!n || n.dormant || state.capitulated.includes(tag)) return false;
  // Ägarna räknas en gång per tick (lägeseventen frågar för alla nationer varje dag).
  return memo(state, "owners", () => new Set(Object.values(state.provinces).map((p) => p.owner))).has(tag);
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
  // Effekter kan ändra ägare, krig och territorium: villkorens cache gäller inte längre.
  memoCache.delete(state);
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
    if (e.civil_war.loyal_strength !== undefined) {
      for (const u of Object.values(state.units)) {
        if (u.owner !== e.civil_war.from) continue;
        u.strength = Math.round(u.strength * e.civil_war.loyal_strength);
        u.org = Math.round(u.org * e.civil_war.loyal_strength);
      }
    }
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
  } else if ("separate_peace" in e) {
    separatePeace(state, e.separate_peace.nation, e.separate_peace.with, !!e.separate_peace.cede, events);
  } else if ("partition" in e) {
    partitionArmistice(state, e.partition.nation, e.partition.by, e.partition.keep, e.partition.army ?? 8, events);
  } else if ("occupy_homeland" in e) {
    occupyHomeland(state, e.occupy_homeland.nation, e.occupy_homeland.by, events);
  } else if ("surprise" in e) {
    surpriseArmy(state, e.surprise.nation, e.surprise.org, e.surprise.days);
  } else if ("officers_lost" in e) {
    purgeOfficers(state, e.officers_lost.nation, e.officers_lost.share);
  } else if ("switch_side" in e) {
    switchSide(state, e.switch_side.nation, e.switch_side.faction, events);
  } else if ("move_capital" in e) {
    moveCapital(state, e.move_capital.nation, events);
  } else if ("queue_units" in e) {
    const q = e.queue_units;
    for (let i = 0; i < q.count; i++) if (queueProduction(state, q.nation, q.type, 1) !== null) break;
  } else if ("exile" in e) {
    exileGovernment(state, e.exile.nation, e.exile.host, e.exile.share, events);
  } else if ("embargo" in e) {
    const { from, to, resources } = e.embargo;
    state.embargoes = (state.embargoes ?? []).filter((x) => !(x.from === from && x.to === to));
    state.embargoes.push({ from, to, ...(resources ? { resources } : {}) });
  } else if ("end_embargo" in e) {
    state.embargoes = (state.embargoes ?? []).filter((x) => !(x.from === e.end_embargo.from && x.to === e.end_embargo.to));
  } else if ("lend_lease" in e) {
    const { from, to, share } = e.lend_lease;
    state.lendLease = (state.lendLease ?? []).filter((x) => !(x.from === from && x.to === to));
    if (share > 0) state.lendLease.push({ from, to, share });
  } else if ("transfer_ships" in e) {
    transferShips(state, e.transfer_ships.from, e.transfer_ships.to, e.transfer_ships.type, e.transfer_ships.count, events);
  } else if ("ai_focus" in e) {
    const { nation: n, against } = e.ai_focus;
    if (!state.aiFocus?.some((f) => f.nation === n && f.against === against)) (state.aiFocus ??= []).push({ nation: n, against });
  } else if ("ai_plan" in e) {
    const { nation: n, against } = e.ai_plan;
    if (!state.aiPlan?.some((f) => f.nation === n && f.against === against)) (state.aiPlan ??= []).push({ nation: n, against });
  } else if ("make_puppet" in e) {
    if (nationExists(state, e.make_puppet.nation) && nationExists(state, e.make_puppet.master)) makePuppet(state, e.make_puppet.nation, e.make_puppet.master, events);
  } else if ("organise_evacuation" in e) {
    const n = state.nations[e.organise_evacuation.nation];
    if (n) n.evacuationSpeed = Math.max(n.evacuationSpeed ?? 1, e.organise_evacuation.speed);
  } else if ("research_bonus" in e) {
    const { nation: tag, area, amount } = e.research_bonus;
    if (state.research?.[tag]) {
      const r = state.research[tag]!;
      const key = area as keyof NonNullable<typeof r.bonus>;
      r.bonus = { ...(r.bonus ?? {}), [key]: Math.max(0, Math.min(1, (r.bonus?.[key] ?? 0) + amount)) };
    }
  } else if ("share_techs" in e) {
    shareTechs(state, e.share_techs.from, e.share_techs.to, e.share_techs.techs, e.share_techs.area, events);
  } else if ("add_resource" in e) {
    const econ = state.economy?.[e.add_resource.nation];
    if (econ) {
      econ.stock ??= {};
      econ.stock[e.add_resource.resource] = Math.max(0, (econ.stock[e.add_resource.resource] ?? 0) + e.add_resource.amount);
    }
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

/**
 * Separatfred: `tag` sluter fred med `other`, dess fraktionskamrater, herre och lydstater som den
 * är i krig med, på läget i dag. Med cede avträds det de håller av landet till dem; annars går det
 * tillbaka. Nationen lämnar sin fraktion (annars skulle kallelserna dra in den igen).
 */
function separatePeace(state: GameState, tag: NationTag, other: NationTag, cede: boolean, events: SimEvent[]) {
  if (!state.nations[tag] || !state.nations[other] || masterOf(state, tag)) return; // en lydstat sluter ingen egen fred
  if (peaceRuleBlocker(state, { from: tag, to: other, demands: [], concessions: [] })) return;
  const side = new Set<NationTag>([other]);
  const f = factionOf(state, other);
  for (const m of f?.members ?? []) side.add(m);
  for (const t of [...side]) {
    const master = masterOf(state, t);
    if (master) side.add(master);
    for (const p of puppetsOf(state, t)) side.add(p);
  }
  const foes = [...side].filter((t) => atWar(state, tag, t)).sort();
  if (!foes.length) return;
  if (factionOf(state, tag)) removeMember(state, tag, events, "separatePeace");
  for (const foe of foes) {
    const demands = cede ? Object.keys(state.provinces).filter((id) => state.provinces[id]!.owner === tag && state.provinces[id]!.controller === foe).sort() : [];
    signPeace(state, { from: foe, to: tag, demands, concessions: [] }, events);
  }
  afterTerritoryChange(state);
}

/** Total ockupation: hemlandet tas helt, förbanden där upplöses och regeringen flyttar till kolonierna. */
function occupyHomeland(state: GameState, tag: NationTag, by: NationTag, events: SimEvent[]) {
  if (!state.nations[tag] || !atWar(state, tag, by)) return;
  disbandAtHome(state, tag, 0);
  for (const p of Object.values(state.provinces)) if (p.owner === tag && p.controller === tag && !p.colonial) p.controller = by;
  moveCapital(state, tag, events);
  afterTerritoryChange(state);
}

/** Sidbyte (Italien 1943, Rumänien 1944): fred med den nya sidan, in i dess fraktion, krig mot den gamla. */
function switchSide(state: GameState, tag: NationTag, factionId: string, events: SimEvent[]) {
  // `faction` kan också vara en nation (t.ex. ENEMY): dess fraktion.
  const target = (state.factions ?? []).find((f) => f.id === factionId) ?? (state.nations[factionId] ? factionOf(state, factionId) : undefined);
  if (!target || target.members.includes(tag)) return;
  const old = factionOf(state, tag);
  separatePeace(state, tag, target.leader, false, events);
  if (factionOf(state, tag)) removeMember(state, tag, events, "left");
  addMember(state, tag, target.id, events);
  if (old && old.leader !== tag && !state.capitulated.includes(old.leader)) declareWar(state, tag, old.leader, events);
}

/** Så här många steg från fronten räknas en stad som säker för regeringen. */
const SAFE_CAPITAL_HOPS = 4;

/**
 * Ny huvudstad: en betydande stad på säkert avstånd från fronten, i hemlandet före kolonierna.
 * Finns ingen säker tas den som ligger längst bort.
 */
function moveCapital(state: GameState, tag: NationTag, events: SimEvent[], homelandOnly = false) {
  const n = state.nations[tag];
  if (!n) return;
  const toFront = frontDistances(state, tag);
  const safe = (id: ProvinceId) => Math.min(SAFE_CAPITAL_HOPS, toFront.get(id) ?? SAFE_CAPITAL_HOPS);
  // En stad med industri, inte bara folk: regeringen ska inte hamna på Kamtjatka.
  const weight = (p: GameState["provinces"][string]) => (p.victoryPoints ?? 0) + 5 * (p.industry ?? 0) + (p.population ?? 0) / 1000;
  const cands = Object.keys(state.provinces)
    .filter((id) => { const p = state.provinces[id]!; return p.owner === tag && p.controller === tag && !(homelandOnly && (p.colonial || (p.core !== undefined && p.core !== tag))); })
    .sort((a, b) => {
      const pa = state.provinces[a]!, pb = state.provinces[b]!;
      const abroad = (p: typeof pa) => p.core !== undefined && p.core !== tag;
      return Number(!!pa.colonial) - Number(!!pb.colonial) || Number(abroad(pa)) - Number(abroad(pb)) || safe(b) - safe(a) || weight(pb) - weight(pa) || a.localeCompare(b);
    });
  const cap = cands[0];
  if (!cap || cap === n.capital) return;
  const from = n.capital;
  n.homeCapital ??= from;
  n.capital = cap;
  events.push({ type: "capitalMoved", nation: tag, from: from ?? "", to: cap });
}

/**
 * Faller huvudstaden flyttar regeringen genast till en säkrare stad, utan kostnad (Kujbysjev 1941,
 * Bordeaux 1940), alltid i det egna kärnlandet, och hem igen när den gamla är befriad. Den ursprungliga huvudstaden
 * (homeCapital) räknas fortfarande för kapitulationen och freden.
 */
export function maintainCapitals(state: GameState, events: SimEvent[]) {
  for (const tag of Object.keys(state.nations).sort()) {
    const n = state.nations[tag]!;
    if (!n.capital || state.capitulated.includes(tag)) continue;
    const old = n.homeCapital ? state.provinces[n.homeCapital] : undefined;
    if (n.homeCapital && old?.controller === tag) {
      events.push({ type: "capitalMoved", nation: tag, from: n.capital, to: n.homeCapital });
      n.capital = n.homeCapital;
      delete n.homeCapital;
      continue;
    }
    // Avträdd i en fred: den nya huvudstaden är den rätta.
    if (old && old.owner !== tag && !atWar(state, tag, old.controller)) delete n.homeCapital;
    const now = state.provinces[n.capital];
    if (now && now.controller !== tag && atWar(state, tag, now.controller)) moveCapital(state, tag, events, true);
  }
}

const EXILE_MIN_UNITS = 0.25;
/**
 * Exilregering (Fria franska-mönstret): värden får en andel av nationens arbetskraft (som den
 * själv bygger förband av), nationens flottor utanför dess hamnar och dess förband som står i
 * värdens eller dess allierades land.
 */
function exileGovernment(state: GameState, tag: NationTag, host: NationTag, share: number, events: SimEvent[]) {
  if (!state.nations[tag] || !state.nations[host] || tag === host) return;
  const a = economyOf(state, tag), b = economyOf(state, host);
  const mp = (a.manpower ?? 0) * share;
  a.manpower = (a.manpower ?? 0) - mp;
  b.manpower = (b.manpower ?? 0) + mp;
  const friendlyTo = (c: NationTag) => c === host || (factionOf(state, c) && factionOf(state, c) === factionOf(state, host));
  const moved: UnitId[] = [];
  for (const u of Object.values(state.units)) {
    if (u.owner !== tag) continue;
    const c = state.provinces[u.location]?.controller;
    if (c && c !== tag && friendlyTo(c)) moved.push(u.id);
  }
  // Bara en del går över till exilregeringen (minst en fjärdedel); resten följer regeringen hem.
  // Förr fick Tyskland femtio italienska divisioner på en dag när Italien begärde vapenstillestånd.
  moved.sort();
  moved.length = Math.min(moved.length, Math.ceil(moved.length * Math.max(share, EXILE_MIN_UNITS)));
  detach(state, moved);
  for (const id of moved) {
    const u = state.units[id]!;
    u.model ??= nationModel(state, tag, u.type);
    u.owner = host;
    u.path = [];
  }
  for (const f of Object.values(state.fleets ?? {})) {
    if (f.owner !== tag) continue;
    const base = state.provinces[f.base];
    if (base && base.owner === tag && base.controller === tag) continue;
    f.owner = host;
  }
  events.push({ type: "exileFormed", nation: tag, host, divisions: moved.length, manpower: Math.round(mp) });
}

/** Fartyg byter ägare (Destroyers for Bases): de i hamn först, som en ny flotta i mottagarens varv. */
function transferShips(state: GameState, from: NationTag, to: NationTag, type: string, count: number, events: SimEvent[]) {
  const yard = shipyard(state, to);
  if (!yard || !state.fleets) return;
  const moved: Ship[] = [];
  const fleets = Object.values(state.fleets)
    .filter((f) => f.owner === from && !f.cargo?.length)
    .sort((a, b) => Number(a.location !== a.base) - Number(b.location !== b.base) || a.id.localeCompare(b.id));
  for (const f of fleets) {
    for (const s of [...f.ships]) {
      if (moved.length >= count) break;
      if (s.type !== type) continue;
      f.ships = f.ships.filter((x) => x !== s);
      moved.push({ ...s, owner: to });
    }
    if (f.ships.length === 0) delete state.fleets[f.id];
  }
  if (moved.length) newFleet(state, to, `${state.nations[from]?.name ?? from} ${type.replace("_", " ")}s`, yard, yard, moved);
  void events;
}

/** Teknikbyte (Tizardmissionen): det `from` har av listan eller området, i ordning efter krav. */
function shareTechs(state: GameState, from: NationTag, to: NationTag, techs: string[] | undefined, area: string | undefined, events: SimEvent[]) {
  const done = state.research?.[from]?.done ?? [];
  let left = done.filter((id) => (techs ? techs.includes(id) : !!area && state.technologies?.[id]?.area === area));
  // Flera varv, så att en teknik vars krav också delas kommer med.
  for (let pass = 0; pass < 5 && left.length; pass++) {
    const next: string[] = [];
    for (const id of left) if (grantBlocker(state, to, id) === null) grantTech(state, to, id, events); else next.push(id);
    if (next.length === left.length) break;
    left = next;
  }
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

function fireEvent(state: GameState, def: EventDef, nation: NationTag, events: SimEvent[], bind?: Record<string, NationTag>) {
  const key = `${def.id}:${nation}`;
  if (state.firedEvents[key] !== undefined || state.capitulated.includes(nation)) return;
  state.firedEvents[key] = state.tick;
  const pending: PendingEvent = {
    key,
    eventId: def.id,
    nation,
    firedTick: state.tick,
    deadlineTick: state.tick + EVENT_DEADLINE_HOURS,
    ...(bind ? { bind } : {}),
  };
  events.push({ type: "eventFired", key, eventId: def.id, nation });
  if (state.humanNations.includes(nation)) {
    state.pendingEvents.push(pending);
  } else {
    resolveEvent(state, pending, aiChoice(state, def, nation), events);
  }
}

/** Alternativen nationen kan välja: AI-alternativ (sidbyten, separatfred) bara för AI-nationer. */
export function optionsFor(state: GameState, def: EventDef, nation: NationTag) {
  const human = state.humanNations.includes(nation);
  const opts = def.options.filter((o) => (!o.ai_only || !human) && (!o.requires || checkCondition(state, o.requires, state.startDate)));
  return opts.length ? opts : def.options;
}

function aiChoice(state: GameState, def: EventDef, nation: NationTag): string {
  const options = optionsFor(state, def, nation);
  if (state.settings.historicalAI) {
    const historical = options.find((o) => o.historical);
    if (historical) return historical.id;
  }
  const total = options.reduce((s, o) => s + Math.max(0, o.ai_weight), 0);
  if (total <= 0) return options[0]!.id;
  let r = nextRandom(state) * total;
  for (const o of options) {
    r -= Math.max(0, o.ai_weight);
    if (r <= 0) return o.id;
  }
  return options[options.length - 1]!.id;
}

function resolveEvent(state: GameState, pending: PendingEvent, optionId: string, events: SimEvent[]) {
  const def = state.events.find((d) => d.id === pending.eventId);
  const option = def?.options.find((o) => o.id === optionId);
  state.pendingEvents = state.pendingEvents.filter((p) => p.key !== pending.key);
  if (!def || !option) return;
  events.push({ type: "eventResolved", key: pending.key, eventId: def.id, nation: pending.nation, option: option.id, ...(pending.bind ? { bind: pending.bind } : {}) });
  (state.eventChoices ??= {})[pending.key] = option.id;
  for (const e of option.effects) applyEffect(state, pending.nation, bindValue(e, pending.bind), events);
}

/** En spelare väljer ett alternativ. Returnerar ett felmeddelande (engelska) eller null. */
export function chooseEventOption(state: GameState, issuer: NationTag, key: string, optionId: string, events: SimEvent[]): string | null {
  const pending = state.pendingEvents.find((p) => p.key === key);
  if (!pending) return "That event is no longer pending";
  if (pending.nation !== issuer) return "That event is not yours";
  const def = state.events.find((d) => d.id === pending.eventId);
  if (!def || !optionsFor(state, def, issuer).some((o) => o.id === optionId)) return "Unknown option";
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
      resolveEvent(state, p, aiChoice(state, def, p.nation), events);
    }
  }
  if (!newDay) return;
  // Platshållarna räknas en gång per nation och dag, och bara när ett lägesevent behöver dem.
  const binds = new Map<NationTag, Record<string, NationTag>>();
  const bindFor = (n: NationTag) => {
    let b = binds.get(n);
    if (!b) binds.set(n, (b = eventBinding(state, n)));
    return b;
  };
  // Villkoren läser samma värden (krigspoäng, andel kvar av landet) för många nationer: med
  // värdeliggaren påslagen; själva eventen (som kan ändra ägarskap) körs utan den.
  withLedger(state, () => checkAllEvents(state, events, bindFor));
}

function checkAllEvents(state: GameState, events: SimEvent[], bindFor: (n: NationTag) => Record<string, NationTag>) {
  for (const def of state.events) {
    const bound = isBound(def);
    for (const nation of fireTargets(state, def)) {
      if (state.firedEvents[`${def.id}:${nation}`] !== undefined) continue;
      if (!state.nations[nation] || state.capitulated.includes(nation)) continue;
      // Vilande nationer får events först när de finns (utom det som väcker dem, som skickas till den gamla).
      if (state.nations[nation]!.dormant) continue;
      if (def.ai_only && state.humanNations.includes(nation)) continue;
      // Lägesevents för "*": bara nationer som finns (äger land).
      if (bound && def.fire_for.includes("*") && !nationExists(state, nation)) continue;
      const bind = bound ? bindFor(nation) : undefined;
      if (!checkCondition(state, bound ? bindValue(def.trigger, bind) : def.trigger, state.startDate)) continue;
      const mtth = def.mean_time_to_happen_days;
      // Sannolikhet per dag så att medelväntetiden blir mtth dagar.
      if (mtth <= 0 || nextRandom(state) < 1 / mtth) withoutLedger(() => fireEvent(state, def, nation, events, bind));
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
  (state.civilWars ??= []).push([rebel, from]);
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
