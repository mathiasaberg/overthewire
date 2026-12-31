/**
 * Befälhavarnas erfarenhet, avsättningar, befordringar och kriser (plan/design-befal.md § 6).
 *
 * - Erfarenhet: befälhavare får erfarenhet av strider (land, sjö och luft), erövrade provinser och
 *   förintade fiender. Vid 100 och 300 stiger skickligheten ett steg (högst två steg, högst 5).
 * - Spelaren kan avsätta (Relieve, 90 dagar) och befordra (Promote: kostar erfarenhet, och varje
 *   nation har ett tak för hur många som får ha en viss grad efter arméns, flottans eller flygets storlek).
 * - Historiska avsättningar: för en spelare blir avsättningen på datumet en fråga med val, men bara
 *   om läget liknar det historiska (han leder något, landet är i krig och det har gått dåligt senaste
 *   månaden). Behålls han kommer frågan igen vid nästa motgång, utan valet att behålla honom.
 * - Kriser utlöses av läget: inringad armé, misslyckad offensiv och stor seger. AI-nationer och
 *   rådgivarna (efter 14 dagar) väljer själva.
 * - En befälhavare kan stupa (1 % när en av hans divisioner förintas, 5 % när flottans
 *   slagskepp eller hangarfartyg sänks) och tas till fånga (50 %) när hans armé förintas inringad.
 */
import { armyOf, leaderAvailable, leaderRank, liveUnits, touchArmies } from "./leaders.js";
import { atWar } from "./diplomacy.js";
import { nextRandom } from "./rng.js";
import { supplyAt } from "./supply.js";
import { dateAt } from "./time.js";
import type { Army, CommandCrisis, CrisisKind, CrisisOption, GameState, Leader, NationTag, ProvinceId, UnitId } from "./state.js";
import type { SimEvent } from "./tick.js";

const DAY = 24;
/** Erfarenhet där skickligheten stiger. */
export const SKILL_XP = [100, 300];
/** Erfarenhet som en befordran kostar. */
export const PROMOTE_XP = 75;
export const RELIEVE_DAYS = 90;
export const CRISIS_DEADLINE = 14 * DAY;
/** Dagar avskuren innan krisen Inringad armé. */
export const ENCIRCLED_DAYS = 10;
export const MIN_CRISIS_DIVISIONS = 6;
export const HOLD_DAYS = 30;
export const BREAKOUT_DAYS = 7;
export const BREAKOUT_BONUS = 0.25;
/** Fönster för historiska avsättningar efter datumet. */
export const DISMISSAL_WINDOW_DAYS = 90;

export const CRISIS_OPTION_TEXT: Record<CrisisOption, string> = {
  dismiss: "Dismiss him",
  keep: "Keep him in command",
  hold: "Hold at all costs",
  fieldMarshal: "Promote him to the highest rank",
  breakout: "Authorise a breakout",
  relieve: "Relieve the commander",
  chance: "Give him another chance",
  promote: "Promote him",
  decorate: "Decorate him",
};

export const CRISIS_OPTION_EFFECT: Record<CrisisOption, string> = {
  dismiss: "He leaves his post. Dissent −1, his troops +10% organisation.",
  keep: "Dissent +2. He is out of favour: the next setback brings this back, without the choice to keep him.",
  hold: "The army loses organisation half as fast without supply for 30 days. If it is still cut off then, it surrenders and he is taken prisoner.",
  fieldMarshal: "As Hold at all costs, with +20% organisation now – but if the army surrenders anyway, dissent +5.",
  breakout: "+25% attack for the army for 7 days to break out of the pocket.",
  relieve: "He is unavailable for 90 days (dissent +1 if he is a top commander).",
  chance: "Dissent +1.",
  promote: "One rank up now.",
  decorate: "He gains experience towards his next skill level.",
};

// --- Uppslag ----------------------------------------------------------------

type Formation = { kind: "army" | "fleet" | "air"; id: string; name: string; owner: NationTag };

/** Armén, flottan eller flygkommandot befälhavaren leder. */
export function formationOf(state: GameState, leaderId: string): Formation | null {
  for (const a of Object.values(state.armies ?? {})) if (a.leader === leaderId) return { kind: "army", id: a.id, name: a.name, owner: a.owner };
  for (const f of Object.values(state.fleets ?? {})) if (f.admiral === leaderId) return { kind: "fleet", id: f.id, name: f.name, owner: f.owner };
  for (const c of Object.values(state.airCommands ?? {})) if (c.leader === leaderId) return { kind: "air", id: c.id, name: c.name, owner: c.owner };
  return null;
}

