/**
 * Flygkommandon och flygbefälhavare (plan/design-befal.md § 1 Luft, § 4).
 *
 * - Ett flygkommando (Luftflotte, RAF Command, Air Army) är en namngiven grupp flygflottiljer.
 *   En flottilj hör till högst ett kommando (Wing.command).
 * - En flygbefälhavare (Leader med service "air") kan leda ett kommando. Skickligheten ger
 *   +5 % i luftstrid och på uppdrag per nivå; egenskaperna verkar i sina lägen (TRAIT_INFO).
 * - Graden ger en befälsgräns: 4, 12 och 36 flottiljer. Fler späds bonusen ut (gräns ÷ antal).
 * - AI-nationer grupperar om sina flottiljer en gång i månaden: väst–öst efter basen, med de
 *   skickligaste befälhavarna först.
 */
import { militaryAI } from "./cooperation.js";
import { leaderAvailable, leaderRank, leaderUnavailableReason } from "./leaders.js";
import type { AirCommand, AirMissionType, GameState, Leader, LeaderTrait, NationTag, Wing } from "./state.js";
import type { SimEvent } from "./tick.js";

export const AIR_COMMAND_LIMIT: Record<Leader["rank"], number> = { 0: 2, 1: 4, 2: 12, 3: 36 };
export const AIR_RANK_NAMES: Record<Leader["rank"], string> = { 0: "Wing commander", 1: "Air group commander", 2: "Air fleet commander", 3: "Air army commander" };
export const AIR_SKILL_BONUS = 0.05;
export const AI_AIR_COMMAND_INTERVAL = 30 * 24;
export const AIR_TRAITS: LeaderTrait[] = ["fighter_tactics", "close_support", "strategic_bombing", "naval_strike", "night_operations", "air_defence", "organiser"];

const FIGHTER: AirMissionType[] = ["air_superiority", "intercept", "escort"];

export function isAirCommander(l: Leader): boolean {
  return l.service === "air";
}

/** Antal flottiljer per kommando, cachat per tick (luftstriden frågar för varje skott). */
let countCache: { state: GameState; tick: number; counts: Map<string, number> } | null = null;
function invalidate() {
  countCache = null;
}
function commandSize(state: GameState, id: string): number {
  if (!countCache || countCache.state !== state || countCache.tick !== state.tick) {
    const counts = new Map<string, number>();
    for (const w of Object.values(state.wings ?? {})) if (w.command) counts.set(w.command, (counts.get(w.command) ?? 0) + 1);
    countCache = { state, tick: state.tick, counts };
  }
  return countCache.counts.get(id) ?? 0;
}

/** Flottiljerna i kommandot. */
export function commandWings(state: GameState, c: AirCommand): Wing[] {
  return Object.values(state.wings ?? {}).filter((w) => w.command === c.id);
}

export function airCommandOf(state: GameState, w: Wing): AirCommand | undefined {
  const c = w.command ? state.airCommands?.[w.command] : undefined;
  return c && c.owner === w.owner ? c : undefined;
}

/** Flottiljens befälhavare (via kommandot), om någon. */
export function airCommanderOf(state: GameState, w: Wing): Leader | undefined {
  const c = airCommandOf(state, w);
  return c?.leader ? state.leaders?.[c.leader] : undefined;
}

/** Hur stor del av bonusen som når flottiljerna (1 inom befälsgränsen). */
export function airCommandFactor(state: GameState, c: AirCommand): number {
  const l = c.leader ? state.leaders?.[c.leader] : undefined;
  if (!l) return 0;
  const n = commandSize(state, c.id);
  const limit = AIR_COMMAND_LIMIT[leaderRank(state, l)];
  return n <= limit ? 1 : limit / n;
}

function bonus(state: GameState, w: Wing): { l: Leader; k: number } | null {
  const c = airCommandOf(state, w);
  const l = c?.leader ? state.leaders?.[c.leader] : undefined;
  if (!c || !l) return null;
  return { l, k: airCommandFactor(state, c) };
}

function has(state: GameState, w: Wing, t: LeaderTrait): number {
  const b = bonus(state, w);
  return b && b.l.traits.includes(t) ? b.k : 0;
}

/** Eld i luftstrid (skicklighet; jakttaktik för jaktens uppdrag). */
export function airCommandFire(state: GameState, w: Wing): number {
  const b = bonus(state, w);
  if (!b) return 1;
  let x = AIR_SKILL_BONUS * b.l.skill * b.k;
  if (w.mission && FIGHTER.includes(w.mission.type)) x += 0.1 * has(state, w, "fighter_tactics");
  return 1 + x;
}

