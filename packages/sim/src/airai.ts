/**
 * Flyget, steg 4: flyg-AI. Körs en gång per dag för nationer utan spelare (se
 * plan/design-flotta-flyg.md § 2.7).
 *
 * - **Beredskap:** flottiljer under READY_ORG organisation eller READY_STRENGTH styrka får vila
 *   på basen. Uppdragen är korta (MISSION_DAYS) så att planen görs om varje dag.
 * - **Jakt:** avvärjning där fiendens bombare har mål i vårt eller allierades land, annars
 *   luftöverlägsenhet över den största striden inom räckhåll där egna trupper deltar.
 * - **Störtbombare och bombare:** markstöd i striderna (egna anfall först), annars förbindelser
 *   mot fiendens frontprovinser med flest divisioner; bombare tar sjöanfall mot fiendeflottor
 *   och strategisk bombning när inget annat finns.
 * - **Tunga bombare:** strategisk bombning av fiendens industri där fiendens jakttäckning inte
 *   är för stark (airCover), helst med tung jakt eller jakt som eskort.
 * - **Sjöbombare:** sjöanfall mot den största fiendeflottan inom räckhåll, annars förbindelser.
 * - **Ombasering:** en flottilj utan mål inom räckhåll flyttar till den egna eller allierade bas
 *   med ledig plats som ligger närmast fronten, om den är klart närmare än den nuvarande.
 * - **Historisk återhållsamhet:** mot länder i aiHold (låtsaskriget) varken strategisk bombning
 *   eller förbindelseanfall; jakt, markstöd i strider och sjöanfall går.
 * - **Produktion:** i krig och med minst MIN_IC_FOR_WINGS lägger AI:n en flottilj i veckan i kön
 *   (högst en per AIR_QUEUE_IC industri samtidigt),
 *   jakt tills den är minst hälften av flygvapnet, annars störtbombare (om nationen har sådana)
 *   eller bombare.
 */
import { militaryAI } from "./cooperation.js";
import { atWar } from "./diplomacy.js";
import { allied } from "./factions.js";
import { airDistanceKm, airTypeOf, canBaseAt, effectiveAirBase, rebaseBlocker, rebaseWing, wingRange, wingsAt } from "./air.js";
import { MISSIONS_BY_ROLE, setAirMission, targetDistanceKm } from "./airwar.js";
import { isSeaZone } from "./naval.js";
import { economyOf, queueProduction } from "./production.js";
import { rearmamentWings } from "./rearmament.js";
import type { AirMissionType, GameState, NationTag, ProvinceId, Wing } from "./state.js";

const AIR_AI_HOUR = 7;
export const READY_ORG = 0.6;
export const READY_STRENGTH = 50;
export const MISSION_DAYS = 2;
/** Högst så många flottiljer per mål och uppdragstyp. */
const PER_TARGET = 2;
/** Strategisk bombning bara där fiendens jakttäckning är högst så här många gånger vår. */
export const BOMBING_COVER_RATIO = 1.5;
/** Ombasering bara om den nya basen är minst så här mycket närmare fronten. */
const REBASE_GAIN_KM = 250;
export const MIN_IC_FOR_WINGS = 30;
const AIR_QUEUE_IC = 40;

const friendly = (state: GameState, a: NationTag, b: NationTag) => a === b || allied(state, a, b);
const FIGHTER_ROLES = new Set(["fighter", "heavy_fighter"]);

/**
 * Jakttäckning per provins för `tag`: summan av luftanfall × styrka för egna och allierades
 * jaktflottiljer vars bas ligger inom räckhåll (own), och för fiendens (enemy). Används av
 * AI:n och av kartläget Air.
 */