function removeFromFormation(state: GameState, leaderId: string) {
  for (const a of Object.values(state.armies ?? {})) if (a.leader === leaderId) delete a.leader;
  for (const f of Object.values(state.fleets ?? {})) if (f.admiral === leaderId) delete f.admiral;
  for (const c of Object.values(state.airCommands ?? {})) if (c.leader === leaderId) delete c.leader;
  touchArmies();
}

function addDissent(state: GameState, tag: NationTag, d: number) {
  const e = state.economy[tag];
  if (e) e.dissent = Math.max(0, Math.min(100, (e.dissent ?? 0) + d));
}

const isoDay = (state: GameState, tick: number) => {
  const d = dateAt(state.startDate, tick);
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
};

/** Utbrytning: arméns anfall +25 % (leaders.ts leaderFire). */
export function breakoutFactor(state: GameState, unitId: UnitId, attacking: boolean): number {
  if (!attacking) return 1;
  const a = armyOf(state, unitId);
  return a?.breakoutUntil !== undefined && state.tick < a.breakoutUntil ? 1 + BREAKOUT_BONUS : 1;
}

/** Håll ut: organisationen sjunker hälften så fort utan försörjning (tick.ts). */
export function holdFactor(state: GameState, unitId: UnitId): number {
  const a = armyOf(state, unitId);
  return a?.hold && state.tick < a.hold.until ? 0.5 : 1;
}

// --- Erfarenhet ---------------------------------------------------------------

/** Erfarenhet till nästa skicklighetssteg, eller null om han inte kan stiga mer. */
export function xpToNextSkill(l: Leader): number | null {
  const g = l.skillGained ?? 0;
  if (g >= SKILL_XP.length || l.skill >= 5) return null;
  return SKILL_XP[g]! - (l.xp ?? 0);
}

export function gainXp(state: GameState, l: Leader, amount: number, events?: SimEvent[]) {
  l.xp = Math.round(((l.xp ?? 0) + amount) * 100) / 100;
  let g = l.skillGained ?? 0;
  while (g < SKILL_XP.length && l.skill < 5 && l.xp >= SKILL_XP[g]!) {
    l.skill += 1;
    g += 1;
    l.skillGained = g;
    events?.push({ type: "leaderImproved", nation: l.nation, leader: l.id, skill: l.skill });
  }
}

/** Befordringar: tak per nation för en grad efter vapenslagets storlek. */
export function rankCap(state: GameState, tag: NationTag, service: Leader["service"], rank: Leader["rank"]): number {
  if (rank <= 1) return Infinity;
  if ((service ?? "army") === "army") {
    const n = Object.values(state.units).filter((u) => u.owner === tag).length;
    return rank === 3 ? Math.max(1, Math.floor(n / 30)) : Math.max(2, Math.floor(n / 10));
  }
  if (service === "navy") {
    const n = Object.values(state.fleets ?? {}).reduce((s, f) => s + (f.owner === tag ? f.ships.length : 0), 0);
    return rank === 3 ? Math.max(1, Math.floor(n / 30)) : Math.max(2, Math.floor(n / 12));
  }
  const n = Object.values(state.wings ?? {}).filter((w) => w.owner === tag).length;
  return rank === 3 ? Math.max(1, Math.floor(n / 36)) : Math.max(2, Math.floor(n / 12));
}

/** Varför befälhavaren inte kan befordras just nu, eller null. */
export function promoteBlocker(state: GameState, l: Leader): string | null {
  const r = leaderRank(state, l);
  if (r >= 3) return "He already holds the highest rank";
  if (!leaderAvailable(state, l)) return "He is not available";
  const free = (l.xp ?? 0) - (l.xpSpent ?? 0);
  if (free < PROMOTE_XP) return `Needs ${PROMOTE_XP} unspent experience (has ${Math.floor(free)})`;
  const next = (r + 1) as Leader["rank"];
  const cap = rankCap(state, l.nation, l.service, next);
  const holders = Object.values(state.leaders ?? {}).filter((o) => o.nation === l.nation && (o.service ?? "army") === (l.service ?? "army") && leaderAvailable(state, o) && leaderRank(state, o) === next).length;
  if (holders >= cap) return `Your forces only warrant ${cap} of that rank`;
  return null;
}