/** Skydd i luftstrid (skicklighet). */
export function airCommandProtection(state: GameState, w: Wing): number {
  const b = bonus(state, w);
  return b ? 1 + AIR_SKILL_BONUS * b.l.skill * b.k : 1;
}

/** Bombarnas verkan på uppdraget (skicklighet och egenskap för uppdraget). */
export function airCommandStrike(state: GameState, w: Wing, type: AirMissionType): number {
  const b = bonus(state, w);
  if (!b) return 1;
  let x = AIR_SKILL_BONUS * b.l.skill * b.k;
  if (type === "ground_support" || type === "interdiction") x += 0.15 * has(state, w, "close_support");
  if (type === "strategic_bombing") x += 0.15 * has(state, w, "strategic_bombing");
  if (type === "naval_strike") x += 0.15 * has(state, w, "naval_strike");
  return 1 + x;
}

/** Förluster för luftvärn: strategisk bombning med erfaren befälhavare −10 %. */
export function airCommandAaLoss(state: GameState, w: Wing): number {
  return w.mission?.type === "strategic_bombing" ? 1 - 0.1 * has(state, w, "strategic_bombing") : 1;
}

/** Mörkrets faktor med nattoperationer: halva straffet. */
export function airCommandNight(state: GameState, w: Wing, factor: number): number {
  const k = has(state, w, "night_operations");
  return factor + (1 - factor) * 0.5 * k;
}

/** Chansen att hitta fienden för avvärjning och luftöverlägsenhet (luftförsvar +20 %). */
export function airCommandDetection(state: GameState, w: Wing): number {
  return w.mission && FIGHTER.includes(w.mission.type) ? 1 + 0.2 * has(state, w, "air_defence") : 1;
}

export function airCommandOrgRecovery(state: GameState, w: Wing): number {
  return 1 + 0.25 * has(state, w, "organiser");
}

/** Kommandot befälhavaren leder, om något. */
export function commanderCommand(state: GameState, leaderId: string): AirCommand | undefined {
  return Object.values(state.airCommands ?? {}).find((c) => c.leader === leaderId);
}

/** Nationens tillgängliga flygbefälhavare, högst grad och skicklighet först. */
export function availableAirCommanders(state: GameState, tag: NationTag): Leader[] {
  return Object.values(state.leaders ?? {})
    .filter((l) => l.nation === tag && isAirCommander(l) && leaderAvailable(state, l))
    .sort((a, b) => leaderRank(state, b) - leaderRank(state, a) || b.skill - a.skill || a.name.localeCompare(b.name));
}

/** Standardnamn för nationens n:te kommando. */
export function airCommandName(tag: NationTag, n: number): string {
  const ord = (k: number) => `${k}${k % 10 === 1 && k % 100 !== 11 ? "st" : k % 10 === 2 && k % 100 !== 12 ? "nd" : k % 10 === 3 && k % 100 !== 13 ? "rd" : "th"}`;
  switch (tag) {
    case "GER":
      return `Luftflotte ${n}`;
    case "ENG":
    case "CAN":
    case "AST":
    case "NZL":
    case "SAF":
      return `No. ${n} Group`;
    case "USA":
      return `${ord(n)} Air Force`;
    case "SOV":
    case "JAP":
      return `${ord(n)} Air Army`;
    case "ITA":
      return `${ord(n)} Squadra Aerea`;
    default:
      return `${ord(n)} Air Command`;
  }
}

function nextName(state: GameState, tag: NationTag): string {
  const used = new Set(Object.values(state.airCommands ?? {}).filter((c) => c.owner === tag).map((c) => c.name));
  for (let n = 1; ; n++) {
    const name = airCommandName(tag, n);
    if (!used.has(name)) return name;
  }
}

function newCommand(state: GameState, tag: NationTag, name?: string, leader?: string): AirCommand {
  state.airCommands ??= {};
  state.nextAirCommand ??= 1;
  const id = `ac${state.nextAirCommand++}`;
  const c: AirCommand = { id, owner: tag, name: name?.trim() || nextName(state, tag) };
  if (leader) c.leader = leader;
  state.airCommands[id] = c;
  return c;
}

function ownWings(state: GameState, tag: NationTag, ids: string[]): Wing[] | string {
  if (ids.length === 0) return "No wings selected";
  const out: Wing[] = [];
  for (const id of ids) {
    const w = state.wings?.[id];
    if (!w || w.owner !== tag) return "Those wings are not yours";
    out.push(w);
  }
  return out;
}

/** Order: nytt kommando med de markerade flottiljerna. */
export function createAirCommand(state: GameState, tag: NationTag, wingIds: string[], name?: string): string | null {
  invalidate();
  const wings = ownWings(state, tag, wingIds);
  if (typeof wings === "string") return wings;
  const c = newCommand(state, tag, name);
  for (const w of wings) w.command = c.id;
  return null;
}

