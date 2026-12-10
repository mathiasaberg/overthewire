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
 */
import { addWar, atWar } from "./diplomacy.js";
import { afterTerritoryChange } from "./peace.js";
import type { DiploRequest, Faction, GameState, NationTag } from "./state.js";
import type { SimEvent } from "./tick.js";
import { HOURS_PER_DAY } from "./time.js";

/** Högsta neutralitet som tillåter krigsförklaring utan krigsorsak. */
export const WAR_NEUTRALITY = 40;
/** Högsta neutralitet för att gå med i en fraktion. */
export const JOIN_NEUTRALITY = 60;
/** AI tackar ja till en kallelse till anfallskrig om neutraliteten är högst så här. */
export const OFFENSIVE_CALL_NEUTRALITY = 50;
/** Neutralitet för nationer som scenariot inte anger. */
export const DEFAULT_NEUTRALITY = 60;
/** Så länge en människa har på sig att svara på en förfrågan. */
export const DIPLO_REQUEST_HOURS = 14 * HOURS_PER_DAY;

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
  const n = neutralityOf(state, a);
  if (n > WAR_NEUTRALITY && !hasCasusBelli(state, a, b)) {
    return `Your neutrality is ${Math.round(n)}; it must be ${WAR_NEUTRALITY} or lower to declare war without a casus belli`;
  }
  return null;
}

/**
 * Krigsförklaring med följder: neutraliteten sjunker för omvärlden och fraktionskamrater kallas in.
 * `noCalls`: inga kallelser (kriget är ett svar på en kallelse, eller ett event som anger no_calls).
 */