/** Order: befordra. */
export function promoteLeader(state: GameState, tag: NationTag, leaderId: string): string | null {
  const l = state.leaders?.[leaderId];
  if (!l || l.nation !== tag) return "Unknown commander";
  const err = promoteBlocker(state, l);
  if (err) return err;
  l.rankBonus = (l.rankBonus ?? 0) + 1;
  l.xpSpent = (l.xpSpent ?? 0) + PROMOTE_XP;
  return null;
}

/** Order: avsätt i 90 dagar. En populär befälhavare (skicklighet 5) ger missnöje +1. */
export function relieveLeader(state: GameState, tag: NationTag, leaderId: string): string | null {
  const l = state.leaders?.[leaderId];
  if (!l || l.nation !== tag) return "Unknown commander";
  if (!leaderAvailable(state, l)) return "He is not available";
  relieve(state, l);
  return null;
}

function relieve(state: GameState, l: Leader) {
  l.relievedUntil = state.tick + RELIEVE_DAYS * DAY;
  removeFromFormation(state, l.id);
  if (l.skill >= 5) addDissent(state, l.nation, 1);
}

// --- Kriser -------------------------------------------------------------------

function pending(state: GameState, leaderId: string, kind: CrisisKind): boolean {
  return (state.commandCrises ?? []).some((c) => c.leader === leaderId && c.kind === kind);
}

function fire(state: GameState, events: SimEvent[], c: Omit<CommandCrisis, "id" | "firedTick" | "deadlineTick">) {
  const army = state.armies?.[c.formation];
  if (army) (army.lastCrisis ??= {})[c.kind] = state.tick;
  state.nextCrisis ??= 1;
  const crisis: CommandCrisis = { ...c, id: `cc${state.nextCrisis++}`, firedTick: state.tick, deadlineTick: state.tick + CRISIS_DEADLINE };
  if (!state.humanNations.includes(c.nation)) {
    applyCrisis(state, crisis, aiChoice(state, crisis), events);
    return;
  }
  (state.commandCrises ??= []).push(crisis);
  events.push({ type: "commandCrisis", id: crisis.id, nation: crisis.nation });
}

/** Vad AI:n (eller rådgivarna) väljer. */
export function aiChoice(state: GameState, c: CommandCrisis): CrisisOption {
  const l = state.leaders?.[c.leader];
  switch (c.kind) {
    case "dismissal":
      return "dismiss";
    case "encircled": {
      // Historisk AI: Tyskland håller, Sovjet håller 1941; övriga bryter ut.
      const historical = state.settings?.historicalAI !== false;
      if (historical && (c.nation === "GER" || (c.nation === "SOV" && isoDay(state, state.tick) < "1942-01-01"))) return c.options.includes("hold") ? "hold" : c.options[0]!;
      return "breakout";
    }
    case "failedOffensive":
      return l && l.skill <= 3 ? "relieve" : "chance";
    case "victory":
      return c.options.includes("promote") ? "promote" : "decorate";
  }
}

/** Order: svara på en kris. */
export function resolveCrisis(state: GameState, tag: NationTag, id: string, option: CrisisOption, events: SimEvent[]): string | null {
  const c = state.commandCrises?.find((x) => x.id === id);
  if (!c || c.nation !== tag) return "Unknown decision";
  if (!c.options.includes(option)) return "That is not one of the choices";
  state.commandCrises = state.commandCrises!.filter((x) => x !== c);
  applyCrisis(state, c, option, events);
  return null;
}