export function airCover(state: GameState, tag: NationTag, provinces?: ProvinceId[]): Map<ProvinceId, { own: number; enemy: number }> {
  const out = new Map<ProvinceId, { own: number; enemy: number }>();
  const fighters = Object.values(state.wings ?? {}).filter((w) => {
    const t = airTypeOf(state, w);
    return t && FIGHTER_ROLES.has(t.role) && (friendly(state, tag, w.owner) || atWar(state, tag, w.owner));
  });
  if (fighters.length === 0) return out;
  // Gruppera per bas: avståndet räknas en gång per bas och provins.
  const byBase = new Map<ProvinceId, Wing[]>();
  for (const w of fighters) {
    const b = w.rebase?.to ?? w.base;
    const list = byBase.get(b);
    if (list) list.push(w);
    else byBase.set(b, [w]);
  }
  const ids = provinces ?? Object.keys(state.provinces);
  for (const [base, wings] of byBase) {
    const maxRange = Math.max(...wings.map((w) => wingRange(state, w)));
    for (const pid of ids) {
      const km = airDistanceKm(state, base, pid);
      if (km > maxRange) continue;
      for (const w of wings) {
        if (km > wingRange(state, w)) continue;
        const v = (airTypeOf(state, w)?.airAttack ?? 0) * (w.strength / 100);
        const c = out.get(pid) ?? { own: 0, enemy: 0 };
        if (friendly(state, tag, w.owner)) c.own += v;
        else c.enemy += v;
        out.set(pid, c);
      }
    }
  }
  return out;
}

interface Target {
  place: ProvinceId;
  value: number;
}

/** Underlag för en nations flygplan: strider, fiendens bombmål hos oss, frontprovinser, industri, flottor. */
function targetsFor(state: GameState, tag: NationTag) {
  // Historisk återhållsamhet (aiHold): ingen bombning eller förbindelseanfall mot landet än.
  const held = new Set(state.settings.historicalAI ? (state.aiHold ?? []).filter((h) => h.nation === tag).map((h) => h.against) : []);
  const battles: Target[] = [];
  for (const pid of Object.keys(state.battles).sort()) {
    const b = state.battles[pid]!;
    let ours = 0, attacking = false, foes = 0;
    for (const id of b.attackers) {
      const u = state.units[id];
      if (!u) continue;
      if (friendly(state, tag, u.owner)) {
        ours++;
        attacking = true;
      } else if (atWar(state, tag, u.owner)) foes++;
    }
    for (const id of b.defenders) {
      const u = state.units[id];
      if (!u) continue;
      if (friendly(state, tag, u.owner)) ours++;
      else if (atWar(state, tag, u.owner)) foes++;
    }
    if (ours > 0 && foes > 0) battles.push({ place: pid, value: (ours + foes) * (attacking ? 1.5 : 1) });
  }
  battles.sort((a, b) => b.value - a.value || (a.place < b.place ? -1 : 1));

  // Fiendens bombmål i vårt och allierades land (för avvärjning).
  const raids = new Map<ProvinceId, number>();
  for (const w of Object.values(state.wings ?? {})) {
    const m = w.mission;
    if (!m || !atWar(state, tag, w.owner)) continue;
    const role = airTypeOf(state, w)?.role;
    if (!role || FIGHTER_ROLES.has(role)) continue;
    const p = state.provinces[m.target];
    if (p && friendly(state, tag, p.controller)) raids.set(m.target, (raids.get(m.target) ?? 0) + 1);
  }
  const intercepts: Target[] = [...raids].map(([place, value]) => ({ place, value })).sort((a, b) => b.value - a.value || (a.place < b.place ? -1 : 1));

  // Fiendens frontprovinser med divisioner (för förbindelseanfall).
  const unitsAt = new Map<ProvinceId, number>();
  for (const u of Object.values(state.units)) if (atWar(state, tag, u.owner)) unitsAt.set(u.location, (unitsAt.get(u.location) ?? 0) + 1);
  const front: Target[] = [];
  for (const [pid, n] of unitsAt) {
    const p = state.provinces[pid];
    if (!p || !atWar(state, tag, p.controller) || held.has(p.controller)) continue;
    if (!p.neighbors.some((x) => {
      const q = state.provinces[x];
      return q && friendly(state, tag, q.controller);
    })) continue;
    front.push({ place: pid, value: n });
  }
  front.sort((a, b) => b.value - a.value || (a.place < b.place ? -1 : 1));

  // Fiendens industri (värde efter IC, minus bombskada och luftvärn).
  const industry: Target[] = [];
  for (const id of Object.keys(state.provinces)) {
    const p = state.provinces[id]!;
    if ((p.industry ?? 0) < 2 || !atWar(state, tag, p.controller) || held.has(p.controller) || (p.bombed ?? 0) > 0.6) continue;
    industry.push({ place: id, value: ((p.industry ?? 0) * (1 - (p.bombed ?? 0))) / (1 + 0.15 * (p.aa ?? 0)) });
  }
  industry.sort((a, b) => b.value - a.value || (a.place < b.place ? -1 : 1));

  // Fiendeflottor (till sjöss eller i hamn).
  const fleetsAt = new Map<ProvinceId, number>();
  for (const f of Object.values(state.fleets ?? {})) {
    if (!atWar(state, tag, f.owner) || f.ships.length === 0) continue;
    fleetsAt.set(f.location, (fleetsAt.get(f.location) ?? 0) + f.ships.reduce((n, s) => n + s.strength / 100, 0));
  }
  const fleets: Target[] = [...fleetsAt].map(([place, value]) => ({ place, value })).sort((a, b) => b.value - a.value || (a.place < b.place ? -1 : 1));

  return { battles, intercepts, front, industry, fleets };
}