export function declareWar(state: GameState, a: NationTag, b: NationTag, events: SimEvent[], noCalls = false): boolean {
  if (state.capitulated.includes(a) || state.capitulated.includes(b)) return false;
  if (!addWar(state, a, b)) return false;
  events.push({ type: "warDeclared", attacker: a, defender: b });
  if (state.casusBelli) state.casusBelli = state.casusBelli.filter(([x, y]) => !(x === a && y === b));
  drift(state, b, [a], WAR_DRIFT_NEAR, WAR_DRIFT_FAR);
  if (noCalls) return true;
  // Försvar: offrets fraktionskamrater.
  const fb = factionOf(state, b);
  if (fb) for (const m of fb.members) if (m !== b) issueCall(state, fb, b, m, a, true, events);
  // Anfall: ledaren kallar in sina medlemmar.
  const fa = factionOf(state, a);
  if (fa && fa.leader === a) for (const m of fa.members) if (m !== a) issueCall(state, fa, a, m, b, false, events);
  return true;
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

function issueCall(state: GameState, f: Faction, from: NationTag, to: NationTag, enemy: NationTag, defensive: boolean, events: SimEvent[]) {
  if (!callValid(state, to, enemy)) return;
  if (state.diploRequests?.some((r) => r.kind === "call" && r.to === to && r.enemy === enemy)) return;
  const req = newRequest(state, { kind: "call", from, to, faction: f.id, enemy, defensive });
  events.push({ type: "diploRequest", request: req });
  if (state.humanNations.includes(to)) (state.diploRequests ??= []).push(req);
  else answer(state, req, aiAccepts(state, req), events);
}

/** AI:ns svar på en förfrågan. */
export function aiAccepts(state: GameState, r: DiploRequest): boolean {
  if (r.kind === "call") return !!r.defensive || neutralityOf(state, r.to) <= OFFENSIVE_CALL_NEUTRALITY;
  if (r.kind === "join") return joinBlocker(state, r.from, r.faction) === null;
  // Inbjudan: bara den som lutar åt fraktionen.
  return state.lean?.[r.to] === r.faction && joinBlocker(state, r.to, r.faction) === null;
}

/** Varför `tag` inte kan gå med i fraktionen (engelska), eller null. */
export function joinBlocker(state: GameState, tag: NationTag, factionId: string): string | null {
  const f = factionById(state, factionId);
  if (!f) return "Unknown faction";
  if (state.capitulated.includes(tag)) return "That nation has capitulated";
  if (f.members.includes(tag)) return "Already a member";
  if (factionOf(state, tag)) return "Already in a faction; leave it first";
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
  if (state.diploRequests) state.diploRequests = state.diploRequests.filter((r) => r.from !== tag && r.to !== tag && r.enemy !== tag);
  if (state.casusBelli) state.casusBelli = state.casusBelli.filter(([a, b]) => a !== tag && b !== tag);
  drift(state, tag, by ? [by] : [], ANNEX_DRIFT_NEAR, ANNEX_DRIFT_FAR, close);
}

/** Verkställer svaret på en förfrågan. */
function answer(state: GameState, r: DiploRequest, accept: boolean, events: SimEvent[]) {
  if (state.diploRequests) state.diploRequests = state.diploRequests.filter((x) => x.id !== r.id);
  events.push({ type: "diploAnswered", request: r, accepted: accept });
  if (!accept) return;
  if (r.kind === "call") {
    if (callValid(state, r.to, r.enemy!)) declareWar(state, r.to, r.enemy!, events, true);
  } else if (r.kind === "join") {
    if (joinBlocker(state, r.from, r.faction) === null) addMember(state, r.from, r.faction, events);
  } else if (joinBlocker(state, r.to, r.faction) === null) {
    addMember(state, r.to, r.faction, events);
  }
}

function requestValid(state: GameState, r: DiploRequest): boolean {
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
  const req = newRequest(state, { kind: "join", from: issuer, to: f.leader, faction: f.id });
  events.push({ type: "diploRequest", request: req });
  if (state.humanNations.includes(f.leader)) (state.diploRequests ??= []).push(req);
  else answer(state, req, aiAccepts(state, req), events);
  return null;
}

/** Order: ledaren bjuder in en nation. */
export function inviteToFaction(state: GameState, issuer: NationTag, target: NationTag, events: SimEvent[]): string | null {
  const f = factionOf(state, issuer);
  if (!f || f.leader !== issuer) return "Only a faction leader can invite";
  if (!state.nations[target]) return "Unknown nation";
  const err = joinBlocker(state, target, f.id);
  if (err) return err;
  if (state.diploRequests?.some((r) => r.kind === "invite" && r.to === target && r.faction === f.id)) return "Already invited";
  const req = newRequest(state, { kind: "invite", from: issuer, to: target, faction: f.id });
  events.push({ type: "diploRequest", request: req });
  if (state.humanNations.includes(target)) (state.diploRequests ??= []).push(req);
  else answer(state, req, aiAccepts(state, req), events);
  return null;
}

/** Order: lämna fraktionen. Går bara i fred, och inte för ledaren. */
export function leaveFaction(state: GameState, issuer: NationTag, events: SimEvent[]): string | null {
  const f = factionOf(state, issuer);
  if (!f) return "You are not in a faction";
  if (f.leader === issuer) return "The leader cannot leave the faction";
  if (state.wars.some(([a, b]) => a === issuer || b === issuer)) return "You can only leave a faction while at peace";
  removeMember(state, issuer, events, "left");
  return null;
}

/** Varje timme: ogiltiga förfrågningar tas bort, utgångna avböjs, AI svarar om spelaren lämnat. */
export function processDiplo(state: GameState, events: SimEvent[]) {
  if (!state.diploRequests?.length) return;
  for (const r of [...state.diploRequests]) {
    if (!state.diploRequests.includes(r)) continue;
    if (!requestValid(state, r)) {
      state.diploRequests = state.diploRequests.filter((x) => x !== r);
    } else if (!state.humanNations.includes(r.to)) {
      answer(state, r, aiAccepts(state, r), events);
    } else if (state.tick >= r.expiresTick) {
      answer(state, r, false, events);
    }
  }
}