function applyCrisis(state: GameState, c: CommandCrisis, option: CrisisOption, events: SimEvent[]) {
  const l = state.leaders?.[c.leader];
  const army = state.armies?.[c.formation];
  events.push({ type: "crisisResolved", id: c.id, nation: c.nation, kind: c.kind, leader: c.leader, option });
  if (!l) return;
  const orgBoost = (share: number) => {
    if (!army) return;
    for (const u of liveUnits(state, army)) {
      const max = state.unitTypes[u.type]?.maxOrg ?? 30;
      u.org = Math.min(max, u.org + max * share);
    }
  };
  switch (option) {
    case "dismiss": {
      (l.dismissalsDone ??= []).push(`yes:${c.date ?? isoDay(state, state.tick)}`);
      l.outOfFavour = false;
      orgBoost(0.1);
      removeFromFormation(state, l.id);
      // Utan historiskt datum (eller om perioden inte gäller): avsatt som av spelaren.
      if (leaderAvailable(state, l)) l.relievedUntil = state.tick + 365 * DAY;
      addDissent(state, c.nation, -1);
      events.push({ type: "leaderLost", nation: c.nation, leader: l.id, army: c.formation, reason: "relieved of command" });
      break;
    }
    case "keep": {
      (l.dismissalsDone ??= []).push(`no:${c.date ?? ""}`);
      l.outOfFavour = true;
      addDissent(state, c.nation, 2);
      break;
    }
    case "hold":
      if (army) army.hold = { until: state.tick + HOLD_DAYS * DAY };
      break;
    case "fieldMarshal":
      l.rankBonus = (l.rankBonus ?? 0) + (3 - leaderRank(state, l));
      if (army) army.hold = { until: state.tick + HOLD_DAYS * DAY, promoted: true };
      orgBoost(0.2);
      break;
    case "breakout":
      if (army) army.breakoutUntil = state.tick + BREAKOUT_DAYS * DAY;
      break;
    case "relieve":
      relieve(state, l);
      events.push({ type: "leaderLost", nation: c.nation, leader: l.id, army: c.formation, reason: "relieved of command" });
      break;
    case "chance":
      addDissent(state, c.nation, 1);
      break;
    case "promote":
      if (leaderRank(state, l) < 3) l.rankBonus = (l.rankBonus ?? 0) + 1;
      break;
    case "decorate":
      gainXp(state, l, xpToNextSkill(l) ?? 50, events);
      break;
  }
}

/** Rådgivarna väljer när tiden gått ut. */
function expireCrises(state: GameState, events: SimEvent[]) {
  if (!state.commandCrises?.length) return;
  for (const c of [...state.commandCrises]) {
    const l = state.leaders?.[c.leader];
    const gone = !l || !leaderAvailable(state, l);
    if (state.tick < c.deadlineTick && !gone && state.humanNations.includes(c.nation)) continue;
    state.commandCrises = state.commandCrises.filter((x) => x !== c);
    if (!gone) applyCrisis(state, c, aiChoice(state, c), events);
  }
}

// --- Varje timme ---------------------------------------------------------------

/** Anfallarna i varje strid innan striderna avgörs (för erfarenhet och förintade fiender). */
export function snapshotBattles(state: GameState): Map<ProvinceId, { attackers: UnitId[]; defenders: UnitId[] }> {
  const m = new Map<ProvinceId, { attackers: UnitId[]; defenders: UnitId[] }>();
  for (const [pid, b] of Object.entries(state.battles)) m.set(pid, { attackers: [...b.attackers], defenders: [...b.defenders] });
  return m;
}

const LAND_BATTLE_XP = 0.03;
const CAPTURE_XP = 2;
const KILL_XP = 5;
const SEA_BATTLE_XP = 0.1;
const SINK_XP = 3;
const AIR_COMBAT_XP = 0.03;
/** En misslyckad offensiv är en fråga för kårer och större, inte för en ensam division. */
const OFFENSIVE_MIN_DIVISIONS = 3;
const VICTORY_KILLS = 6;
const VICTORY_DAYS = 14;
const CRISIS_GAP_DAYS = 60;

function leaderOfArmy(state: GameState, a: Army | undefined): Leader | undefined {
  return a?.leader ? state.leaders?.[a.leader] : undefined;
}

/**
 * Efter varje tick: erfarenhet från timmens strider, erövringar och förintade fiender,
 * stupade och tillfångatagna befälhavare och krisen Stor seger. En gång per dag: motgångar,
 * historiska avsättningar, inringade arméer, misslyckade offensiver och rådgivarnas val.
 */
