/**
 * Forskning.
 *
 * - Teknikträdet ligger i data (`technologies.yaml`): område, historiskt år, grundtid, krav och effekter.
 * - Forskningsplatser: 1 + IC ÷ 30, högst 5 (ingen forskning under 10 IC). Varje aktiv plats kostar
 *   2 IC per dag, som tas efter förnödenheterna men före produktionskön. Räcker IC inte forskar
 *   alla platser långsammare.
 * - Tid: grundtiden gäller under teknikens år. Före året blir den 30 % längre per år i förväg,
 *   efter året 10 % kortare per år (högst 40 %). Nationella styrkor gör ett område snabbare.
 * - Effekter gäller alla enheter direkt när tekniken blir klar (modifierare per nation, cachade
 *   på listan med färdiga tekniker). Syntetbränsle och syntetiska material läggs till en gång.
 * - AI fyller sina platser med den tidigaste tillgängliga tekniken, styrkor först.
 */
import type { GameState, NationResearch, NationTag, TechArea, Technology, UnitType, UnitTypeId } from "./state.js";
import type { SimEvent } from "./tick.js";
import { dateAt } from "./time.js";

/** IC per dag för en aktiv forskningsplats. */
export const RESEARCH_SLOT_IC = 2;
/** IC per forskningsplats (1 + IC ÷ 30). */
const IC_PER_SLOT = 30;
export const MAX_RESEARCH_SLOTS = 5;
/** Under så här mycket IC forskar man inte alls. */
const MIN_RESEARCH_IC = 10;
/** Tidsfaktor per år före respektive efter teknikens år. */
const AHEAD_PER_YEAR = 0.3;
const BEHIND_PER_YEAR = 0.1;
const BEHIND_FLOOR = 0.6;
/** Längsta kö. */
const MAX_RESEARCH_QUEUE = 20;
/** AI:ns ordning mellan områden när åren är lika. */
const AREA_ORDER: Record<TechArea, number> = { industry: 0, infantry: 1, artillery: 2, armor: 3, doctrine: 4, secret: 5 };

export const TECH_AREAS: TechArea[] = ["infantry", "armor", "artillery", "industry", "doctrine", "secret"];
export const TECH_AREA_NAMES: Record<TechArea, string> = {
  infantry: "Infantry",
  armor: "Armour & motorised",
  artillery: "Artillery",
  industry: "Industry",
  doctrine: "Land doctrine",
  secret: "Secret weapons",
};

// --- Modifierare --------------------------------------------------------------

export interface UnitMods {
  softAttack: number;
  hardAttack: number;
  defense: number;
  toughness: number;
  morale: number;
  org: number;
  speed: number;
  supply: number;
  oil: number;
}

export interface TechMods {
  unit: Record<UnitTypeId, UnitMods>;
  industry: number;
  resourceUse: number;
  manpower: number;
  reinforce: number;
  buildCost: number;
  buildTime: number;
}

const modsCache = new WeakMap<string[], TechMods>();
const typeCache = new WeakMap<TechMods, Map<UnitTypeId, UnitType>>();
const NO_DONE: string[] = [];

function emptyUnitMods(): UnitMods {
  return { softAttack: 0, hardAttack: 0, defense: 0, toughness: 0, morale: 0, org: 0, speed: 0, supply: 0, oil: 0 };
}