/** Order: flytta flottiljerna till ett kommando (eller ut ur sitt med null). */
export function setWingCommand(state: GameState, tag: NationTag, wingIds: string[], commandId: string | null): string | null {
  invalidate();
  const wings = ownWings(state, tag, wingIds);
  if (typeof wings === "string") return wings;
  if (commandId !== null) {
    const c = state.airCommands?.[commandId];
    if (!c || c.owner !== tag) return "Unknown air command";
  }
  for (const w of wings) {
    if (commandId === null) delete w.command;
    else w.command = commandId;
  }
  return null;
}

export function renameAirCommand(state: GameState, tag: NationTag, commandId: string, name: string): string | null {
  const c = state.airCommands?.[commandId];
  if (!c || c.owner !== tag) return "Unknown air command";
  const n = name.trim().slice(0, 40);
  if (!n) return "The name cannot be empty";
  c.name = n;
  return null;
}

/** Order: upplös kommandot (flottiljerna blir kvar utan kommando). */
export function disbandAirCommand(state: GameState, tag: NationTag, commandId: string): string | null {
  invalidate();
  const c = state.airCommands?.[commandId];
  if (!c || c.owner !== tag) return "Unknown air command";
  for (const w of Object.values(state.wings ?? {})) if (w.command === commandId) delete w.command;
  delete state.airCommands![commandId];
  return null;
}

/** Order: sätt (eller ta bort) kommandots befälhavare. En befälhavare som leder ett annat kommando flyttas. */
export function setAirCommander(state: GameState, tag: NationTag, commandId: string, leaderId: string | null): string | null {
  const c = state.airCommands?.[commandId];
  if (!c || c.owner !== tag) return "Unknown air command";
  if (leaderId === null) {
    delete c.leader;
    return null;
  }
  const l = state.leaders?.[leaderId];
  if (!l || l.nation !== tag || !isAirCommander(l)) return "Unknown air commander";
  if (!leaderAvailable(state, l)) return `${l.name} is not available (${leaderUnavailableReason(state, l)})`;
  for (const other of Object.values(state.airCommands ?? {})) if (other.leader === leaderId) delete other.leader;
  c.leader = leaderId;
  return null;
}

/** Dagligt: befälhavare som lämnat tjänsten lämnar kommandot; flottiljer i borttagna kommandon släpps. */
export function maintainAirCommands(state: GameState, events: SimEvent[]) {
  invalidate();
  const cmds = state.airCommands ?? {};
  for (const w of Object.values(state.wings ?? {})) if (w.command && cmds[w.command]?.owner !== w.owner) delete w.command;
  for (const id of Object.keys(cmds).sort()) {
    const c = cmds[id]!;
    const l = c.leader ? state.leaders?.[c.leader] : undefined;
    if (c.leader && (!l || !leaderAvailable(state, l))) {
      delete c.leader;
      if (l) events.push({ type: "leaderLost", nation: c.owner, leader: l.id, army: c.id, reason: leaderUnavailableReason(state, l) ?? "" });
    }
  }
}

/** AI: flottiljerna väst–öst efter basen, de skickligaste befälhavarna först, en gång i månaden. */
export function runAIAirCommands(state: GameState) {
  invalidate();
  if (!state.leaders || !state.wings || (state.tick - 1) % AI_AIR_COMMAND_INTERVAL !== 0) return;
  const byNation = new Map<NationTag, Wing[]>();
  for (const id of Object.keys(state.wings).sort()) {
    const w = state.wings[id]!;
    if (!militaryAI(state, w.owner)) continue;
    let l = byNation.get(w.owner);
    if (!l) byNation.set(w.owner, (l = []));
    l.push(w);
  }
  for (const [tag, wings] of [...byNation.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const leaders = availableAirCommanders(state, tag).sort((a, b) => b.skill - a.skill || leaderRank(state, b) - leaderRank(state, a) || a.id.localeCompare(b.id));
    for (const id of Object.keys(state.airCommands ?? {})) if (state.airCommands![id]!.owner === tag) delete state.airCommands![id];
    for (const w of wings) delete w.command;
    if (leaders.length === 0) continue;
    const xOf = (w: Wing) => state.provinces[w.base]?.lon ?? state.provinces[w.base]?.x ?? 0;
    wings.sort((a, b) => xOf(a) - xOf(b) || a.id.localeCompare(b.id));
    let i = 0;
    for (const l of leaders) {
      if (i >= wings.length) break;
      const take = wings.slice(i, i + AIR_COMMAND_LIMIT[leaderRank(state, l)]);
      i += take.length;
      const c = newCommand(state, tag, undefined, l.id);
      for (const w of take) w.command = c.id;
    }
  }
}