function ready(state: GameState, w: Wing): boolean {
  const t = airTypeOf(state, w);
  return !!t && !w.rebase && w.strength >= READY_STRENGTH && w.org >= t.maxOrg * READY_ORG;
}

function planAir(state: GameState, tag: NationTag) {
  const wings = Object.keys(state.wings ?? {})
    .sort()
    .map((id) => state.wings![id]!)
    .filter((w) => w.owner === tag);
  if (wings.length === 0) return;
  if (!state.wars.some(([a, b]) => a === tag || b === tag)) {
    for (const w of wings) w.mission = undefined;
    return;
  }
  const T = targetsFor(state, tag);
  const used = new Map<string, number>();
  const key = (type: AirMissionType, place: ProvinceId) => `${type}|${place}`;
  const free = (type: AirMissionType, place: ProvinceId) => (used.get(key(type, place)) ?? 0) < PER_TARGET;
  // Uppdrag som redan pågår räknas.
  for (const w of wings) if (w.mission) used.set(key(w.mission.type, w.mission.target), (used.get(key(w.mission.type, w.mission.target)) ?? 0) + 1);

  const tryMission = (w: Wing, type: AirMissionType, list: Target[], check?: (t: Target) => boolean): boolean => {
    const role = airTypeOf(state, w)?.role;
    if (!role || !MISSIONS_BY_ROLE[role].includes(type)) return false;
    for (const t of list) {
      if (!free(type, t.place) || (check && !check(t))) continue;
      if (targetDistanceKm(state, w, t.place) > wingRange(state, w)) continue;
      if (setAirMission(state, tag, w.id, type, t.place, MISSION_DAYS) === null) {
        used.set(key(type, t.place), (used.get(key(type, t.place)) ?? 0) + 1);
        return true;
      }
    }
    return false;
  };

  const idle: Wing[] = [];
  // Bombare först, så att jakten kan eskortera dem.
  const order = [...wings].sort((a, b) => Number(FIGHTER_ROLES.has(airTypeOf(state, a)?.role ?? "")) - Number(FIGHTER_ROLES.has(airTypeOf(state, b)?.role ?? "")));
  for (const w of order) {
    if (w.mission || !ready(state, w)) continue;
    const role = airTypeOf(state, w)?.role;
    let ok = false;
    if (role === "fighter" || role === "heavy_fighter") {
      const escorts: Target[] = [];
      for (const o of wings) if (o.mission?.type === "strategic_bombing") escorts.push({ place: o.mission.target, value: 1 });
      ok =
        (role === "heavy_fighter" && tryMission(w, "escort", escorts)) ||
        tryMission(w, "intercept", T.intercepts) ||
        tryMission(w, "air_superiority", T.battles) ||
        (role === "fighter" && tryMission(w, "escort", escorts));
    } else if (role === "cas" || role === "tactical") {
      ok =
        tryMission(w, "ground_support", T.battles) ||
        tryMission(w, "interdiction", T.front.slice(0, 20)) ||
        (role === "tactical" && tryMission(w, "naval_strike", T.fleets.slice(0, 10))) ||
        (role === "cas" && tryMission(w, "naval_strike", T.fleets.filter((f) => !isSeaZone(state, f.place)).slice(0, 10)));
    } else if (role === "strategic") {
      const cand = T.industry.slice(0, 40);
      const cover = airCover(state, tag, cand.map((t) => t.place));
      ok = tryMission(w, "strategic_bombing", cand, (t) => {
        const c = cover.get(t.place);
        return !c || c.enemy <= Math.max(1, c.own) * BOMBING_COVER_RATIO;
      });
    } else if (role === "naval_bomber") {
      ok = tryMission(w, "naval_strike", T.fleets.slice(0, 10)) || tryMission(w, "interdiction", T.front.slice(0, 20));
    }
    if (!ok && role !== "transport") idle.push(w);
  }

  // Ombasering mot fronten för flottiljer utan mål inom räckhåll.
  const focus = [...T.battles.slice(0, 10), ...T.front.slice(0, 10), ...(T.battles.length + T.front.length === 0 ? T.fleets.slice(0, 5) : [])].map((t) => t.place).filter((p) => state.provinces[p]);
  if (focus.length === 0) return;
  const distToFocus = (pid: ProvinceId) => Math.min(...focus.map((f) => airDistanceKm(state, pid, f)));
  const bases = Object.keys(state.provinces)
    .sort()
    .filter((pid) => canBaseAt(state, tag, pid));
  const load = new Map<ProvinceId, number>(bases.map((b) => [b, wingsAt(state, b).length]));
  const baseDist = new Map<ProvinceId, number>(bases.map((b) => [b, distToFocus(b)]));
  for (const w of idle) {
    if (w.rebase) continue;
    const here = baseDist.get(w.base) ?? distToFocus(w.base);
    let best: ProvinceId | null = null, bd = here - REBASE_GAIN_KM;
    for (const b of bases) {
      const d = baseDist.get(b)!;
      if (d >= bd || (load.get(b) ?? 0) >= Math.max(1, effectiveAirBase(state, b))) continue;
      if (rebaseBlocker(state, w, b)) continue;
      best = b;
      bd = d;
    }
    if (best && rebaseWing(state, tag, w.id, best) === null) {
      load.set(best, (load.get(best) ?? 0) + 1);
      load.set(w.base, Math.max(0, (load.get(w.base) ?? 1) - 1));
    }
  }
}

