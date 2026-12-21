/**
 * Fraktioner, neutralitet och krigsinträde.
 *
 * - En fraktion (Axis, Allies, Comintern …) har en ledare och medlemmar. Medlemmarna har
 *   militär passage hos varandra och delar försörjningsnät (se hasAccess i diplomacy.ts).
 * - Neutralitet 0–100 per nation. Krigsförklaring kräver neutralitet ≤ 40 eller en krigsorsak
 *   (casus belli) från ett event. Att gå med i en fraktion kräver ≤ 60. Neutraliteten sjunker
 *   när andra förklarar krig och när nationer annekteras, mest för grannar och allierade till offret.
 * - Krigsinträde: anfalls en medlem kallas övriga medlemmar in (försvar). Förklarar ledaren krig
 *   kallas medlemmarna in (anfall) och får tacka nej. AI svarar direkt; människor har 14 dagar.
 *   Den som går in i ett krig på kallelse utlöser inga nya kallelser.
 * - Separatfred: en medlem (inte ledaren) som sluter fred medan andra medlemmar fortsätter
 *   kriget lämnar fraktionen (se peace.ts).
 * - Övrig diplomati: militär passage (begärs, värden kan dra tillbaka den), icke-angreppspakter
 *   (hindrar krigsförklaring; uppsägning tar 30 dagar och gör omvärlden mindre neutral) och
 *   garantier (garantimakten kallas in när den garanterade anfalls; gäller inte fraktionsmedlemmar).
 */
import { isolationBlocker, warNeutralityFor } from "./policy.js";
import { addWar, atWar, hasAccess } from "./diplomacy.js";
import {
  BELLIGERENCE,
  belligerenceOf,
  changeBelligerence,
  changeRelation,
  diploCostBlocker,
  payDiplo,
  relationOf,
  setRelation,
  type DiploCostKind,
} from "./relations.js";
import { afterTerritoryChange, ownedValue, provinceValue } from "./peace.js";
import { grantBlocker, grantTech, researchOf } from "./research.js";
import { addTrade, playerTradeBlocker } from "./trade.js";
import { cede, claimableProvinces, masterOf, puppetBlocker, puppetsOf, puppetsOnEliminated, puppetTargetBlocker, spreadWar } from "./puppets.js";
import type { DiploRequest, Faction, GameState, NationTag, Pact, Resource } from "./state.js";
import type { SimEvent } from "./tick.js";
import { HOURS_PER_DAY } from "./time.js";

/** Högsta neutralitet som tillåter krigsförklaring utan krigsorsak. */
export const WAR_NEUTRALITY = 40;
/** Högsta neutralitet för att gå med i en fraktion. */
export const JOIN_NEUTRALITY = 60;
/** AI tackar ja till en kallelse till anfallskrig om neutraliteten är högst så här. */
export const OFFENSIVE_CALL_NEUTRALITY = 50;
/** En AI-värd ger en krigförande nation passage bara om dess egen neutralitet är högst så här. */
export const ACCESS_WAR_NEUTRALITY = 30;
/** Neutralitet för nationer som scenariot inte anger. */
export const DEFAULT_NEUTRALITY = 60;
/** Så länge en människa har på sig att svara på en förfrågan. */
export const DIPLO_REQUEST_HOURS = 14 * HOURS_PER_DAY;

/** Uppsägningstid för en icke-angreppspakt. */
export const PACT_NOTICE_HOURS = 30 * HOURS_PER_DAY;
/** Neutralitetens förändring när en pakt sägs upp: målets grannar och allierade, respektive alla andra. */
const PACT_DRIFT_NEAR = -3;
const PACT_DRIFT_FAR = -1;

/** Neutralitetens förändring: grannar och allierade till offret, respektive alla andra. */
const WAR_DRIFT_NEAR = -3;
const WAR_DRIFT_FAR = -0.5;
const ANNEX_DRIFT_NEAR = -5;
const ANNEX_DRIFT_FAR = -1;

export function factionOf(state: GameState, tag: NationTag): Faction | undefined {
  const fs = state.factions;
  if (!fs) return undefined;
  for (const f of fs) if (f.members.includes(tag)) return f;
  return undefined;
}

export function factionById(state: GameState, id: string): Faction | undefined {
  return state.factions?.find((f) => f.id === id);
}

/** Är a och b i samma fraktion? */
export function allied(state: GameState, a: NationTag, b: NationTag): boolean {
  if (a === b || !state.factions) return false;
  for (const f of state.factions) if (f.members.includes(a)) return f.members.includes(b);
  return false;
}

/** Neutralitet. Saknar scenariot neutralitet helt är systemet avstängt (0 för alla). */
export function neutralityOf(state: GameState, tag: NationTag): number {
  if (!state.neutrality) return 0;
  return state.neutrality[tag] ?? DEFAULT_NEUTRALITY;
}

