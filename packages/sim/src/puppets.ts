/**
 * Kärnprovinser, anspråk och lydstater (design-diplomati-2 § 6).
 *
 * - Kärnprovins (`province.core`): ägaren vid scenariots start (inte kolonier). En nation kan kräva
 *   sina kärnprovinser och befria en utplånad nation vars kärnland den äger.
 * - Anspråk (`province.claims`): historiska anspråk ur scenariot (Ungern på Transsylvanien osv.).
 *   Kärnprovinser och anspråk kan krävas med diplomati (factions.ts, `demandTerritory`).
 * - Lydstat (`state.puppets`, lydstat → herre): skapas genom fred ("make puppet") eller befrielse.
 *   Lydstaten
 *     · följer herren i krig (båda håll: anfaller man en lydstat får man krig med herren),
 *     · följer herren in i och ut ur fraktioner,
 *     · ger herren och lydstaten passage hos varandra,
 *     · lämnar 20 % av sin råvaruproduktion till herren,
 *     · för ingen egen utrikespolitik (inga krigsförklaringar, fraktioner, garantier eller krav).
 *   Herren kan släppa lydstaten fri (aggressiviteten sjunker).
 */
import { addWar } from "./diplomacy.js";
import { addMember, allied, factionOf, removeMember } from "./factions.js";
import { afterTerritoryChange } from "./peace.js";
import { noResources } from "./resources.js";
import { BELLIGERENCE, changeBelligerence, changeRelation, setRelation } from "./relations.js";
import type { GameState, NationTag, ProvinceId, Resource } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Andel av lydstatens råvaruproduktion som går till herren. */
export const PUPPET_TRIBUTE = 0.2;
/** Vad "make puppet" kostar i ett fredsförslag, i krigspoäng. */
export const PUPPET_PEACE_COST = 40;

const name = (state: GameState, t: NationTag) => state.nations[t]?.name ?? t;

/** Herren om `tag` är en lydstat, annars undefined. */
export function masterOf(state: GameState, tag: NationTag): NationTag | undefined {
  return state.puppets?.[tag];
}

/** Nationens lydstater, sorterade. */
export function puppetsOf(state: GameState, master: NationTag): NationTag[] {
  if (!state.puppets) return [];
  return Object.keys(state.puppets).filter((p) => state.puppets![p] === master).sort();
}

/** Herren och alla dess lydstater (blocket som går i krig tillsammans). */
export function blocOf(state: GameState, tag: NationTag): NationTag[] {
  const top = masterOf(state, tag) ?? tag;
  return [top, ...puppetsOf(state, top)];
}

/** Lydstaten får inte föra egen utrikespolitik (engelska, visas för spelaren), eller null. */
export function puppetBlocker(state: GameState, tag: NationTag): string | null {
  const m = masterOf(state, tag);
  return m ? `Your foreign policy is decided by ${name(state, m)}` : null;
}

/** Varför man inte kan rikta sig mot `target` som om den vore självständig (engelska), eller null. */
export function puppetTargetBlocker(state: GameState, target: NationTag): string | null {
  const m = masterOf(state, target);
  return m ? `${name(state, target)} is a puppet of ${name(state, m)}` : null;
}

/** Provinser som `target` äger och som är `issuer`s kärnland eller anspråk. */
export function claimableProvinces(state: GameState, issuer: NationTag, target: NationTag): ProvinceId[] {
  return Object.keys(state.provinces)
    .filter((id) => {
      const p = state.provinces[id]!;
      return p.owner === target && (p.core === issuer || !!p.claims?.includes(issuer));
    })
    .sort();
}

/** Lämnar över provinser (krav, befrielse). Ockupation av annan part ligger kvar. */
export function cede(state: GameState, ids: ProvinceId[], to: NationTag, events: SimEvent[]) {
  for (const id of ids) {
    const p = state.provinces[id];
    if (!p || p.owner === to) continue;
    const from = p.owner;
    if (p.controller === from) p.controller = to;
    p.owner = to;
    events.push({ type: "provinceTransferred", province: id, from, to });
  }
}

/**
 * Drar in blocken i varandras krig: alla i `a`s block (herre + lydstater) hamnar i krig med alla i
 * `b`s block. Anropas efter en krigsförklaring.
 */
export function spreadWar(state: GameState, a: NationTag, b: NationTag, events: SimEvent[]) {
  const ba = blocOf(state, a), bb = blocOf(state, b);
  if (ba.length === 1 && bb.length === 1) return;
  for (const x of ba) {
    for (const y of bb) {
      if (x === y || state.capitulated.includes(x) || state.capitulated.includes(y) || allied(state, x, y)) continue;
      if (addWar(state, x, y)) events.push({ type: "warDeclared", attacker: x, defender: y });
    }
  }
}

/**
 * `puppet` blir lydstat under `master`: lämnar sin fraktion (går med i herrens), och går med i
 * herrens krig.
 */