/** Summan av effekterna från nationens färdiga tekniker. */
export function techMods(state: GameState, tag: NationTag): TechMods {
  const done = state.research?.[tag]?.done ?? NO_DONE;
  const hit = modsCache.get(done);
  if (hit) return hit;
  const m: TechMods = { unit: {}, industry: 0, resourceUse: 0, manpower: 0, reinforce: 0, buildCost: 0, buildTime: 0 };
  const types = Object.keys(state.unitTypes);
  for (const id of done) {
    const t = state.technologies?.[id];
    if (!t) continue;
    for (const e of t.effects) {
      if ("units" in e) {
        for (const ut of e.units === "all" ? types : e.units) {
          const u = (m.unit[ut] ??= emptyUnitMods());
          u.softAttack += (e.attack ?? 0) + (e.soft_attack ?? 0);
          u.hardAttack += (e.attack ?? 0) + (e.hard_attack ?? 0);
          u.defense += e.defense ?? 0;
          u.toughness += e.toughness ?? 0;
          u.morale += e.morale ?? 0;
          u.org += e.org ?? 0;
          u.speed += e.speed ?? 0;
          u.supply += e.supply ?? 0;
          u.oil += e.oil ?? 0;
        }
      } else if ("industry" in e) m.industry += e.industry;
      else if ("resource_use" in e) m.resourceUse += e.resource_use;
      else if ("manpower" in e) m.manpower += e.manpower;
      else if ("reinforce" in e) m.reinforce += e.reinforce;
      else if ("build_cost" in e) m.buildCost += e.build_cost;
      else if ("build_time" in e) m.buildTime += e.build_time;
    }
  }
  modsCache.set(done, m);
  return m;
}

const pct = (v: number) => Math.max(0.1, 1 + v / 100);

/** Enhetstypen med nationens tekniker: anfall, försvar, organisation, fart, förnödenheter och olja. */
export function unitTypeOf(state: GameState, owner: NationTag, typeId: UnitTypeId): UnitType {
  const base = state.unitTypes[typeId]!;
  if (!state.research?.[owner]?.done.length) return base;
  const mods = techMods(state, owner);
  let cache = typeCache.get(mods);
  if (!cache) typeCache.set(mods, (cache = new Map()));
  const hit = cache.get(typeId);
  if (hit) return hit;
  const u = mods.unit[typeId];
  const t: UnitType = u
    ? {
        ...base,
        softAttack: base.softAttack * pct(u.softAttack),
        hardAttack: base.hardAttack * pct(u.hardAttack),
        defense: base.defense * pct(u.defense),
        toughness: base.toughness * pct(u.toughness),
        morale: base.morale * pct(u.morale),
        maxOrg: base.maxOrg + u.org,
        speed: base.speed * pct(u.speed),
        supplyUse: (base.supplyUse ?? 0) * pct(u.supply),
        oilUse: (base.oilUse ?? 0) * pct(u.oil),
      }
    : base;
  cache.set(typeId, t);
  return t;
}

/**
 * En divisions värden: typen med nationens tekniker plus brigaden (fasta tillägg till attack,
 * försvar och tålighet, faktor på farten, egen förbrukning).
 */