export function setNeutrality(state: GameState, tag: NationTag, value: number) {
  if (!state.neutrality) return;
  state.neutrality[tag] = Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

export function pactBetween(state: GameState, a: NationTag, b: NationTag): Pact | undefined {
  const [x, y] = a < b ? [a, b] : [b, a];
  return state.pacts?.find((p) => p.a === x && p.b === y);
}

export function hasGuarantee(state: GameState, guarantor: NationTag, target: NationTag): boolean {
  return !!state.guarantees?.some(([g, t]) => g === guarantor && t === target);
}

/** Passage som `guest` fått genom avtal (inte fraktion), och som värden alltså kan dra tillbaka. */
export function hasAccessGrant(state: GameState, guest: NationTag, host: NationTag): boolean {
  return !!state.access?.some(([g, h]) => g === guest && h === host);
}

export function hasCasusBelli(state: GameState, a: NationTag, b: NationTag): boolean {
  return !!state.casusBelli?.some(([x, y]) => x === a && y === b);
}

/** Grannar och fraktionskamrater: de som påverkas mest när nationen anfalls eller försvinner. */
function closeTo(state: GameState, tag: NationTag): Set<NationTag> {
  const close = neighborNations(state, tag);
  for (const m of factionOf(state, tag)?.members ?? []) close.add(m);
  return close;
}

/** Nationer som kontrollerar land som gränsar till det `tag` äger. */
function neighborNations(state: GameState, tag: NationTag): Set<NationTag> {
  const out = new Set<NationTag>();
  for (const p of Object.values(state.provinces)) {
    if (p.owner !== tag) continue;
    for (const n of p.neighbors) {
      const c = state.provinces[n]?.controller;
      if (c && c !== tag) out.add(c);
    }
  }
  return out;
}

function drift(state: GameState, victim: NationTag, except: NationTag[], near: number, far: number, close = closeTo(state, victim)) {
  for (const tag of Object.keys(state.nations).sort()) {
    if (tag === victim || except.includes(tag) || state.capitulated.includes(tag)) continue;
    setNeutrality(state, tag, neutralityOf(state, tag) + (close.has(tag) ? near : far));
  }
}

/**
 * Varför `a` inte får förklara krig mot `b` (engelska, visas för spelaren), eller null.
 * Gäller spelarens order; events förklarar krig utan neutralitetskrav.
 */
export function warBlocker(state: GameState, a: NationTag, b: NationTag): string | null {
  if (a === b) return "You cannot declare war on yourself";
  if (!state.nations[b]) return "Unknown nation";
  if (state.capitulated.includes(b)) return "That nation has capitulated";
  if (atWar(state, a, b)) return "Already at war";
  if (allied(state, a, b)) return "You are in the same faction";
  const pb = puppetBlocker(state, a);
  if (pb) return pb;
  if (masterOf(state, b) === a) return "They are your puppet";
  const pact = pactBetween(state, a, b);
  if (pact) {
    const name = state.nations[b]?.name ?? b;
    if (pact.endsTick === undefined) return `You have a non-aggression pact with ${name}; cancel it first (${PACT_NOTICE_HOURS / HOURS_PER_DAY} days' notice)`;
    const days = Math.max(1, Math.ceil((pact.endsTick - state.tick) / HOURS_PER_DAY));
    return `Your non-aggression pact with ${name} ends in ${days} ${days === 1 ? "day" : "days"}`;
  }
  const n = neutralityOf(state, a);
  // Reglagen flyttar gränsen: demokratier behöver mer provokation, interventionister mindre (policy.ts).
  const limit = warNeutralityFor(state, a, WAR_NEUTRALITY);
  if (n > limit && !hasCasusBelli(state, a, b)) {
    return `Your neutrality is ${Math.round(n)}; it must be ${limit} or lower to declare war without a casus belli`;
  }
  return null;
}

/**
 * Krigsförklaring med följder: neutraliteten sjunker för omvärlden och fraktionskamrater kallas in.
 * `noCalls`: inga kallelser (kriget är ett svar på en kallelse, eller ett event som anger no_calls).
 */
export function declareWar(state: GameState, a: NationTag, b: NationTag, events: SimEvent[], noCalls = false): boolean {
  if (state.capitulated.includes(a) || state.capitulated.includes(b)) return false;
  const withCause = hasCasusBelli(state, a, b) || noCalls;
  if (!addWar(state, a, b)) return false;
  events.push({ type: "warDeclared", attacker: a, defender: b });
  warRelations(state, a, b, withCause);
  if (state.casusBelli) state.casusBelli = state.casusBelli.filter(([x, y]) => !(x === a && y === b));
  // Kriget bryter pakter och garantier mellan parterna (events kan förklara krig trots pakt).
  if (state.pacts) state.pacts = state.pacts.filter((p) => !((p.a === a && p.b === b) || (p.a === b && p.b === a)));
  if (state.guarantees) state.guarantees = state.guarantees.filter(([g, t]) => !((g === a && t === b) || (g === b && t === a)));
  drift(state, b, [a], WAR_DRIFT_NEAR, WAR_DRIFT_FAR);
  // Herrar och lydstater går i krig tillsammans.
  spreadWar(state, a, b, events);
  if (noCalls) return true;
  // Försvar: offrets fraktionskamrater.
  const fb = factionOf(state, b);
  if (fb) for (const m of fb.members) if (m !== b) issueCall(state, fb.id, b, m, a, true, events);
  // Garantier: garantimakter som inte redan kallats via fraktionen.
  for (const [g, t] of [...(state.guarantees ?? [])].sort()) {
    if (t === b && g !== a && !fb?.members.includes(g)) issueCall(state, "", b, g, a, true, events, true);
  }
  // Anfall: ledaren kallar in sina medlemmar.
  const fa = factionOf(state, a);
  if (fa && fa.leader === a) for (const m of fa.members) if (m !== a) issueCall(state, fa.id, a, m, b, false, events);
  return true;
}

/** Relationer och aggressivitet efter en krigsförklaring (design-diplomati-2 § 1). */
function warRelations(state: GameState, a: NationTag, b: NationTag, withCause: boolean) {
  if (!state.relations) return;
  setRelation(state, a, b, Math.min(relationOf(state, a, b) - 150, -150));
  const bFriends = new Set([...(factionOf(state, b)?.members ?? []), ...(state.guarantees ?? []).filter(([, t]) => t === b).map(([g]) => g)]);
  const near = neighborNations(state, b);
  for (const t of Object.keys(state.nations).sort()) {
    if (t === a || t === b || state.capitulated.includes(t) || allied(state, t, a)) continue;
    changeRelation(state, a, t, bFriends.has(t) ? -50 : near.has(t) ? -20 : -5);
  }
  changeBelligerence(state, a, withCause ? BELLIGERENCE.warWithCause : BELLIGERENCE.warNoCause);
}

function callValid(state: GameState, to: NationTag, enemy: NationTag): boolean {
  return (
    to !== enemy &&
    !state.capitulated.includes(to) &&
    !state.capitulated.includes(enemy) &&
    !atWar(state, to, enemy) &&
    !allied(state, to, enemy)
  );
}

function newRequest(state: GameState, r: Omit<DiploRequest, "id" | "createdTick" | "expiresTick">): DiploRequest {
  const seq = (state.nextDiplo ?? 1);
  state.nextDiplo = seq + 1;
  return { id: `diplo:${seq}`, ...r, createdTick: state.tick, expiresTick: state.tick + DIPLO_REQUEST_HOURS };
}

function issueCall(
  state: GameState,
  faction: string,
  from: NationTag,
  to: NationTag,
  enemy: NationTag,
  defensive: boolean,
  events: SimEvent[],
  guarantee = false,
) {
  if (!callValid(state, to, enemy)) return;
  if (state.diploRequests?.some((r) => r.kind === "call" && r.to === to && r.enemy === enemy)) return;
  send(state, newRequest(state, { kind: "call", from, to, faction, enemy, defensive, ...(guarantee ? { guarantee: true } : {}) }), events);
}

/** Ett skäl i AI:ns bedömning: text för spelaren och dess vikt (+ för ja, − för nej). */
export interface DiploReason {
  text: string;
  value: number;
}

/**
 * Hotas `tag` av en granne som fraktionen kan skydda det mot? En granne utanför fraktionen som är i
 * krig med `tag`, eller en aggressiv granne (aggressivitet ≥ 25) med en relation på −50 eller sämre
 * (så sökte Rumänien skydd mot Sovjet 1940). Att bara luta åt olika håll räcker inte.
 */
function threatenedBy(state: GameState, tag: NationTag, factionId: string): NationTag | null {
  const f = factionById(state, factionId);
  if (!f) return null;
  for (const n of [...neighborNations(state, tag)].sort()) {
    if (n === tag || f.members.includes(n)) continue;
    if (atWar(state, tag, n) || (belligerenceOf(state, n) >= 25 && relationOf(state, tag, n) <= -50)) return n;
  }
  return null;
}

/**
 * AI:ns bedömning av en förfrågan, som en summa av skäl (design-diplomati-2 § 3). Ja om summan är
 * större än noll. Skälen visas för spelaren i svarsrutan.
 */
export function evaluate(state: GameState, r: DiploRequest): { accept: boolean; score: number; reasons: DiploReason[] } {
  const reasons: DiploReason[] = [];
  const add = (text: string, value: number) => {
    if (value !== 0) reasons.push({ text, value: Math.round(value) });
  };
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  const rel = relationOf(state, r.from, r.to);
  const relText = `Relation ${rel > 0 ? "+" : ""}${Math.round(rel)}`;
  const bell = belligerenceOf(state, r.from);
  const lean = state.lean?.[r.to];
  const done = (accept: boolean) => ({ accept, score: reasons.reduce((s, x) => s + x.value, 0), reasons });

  if (r.kind === "call") {
    if (r.defensive) {
      add("Bound to defend an ally", 100);
      return done(true);
    }
    const n = neutralityOf(state, r.to);
    add(`Neutrality ${Math.round(n)}`, OFFENSIVE_CALL_NEUTRALITY - n + 1);
    return done(n <= OFFENSIVE_CALL_NEUTRALITY);
  }

  if (r.kind === "invite" || r.kind === "join" || r.kind === "alliance") {
    // Den som ska gå med (eller ledaren som tar emot en ansökan) väger skälen.
    const joiner = r.kind === "join" ? r.from : r.to;
    const block = r.kind === "alliance" ? allianceBlocker(state, r.from, r.to) : joinBlocker(state, joiner, r.faction);
    if (block) {
      add(block, -999);
      return done(false);
    }
    add("Joining an alliance is a big step", -50);
    add(relText, rel / 2);
    const fid = r.kind === "alliance" ? undefined : r.faction;
    if (r.kind === "join") {
      const ln = state.lean?.[r.from];
      add(ln === fid ? `${name(r.from)} leans towards us` : ln ? `${name(r.from)} leans towards another faction` : `${name(r.from)} has no leaning`, ln === fid ? 40 : ln ? -60 : 0);
      add(`Belligerence of ${name(r.from)} ${Math.round(bell)}`, -bell / 2);
      return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
    }
    const sameSide = fid ? lean === fid : lean !== undefined && lean === state.lean?.[r.from];
    add(sameSide ? "Leans towards this side" : lean ? `Leans towards ${factionById(state, lean)?.name ?? lean}` : "No leaning", sameSide ? 40 : lean ? -80 : 0);
    const n = neutralityOf(state, r.to);
    add(`Neutrality ${Math.round(n)}`, -(n - 30));
    if (fid) {
      const threat = threatenedBy(state, r.to, fid);
      if (threat) add(`Threatened by ${name(threat)}`, 40);
      else if (factionById(state, fid)?.members.some((m) => state.wars.some(([x, y]) => x === m || y === m))) add("Would be dragged into the faction's war", -30);
    }
    add(`Belligerence of ${name(r.from)} ${Math.round(bell)}`, -bell / 2);
    return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
  }

  if (r.kind === "blueprint") {
    // Den som har ritningen väger: allierade delar med sig om relationen är god.
    add("Sharing our secrets", -40);
    add(relText, rel / 2);
    if (allied(state, r.from, r.to)) add("We are allies", 30);
    if (masterOf(state, r.to) === r.from) add("Our master demands it", 100);
    if (state.wars.some(([a, b]) => (a === r.from || b === r.from) && state.wars.some(([c, d]) => (c === r.to && (d === a || d === b)) || (d === r.to && (c === a || c === b)))))
      add("They fight our enemies", 20);
    return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
  }
  if (r.kind === "demand") {
    // Målet väger: hur starka är de, vem skyddar oss, hur mycket förlorar vi?
    const ids = (r.provinces ?? []).filter((id) => state.provinces[id]?.owner === r.to);
    add("Giving up our land is humiliating", -40);
    const ic = (t: NationTag) => state.economy?.[t]?.ic ?? 0;
    const ratio = ic(r.from) / Math.max(1, ic(r.to));
    add(
      ratio >= 1.2 ? `${name(r.from)} is ${ratio >= 10 ? "over 10" : ratio.toFixed(1)} times as strong` : `${name(r.from)} is not stronger than us`,
      ratio >= 3 ? 60 : ratio >= 2 ? 40 : ratio >= 1.2 ? 15 : -30,
    );
    const protectors = new Set<NationTag>();
    for (const m of factionOf(state, r.to)?.members ?? []) if (m !== r.to && m !== r.from) protectors.add(m);
    for (const [g, t] of state.guarantees ?? []) if (t === r.to && g !== r.from) protectors.add(g);
    const pm = masterOf(state, r.to);
    if (pm && pm !== r.from) protectors.add(pm);
    const strong = [...protectors].filter((p) => ic(p) >= ic(r.from) / 3).sort();
    if (strong.length) add(`Protected by ${strong.map(name).join(", ")}`, -Math.min(60, 30 * strong.length));
    const lost = ids.reduce((s, id) => s + provinceValue(state, state.provinces[id]!), 0);
    const share = lost / Math.max(1, ownedValue(state, r.to));
    add(`Would lose ${Math.round(share * 100)}% of our country`, -share * 150);
    add(relText, rel / 4);
    const n = neutralityOf(state, r.to);
    add(`Neutrality ${Math.round(n)}`, (n - 50) / 2);
    if (state.wars.some(([a, b]) => a === r.from || b === r.from)) add(`${name(r.from)} is already at war`, -20);
    add(`Fears the belligerent ${name(r.from)}`, bell / 4);
    return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
  }

  if (r.kind === "access") {
    // Aldrig den som är i krig med värdens garantimakt.
    const g = (state.guarantees ?? []).find(([gg, t]) => t === r.to && atWar(state, gg, r.from));
    if (g) {
      add(`At war with ${name(g[0])}, who guarantees us`, -999);
      return done(false);
    }
    add("Foreign troops on our soil", -20);
    add(relText, rel / 2);
    const f = factionOf(state, r.from);
    add(f && lean === f.id ? "Leans towards their faction" : lean ? "Leans towards another faction" : "No leaning", f && lean === f.id ? 30 : lean ? -60 : 0);
    const belligerent = state.wars.some(([a, b]) => a === r.from || b === r.from);
    const n = neutralityOf(state, r.to);
    if (belligerent) add(n <= ACCESS_WAR_NEUTRALITY ? "Ready to take sides in the war" : "Wants to stay out of their war", n <= ACCESS_WAR_NEUTRALITY ? 0 : -60);
    add(`Belligerence of ${name(r.from)} ${Math.round(bell)}`, -bell / 2);
    return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
  }

  // Pakt: ja, om relationen inte är dålig och landet inte lutar åt en fraktion i krig med förslagsställaren.
  add("Peace on the border is welcome", 20);
  add(relText, rel / 4);
  const leanFaction = lean ? factionById(state, lean) : undefined;
  if (leanFaction?.members.some((m) => atWar(state, m, r.from))) add(`Leans towards ${leanFaction.name}, at war with ${name(r.from)}`, -100);
  add(`Belligerence of ${name(r.from)} ${Math.round(bell)}`, -bell / 2);
  return done(reasons.reduce((s, x) => s + x.value, 0) > 0);
}

/** AI:ns svar på en förfrågan. */
export function aiAccepts(state: GameState, r: DiploRequest): boolean {
  return evaluate(state, r).accept;
}

/** Varför `tag` inte kan gå med i fraktionen (engelska), eller null. */
export function joinBlocker(state: GameState, tag: NationTag, factionId: string): string | null {
  const f = factionById(state, factionId);
  if (!f) return "Unknown faction";
  if (state.capitulated.includes(tag)) return "That nation has capitulated";
  if (f.members.includes(tag)) return "Already a member";
  const pm = masterOf(state, tag);
  if (pm) return `${state.nations[tag]?.name ?? tag} is a puppet of ${state.nations[pm]?.name ?? pm}`;
  if (factionOf(state, tag)) return "Already in a faction; leave it first";
  const iso = isolationBlocker(state, tag);
  if (iso) return iso;
  const n = neutralityOf(state, tag);
  if (n > JOIN_NEUTRALITY) return `Neutrality is ${Math.round(n)}; it must be ${JOIN_NEUTRALITY} or lower to join a faction`;
  if (f.members.some((m) => atWar(state, tag, m))) return "At war with a member of the faction";
  return null;
}

/** Lägger till en medlem (lämnar ev. tidigare fraktion). */
export function addMember(state: GameState, tag: NationTag, factionId: string, events: SimEvent[]) {
  const f = factionById(state, factionId);
  if (!f || f.members.includes(tag) || state.capitulated.includes(tag)) return;
  if (factionOf(state, tag)) removeMember(state, tag, events, "left");
  f.members = [...f.members, tag].sort();
  if (state.diploRequests) {
    state.diploRequests = state.diploRequests.filter((r) => !((r.kind === "join" && r.from === tag) || (r.kind === "invite" && r.to === tag)));
  }
  events.push({ type: "factionJoined", nation: tag, faction: f.id });
  for (const p of puppetsOf(state, tag)) if (!f.members.includes(p)) addMember(state, p, f.id, events);
}

/** Tar bort en medlem. Lämnar ledaren blir första kvarvarande medlem ledare; tom fraktion upplöses. */
export function removeMember(state: GameState, tag: NationTag, events: SimEvent[], reason: "left" | "separatePeace" | "eliminated") {
  const f = factionOf(state, tag);
  if (!f) return;
  f.members = f.members.filter((m) => m !== tag);
  if (f.leader === tag) {
    const next = f.members.find((m) => !state.capitulated.includes(m));
    if (next) f.leader = next;
  }
  if (f.members.length === 0) state.factions = state.factions!.filter((x) => x !== f);
  if (state.diploRequests) {
    state.diploRequests = state.diploRequests.filter(
      (r) => !(r.faction === f.id && (r.to === tag || r.from === tag)),
    );
  }
  if (reason !== "eliminated") {
    events.push({ type: "factionLeft", nation: tag, faction: f.id, reason });
    for (const p of puppetsOf(state, tag)) if (f.members.includes(p)) removeMember(state, p, events, reason);
    afterTerritoryChange(state); // trupper i före detta allierades land går hem
  }
}

/**
 * Nationen är ute ur spelet: lämnar sin fraktion, och omvärlden blir mindre neutral.
 * (Landet har redan bytt ägare; "grannar" är därför fraktionskamraterna och den nya ägarens grannar.)
 */
export function onNationEliminated(state: GameState, tag: NationTag, by: NationTag | null) {
  const close = new Set(factionOf(state, tag)?.members ?? []);
  if (by) for (const n of neighborNations(state, by)) close.add(n);
  removeMember(state, tag, [], "eliminated");
  puppetsOnEliminated(state, tag);
  if (state.diploRequests) state.diploRequests = state.diploRequests.filter((r) => r.from !== tag && r.to !== tag && r.enemy !== tag);
  if (state.casusBelli) state.casusBelli = state.casusBelli.filter(([a, b]) => a !== tag && b !== tag);
  if (state.pacts) state.pacts = state.pacts.filter((p) => p.a !== tag && p.b !== tag);
  if (state.guarantees) state.guarantees = state.guarantees.filter(([g, t]) => g !== tag && t !== tag);
  if (state.access) state.access = state.access.filter(([g, h]) => g !== tag && h !== tag);
  drift(state, tag, by ? [by] : [], ANNEX_DRIFT_NEAR, ANNEX_DRIFT_FAR, close);
  if (by && state.relations) {
    changeBelligerence(state, by, BELLIGERENCE.annex);
    for (const t of Object.keys(state.nations).sort()) if (t !== by && !state.capitulated.includes(t) && !allied(state, t, by)) changeRelation(state, by, t, -10);
  }
}

/** Verkställer svaret på en förfrågan. */
function answer(state: GameState, r: DiploRequest, accept: boolean, events: SimEvent[], reasons?: DiploReason[]) {
  if (state.diploRequests) state.diploRequests = state.diploRequests.filter((x) => x.id !== r.id);
  // Accepterade förslag förbättrar relationen, avslagna försämrar den (inte kallelser).
  let relationChange: number | undefined;
  if (state.relations && r.kind !== "call") {
    relationChange = r.kind === "demand" ? (accept ? -30 : -20) : accept ? 10 : -5;
    changeRelation(state, r.from, r.to, relationChange);
  }
  events.push({ type: "diploAnswered", request: r, accepted: accept, ...(reasons ? { reasons } : {}), ...(relationChange !== undefined ? { relationChange, relation: relationOf(state, r.from, r.to) } : {}) });
  if (r.kind === "blueprint") {
    if (accept && r.tech) grantTech(state, r.from, r.tech, events);
    return;
  }
  if (r.kind === "trade") {
    if (accept && r.trade) {
      const t = r.trade;
      addTrade(state, t.buy ? r.to : r.from, t.buy ? r.from : r.to, t.resource, t.amount, events, t.price, payOf(t));
    }
    return;
  }
  if (r.kind === "demand") {
    if (accept) {
      cede(state, (r.provinces ?? []).filter((id) => state.provinces[id]?.owner === r.to), r.from, events);
      if (state.relations) changeBelligerence(state, r.from, BELLIGERENCE.demandAccepted);
      afterTerritoryChange(state);
    } else if (!hasCasusBelli(state, r.from, r.to)) {
      // Ett avvisat krav ger casus belli: man kan ta det med vapen utan neutralitetskrav.
      (state.casusBelli ??= []).push([r.from, r.to]);
    }
    return;
  }
  if (!accept) return;
  if (r.kind === "call") {
    if (callValid(state, r.to, r.enemy!)) declareWar(state, r.to, r.enemy!, events, true);
  } else if (r.kind === "access") {
    if (!hasAccessGrant(state, r.from, r.to)) (state.access ??= []).push([r.from, r.to]);
  } else if (r.kind === "pact") {
    if (!pactBetween(state, r.from, r.to)) {
      const [a, b] = r.from < r.to ? [r.from, r.to] : [r.to, r.from];
      (state.pacts ??= []).push({ a, b });
    }
  } else if (r.kind === "join") {
    if (joinBlocker(state, r.from, r.faction) === null) addMember(state, r.from, r.faction, events);
  } else if (r.kind === "alliance") {
    if (allianceBlocker(state, r.from, r.to) === null) createAlliance(state, r.from, r.to, events);
  } else if (joinBlocker(state, r.to, r.faction) === null) {
    addMember(state, r.to, r.faction, events);
  }
}

function alive(state: GameState, ...tags: NationTag[]): boolean {
  return tags.every((t) => !!state.nations[t] && !state.capitulated.includes(t));
}

function requestValid(state: GameState, r: DiploRequest): boolean {
  if (r.kind === "alliance") return allianceBlocker(state, r.from, r.to) === null;
  if (r.kind === "trade") return !!r.trade && playerTradeBlocker(state, r.from, r.to, r.trade.resource, r.trade.amount, r.trade.buy, r.trade.price, payOf(r.trade)) === null;
  if (r.kind === "blueprint") return requestBlueprintBlocker(state, r.from, r.to, r.tech ?? "", true) === null;
  if (r.kind === "demand") return alive(state, r.from, r.to) && !atWar(state, r.from, r.to) && !!r.provinces?.some((id) => state.provinces[id]?.owner === r.to);
  if (r.kind === "access") return alive(state, r.from, r.to) && !hasAccess(state, r.from, r.to) && !atWar(state, r.from, r.to);
  if (r.kind === "pact") return alive(state, r.from, r.to) && !pactBetween(state, r.from, r.to) && !atWar(state, r.from, r.to) && !allied(state, r.from, r.to);
  if (r.kind === "call" && r.guarantee) return hasGuarantee(state, r.to, r.from) && callValid(state, r.to, r.enemy!);
  const f = factionById(state, r.faction);
  if (!f) return false;
  if (r.kind === "call") return f.members.includes(r.to) && callValid(state, r.to, r.enemy!);
  if (r.kind === "join") return f.leader === r.to && joinBlocker(state, r.from, r.faction) === null;
  return f.leader === r.from && joinBlocker(state, r.to, r.faction) === null;
}

/** Spelaren svarar på en förfrågan. */
export function respondDiplo(state: GameState, issuer: NationTag, id: string, accept: boolean, events: SimEvent[]): string | null {
  const r = state.diploRequests?.find((x) => x.id === id);
  if (!r) return "That request is no longer valid";
  if (r.to !== issuer) return "That request is not addressed to you";
  if (accept && !requestValid(state, r)) {
    state.diploRequests = state.diploRequests!.filter((x) => x !== r);
    return "The situation has changed; the request is no longer valid";
  }
  answer(state, r, accept, events);
  return null;
}

/** Order: be att få gå med i en fraktion. AI-ledare svarar direkt. */
export function requestJoin(state: GameState, issuer: NationTag, factionId: string, events: SimEvent[]): string | null {
  const err = joinBlocker(state, issuer, factionId);
  if (err) return err;
  const f = factionById(state, factionId)!;
  if (state.diploRequests?.some((r) => r.kind === "join" && r.from === issuer)) return "You have already asked to join";
  const cost = diploCostBlocker(state, issuer, f.leader, "join");
  if (cost) return cost;
  send(state, newRequest(state, { kind: "join", from: issuer, to: f.leader, faction: f.id }), events, "join");
  return null;
}

/** Order: ledaren bjuder in en nation. */
export function inviteToFaction(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const f = factionOf(state, issuer);
  if (!f || f.leader !== issuer) return "Only a faction leader can invite";
  const pb = puppetBlocker(state, issuer);
  if (pb) return pb;
  if (!state.nations[target]) return "Unknown nation";
  const err = joinBlocker(state, target, f.id);
  if (err) return err;
  if (state.diploRequests?.some((r) => r.kind === "invite" && r.to === target && r.faction === f.id)) return "Already invited";
  const cost = diploCostBlocker(state, issuer, target, "invite");
  if (cost) return cost;
  send(state, newRequest(state, { kind: "invite", from: issuer, to: target, faction: f.id }), events, "invite");
  return null;
}

/** Order: lämna fraktionen. Går bara i fred, och inte för ledaren. */
export function leaveFaction(state: GameState, issuer: NationTag, events: SimEvent[]): string | null {
  const f = factionOf(state, issuer);
  if (!f) return "You are not in a faction";
  if (f.leader === issuer) return "The leader cannot leave the faction";
  const pb = puppetBlocker(state, issuer);
  if (pb) return pb;
  if (state.wars.some(([a, b]) => a === issuer || b === issuer)) return "You can only leave a faction while at peace";
  removeMember(state, issuer, events, "left");
  return null;
}

/** Skickar en förfrågan: AI svarar direkt, en människa får den i kön. */
function send(state: GameState, req: DiploRequest, events: SimEvent[], cost?: DiploCostKind) {
  if (cost) payDiplo(state, req.from, req.to, cost);
  events.push({ type: "diploRequest", request: req });
  if (state.humanNations.includes(req.to)) (state.diploRequests ??= []).push(req);
  else {
    const e = evaluate(state, req);
    answer(state, req, e.accept, events, e.reasons);
  }
}

function pending(state: GameState, kind: DiploRequest["kind"], from: NationTag, to: NationTag): boolean {
  return !!state.diploRequests?.some((r) => r.kind === kind && r.from === from && r.to === to);
}

/** Order: be om militär passage. */
export function requestAccess(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  if (atWar(state, issuer, target)) return "You are at war with them";
  if (hasAccess(state, issuer, target)) return "You already have military access";
  if (pending(state, "access", issuer, target)) return "You have already asked";
  const cost = diploCostBlocker(state, issuer, target, "access");
  if (cost) return cost;
  send(state, newRequest(state, { kind: "access", from: issuer, to: target, faction: "" }), events, "access");
  return null;
}

/** Order: värden drar tillbaka passage den gett (inte fraktionens). Gästens trupper går hem. */
export function revokeAccess(state: GameState, issuer: NationTag, guest: NationTag, events: SimEvent[]): string | null {
  if (!hasAccessGrant(state, guest, issuer)) return "They have no military access agreement with you";
  state.access = state.access!.filter(([g, h]) => !(g === guest && h === issuer));
  events.push({ type: "accessRevoked", guest, host: issuer });
  afterTerritoryChange(state);
  return null;
}

/** Order: föreslå en icke-angreppspakt. */
export function proposePact(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  if (atWar(state, issuer, target)) return "You are at war with them";
  if (allied(state, issuer, target)) return "You are in the same faction";
  if (pactBetween(state, issuer, target)) return "You already have a pact";
  if (pending(state, "pact", issuer, target)) return "You have already proposed a pact";
  const cost = diploCostBlocker(state, issuer, target, "pact");
  if (cost) return cost;
  send(state, newRequest(state, { kind: "pact", from: issuer, to: target, faction: "" }), events, "pact");
  return null;
}

/** Order: säg upp en pakt. Den gäller i 30 dagar till, och omvärlden blir mindre neutral. */
export function cancelPact(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const pact = pactBetween(state, issuer, target);
  if (!pact) return "You have no pact with them";
  if (pact.endsTick !== undefined) return "The pact has already been cancelled";
  pact.endsTick = state.tick + PACT_NOTICE_HOURS;
  drift(state, target, [issuer], PACT_DRIFT_NEAR, PACT_DRIFT_FAR);
  if (state.relations) {
    changeBelligerence(state, issuer, BELLIGERENCE.pactCancelled);
    changeRelation(state, issuer, target, -40);
  }
  events.push({ type: "pactCancelled", by: issuer, other: target, endsTick: pact.endsTick });
  return null;
}

/** Varför `issuer` inte kan garantera `target` (engelska), eller null. */
export function guaranteeBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  if (hasGuarantee(state, issuer, target)) return "Already guaranteed";
  if (atWar(state, issuer, target)) return "You are at war with them";
  if (factionOf(state, target)) return "They are protected by their faction";
  const pb = puppetBlocker(state, issuer) ?? puppetTargetBlocker(state, target);
  if (pb) return pb;
  const n = neutralityOf(state, issuer);
  if (n > JOIN_NEUTRALITY) return `Your neutrality is ${Math.round(n)}; it must be ${JOIN_NEUTRALITY} or lower to give guarantees`;
  return null;
}

