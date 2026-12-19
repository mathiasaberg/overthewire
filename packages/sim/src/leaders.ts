/**
 * Arméer och generaler.
 *
 * - En armé (eller kampgrupp) är en namngiven grupp divisioner. En division hör till högst en armé.
 * - En general kan leda en armé. Skickligheten (1–5) ger +5 % eld och skydd per nivå till
 *   arméns divisioner; egenskaperna ger +10 % i sina lägen (se TRAIT_INFO).
 * - Graden ger en befälsgräns (kår 4, armé 12, armégrupp 36 divisioner). Har armén fler
 *   divisioner än så späds bonusen ut i proportion (gräns ÷ antal).
 * - AI-nationer organiserar om sina arméer en gång i månaden: divisionerna delas upp väst–öst
 *   och de skickligaste generalerna får var sin del, så stor som deras befälsgräns.
 */
import { militaryAI } from "./cooperation.js";
import type { Army, GameState, Leader, LeaderTrait, NationTag, Terrain, Unit, UnitId } from "./state.js";
import { dateAt } from "./time.js";
import { statsOf } from "./research.js";

export const COMMAND_LIMIT: Record<Leader["rank"], number> = { 1: 4, 2: 12, 3: 36 };
export const RANK_NAMES: Record<Leader["rank"], string> = { 1: "Corps commander", 2: "Army commander", 3: "Army group commander" };
/** Bonus per skicklighetsnivå (eld och skydd). */
export const SKILL_BONUS = 0.05;
/** Bonus från en egenskap i sitt läge. */
export const TRAIT_BONUS = 0.1;
/** Organisationen återhämtar sig så här mycket snabbare med en organisatör. */
export const ORGANISER_BONUS = 0.25;
/** Hur ofta AI:n organiserar om sina arméer (timmar). */
export const AI_ARMY_INTERVAL = 30 * 24;

export const TRAIT_INFO: Record<LeaderTrait, { name: string; text: string }> = {
  panzer_leader: { name: "Panzer leader", text: "+10 % fire for armoured and motorised divisions" },
  offensive_doctrine: { name: "Offensive doctrine", text: "+10 % fire when attacking" },
  defensive_doctrine: { name: "Defensive doctrine", text: "+10 % protection when defending" },
  mountaineer: { name: "Mountaineer", text: "+10 % fire in hills, mountains, forest and jungle" },
  organiser: { name: "Organiser", text: "Organisation recovers 25 % faster" },
};

const ROUGH: Terrain[] = ["hills", "mountain", "forest", "jungle"];
/** Mjukhet under denna räknas som pansar/motoriserat för pansarledaren. */
const MOTOR_SOFTNESS = 0.75;

// --- Uppslag ----------------------------------------------------------------

// Uppslaget division → armé byggs om när arméobjektet byts (klienten får nya objekt i patchar)
// eller när en funktion i den här modulen ändrar arméerna (touch).
let index: { armies: unknown; byUnit: Map<UnitId, Army> } | null = null;
const touch = () => {
  index = null;
};

/** Armén en division hör till. */
export function armyOf(state: GameState, unitId: UnitId): Army | undefined {
  const armies = state.armies;
  if (!armies) return undefined;
  if (!index || index.armies !== armies) {
    const byUnit = new Map<UnitId, Army>();
    for (const id of Object.keys(armies).sort()) for (const u of armies[id]!.units) byUnit.set(u, armies[id]!);
    index = { armies, byUnit };
  }
  return index.byUnit.get(unitId);
}

/** Arméns divisioner som finns kvar. */
export function liveUnits(state: GameState, army: Army): Unit[] {
  return army.units.flatMap((id) => state.units[id] ?? []);
}

export function leaderAvailable(state: GameState, l: Leader): boolean {
  if (state.capitulated.includes(l.nation)) return false;
  if (!l.from) return true;
  const d = dateAt(state.startDate, state.tick);
  const now = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  return now >= l.from;
}

/** Hur stor del av generalens bonus som når divisionerna (1 inom befälsgränsen). */
export function commandFactor(state: GameState, army: Army): number {
  const l = army.leader ? state.leaders?.[army.leader] : undefined;
  if (!l) return 0;
  const n = liveUnits(state, army).length;
  return n <= COMMAND_LIMIT[l.rank] ? 1 : COMMAND_LIMIT[l.rank] / n;
}