export function runCommand(state: GameState, events: SimEvent[], before: Map<ProvinceId, { attackers: UnitId[]; defenders: UnitId[] }>, newDay: boolean) {
  if (!state.leaders) return;
  const out: SimEvent[] = [];
  // Land: varje armé i en strid får erfarenhet en gång per strid och timme.
  for (const [, b] of before) {
    const seen = new Set<string>();
    for (const id of [...b.attackers, ...b.defenders]) {
      const a = armyOf(state, id);
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      const l = leaderOfArmy(state, a);
      if (l) gainXp(state, l, LAND_BATTLE_XP, out);
      if (b.attackers.includes(id) && a.offensive) a.offensive.lastAttack = state.tick;
    }
  }
  for (const e of events) {
    if (e.type === "unitDestroyed") {
      state.divisionsLostTotal ??= {};
      state.divisionsLostTotal[e.owner] = (state.divisionsLostTotal[e.owner] ?? 0) + 1;
      // Anfallarnas arméer får erfarenhet och räknar förintade fiender.
      const b = before.get(e.province);
      if (b?.defenders.includes(e.unitId)) {
        const seen = new Set<string>();
        for (const id of b.attackers) {
          const a = armyOf(state, id);
          if (!a || seen.has(a.id) || !state.units[id]) continue;
          seen.add(a.id);
          const l = leaderOfArmy(state, a);
          if (l) gainXp(state, l, KILL_XP, out);
          a.kills = [...(a.kills ?? []).filter((t) => t > state.tick - VICTORY_DAYS * DAY), state.tick];
          if (l && a.kills.length >= VICTORY_KILLS) victory(state, out, a, l, e.province, `${a.name} has encircled and destroyed ${a.kills.length} enemy divisions`);
        }
      }
      // Arméns egen förlust: befälhavaren kan stupa eller (om armén är borta och var inringad) tas till fånga.
      const own = armyOf(state, e.unitId);
      const l = leaderOfArmy(state, own);
      if (own && l && !l.captured && !l.killed) {
        const left = own.units.filter((u) => u !== e.unitId && state.units[u]).length;
        if (e.encircled && left === 0) {
          if (nextRandom(state) < 0.5) capture(state, out, own, l);
        } else if (nextRandom(state) < 0.01) {
          killed(state, out, own.id, own.owner, l);
        }
      }
    } else if (e.type === "provinceCaptured") {
      const p = state.provinces[e.province];
      const seen = new Set<string>();
      for (const u of Object.values(state.units)) {
        if (u.location !== e.province || u.owner !== e.by) continue;
        const a = armyOf(state, u.id);
        if (!a || seen.has(a.id)) continue;
        seen.add(a.id);
        if (a.offensive) a.offensive.gained = true;
        const l = leaderOfArmy(state, a);
        if (!l) continue;
        gainXp(state, l, CAPTURE_XP, out);
        const nation = state.nations[e.from];
        // En divisionschef får erfarenhet men firas inte (en stad kan tas av många divisioner).
        if (p && leaderRank(state, l) > 0 && nation?.capital === p.id && atWar(state, e.by, e.from)) victory(state, out, a, l, p.id, `${a.name} has taken ${p.name}, the capital of ${nation.name}`);
      }
    } else if (e.type === "shipSunk") {
      // Slagskepp eller hangarfartyg i en flotta med amiral: 5 % att amiralen går ned med det.
      const role = state.shipTypes?.[e.shipType]?.role;
      for (const f of Object.values(state.fleets ?? {})) {
        if (f.location !== e.zone) continue;
        const adm = f.admiral ? state.leaders?.[f.admiral] : undefined;
        if (!adm) continue;
        if (f.owner === e.owner) {
          if ((role === "capital" || role === "carrier") && nextRandom(state) < 0.05) killed(state, out, f.id, f.owner, adm);
        } else if (atWar(state, f.owner, e.owner)) {
          gainXp(state, adm, SINK_XP, out);
        }
      }
    }
  }
  // Sjö: amiraler med flottor i en sjöslagszon.
  for (const zone of Object.keys(state.seaBattles ?? {})) {
    for (const f of Object.values(state.fleets ?? {})) {
      if (f.location !== zone || !f.admiral) continue;
      const adm = state.leaders[f.admiral];
      if (adm) gainXp(state, adm, SEA_BATTLE_XP, out);
    }
  }
  // Luft: befälhavarna för flottiljer i timmens luftstrider (en gång per kommando och timme).
  const seenCmd = new Set<string>();
  for (const r of state.airLog ?? []) {
    if (r.tick !== state.tick) continue;
    const seen = seenCmd;
    for (const s of r.sides)
      for (const w of s.wings) {
        const c = state.wings?.[w.id]?.command;
        const cmd = c ? state.airCommands?.[c] : undefined;
        if (!cmd?.leader || seen.has(cmd.id)) continue;
        seen.add(cmd.id);
        const l = state.leaders[cmd.leader];
        if (l) gainXp(state, l, AIR_COMBAT_XP, out);
      }
  }
  if (newDay) daily(state, out);
  events.push(...out);
}