/** Order: garantera en nations självständighet (ensidigt). */
export function giveGuarantee(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = guaranteeBlocker(state, issuer, target) ?? diploCostBlocker(state, issuer, target, "guarantee");
  if (err) return err;
  payDiplo(state, issuer, target, "guarantee");
  if (state.relations) changeRelation(state, issuer, target, 30);
  (state.guarantees ??= []).push([issuer, target]);
  events.push({ type: "guaranteeChanged", guarantor: issuer, target, given: true });
  return null;
}

export function revokeGuarantee(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  if (!hasGuarantee(state, issuer, target)) return "You have not guaranteed them";
  state.guarantees = state.guarantees!.filter(([g, t]) => !(g === issuer && t === target));
  events.push({ type: "guaranteeChanged", guarantor: issuer, target, given: false });
  return null;
}

/** Pakter vars uppsägningstid gått ut upphör; garantier för den som gått med i en fraktion upphör. */
function expire(state: GameState, events: SimEvent[]) {
  if (state.pacts?.some((p) => p.endsTick !== undefined && state.tick >= p.endsTick)) {
    for (const p of state.pacts.filter((x) => x.endsTick !== undefined && state.tick >= x.endsTick)) {
      events.push({ type: "pactEnded", a: p.a, b: p.b });
    }
    state.pacts = state.pacts.filter((p) => p.endsTick === undefined || state.tick < p.endsTick);
  }
  if (state.guarantees?.length) {
    for (const [g, t] of [...state.guarantees]) {
      if (factionOf(state, t)) {
        state.guarantees = state.guarantees.filter(([x, y]) => !(x === g && y === t));
        events.push({ type: "guaranteeChanged", guarantor: g, target: t, given: false });
      }
    }
  }
}