export interface Command {
  army: Army;
  leader: Leader;
  /** commandFactor. */
  factor: number;
}

/** Generalen som leder divisionen, om någon. */
export function commandOf(state: GameState, unit: Unit): Command | null {
  const army = armyOf(state, unit.id);
  const leader = army?.leader ? state.leaders?.[army.leader] : undefined;
  if (!army || !leader || army.owner !== unit.owner) return null;
  return { army, leader, factor: commandFactor(state, army) };
}

/** Eldmultiplikator från generalen. */
export function leaderFire(state: GameState, unit: Unit, attacking: boolean, terrain: Terrain): number {
  const c = commandOf(state, unit);
  if (!c) return 1;
  const t = c.leader.traits;
  let b = SKILL_BONUS * c.leader.skill;
  if (attacking && t.includes("offensive_doctrine")) b += TRAIT_BONUS;
  if (t.includes("panzer_leader") && statsOf(state, unit).softness <= MOTOR_SOFTNESS) b += TRAIT_BONUS;
  if (t.includes("mountaineer") && ROUGH.includes(terrain)) b += TRAIT_BONUS;
  return 1 + b * c.factor;
}

/** Skyddsmultiplikator (försvar eller tålighet) från generalen. */
export function leaderProtection(state: GameState, unit: Unit, attacking: boolean): number {
  const c = commandOf(state, unit);
  if (!c) return 1;
  let b = SKILL_BONUS * c.leader.skill;
  if (!attacking && c.leader.traits.includes("defensive_doctrine")) b += TRAIT_BONUS;
  return 1 + b * c.factor;
}

/** Multiplikator för organisationens återhämtning. */
export function leaderOrgRecovery(state: GameState, unit: Unit): number {
  const c = commandOf(state, unit);
  return c && c.leader.traits.includes("organiser") ? 1 + ORGANISER_BONUS * c.factor : 1;
}

// --- Order ------------------------------------------------------------------

function ownUnits(state: GameState, issuer: NationTag, ids: UnitId[]): UnitId[] | string {
  const out = [...new Set(ids)];
  if (out.length === 0) return "No divisions selected";
  for (const id of out) {
    const u = state.units[id];
    if (!u) return "Unknown unit";
    if (u.owner !== issuer) return "That unit is not yours";
  }
  return out;
}

export function detach(state: GameState, ids: UnitId[]) {
  touch();
  const set = new Set(ids);
  for (const a of Object.values(state.armies ?? {})) a.units = a.units.filter((u) => !set.has(u));
}

function ownArmy(state: GameState, issuer: NationTag, id: string): Army | string {
  const a = state.armies?.[id];
  if (!a) return "Unknown army";
  if (a.owner !== issuer) return "That army is not yours";
  return a;
}

const cleanName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 40);

export function createArmy(state: GameState, issuer: NationTag, name: string, unitIds: UnitId[]): string | null {
  const ids = ownUnits(state, issuer, unitIds);
  if (typeof ids === "string") return ids;
  const n = cleanName(name);
  if (!n) return "The army needs a name";
  detach(state, ids);
  state.armies ??= {};
  state.nextArmy ??= 1;
  const id = `a${state.nextArmy++}`;
  state.armies[id] = { id, owner: issuer, name: n, units: ids };
  touch();
  return null;
}

export function renameArmy(state: GameState, issuer: NationTag, armyId: string, name: string): string | null {
  const a = ownArmy(state, issuer, armyId);
  if (typeof a === "string") return a;
  const n = cleanName(name);
  if (!n) return "The army needs a name";
  a.name = n;
  return null;
}

export function disbandArmy(state: GameState, issuer: NationTag, armyId: string): string | null {
  const a = ownArmy(state, issuer, armyId);
  if (typeof a === "string") return a;
  delete state.armies![armyId];
  touch();
  return null;
}

export function addToArmy(state: GameState, issuer: NationTag, armyId: string, unitIds: UnitId[]): string | null {
  const a = ownArmy(state, issuer, armyId);
  if (typeof a === "string") return a;
  const ids = ownUnits(state, issuer, unitIds);
  if (typeof ids === "string") return ids;
  detach(state, ids);
  a.units.push(...ids);
  touch();
  return null;
}