function victory(state: GameState, events: SimEvent[], a: Army, l: Leader, place: ProvinceId, what: string) {
  const last = a.lastCrisis?.victory;
  if ((last !== undefined && state.tick - last < CRISIS_GAP_DAYS * DAY) || pending(state, l.id, "victory")) return;
  a.kills = [];
  fire(state, events, {
    nation: a.owner,
    kind: "victory",
    leader: l.id,
    formation: a.id,
    place,
    title: "A great victory",
    text: `${what}. The nation celebrates ${l.name}.`,
    options: leaderRank(state, l) < 3 ? ["promote", "decorate"] : ["decorate"],
  });
}

function capture(state: GameState, events: SimEvent[], a: Army, l: Leader) {
  l.captured = true;
  delete a.leader;
  touchArmies();
  events.push({ type: "leaderLost", nation: a.owner, leader: l.id, army: a.id, reason: "taken prisoner" });
}

function killed(state: GameState, events: SimEvent[], formation: string, owner: NationTag, l: Leader) {
  l.killed = true;
  removeFromFormation(state, l.id);
  events.push({ type: "leaderLost", nation: owner, leader: l.id, army: formation, reason: "killed in action" });
}

// --- Varje dag -------------------------------------------------------------------

/** Har det gått dåligt senaste månaden: förlorade provinser eller minst två förlorade divisioner? */
export function setback(state: GameState, tag: NationTag): boolean {
  const marks = state.setbackMarks?.[tag];
  if (!marks || marks.length < 2) return false;
  const first = marks[0]!, last = marks[marks.length - 1]!;
  return last.provinces < first.provinces || last.lost - first.lost >= 2;
}

function noteSetbacks(state: GameState) {
  const provs = new Map<NationTag, number>();
  for (const p of Object.values(state.provinces)) if (p.controller) provs.set(p.controller, (provs.get(p.controller) ?? 0) + 1);
  state.setbackMarks ??= {};
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.capitulated.includes(tag)) continue;
    const list = (state.setbackMarks[tag] ??= []);
    list.push({ provinces: provs.get(tag) ?? 0, lost: state.divisionsLostTotal?.[tag] ?? 0 });
    if (list.length > 31) list.splice(0, list.length - 31);
  }
}