/** Varje timme: ogiltiga förfrågningar tas bort, utgångna avböjs, AI svarar om spelaren lämnat. */
export function processDiplo(state: GameState, events: SimEvent[]) {
  expire(state, events);
  if (!state.diploRequests?.length) return;
  for (const r of [...state.diploRequests]) {
    if (!state.diploRequests.includes(r)) continue;
    if (!requestValid(state, r)) {
      state.diploRequests = state.diploRequests.filter((x) => x !== r);
    } else if (!state.humanNations.includes(r.to)) {
      const e = evaluate(state, r);
      answer(state, r, e.accept, events, e.reasons);
    } else if (state.tick >= r.expiresTick) {
      answer(state, r, false, events);
    }
  }
}

/** Varför `issuer` inte kan påverka `target` (engelska), eller null. */
export function influenceBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  if (!state.relations) return "Relations are not in use in this scenario";
  if (atWar(state, issuer, target)) return "You are at war with them";
  if (relationOf(state, issuer, target) >= 200) return "Relations cannot get any better";
  return diploCostBlocker(state, issuer, target, "influence");
}

/** Hur mycket påverkan höjer relationen: mindre om landet lutar åt en fiende eller vi är aggressiva. */
export function influenceGain(state: GameState, issuer: NationTag, target: NationTag): number {
  const lean = state.lean?.[target];
  const mine = factionOf(state, issuer)?.id ?? state.lean?.[issuer];
  let g = 20;
  if (lean && mine && lean === mine) g += 5;
  else if (lean && mine && lean !== mine) g -= 10;
  g -= belligerenceOf(state, issuer) / 10;
  return Math.max(5, Math.round(g));
}