export function makePuppet(state: GameState, puppet: NationTag, master: NationTag, events: SimEvent[]) {
  if (puppet === master || state.capitulated.includes(puppet) || state.capitulated.includes(master)) return;
  // Lydstatens egna lydstater blir herrens.
  for (const p of puppetsOf(state, puppet)) state.puppets![p] = master;
  (state.puppets ??= {})[puppet] = master;
  // Garantier och krav som rör lydstaten upphör.
  if (state.guarantees) state.guarantees = state.guarantees.filter(([g, t]) => g !== puppet && t !== puppet);
  if (state.diploRequests) state.diploRequests = state.diploRequests.filter((r) => !(r.from === puppet && r.kind !== "call"));
  const mf = factionOf(state, master);
  const pf = factionOf(state, puppet);
  if (pf && pf.id !== mf?.id) removeMember(state, puppet, events, "left");
  if (mf && !mf.members.includes(puppet)) addMember(state, puppet, mf.id, events);
  if (state.relations) setRelation(state, puppet, master, 150);
  events.push({ type: "puppetCreated", puppet, master });
  // Herrens krig blir lydstatens.
  for (const [x, y] of [...state.wars]) {
    const enemy = x === master ? y : y === master ? x : null;
    if (!enemy || enemy === puppet || allied(state, puppet, enemy)) continue;
    if (addWar(state, puppet, enemy)) events.push({ type: "warDeclared", attacker: puppet, defender: enemy });
  }
  afterTerritoryChange(state);
}

/** Varför `issuer` inte kan släppa `target` fri (engelska), eller null. */
export function releaseBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (masterOf(state, target) !== issuer) return `${name(state, target)} is not your puppet`;
  return null;
}

/** Order: herren släpper sin lydstat fri. */
export function releasePuppet(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = releaseBlocker(state, issuer, target);
  if (err) return err;
  delete state.puppets![target];
  const f = factionOf(state, issuer);
  if (f?.members.includes(target) && !state.wars.some(([a, b]) => a === target || b === target)) removeMember(state, target, events, "left");
  if (state.relations) {
    changeRelation(state, issuer, target, 30);
    changeBelligerence(state, issuer, BELLIGERENCE.releasePuppet);
  }
  events.push({ type: "puppetReleased", puppet: target, master: issuer });
  return null;
}

/** Utplånade nationer vars kärnland `issuer` äger (och alltså kan befria), sorterade. */
export function liberatable(state: GameState, issuer: NationTag): NationTag[] {
  const out = new Set<NationTag>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner === issuer && p.core && p.core !== issuer && state.capitulated.includes(p.core) && state.nations[p.core]) out.add(p.core);
  }
  return [...out].sort();
}

/** Provinser som skulle gå till `target` om `issuer` befriar den. */
export function liberationProvinces(state: GameState, issuer: NationTag, target: NationTag): ProvinceId[] {
  return Object.keys(state.provinces).filter((id) => {
    const p = state.provinces[id]!;
    return p.owner === issuer && p.core === target;
  }).sort();
}

export function liberateBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (!state.nations[target]) return "Unknown nation";
  if (!state.capitulated.includes(target)) return `${name(state, target)} already exists`;
  if (liberationProvinces(state, issuer, target).length === 0) return `You hold none of ${name(state, target)}'s core provinces`;
  return puppetBlocker(state, issuer);
}

/**
 * Order: befria en utplånad nation. Den får tillbaka sitt kärnland som `issuer` äger och blir
 * lydstat under befriaren (som sedan kan släppa den fri).
 */
export function liberateNation(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = liberateBlocker(state, issuer, target);
  if (err) return err;
  const ids = liberationProvinces(state, issuer, target);
  state.capitulated = state.capitulated.filter((t) => t !== target);
  cede(state, ids, target, events);
  const n = state.nations[target]!;
  if (!n.capital || state.provinces[n.capital]?.owner !== target) n.capital = ids[0]!;
  if (state.relations) {
    changeBelligerence(state, issuer, BELLIGERENCE.liberate);
    for (const t of Object.keys(state.nations).sort()) if (t !== target && t !== issuer && !state.capitulated.includes(t)) changeRelation(state, issuer, t, 5);
  }
  events.push({ type: "nationLiberated", nation: target, by: issuer });
  makePuppet(state, target, issuer, events);
  return null;
}

/** Städar när en nation utplånas: dess lydstater blir fria, och den själv upphör vara lydstat. */
export function puppetsOnEliminated(state: GameState, tag: NationTag) {
  if (!state.puppets) return;
  delete state.puppets[tag];
  for (const p of Object.keys(state.puppets)) if (state.puppets[p] === tag) delete state.puppets[p];
}

/** Tribut: 20 % av lydstatens råvaruproduktion går till herren. Ändrar kartan på plats. */
export function applyTribute(state: GameState, prod: Map<NationTag, Record<Resource, number>>) {
  if (!state.puppets) return;
  for (const p of Object.keys(state.puppets).sort()) {
    const m = state.puppets[p]!;
    const from = prod.get(p);
    if (!from) continue;
    let to = prod.get(m);
    if (!to) prod.set(m, (to = noResources()));
    for (const r of Object.keys(from) as Resource[]) {
      const t = from[r] * PUPPET_TRIBUTE;
      from[r] -= t;
      to[r] = (to[r] ?? 0) + t;
    }
  }
}

/** Är `a` och `b` herre och lydstat (åt något håll)? */
export function puppetPair(state: GameState, a: NationTag, b: NationTag): boolean {
  return masterOf(state, a) === b || masterOf(state, b) === a;
}