function daily(state: GameState, events: SimEvent[]) {
  noteSetbacks(state);
  expireCrises(state, events);
  const today = isoDay(state, state.tick);
  const windowStart = isoDay(state, Math.max(0, state.tick - DISMISSAL_WINDOW_DAYS * DAY));
  const atWarAny = (tag: NationTag) => state.wars.some(([a, b]) => a === tag || b === tag);

  // Historiska avsättningar för spelarnas befälhavare.
  for (const id of Object.keys(state.leaders!).sort()) {
    const l = state.leaders![id]!;
    if (!state.humanNations.includes(l.nation) || !leaderAvailable(state, l) || pending(state, l.id, "dismissal")) continue;
    const form = formationOf(state, l.id);
    const bad = !!form && atWarAny(l.nation) && setback(state, l.nation);
    if (l.outOfFavour) {
      const army = form && state.armies?.[form.id];
      const last = army?.lastCrisis?.dismissal;
      if (bad && (last === undefined || state.tick - last >= 30 * DAY)) {
        const date = [...(l.dismissalsDone ?? [])].reverse().find((d) => d.startsWith("no:"))?.slice(3);
        dismissal(state, events, l, form!, date, true);
      }
      continue;
    }
    for (const p of l.periods ?? []) {
      if (p.reason !== "dismissed" || !p.until || p.until > today) continue;
      const done = l.dismissalsDone ?? [];
      if (done.some((d) => d.endsWith(`:${p.until}`))) continue;
      if (p.until < windowStart) {
        // Läget liknade aldrig det historiska: han blir kvar.
        (l.dismissalsDone ??= []).push(`skip:${p.until}`);
        continue;
      }
      if (bad) dismissal(state, events, l, form!, p.until, false);
      break;
    }
  }

  // Arméernas kriser.
  for (const id of Object.keys(state.armies ?? {}).sort()) {
    const a = state.armies![id]!;
    const units = liveUnits(state, a);
    const l = leaderOfArmy(state, a);
    // Inringad: minst sex divisioner och två tredjedelar av armén utan försörjning.
    const cut = units.filter((u) => supplyAt(state, u) <= 0).length;
    if (cut >= MIN_CRISIS_DIVISIONS && cut * 3 >= units.length * 2) a.cutOffDays = (a.cutOffDays ?? 0) + 1;
    else {
      a.cutOffDays = 0;
      delete a.hold;
    }
    if (a.hold && state.tick >= a.hold.until) {
      if ((a.cutOffDays ?? 0) > 0) surrender(state, events, a, l);
      delete a.hold;
    }
    if (a.breakoutUntil !== undefined && state.tick >= a.breakoutUntil) delete a.breakoutUntil;
    if (!l) {
      delete a.offensive;
      continue;
    }
    if (a.cutOffDays === ENCIRCLED_DAYS && !a.hold && !pending(state, l.id, "encircled")) {
      const where = state.provinces[units[0]?.location ?? ""]?.name ?? "the pocket";
      fire(state, events, {
        nation: a.owner,
        kind: "encircled",
        leader: l.id,
        formation: a.id,
        place: units[0]?.location,
        title: "Army encircled",
        text: `${a.name} under ${l.name} has been cut off near ${where} for ${ENCIRCLED_DAYS} days. ${units.length} divisions are trapped without supply.`,
        options: leaderRank(state, l) < 3 ? ["hold", "fieldMarshal", "breakout"] : ["hold", "breakout"],
      });
    }
    // Offensiv: anfallit i 14 dagar, förlorat mer än 30 % och inte tagit någon provins.
    const strength = units.reduce((s, u) => s + u.strength, 0);
    const attacking = units.some((u) => Object.values(state.battles).some((b) => b.attackers.includes(u.id)));
    if (attacking && !a.offensive && units.length >= OFFENSIVE_MIN_DIVISIONS) a.offensive = { since: state.tick, strength, lastAttack: state.tick };
    if (a.offensive && state.tick - a.offensive.lastAttack > 3 * DAY) delete a.offensive;
    const o = a.offensive;
    if (o && !o.gained && state.tick - o.since >= 14 * DAY && strength < o.strength * 0.7) {
      delete a.offensive;
      const last = a.lastCrisis?.failedOffensive;
      if ((last === undefined || state.tick - last >= CRISIS_GAP_DAYS * DAY) && !pending(state, l.id, "failedOffensive")) {
        fire(state, events, {
          nation: a.owner,
          kind: "failedOffensive",
          leader: l.id,
          formation: a.id,
          title: "Offensive failed",
          text: `${a.name} under ${l.name} has attacked for two weeks and lost ${Math.round(100 - (100 * strength) / Math.max(1, o.strength))}% of its strength without taking any ground. The staff asks whether he should keep his command.`,
          options: ["relieve", "chance"],
        });
      }
    }
  }
}

function dismissal(state: GameState, events: SimEvent[], l: Leader, form: Formation, date: string | undefined, again: boolean) {
  const where = form.name;
  fire(state, events, {
    nation: l.nation,
    kind: "dismissal",
    leader: l.id,
    formation: form.id,
    title: again ? "He has failed again" : "The leadership demands a dismissal",
    text: again
      ? `After another setback the leadership will no longer tolerate ${l.name} at the head of ${where}.`
      : `The war is going badly, and the leadership blames ${l.name}, commanding ${where}. It demands that he be relieved of command.`,
    options: again ? ["dismiss"] : ["dismiss", "keep"],
    ...(date ? { date } : {}),
  });
}

/** Håll ut-tiden är slut och armén är fortfarande avskuren: den kapitulerar. */
function surrender(state: GameState, events: SimEvent[], a: Army, l: Leader | undefined) {
  for (const u of liveUnits(state, a)) {
    events.push({ type: "unitDestroyed", unitId: u.id, owner: u.owner, name: u.name, province: u.location, encircled: true });
    state.divisionsLostTotal ??= {};
    state.divisionsLostTotal[u.owner] = (state.divisionsLostTotal[u.owner] ?? 0) + 1;
    delete state.units[u.id];
  }
  if (a.hold?.promoted) addDissent(state, a.owner, 5);
  if (l) capture(state, events, a, l);
  events.push({ type: "armySurrendered", nation: a.owner, army: a.id, name: a.name });
  ((state.surrenders ??= {})[a.owner] ??= []).push(state.tick);
}