/** Order: påverka en nation (som i HoI2) – inget svar krävs, relationen förbättras. */
export function influenceNation(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = influenceBlocker(state, issuer, target);
  if (err) return err;
  payDiplo(state, issuer, target, "influence");
  const gain = influenceGain(state, issuer, target);
  changeRelation(state, issuer, target, gain);
  events.push({ type: "influenced", from: issuer, to: target, change: gain, relation: relationOf(state, issuer, target) });
  return null;
}

/** Varför `a` inte kan bilda en ny allians med `b` (engelska), eller null. */
export function allianceBlocker(state: GameState, a: NationTag, b: NationTag): string | null {
  if (a === b || !alive(state, a, b)) return "Unknown nation";
  const pb = puppetBlocker(state, a) ?? puppetTargetBlocker(state, b);
  if (pb) return pb;
  if (factionOf(state, a)) return "You are already in a faction";
  if (factionOf(state, b)) return `${state.nations[b]?.name ?? b} is already in a faction`;
  if (atWar(state, a, b)) return "You are at war with them";
  const iso = isolationBlocker(state, a) ?? isolationBlocker(state, b);
  if (iso) return iso;
  for (const t of [a, b]) {
    const n = neutralityOf(state, t);
    if (n > JOIN_NEUTRALITY) return `${t === a ? "Your" : `${state.nations[b]?.name ?? b}'s`} neutrality is ${Math.round(n)}; it must be ${JOIN_NEUTRALITY} or lower`;
  }
  return null;
}