export function removeFromArmy(state: GameState, issuer: NationTag, unitIds: UnitId[]): string | null {
  const ids = ownUnits(state, issuer, unitIds);
  if (typeof ids === "string") return ids;
  detach(state, ids);
  return null;
}

/** Sätter (eller tar bort, med null) arméns general. En general som leder en annan armé flyttas. */
export function setArmyLeader(state: GameState, issuer: NationTag, armyId: string, leaderId: string | null): string | null {
  const a = ownArmy(state, issuer, armyId);
  if (typeof a === "string") return a;
  if (leaderId === null) {
    delete a.leader;
    return null;
  }
  const l = state.leaders?.[leaderId];
  if (!l || l.nation !== issuer) return "Unknown general";
  if (!leaderAvailable(state, l)) return `${l.name} is not available yet`;
  for (const other of Object.values(state.armies ?? {})) if (other.leader === leaderId) delete other.leader;
  a.leader = leaderId;
  return null;
}

/** Nationens generaler som är tillgängliga, bäst först. */
export function availableLeaders(state: GameState, tag: NationTag): Leader[] {
  return Object.values(state.leaders ?? {})
    .filter((l) => l.nation === tag && leaderAvailable(state, l))
    .sort((a, b) => b.rank - a.rank || b.skill - a.skill || a.name.localeCompare(b.name));
}

/** Generalens uppdrag (armé), om något. */
export function leaderArmy(state: GameState, leaderId: string): Army | undefined {
  return Object.values(state.armies ?? {}).find((a) => a.leader === leaderId);
}

// --- Underhåll och AI -------------------------------------------------------------

/** Varje dag: förstörda divisioner tas bort ur arméerna, arméer för utslagna nationer upplöses. */
export function maintainArmies(state: GameState) {
  if (!state.armies) return;
  touch();
  for (const id of Object.keys(state.armies)) {
    const a = state.armies[id]!;
    if (state.capitulated.includes(a.owner)) {
      delete state.armies[id];
      continue;
    }
    if (a.units.some((u) => !state.units[u] || state.units[u]!.owner !== a.owner)) {
      a.units = a.units.filter((u) => state.units[u]?.owner === a.owner);
    }
  }
}

const ORDINAL = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const FORMATION: Record<Leader["rank"], string> = { 1: "Corps", 2: "Army", 3: "Army Group" };

/**
 * AI-nationer: en gång i månaden ersätts deras arméer. Divisionerna sorteras väst–öst (så att
 * varje armé blir en sammanhängande frontdel) och delas mellan de bästa generalerna, var och
 * en med så många divisioner som befälsgränsen tillåter.
 */
export function runAIArmies(state: GameState) {
  // Första timmen i spelet och sedan en gång per intervall.
  if (!state.leaders || (state.tick - 1) % AI_ARMY_INTERVAL !== 0) return;
  state.armies ??= {};
  touch();
  const byNation = new Map<NationTag, Unit[]>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    if (!militaryAI(state, u.owner)) continue;
    let list = byNation.get(u.owner);
    if (!list) byNation.set(u.owner, (list = []));
    list.push(u);
  }
  for (const [tag, units] of [...byNation.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    // De skickligaste först (vid lika: högst grad, som tar störst del av fronten).
    const leaders = availableLeaders(state, tag).sort((a, b) => b.skill - a.skill || b.rank - a.rank || a.id.localeCompare(b.id));
    for (const id of Object.keys(state.armies)) if (state.armies[id]!.owner === tag) delete state.armies[id];
    if (leaders.length === 0) continue;
    const xOf = (u: Unit) => state.provinces[u.location]?.lon ?? state.provinces[u.location]?.x ?? 0;
    units.sort((a, b) => xOf(a) - xOf(b) || a.id.localeCompare(b.id));
    let i = 0;
    const counts: Record<number, number> = {};
    for (const l of leaders) {
      if (i >= units.length) break;
      const take = units.slice(i, i + COMMAND_LIMIT[l.rank]).map((u) => u.id);
      i += take.length;
      counts[l.rank] = (counts[l.rank] ?? 0) + 1;
      state.nextArmy ??= 1;
      const id = `a${state.nextArmy++}`;
      state.armies[id] = { id, owner: tag, name: `${ORDINAL(counts[l.rank]!)} ${FORMATION[l.rank]}`, leader: l.id, units: take };
    }
  }
}