/** En flottilj i taget i kön: jakt tills den är hälften av flygvapnet, annars attackplan. */
function planWings(state: GameState, tag: NationTag) {
  if (!state.airTypes) return;
  const econ = economyOf(state, tag);
  if ((econ.ic ?? 0) < MIN_IC_FOR_WINGS) return;
  // Högst en flottilj i kön per AIR_QUEUE_IC industri.
  if (econ.queue.filter((q) => state.airTypes?.[q.type]).length >= Math.max(1, Math.floor((econ.ic ?? 0) / AIR_QUEUE_IC))) return;
  const own = Object.values(state.wings ?? {}).filter((w) => w.owner === tag);
  const fighters = own.filter((w) => airTypeOf(state, w)?.role === "fighter").length;
  const hasCas = own.some((w) => airTypeOf(state, w)?.role === "cas");
  const type = fighters * 2 < own.length + 1 ? "fighter" : hasCas ? "cas" : "tactical";
  if (state.airTypes[type]) queueProduction(state, tag, type, 1);
}

/** Varje dag: AI-nationernas flyg. Nybyggen en gång i veckan. */
export function runAirAI(state: GameState) {
  if (!state.wings || state.tick % 24 !== AIR_AI_HOUR) return;
  const weekly = Math.floor(state.tick / 24) % 7 === 3;
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.humanNations.includes(tag) || state.capitulated.includes(tag)) continue;
    // Under en spelares militära kontroll: AI:n bygger flyg men styr det inte.
    if (militaryAI(state, tag)) planAir(state, tag);
    if (!weekly) continue;
    if (state.wars.some(([a, b]) => a === tag || b === tag)) planWings(state, tag);
    else {
      // Upprustning i fred (rearmament.ts): bygg mot målet, inräknat det som redan står i kön.
      const goal = rearmamentWings(state, tag);
      if (goal !== null) {
        const own = Object.values(state.wings ?? {}).filter((w) => w.owner === tag).length;
        const queued = economyOf(state, tag).queue.filter((q) => state.airTypes?.[q.type]).length;
        if (own + queued < goal) planWings(state, tag);
      }
    }
  }
}
