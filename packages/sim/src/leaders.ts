/**
 * Arméer och generaler.
 *
 * - En armé (eller kampgrupp) är en namngiven grupp divisioner. En division hör till högst en armé.
 * - En general kan leda en armé. Skickligheten (1–5) ger +5 % eld och skydd per nivå till
 *   arméns divisioner; egenskaperna ger +10 % i sina lägen (se TRAIT_INFO).
 * - Graden ger en befälsgräns (division 1, kår 4, armé 12, armégrupp 36 divisioner). Har armén fler
 *   divisioner än så späds bonusen ut i proportion (gräns ÷ antal).
 * - En ensam division kan ha en egen chef (en "armé" med en division, med divisionens namn).
 * - AI-nationer organiserar om sina arméer en gång i veckan och sätter dessemellan varje dag
 *   befälhavare för divisioner som saknar. En spelare kan be staben om detsamma
 *   (assignCommanders). Räcker inte de namngivna utnämns nya (commanders.ts).
 */
import { militaryAI } from "./cooperation.js";
import type { Army, GameState, Leader, LeaderExit, LeaderTrait, NationTag, Province, ProvinceId, Terrain, Unit, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";
import { nightAttackFactor } from "./daylight.js";
import { groundAt } from "./weather.js";
import { dateAt } from "./time.js";
import { statsOf } from "./research.js";
import { breakoutFactor } from "./command.js";
import { commission } from "./commanders.js";

export const COMMAND_LIMIT: Record<Leader["rank"], number> = { 0: 1, 1: 4, 2: 12, 3: 36 };
export const RANK_NAMES: Record<Leader["rank"], string> = { 0: "Division commander", 1: "Corps commander", 2: "Army commander", 3: "Army group commander" };

/**
 * Gradnamn på engelska efter nationens system (plan/design-befal.md § 2). `from` byter namnen
 * från ett datum (Sovjets nya grader 1940, USA:s femstjärniga 1944).
 */
const RANK_TITLES: Record<string, { titles: [string, string, string]; from?: string; before?: [string, string, string] }> = {
  GER: { titles: ["General", "Colonel General", "Field Marshal"] },
  ENG: { titles: ["Lieutenant-General", "General", "Field Marshal"] },
  FRA: { titles: ["Corps General", "Army General", "Marshal of France"] },
  ITA: { titles: ["Corps General", "Army General", "Marshal of Italy"] },
  SOV: { titles: ["Lieutenant General", "Colonel General", "Marshal of the Soviet Union"], from: "1940-06-07", before: ["Corps Commander", "Army Commander", "Marshal of the Soviet Union"] },
  USA: { titles: ["Lieutenant General", "General", "General of the Army"], from: "1944-12-16", before: ["Lieutenant General", "General", "General"] },
  JAP: { titles: ["Lieutenant General", "General", "Marshal"] },
  POL: { titles: ["Brigadier General", "Division General", "Marshal of Poland"] },
  CHI: { titles: ["Lieutenant General", "General", "Generalissimo"] },
  FIN: { titles: ["Lieutenant General", "General", "Field Marshal"] },
};
/** Divisionschefernas grad (rank 0). */
const DIVISION_TITLES: Record<string, string> = { FRA: "Division General", ITA: "Division General", POL: "Colonel", ENG: "Major-General" };
/** Amiralernas gradnamn (admirals.ts). */
const ADMIRAL_TITLES: typeof RANK_TITLES = {
  GER: { titles: ["Vice Admiral", "Admiral", "Grand Admiral"] },
  ENG: { titles: ["Vice-Admiral", "Admiral", "Admiral of the Fleet"] },
  FRA: { titles: ["Vice Admiral", "Squadron Vice Admiral", "Admiral of the Fleet"] },
  ITA: { titles: ["Division Admiral", "Squadron Admiral", "Grand Admiral"] },
  SOV: { titles: ["Rear Admiral", "Vice Admiral", "Admiral of the Fleet"] },
  USA: { titles: ["Vice Admiral", "Admiral", "Fleet Admiral"], from: "1944-12-15", before: ["Rear Admiral", "Vice Admiral", "Admiral"] },
  JAP: { titles: ["Vice Admiral", "Admiral", "Marshal Admiral"] },
  POL: { titles: ["Commodore", "Rear Admiral", "Vice Admiral"] },
};
const DEFAULT_ADMIRAL_TITLES: [string, string, string] = ["Vice Admiral", "Admiral", "Admiral of the Fleet"];
/** Flygbefälhavarnas gradnamn (aircommands.ts). */
const AIR_TITLES: typeof RANK_TITLES = {
  GER: { titles: ["General", "Colonel General", "Field Marshal"] },
  ENG: { titles: ["Air Marshal", "Air Chief Marshal", "Marshal of the RAF"] },
  FRA: { titles: ["Air Corps General", "Air Army General", "Air Army General"] },
  ITA: { titles: ["Air Squadron General", "Air Army General", "Marshal of the Air"] },
  SOV: { titles: ["Lieutenant General of Aviation", "Marshal of Aviation", "Chief Marshal of Aviation"] },
  USA: { titles: ["Lieutenant General", "General", "General of the Army"], from: "1944-12-16", before: ["Major General", "Lieutenant General", "General"] },
  JAP: { titles: ["Lieutenant General", "General", "Marshal"] },
  POL: { titles: ["Brigadier General", "Division General", "Division General"] },
  CHI: { titles: ["Lieutenant General", "General", "General"] },
  FIN: { titles: ["Lieutenant General", "General", "General"] },
};
const DEFAULT_AIR_TITLES: [string, string, string] = ["Air Marshal", "Air Chief Marshal", "Air Chief Marshal"];
/** Nationer som använder en annan nations gradnamn. */
const RANK_SOURCE: Record<string, string> = { CAN: "ENG", AST: "ENG", NZL: "ENG", SAF: "ENG" };
const DEFAULT_TITLES: [string, string, string] = ["Lieutenant General", "General", "Field Marshal"];
/** Bonus per skicklighetsnivå (eld och skydd). */
export const SKILL_BONUS = 0.05;
/** Bonus från en egenskap i sitt läge. */
export const TRAIT_BONUS = 0.1;
/** Organisationen återhämtar sig så här mycket snabbare med en organisatör. */
export const ORGANISER_BONUS = 0.25;
/** Hur ofta AI:n organiserar om sina arméer (timmar). */
export const AI_ARMY_INTERVAL = 7 * 24;

export const TRAIT_INFO: Record<LeaderTrait, { name: string; text: string }> = {
  panzer_leader: { name: "Panzer leader", text: "+10 % fire for armoured and motorised divisions" },
  offensive_doctrine: { name: "Offensive doctrine", text: "+10 % fire when attacking" },
  defensive_doctrine: { name: "Defensive doctrine", text: "+10 % protection when defending" },
  mountaineer: { name: "Mountaineer", text: "+10 % fire in hills, mountains, forest and jungle" },
  organiser: { name: "Organiser", text: "Organisation recovers 25 % faster" },
  winter_specialist: { name: "Winter specialist", text: "+10 % fire and protection on mud, frozen and snowy ground" },
  night_fighter: { name: "Night fighter", text: "Halves the penalty for attacking in the dark" },
  carrier_admiral: { name: "Carrier admiral", text: "+20 % carrier air strikes in battle" },
  gunnery: { name: "Gunnery expert", text: "+10 % fire for battleships and cruisers" },
  night_action: { name: "Night action", text: "No night penalty for guns; cruisers get the torpedo bonus at night" },
  sea_wolf: { name: "Sea wolf", text: "+15 % for submarines in battle and against convoys" },
  escort_commander: { name: "Escort commander", text: "+20 % escort strength against raiders" },
  spotter: { name: "Spotter", text: "+20 % chance to find the enemy" },
  amphibious: { name: "Amphibious expert", text: "A quarter less penalty for troops landing from this fleet" },
  fighter_tactics: { name: "Fighter tactics", text: "+10 % fire for fighters in air combat" },
  close_support: { name: "Close support", text: "+15 % for ground support and interdiction" },
  strategic_bombing: { name: "Strategic bombing", text: "+15 % bomb damage and 10 % fewer losses to flak on strategic raids" },
  naval_strike: { name: "Naval strike", text: "+15 % for naval strikes" },
  night_operations: { name: "Night operations", text: "Halves the penalty for missions in the dark" },
  air_defence: { name: "Air defence", text: "+20 % chance for fighters to find the enemy" },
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
/** Arméerna har ändrats utanför modulen (command.ts). */
export const touchArmies = touch;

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

// Dagens datum som ISO-sträng, cachat per tick (används i varje strid via commandFactor).
let todayCache: { start: string; tick: number; day: string } | null = null;
function today(state: GameState): string {
  if (todayCache && todayCache.tick === state.tick && todayCache.start === state.startDate) return todayCache.day;
  const d = dateAt(state.startDate, state.tick);
  const day = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  todayCache = { start: state.startDate, tick: state.tick, day };
  return day;
}

/**
 * Om befälhavaren kan användas just nu. Perioderna styr; ett slut gäller efter orsaken:
 * `died` alltid, `fell` och `dismissed` bara för AI-nationer med historisk AI (`fell` bara i krig),
 * `captured` aldrig på datum (i stället när armén förintas inringad).
 */
export function leaderAvailable(state: GameState, l: Leader): boolean {
  if (state.capitulated.includes(l.nation) || l.captured || l.killed) return false;
  if (l.purged && (l.purgedUntil === undefined || state.tick < l.purgedUntil)) return false;
  if (l.relievedUntil !== undefined && state.tick < l.relievedUntil) return false;
  const now = today(state);
  const periods = l.periods ?? [{ from: l.from }];
  return periods.some((p) => (!p.from || now >= p.from) && !(p.until && now >= p.until && exitApplies(state, l, p.reason, p.until)));
}

/** Gäller periodens slut för nationen (se leaderAvailable)? */
function exitApplies(state: GameState, l: Leader, reason: LeaderExit | undefined, until?: string): boolean {
  if (!reason || reason === "died") return true;
  if (reason === "captured") return false;
  // En spelare som godtagit den historiska avsättningen (command.ts).
  if (reason === "dismissed" && until && l.dismissalsDone?.includes(`yes:${until}`)) return true;
  const historicalAI = !state.humanNations.includes(l.nation) && state.settings?.historicalAI !== false;
  if (!historicalAI) return false;
  if (reason === "fell") return state.wars.some(([a, b]) => a === l.nation || b === l.nation);
  return true;
}

/** Varför befälhavaren inte kan användas (engelska), eller null. */
export function leaderUnavailableReason(state: GameState, l: Leader): string | null {
  if (leaderAvailable(state, l)) return null;
  if (l.captured) return "taken prisoner";
  if (l.killed) return "killed in action";
  if (l.purged && l.purgedUntil !== undefined && state.tick < l.purgedUntil) {
    const d = dateAt(state.startDate, l.purgedUntil);
    return `imprisoned, released ${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  }
  if (l.purged && l.purgedUntil === undefined) return "purged";
  if (l.relievedUntil !== undefined && state.tick < l.relievedUntil) {
    const d = dateAt(state.startDate, l.relievedUntil);
    return `relieved until ${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  }
  const now = today(state);
  const periods = l.periods ?? [{ from: l.from }];
  const next = periods.find((p) => p.from && now < p.from);
  const ended = [...periods].reverse().find((p) => p.until && now >= p.until);
  if (ended && (!next || (ended.until ?? "") > (next.from ?? ""))) {
    return { died: "died", fell: "killed in action", dismissed: "relieved of command", captured: "taken prisoner" }[ended.reason ?? "died"];
  }
  if (next) return `available from ${next.from}`;
  return "not available";
}

/** Graden just nu (historiska befordringar räknas in). */
export function leaderRank(state: GameState, l: Leader): Leader["rank"] {
  let r: number = l.rank;
  if (l.promotions?.length) {
    const now = today(state);
    for (const p of l.promotions) if (now >= p.date && p.rank > r) r = p.rank;
  }
  return Math.min(3, r + (l.rankBonus ?? 0)) as Leader["rank"];
}

/** Gradnamnet för befälhavaren just nu, efter nationens system: "Field Marshal". */
export function rankTitle(state: GameState, l: Leader): string {
  const rank = leaderRank(state, l);
  if (rank === 0) {
    if (l.service === "navy") return "Commodore";
    if (l.nation === "SOV" && today(state) < "1940-06-07") return "Division Commander";
    return DIVISION_TITLES[RANK_SOURCE[l.nation] ?? l.nation] ?? "Major General";
  }
  const table = l.service === "navy" ? ADMIRAL_TITLES : l.service === "air" ? AIR_TITLES : RANK_TITLES;
  const src = table[l.nation] ? l.nation : RANK_SOURCE[l.nation];
  const t = src ? table[src] : undefined;
  const fallback = l.service === "navy" ? DEFAULT_ADMIRAL_TITLES : l.service === "air" ? DEFAULT_AIR_TITLES : DEFAULT_TITLES;
  const titles = !t ? fallback : t.from && t.before && today(state) < t.from ? t.before : t.titles;
  return titles[rank - 1]!;
}

/** "Field Marshal Erwin Rommel". */
export function leaderTitle(state: GameState, l: Leader): string {
  return `${rankTitle(state, l)} ${l.name}`;
}

/** Hur stor del av generalens bonus som når divisionerna (1 inom befälsgränsen). */
export function commandFactor(state: GameState, army: Army): number {
  const l = army.leader ? state.leaders?.[army.leader] : undefined;
  if (!l) return 0;
  const n = liveUnits(state, army).length;
  const limit = COMMAND_LIMIT[leaderRank(state, l)];
  return n <= limit ? 1 : limit / n;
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

/** Vintermark (lera, frost, snö) där striden står. */
function winterGround(state: GameState, province?: Province): boolean {
  if (!province) return false;
  const g = groundAt(state, province);
  return g === "mud" || g === "frozen" || g === "snow";
}

/** Eldmultiplikator från generalen. */
export function leaderFire(state: GameState, unit: Unit, attacking: boolean, terrain: Terrain, province?: Province): number {
  const c = commandOf(state, unit);
  if (!c) return 1;
  const t = c.leader.traits;
  let b = SKILL_BONUS * c.leader.skill;
  if (attacking && t.includes("offensive_doctrine")) b += TRAIT_BONUS;
  if (t.includes("panzer_leader") && statsOf(state, unit).softness <= MOTOR_SOFTNESS) b += TRAIT_BONUS;
  if (t.includes("mountaineer") && ROUGH.includes(terrain)) b += TRAIT_BONUS;
  if (t.includes("winter_specialist") && winterGround(state, province)) b += TRAIT_BONUS;
  // Nattstrid: halva nattstraffet (som sätts för hela sidan i combat.ts).
  if (attacking && t.includes("night_fighter") && province) {
    const night = nightAttackFactor(state, province.id);
    if (night < 1) b += (1 - (1 - night) / 2) / night - 1;
  }
  // Utbrytning ur en inringning (command.ts): +25 % i anfall.
  return (1 + b * c.factor) * breakoutFactor(state, unit.id, attacking);
}

/** Skyddsmultiplikator (försvar eller tålighet) från generalen. */
export function leaderProtection(state: GameState, unit: Unit, attacking: boolean, province?: Province): number {
  const c = commandOf(state, unit);
  if (!c) return 1;
  let b = SKILL_BONUS * c.leader.skill;
  if (!attacking && c.leader.traits.includes("defensive_doctrine")) b += TRAIT_BONUS;
  if (c.leader.traits.includes("winter_specialist") && winterGround(state, province)) b += TRAIT_BONUS;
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
  for (const a of Object.values(state.armies ?? {})) {
    const before = a.units.length;
    a.units = a.units.filter((u) => !set.has(u));
    // En armé som tömts helt av en sammanslagning eller delning upphör (generalen blir ledig).
    if (a.units.length === 0 && before > 0) delete state.armies![a.id];
  }
}

/**
 * Automatiskt namn för en ny armé efter storleken, som AI:ns: kår (högst 4 divisioner),
 * armé (högst 12) eller armégrupp, med första lediga nummer, t.ex. "3rd Corps".
 */
export function autoArmyName(state: GameState, tag: NationTag, divisions: number): string {
  const kind = divisions <= COMMAND_LIMIT[1] ? FORMATION[1] : divisions <= COMMAND_LIMIT[2] ? FORMATION[2] : FORMATION[3];
  const used = new Set(Object.values(state.armies ?? {}).filter((a) => a.owner === tag).map((a) => a.name));
  for (let n = 1; ; n++) {
    const name = `${ORDINAL(n)} ${kind}`;
    if (!used.has(name)) return name;
  }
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
  const apart = sameProvince(state, ids);
  if (apart) return apart;
  // Utan namn får armén ett automatiskt (sammanslagning i sidopanelen).
  const n = cleanName(name) || autoArmyName(state, issuer, ids.length);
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
  const apart = sameProvince(state, ids, a);
  if (apart) return apart;
  detach(state, ids);
  if (!state.armies?.[a.id]) state.armies![a.id] = a; // armén själv kan ha tömts av detach (alla flyttade inom den)
  // En ensam division med egen chef blir en kår: den får ett kårnamn, och divisionschefen lämnar plats.
  const lone = a.units.length === 1 ? state.units[a.units[0]!] : undefined;
  a.units.push(...ids);
  if (lone && a.units.length > 1) {
    if (a.name === lone.name) a.name = autoArmyName(state, issuer, a.units.length);
    const l = a.leader ? state.leaders?.[a.leader] : undefined;
    if (l && leaderRank(state, l) === 0) delete a.leader;
  }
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
  if (!l || l.nation !== issuer || (l.service ?? "army") !== "army") return "Unknown general";
  if (!leaderAvailable(state, l)) return `${l.name} is not available (${leaderUnavailableReason(state, l)})`;
  for (const other of Object.values(state.armies ?? {})) if (other.leader === leaderId) delete other.leader;
  a.leader = leaderId;
  return null;
}

/** Nationens generaler som är tillgängliga, bäst först. */
export function availableLeaders(state: GameState, tag: NationTag): Leader[] {
  return Object.values(state.leaders ?? {})
    .filter((l) => l.nation === tag && (l.service ?? "army") === "army" && leaderAvailable(state, l))
    .sort((a, b) => leaderRank(state, b) - leaderRank(state, a) || b.skill - a.skill || a.name.localeCompare(b.name));
}

/** Generalens uppdrag (armé), om något. */
export function leaderArmy(state: GameState, leaderId: string): Army | undefined {
  return Object.values(state.armies ?? {}).find((a) => a.leader === leaderId);
}

// --- Underhåll och AI -------------------------------------------------------------

/** Varje dag: förstörda divisioner tas bort ur arméerna, arméer för utslagna nationer upplöses. */
export function maintainArmies(state: GameState, events?: SimEvent[]) {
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
    // En befälhavare som lämnat tjänsten (död, avsatt, tillfångatagen) lämnar armén.
    const l = a.leader ? state.leaders?.[a.leader] : undefined;
    if (l && !leaderAvailable(state, l)) {
      delete a.leader;
      events?.push({ type: "leaderLost", nation: a.owner, leader: l.id, army: a.id, reason: leaderUnavailableReason(state, l) ?? "" });
    }
  }
}

const ORDINAL = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const FORMATION: Record<Leader["rank"], string> = { 0: "Division", 1: "Corps", 2: "Army", 3: "Army Group" };

/**
 * Sätter befälhavare för nationens divisioner som saknar: fria divisioner i samma provins blir en
 * formation med en chef av rätt grad (en ensam division får en divisionschef), och arméer utan
 * chef får en. Befintliga arméer och deras chefer rörs inte. De största får de skickligaste;
 * tar de namngivna slut utnämns nya. Returnerar antalet nya uppdrag.
 */
export function assignCommanders(state: GameState, tag: NationTag): number {
  if (!state.leaders) return 0;
  state.armies ??= {};
  const inArmy = new Set<UnitId>();
  const busy = new Set<string>();
  const vacant: Army[] = [];
  for (const id of Object.keys(state.armies).sort()) {
    const a = state.armies[id]!;
    if (a.owner !== tag) continue;
    const live = liveUnits(state, a);
    if (live.length === 0) {
      delete state.armies[id];
      continue;
    }
    for (const u of live) inArmy.add(u.id);
    if (a.leader) busy.add(a.leader);
    else vacant.push(a);
  }
  // Utnämnda som stupat eller tagits till fånga städas bort.
  for (const l of Object.values(state.leaders)) if (l.commissioned && l.nation === tag && (l.killed || l.captured) && !busy.has(l.id)) delete state.leaders[l.id];

  const stacks = new Map<ProvinceId, UnitId[]>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    if (u.owner !== tag || inArmy.has(id)) continue;
    const l = stacks.get(u.location);
    if (l) l.push(id);
    else stacks.set(u.location, [id]);
  }
  if (stacks.size === 0 && vacant.length === 0) return 0;
  touch();
  const free = availableLeaders(state, tag).filter((l) => !busy.has(l.id));
  const bySkill = (a: Leader, b: Leader) => b.skill - a.skill || leaderRank(state, b) - leaderRank(state, a) || a.id.localeCompare(b.id);
  const high = free.filter((l) => leaderRank(state, l) >= 2).sort(bySkill);
  const corps = free.filter((l) => leaderRank(state, l) === 1).sort(bySkill);
  const division = free.filter((l) => leaderRank(state, l) === 0).sort(bySkill);
  const choose = (n: number): Leader => {
    if (n === 1) return division.shift() ?? commission(state, tag, 0);
    // Större än en kår: en armébefälhavare om det finns någon. Annars den skickligaste.
    if (high.length && (n > COMMAND_LIMIT[1] || !corps.length || high[0]!.skill > corps[0]!.skill)) return high.shift()!;
    return corps.shift() ?? commission(state, tag, 1);
  };
  type Job = { n: number; key: string; army?: Army; units?: UnitId[] };
  const jobs: Job[] = [
    ...vacant.map((a) => ({ n: a.units.length, key: a.id, army: a })),
    ...[...stacks].map(([loc, units]) => ({ n: units.length, key: loc, units })),
  ].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  let done = 0;
  for (const job of jobs) {
    if (job.army) {
      job.army.leader = choose(job.n).id;
      done++;
      continue;
    }
    const ids = job.units!;
    for (let i = 0; i < ids.length; ) {
      const l = choose(ids.length - i);
      const units = ids.slice(i, i + COMMAND_LIMIT[leaderRank(state, l)]);
      i += units.length;
      state.nextArmy ??= 1;
      const id = `a${state.nextArmy++}`;
      state.armies[id] = { id, owner: tag, name: units.length === 1 ? state.units[units[0]!]!.name : autoArmyName(state, tag, units.length), leader: l.id, units };
      done++;
    }
  }
  touch();
  return done;
}

/**
 * AI-nationer: en gång i veckan ersätts deras arméer, så att de bästa generalerna leder de
 * största staplarna; övriga dagar får bara divisioner utan befälhavare en. Detsamma varje dag för
 * spelare som bett staben om det (Nation.autoCommand).
 */
export function runAIArmies(state: GameState) {
  // Första timmen i spelet och sedan en gång per dag.
  if (!state.leaders || (state.tick - 1) % 24 !== 0) return;
  state.armies ??= {};
  const weekly = (state.tick - 1) % AI_ARMY_INTERVAL === 0;
  for (const tag of [...new Set(Object.values(state.units).map((u) => u.owner))].sort()) {
    if (militaryAI(state, tag)) {
      if (weekly) {
        // Arméer i en kris (håll ut eller utbrytning, command.ts) behålls som de är.
        for (const id of Object.keys(state.armies)) {
          const a = state.armies[id]!;
          const crisis = (a.hold && state.tick < a.hold.until) || (a.breakoutUntil !== undefined && state.tick < a.breakoutUntil);
          if (a.owner === tag && !crisis) delete state.armies[id];
        }
        touch();
      }
      assignCommanders(state, tag);
    } else if (state.nations[tag]?.autoCommand) assignCommanders(state, tag);
  }
}

/**
 * En armé står alltid i en provins. Divisioner som hamnat på annan plats (reträtt, järnväg,
 * landstigning, AI:ns enskilda förflyttningar) lämnar armén: den största delen (generalen följer
 * den) blir kvar. Hos spelare blir två eller fler på samma ställe en ny armé med automatiskt
 * namn; en ensam division och AI:ns avvikare blir fria.
 */
export function keepArmiesTogether(state: GameState) {
  if (!state.armies) return;
  for (const id of Object.keys(state.armies).sort()) {
    const a = state.armies[id];
    if (!a) continue;
    const at = new Map<ProvinceId, UnitId[]>();
    for (const uid of a.units) {
      const u = state.units[uid];
      if (!u) continue;
      const l = at.get(u.location);
      if (l) l.push(uid);
      else at.set(u.location, [uid]);
    }
    if (at.size <= 1) continue;
    // Den största delen blir kvar; vid lika den som har arméns första division.
    const parts = [...at.entries()].sort((x, y) => y[1].length - x[1].length || a.units.indexOf(x[1][0]!) - a.units.indexOf(y[1][0]!));
    const strays = parts.slice(1);
    const gone = new Set(strays.flatMap(([, ids]) => ids));
    a.units = a.units.filter((uid) => !gone.has(uid));
    touch();
    if (militaryAI(state, a.owner)) continue;
    for (const [, ids] of strays) {
      if (ids.length < 2) continue;
      state.nextArmy ??= 1;
      const nid = `a${state.nextArmy++}`;
      state.armies[nid] = { id: nid, owner: a.owner, name: autoArmyName(state, a.owner, ids.length), units: ids };
    }
  }
}

/** Divisionerna måste stå i samma provins (och i samma provins som armén) för att bilda eller gå med i en armé. */
function sameProvince(state: GameState, ids: UnitId[], army?: Army): string | null {
  const locs = new Set(ids.map((id) => state.units[id]?.location));
  const armyLoc = army?.units.map((id) => state.units[id]?.location).find((l) => l !== undefined);
  if (armyLoc) locs.add(armyLoc);
  return locs.size > 1 ? "An army can only be formed of divisions in one province" : null;
}