/** Order: föreslå en ny allians (båda utan fraktion). Den som föreslår blir ledare. */
export function offerAlliance(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = allianceBlocker(state, issuer, target) ?? diploCostBlocker(state, issuer, target, "alliance");
  if (err) return err;
  if (pending(state, "alliance", issuer, target)) return "You have already proposed an alliance";
  send(state, newRequest(state, { kind: "alliance", from: issuer, to: target, faction: "" }), events, "alliance");
  return null;
}

/** Bildar en ny fraktion med `leader` som ledare. */
function createAlliance(state: GameState, leader: NationTag, other: NationTag, events: SimEvent[]) {
  const id = `alliance_${leader.toLowerCase()}`;
  const name = `${state.nations[leader]?.name ?? leader} Alliance`;
  (state.factions ??= []).push({ id, name, leader, members: [leader, other].sort(), color: state.nations[leader]?.color ?? "#888" });
  events.push({ type: "factionJoined", nation: leader, faction: id });
  events.push({ type: "factionJoined", nation: other, faction: id });
}

/** Varför `issuer` inte kan kräva land av `target` (engelska), eller null. */
export function demandBlocker(state: GameState, issuer: NationTag, target: NationTag): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  const pb = puppetBlocker(state, issuer) ?? puppetTargetBlocker(state, target);
  if (pb) return pb;
  if (atWar(state, issuer, target)) return "You are at war with them; take it by force or in the peace";
  if (allied(state, issuer, target)) return "You are in the same faction";
  if (claimableProvinces(state, issuer, target).length === 0) return "You have no claims on their territory";
  if (pending(state, "demand", issuer, target)) return "You have already made demands";
  return null;
}