export function statsOf(state: GameState, u: { owner: NationTag; type: UnitTypeId; brigade?: string }): UnitType {
  const t = unitTypeOf(state, u.owner, u.type);
  const b = u.brigade ? state.brigadeTypes?.[u.brigade] : undefined;
  if (!b) return t;
  const mods = state.research?.[u.owner]?.done.length ? techMods(state, u.owner) : NO_MODS;
  let cache = typeCache.get(mods);
  if (!cache) typeCache.set(mods, (cache = new Map()));
  const key = `${u.type}+${b.id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out: UnitType = {
    ...t,
    softAttack: t.softAttack + (b.softAttack ?? 0),
    hardAttack: t.hardAttack + (b.hardAttack ?? 0),
    defense: t.defense + (b.defense ?? 0),
    toughness: t.toughness + (b.toughness ?? 0),
    speed: t.speed * (b.speedFactor ?? 1),
    supplyUse: (t.supplyUse ?? 0) + b.supplyUse,
    oilUse: (t.oilUse ?? 0) + (b.oilUse ?? 0),
  };
  cache.set(key, out);
  return out;
}

const NO_MODS: TechMods = { unit: {}, industry: 0, resourceUse: 0, manpower: 0, reinforce: 0, buildCost: 0, buildTime: 0 };

/** Faktor (1 + procent ÷ 100) för en nationsmodifierare. */
export function techFactor(state: GameState, tag: NationTag, key: Exclude<keyof TechMods, "unit">): number {
  if (!state.research?.[tag]?.done.length) return 1;
  return pct(techMods(state, tag)[key]);
}

// --- Platser, tid och framsteg -------------------------------------------------

export function researchSlots(state: GameState, tag: NationTag): number {
  const ic = state.economy?.[tag]?.icBase ?? 0;
  if (ic < MIN_RESEARCH_IC) return 0;
  return Math.min(MAX_RESEARCH_SLOTS, 1 + Math.floor(ic / IC_PER_SLOT));
}

/** Årtal med bråkdel (1939,67 = början av september 1939). */
export function yearNow(state: GameState): number {
  const d = dateAt(state.startDate, state.tick);
  return d.year + ((d.month - 1) * 30.4 + d.day) / 365;
}

/** Tidsfaktor efter teknikens år: dyrare i förväg, billigare i efterhand. */
export function yearFactor(tech: Technology, year: number): number {
  const diff = tech.year - year;
  return diff > 0 ? 1 + AHEAD_PER_YEAR * diff : Math.max(BEHIND_FLOOR, 1 + BEHIND_PER_YEAR * diff);
}

/** Dagar med en full plats för teknikens återstående del, i dag. */
export function daysLeft(state: GameState, tag: NationTag, id: string): number {
  const tech = state.technologies?.[id];
  const r = state.research?.[tag];
  if (!tech || !r) return Infinity;
  const speed = 1 + (r.bonus?.[tech.area] ?? 0);
  return ((1 - (r.progress[id] ?? 0)) * tech.days * yearFactor(tech, yearNow(state))) / speed;
}

export function researchOf(state: GameState, tag: NationTag): NationResearch {
  const all = (state.research ??= {});
  return (all[tag] ??= { done: [], active: [], queue: [], progress: {} });
}

function prerequisitesDone(r: NationResearch, tech: Technology): boolean {
  return tech.requires.every((q) => r.done.includes(q));
}

/** Startar tekniker från kön på lediga platser (i köns ordning, bara de vars krav är klara). */
function fillSlots(state: GameState, tag: NationTag, r: NationResearch) {
  const slots = researchSlots(state, tag);
  // Fler aktiva än platser (IC har sjunkit): de sista går tillbaka först i kön.
  while (r.active.length > slots) r.queue.unshift(r.active.pop()!);
  for (const id of [...r.queue]) {
    if (r.active.length >= slots) break;
    const tech = state.technologies?.[id];
    if (!tech || r.done.includes(id)) {
      r.queue = r.queue.filter((x) => x !== id);
      continue;
    }
    if (!prerequisitesDone(r, tech)) continue;
    r.queue = r.queue.filter((x) => x !== id);
    r.active = [...r.active, id];
  }
}

/** Varför tekniken inte kan läggas i kön (engelska), eller null. */
export function researchBlocker(state: GameState, tag: NationTag, id: string): string | null {
  const tech = state.technologies?.[id];
  if (!tech) return "Unknown technology";
  const r = researchOf(state, tag);
  if (r.done.includes(id)) return "Already researched";
  if (r.active.includes(id) || r.queue.includes(id)) return "Already being researched";
  if (r.active.length + r.queue.length >= MAX_RESEARCH_QUEUE + MAX_RESEARCH_SLOTS) return "The research queue is full";
  const planned = new Set([...r.done, ...r.active, ...r.queue]);
  const missing = tech.requires.filter((q) => !planned.has(q));
  if (missing.length > 0) return `Requires ${missing.map((q) => state.technologies?.[q]?.name ?? q).join(", ")}`;
  return null;
}

/** Order: lägg en teknik sist i kön (startar direkt om en plats är ledig). */
export function queueResearch(state: GameState, tag: NationTag, id: string): string | null {
  const err = researchBlocker(state, tag, id);
  if (err) return err;
  const r = researchOf(state, tag);
  r.queue = [...r.queue, id];
  fillSlots(state, tag, r);
  return null;
}

/** Order: ta bort en teknik ur forskningen (det som är gjort sparas). Tekniker som kräver den följer med. */
export function unqueueResearch(state: GameState, tag: NationTag, id: string): string | null {
  const r = researchOf(state, tag);
  if (!r.active.includes(id) && !r.queue.includes(id)) return "Not being researched";
  const drop = new Set([id]);
  // Väntande tekniker som bygger på den borttagna kan inte längre bli klara.
  for (let changed = true; changed; ) {
    changed = false;
    for (const q of [...r.active, ...r.queue]) {
      if (drop.has(q)) continue;
      const t = state.technologies?.[q];
      if (t?.requires.some((x) => drop.has(x) && !r.done.includes(x))) {
        drop.add(q);
        changed = true;
      }
    }
  }
  r.active = r.active.filter((x) => !drop.has(x));
  r.queue = r.queue.filter((x) => !drop.has(x));
  fillSlots(state, tag, r);
  return null;
}

/** Order: flytta en väntande teknik först i kön (byter ut den senast startade om alla platser är upptagna). */
export function prioritizeResearch(state: GameState, tag: NationTag, id: string): string | null {
  const r = researchOf(state, tag);
  if (r.active.includes(id)) return null;
  if (!r.queue.includes(id)) return "Not in the queue";
  const tech = state.technologies?.[id];
  r.queue = [id, ...r.queue.filter((x) => x !== id)];
  if (tech && prerequisitesDone(r, tech) && r.active.length >= researchSlots(state, tag) && r.active.length > 0) {
    // Den senast startade fortsätter senare (framstegen sparas).
    r.queue = [id, r.active[r.active.length - 1]!, ...r.queue.slice(1)];
    r.active = r.active.slice(0, -1);
  }
  fillSlots(state, tag, r);
  return null;
}

/**
 * Daglig forskning för en nation. Tar IC ur `available` och returnerar det som blir över.
 * Anropas från runEconomy efter förnödenheterna.
 */
export function runResearch(state: GameState, tag: NationTag, available: number, events: SimEvent[]): number {
  if (!state.technologies) return available;
  const r = researchOf(state, tag);
  if (!state.humanNations.includes(tag)) planAIResearch(state, tag, r);
  fillSlots(state, tag, r);
  if (r.active.length === 0) {
    r.icSpent = 0;
    r.funding = 1;
    return available;
  }
  const cost = r.active.length * RESEARCH_SLOT_IC;
  const spend = Math.max(0, Math.min(cost, available));
  const funding = cost > 0 ? spend / cost : 1;
  r.icSpent = Math.round(spend * 10) / 10;
  r.funding = Math.round(funding * 100) / 100;
  const year = yearNow(state);
  const finished: string[] = [];
  const progress = { ...r.progress };
  for (const id of r.active) {
    const tech = state.technologies[id];
    if (!tech) continue;
    const speed = (1 + (r.bonus?.[tech.area] ?? 0)) * funding;
    progress[id] = Math.min(1, (progress[id] ?? 0) + speed / (tech.days * yearFactor(tech, year)));
    if (progress[id]! >= 1 - 1e-9) finished.push(id);
  }
  r.progress = progress;
  if (finished.length > 0) {
    r.active = r.active.filter((x) => !finished.includes(x));
    r.done = [...r.done, ...finished];
    for (const id of finished) {
      delete r.progress[id];
      completeEffects(state, tag, state.technologies[id]!);
      events.push({ type: "techResearched", nation: tag, tech: id });
    }
    fillSlots(state, tag, r);
  }
  return available - spend;
}

/** Engångseffekter när en teknik blir klar. */
function completeEffects(state: GameState, tag: NationTag, tech: Technology) {
  const econ = state.economy?.[tag];
  if (!econ) return;
  for (const e of tech.effects) {
    if ("synthetic_oil" in e) econ.syntheticOil = (econ.syntheticOil ?? 0) + e.synthetic_oil;
    if ("synthetic_rare" in e) econ.syntheticRare = (econ.syntheticRare ?? 0) + e.synthetic_rare;
  }
}

/** Tekniker som kan startas nu (krav klara, inte gjorda eller planerade), i id-ordning. */
export function availableTechs(state: GameState, tag: NationTag): Technology[] {
  const r = researchOf(state, tag);
  const planned = new Set([...r.done, ...r.active, ...r.queue]);
  return Object.values(state.technologies ?? {})
    .filter((t) => !planned.has(t.id) && prerequisitesDone(r, t))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** AI: håll platserna fulla med den tidigaste tillgängliga tekniken (styrkor först), högst ett år i förväg. */
function planAIResearch(state: GameState, tag: NationTag, r: NationResearch) {
  const ic = state.economy?.[tag]?.icBase ?? 0;
  const want = Math.min(researchSlots(state, tag), 1 + Math.floor(ic / 40));
  if (r.active.length + r.queue.length >= want) return;
  const year = yearNow(state);
  const options = availableTechs(state, tag)
    .filter((t) => t.year <= year + 1)
    .sort((a, b) => {
      const sa = a.year - ((r.bonus?.[a.area] ?? 0) > 0 ? 0.75 : 0) + AREA_ORDER[a.area] * 0.1;
      const sb = b.year - ((r.bonus?.[b.area] ?? 0) > 0 ? 0.75 : 0) + AREA_ORDER[b.area] * 0.1;
      return sa - sb || (a.id < b.id ? -1 : 1);
    });
  for (const t of options) {
    if (r.active.length + r.queue.length >= want) break;
    r.queue = [...r.queue, t.id];
  }
}

/** Kortfattad beskrivning av en effekt (engelska), för panelen. */
export function describeEffect(state: GameState, e: Technology["effects"][number]): string {
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  if ("units" in e) {
    const who =
      e.units === "all" ? "All units" : e.units.map((u) => state.unitTypes[u]?.name.replace(/ Division$/, "") ?? u).join(", ");
    const parts: string[] = [];
    if (e.attack) parts.push(`attack ${sign(e.attack)}%`);
    if (e.soft_attack) parts.push(`soft attack ${sign(e.soft_attack)}%`);
    if (e.hard_attack) parts.push(`hard attack ${sign(e.hard_attack)}%`);
    if (e.defense) parts.push(`defence ${sign(e.defense)}%`);
    if (e.toughness) parts.push(`toughness ${sign(e.toughness)}%`);
    if (e.morale) parts.push(`morale ${sign(e.morale)}%`);
    if (e.org) parts.push(`organisation ${sign(e.org)}`);
    if (e.speed) parts.push(`speed ${sign(e.speed)}%`);
    if (e.supply) parts.push(`supply use ${sign(e.supply)}%`);
    if (e.oil) parts.push(`fuel use ${sign(e.oil)}%`);
    return `${who}: ${parts.join(", ")}`;
  }
  if ("industry" in e) return `Industry ${sign(e.industry)}%`;
  if ("resource_use" in e) return `Raw material use ${sign(e.resource_use)}%`;
  if ("manpower" in e) return `Recruitment ${sign(e.manpower)}%`;
  if ("reinforce" in e) return `Reinforcement cost ${sign(e.reinforce)}%`;
  if ("build_cost" in e) return `Division cost ${sign(e.build_cost)}%`;
  if ("build_time" in e) return `Build time ${sign(e.build_time)}%`;
  if ("synthetic_oil" in e) return `Synthetic fuel capacity ${sign(e.synthetic_oil)} per day`;
  return `Synthetic materials capacity ${sign(e.synthetic_rare)} per day`;
}