/**
 * Order: kräv sina kärnprovinser och anspråk av `target`. Ja: landet lämnas över och aggressiviteten
 * stiger. Nej: casus belli mot `target`.
 */
export function demandTerritory(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const err = demandBlocker(state, issuer, target) ?? diploCostBlocker(state, issuer, target, "demand");
  if (err) return err;
  send(state, newRequest(state, { kind: "demand", from: issuer, to: target, faction: "", provinces: claimableProvinces(state, issuer, target) }), events, "demand");
  return null;
}

/** Varför `issuer` inte kan be `target` om en ritning (engelska), eller null. */
export function requestBlueprintBlocker(state: GameState, issuer: NationTag, target: NationTag, tech: string, ignoreCost = false): string | null {
  if (target === issuer || !alive(state, target)) return "Unknown nation";
  const partner = allied(state, issuer, target) || masterOf(state, issuer) === target || masterOf(state, target) === issuer;
  if (!partner) return "Only allies and puppets share blueprints";
  if (!researchOf(state, target).done.includes(tech)) return "They do not have that technology";
  const err = grantBlocker(state, issuer, tech);
  if (err) return err === "They already have it" ? "You already have it" : err;
  if (!ignoreCost && pending(state, "blueprint", issuer, target)) return "You have already asked";
  return null;
}

/** Order: be en allierad om en ritning. Ja: tekniken blir klar direkt. */
export function requestBlueprint(state: GameState, issuer: NationTag, target: NationTag, tech: string, events: SimEvent[]): string | null {
  const err = requestBlueprintBlocker(state, issuer, target, tech) ?? diploCostBlocker(state, issuer, target, "blueprint");
  if (err) return err;
  send(state, newRequest(state, { kind: "blueprint", from: issuer, to: target, faction: "", tech }), events, "blueprint");
  return null;
}

/** Order: föreslå ett handelsavtal till en annan spelare (pris i IC per dag, 0 = gåva). */
export function requestPlayerTrade(
  state: GameState,
  issuer: NationTag,
  partner: NationTag,
  resource: Resource,
  amount: number,
  buy: boolean,
  price: number,
  events: SimEvent[],
  pay?: { resource: Resource; amount: number },
): string | null {
  const err = playerTradeBlocker(state, issuer, partner, resource, amount, buy, price, pay);
  if (err) return err;
  const trade = {
    resource,
    amount: Math.round(amount * 10) / 10,
    buy,
    price: pay ? 0 : Math.round(price * 100) / 100,
    ...(pay ? { payResource: pay.resource, payAmount: Math.round(pay.amount * 10) / 10 } : {}),
  };
  send(state, newRequest(state, { kind: "trade", from: issuer, to: partner, faction: "", trade }), events);
  return null;
}

/** Byteshandelns betalning i en förfrågan, om den finns. */
function payOf(t: NonNullable<DiploRequest["trade"]>): { resource: Resource; amount: number } | undefined {
  return t.payResource && t.payAmount ? { resource: t.payResource, amount: t.payAmount } : undefined;
}
