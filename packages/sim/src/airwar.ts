/**
 * Flyget, steg 2: uppdrag och luftstrid (se plan/design-flotta-flyg.md § 2.3–2.4).
 *
 * - **Uppdrag** ges mot en provins eller havszon inom flottiljens räckvidd från basen och för
 *   1–30 dagar. Vilka uppdrag en typ kan flyga står i MISSIONS_BY_ROLE. Uppdraget slutar när
 *   tiden gått ut eller organisationen sjunker under MIN_ORG; då landar flottiljen.
 * - **Insatspass** var SORTIE_HOURS:e timme: varje flottilj med uppdrag är "över" ett område –
 *   jakt på luftöverlägsenhet och avvärjning över målet och dess grannprovinser, alla andra
 *   över målet. Varje pass kostar organisation (SORTIE_ORG) och olja.
 * - **Luftstrid:** där flottiljer från fientliga sidor är över samma plats blir det strid med
 *   chansen DETECT_BASE (+ RADAR_DETECT per radarnivå för den sida som äger radarn där).
 *   Jakt (luftöverlägsenhet, avvärjning, eskort) skjuter på fiendens plan – eskort och
 *   luftöverlägsenhet tas först, sedan bombare; bombare skjuter tillbaka med sitt luftanfall.
 *   Eld = luftanfall × styrka × beredskap × slump; skada delas med målets luftförsvar.
 *   Styrka 0 = nedskjuten. Avvärjning angriper bara bombare/markstöd och eskort.
 * - **Luftvärn:** fientliga flottiljer över en provins med luftvärn, eller en havszon med
 *   fientliga fartyg, tar skada efter luftvärnets nivå (fartygens luftvärn) delat med ytförsvaret.
 * - **Verkan (steg 3, runStrikes):** markstöd lägger eld till landstriden (eller anfaller
 *   divisionerna direkt utan strid), förbindelser slår ut fiendens försörjning i målet och
 *   grannarna, strategisk bombning ger bombskada (IC, infrastruktur, försörjning), flygbasanfall
 *   skadar basen och flottiljer på marken, sjöanfall träffar fartyg i zonen eller hamnen.
 *   Jaktanfall och luftvärn sänker verkan. Skadorna repareras dagligen.
 */
import { daylight, nightMissionFactor } from "./daylight.js";
import { airCommandAaLoss, airCommandDetection, airCommandFire, airCommandNight, airCommandProtection, airCommandStrike } from "./aircommands.js";
import { weatherAirFactor } from "./weather.js";
import { atWar } from "./diplomacy.js";
import { allied } from "./factions.js";
import { airDistanceKm, airTypeOf, canBaseAt, wingRange } from "./air.js";
import { isSeaZone, seaDistanceKm, shipTypeOf } from "./naval.js";
import { nextRandom } from "./rng.js";
import { AIR_STACK_DECAY, AIR_STACK_LIMIT, damageUnit, mitigation, stackWeight } from "./combat.js";
import { loseExcessCargo } from "./landing.js";
import { airMissionFactor, statsOf, techFactor } from "./research.js";
import type { AirCombat, AirMissionType, AirRole, GameState, NationTag, ProvinceId, Unit, Wing } from "./state.js";

export const SORTIE_HOURS = 4;
export const SORTIE_ORG = 3;
/** Under denna andel organisation landar flottiljen. */
export const MIN_ORG = 0.15;
export const DETECT_BASE = 0.5;
export const RADAR_DETECT = 0.045;
export const AIR_STRENGTH_DAMAGE = 2.5;
export const AIR_ORG_DAMAGE = 3;
/** Luftvärnsskada (styrka) per nivå och pass, delat med ytförsvaret. */
export const AA_DAMAGE = 0.6;
/** Fartygens luftvärn: andel av värdet som blir skada. */
export const SHIP_AA = 0.05;
export const MAX_MISSION_DAYS = 30;
/** Bombares verkan när jakten angriper dem, utan respektive med egen jakt i striden. */
export const HARASSED = 0.5;
export const HARASSED_COVERED = 0.75;
/** Luftvärnet sänker bombarnas verkan: faktor 1 / (1 + AA_ACCURACY × nivå). */
export const AA_ACCURACY = 0.08;
/** Markstöd utan landstrid: skada på fiendens divisioner, gånger stridens skadeformel per timme. */
export const GROUND_ATTACK_HOURS = 2;
/** Förbindelseanfall: andel försörjning per (mjukt + hårt anfall) / 2 och pass; grannarna hälften. */
export const INTERDICTION = 0.02;
/** Strategisk bombning: bombskada per strategiskt anfall och pass (taket är 0,9). */
export const STRATEGIC_DAMAGE = 0.0025;
/** Flygbasanfall: skada på basen per (mjukt + strategiskt anfall) och pass. */
export const AIRBASE_DAMAGE = 0.006;
/** Flygbasanfall: styrkeskada på flottiljer på marken per mjukt anfall, delat med ytförsvaret. */
export const GROUND_WING_DAMAGE = 2;
/** Sjöanfall: skada (styrka, organisation) per sjöanfallspoäng, delat med fartygets luftförsvar. */
export /** Skada på fartyg i hamn jämfört med till sjöss. */
const PORT_SHELTER = 0.4;
const NAVAL_STRIKE_STR = 4;
export const NAVAL_STRIKE_ORG = 2.5;
/** Reparation per dag: bombskada respektive flygbasskada. */
export const BOMB_REPAIR = 0.03;
export const AIRBASE_REPAIR = 0.1;
/** Luftvärn från hangarfartygens plan (läggs till fartygets eget luftvärn). */
export const CARRIER_AA = 8;
export const AIR_LOG_MAX = 60;

export const MISSIONS_BY_ROLE: Record<AirRole, AirMissionType[]> = {
  fighter: ["air_superiority", "intercept", "escort"],
  heavy_fighter: ["air_superiority", "escort", "ground_support", "naval_strike"],
  cas: ["ground_support", "interdiction", "naval_strike"],
  tactical: ["ground_support", "interdiction", "strategic_bombing", "airbase_strike", "naval_strike"],
  strategic: ["strategic_bombing", "airbase_strike"],
  naval_bomber: ["naval_strike", "interdiction"],
  transport: [],
};

export const MISSION_NAMES: Record<AirMissionType, string> = {
  air_superiority: "Air superiority",
  intercept: "Interception",
  escort: "Escort",
  ground_support: "Ground support",
  interdiction: "Interdiction",
  strategic_bombing: "Strategic bombing",
  airbase_strike: "Air base strike",
  naval_strike: "Naval strike",
};

/** Jaktuppdrag som täcker målet och grannprovinserna. */
const AREA_MISSIONS: AirMissionType[] = ["air_superiority", "intercept"];
const FIGHTER_MISSIONS: AirMissionType[] = ["air_superiority", "intercept", "escort"];

interface Pos {
  x: number;
  y: number;
  lat?: number;
  lon?: number;
}

function posOf(state: GameState, id: ProvinceId): Pos | undefined {
  return state.provinces[id] ?? state.seaZones?.[id];
}

/** Avstånd från flottiljens bas till ett mål (provins eller havszon). */
export function targetDistanceKm(state: GameState, w: Wing, target: ProvinceId): number {
  const a = posOf(state, w.rebase?.to ?? w.base), b = posOf(state, target);
  if (!a || !b) return Infinity;
  return state.provinces[target] && state.provinces[w.base] ? airDistanceKm(state, w.rebase?.to ?? w.base, target) : seaDistanceKm(state, a, b);
}

/** Varför uppdraget inte går, eller null. */
export function missionBlocker(state: GameState, w: Wing, type: AirMissionType, target: ProvinceId, days: number): string | null {
  const t = airTypeOf(state, w);
  if (!t) return "Unknown aircraft type";
  if (!MISSIONS_BY_ROLE[t.role].includes(type)) return `${t.name}s cannot fly ${MISSION_NAMES[type].toLowerCase()}`;
  if (w.rebase) return "The wing is rebasing";
  if (!posOf(state, target)) return "Unknown target";
  const sea = isSeaZone(state, target);
  if (type === "naval_strike" ? false : sea && type !== "air_superiority" && type !== "intercept") return "Choose a province as target";
  if ((type === "strategic_bombing" || type === "airbase_strike") && !hostileTarget(state, w.owner, target)) return "Choose an enemy province";
  if (type === "airbase_strike" && !state.provinces[target]?.airBase) return "There is no air base there";
  const km = targetDistanceKm(state, w, target);
  if (km > wingRange(state, w)) return `The target is ${Math.round(km)} km away; the wing's range is ${Math.round(wingRange(state, w))} km`;
  if (!(days >= 1 && days <= MAX_MISSION_DAYS)) return `A mission lasts 1–${MAX_MISSION_DAYS} days`;
  if (w.org < (t.maxOrg * MIN_ORG) * 2) return "The wing must recover its organisation first";
  return null;
}

function hostileTarget(state: GameState, tag: NationTag, pid: ProvinceId): boolean {
  const p = state.provinces[pid];
  return !!p && atWar(state, tag, p.controller);
}

/** Order: ge flottiljen ett uppdrag. */
export function setAirMission(state: GameState, tag: NationTag, wingId: string, type: AirMissionType, target: ProvinceId, days: number): string | null {
  const w = state.wings?.[wingId];
  if (!w) return "Unknown wing";
  if (w.owner !== tag) return "That wing is not yours";
  const err = missionBlocker(state, w, type, target, Math.round(days));
  if (err) return err;
  w.mission = { type, target, endTick: state.tick + Math.round(days) * 24 };
  return null;
}

/** Order: avbryt uppdraget (flottiljen landar). */
export function recallWing(state: GameState, tag: NationTag, wingId: string): string | null {
  const w = state.wings?.[wingId];
  if (!w) return "Unknown wing";
  if (w.owner !== tag) return "That wing is not yours";
  w.mission = undefined;
  return null;
}

export type AirWarEvent =
  | { type: "wingShotDown"; owner: NationTag; name: string; place: ProvinceId; by?: NationTag }
  | { type: "shipSunk"; owner: NationTag; name: string; shipType: string; zone: ProvinceId }
  | { type: "airMissionEnded"; wingId: string; owner: NationTag; name: string; reason: "done" | "organisation" | "range" };

const friendly = (state: GameState, a: NationTag, b: NationTag) => a === b || allied(state, a, b);

/** Platserna flottiljen är över under passet. */
function coverage(state: GameState, w: Wing): ProvinceId[] {
  const m = w.mission!;
  if (!AREA_MISSIONS.includes(m.type)) return [m.target];
  const p = state.provinces[m.target];
  return p ? [m.target, ...p.neighbors] : [m.target];
}

/** Olja per dag för flottiljer med uppdrag (läggs till nationens behov). */
export function wingOilUse(state: GameState, tag: NationTag): number {
  let n = 0;
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag && w.mission) n += airTypeOf(state, w)?.oilUse ?? 0;
  return n;
}

/** Fiendens luftvärn över platsen sett från `tag`: provinsens luftvärn och fientliga fartygs. */
function aaAgainst(state: GameState, tag: NationTag, place: ProvinceId): number {
  const p = state.provinces[place];
  let aa = 0;
  // Luftvärnstekniker (aa_effect) hos den som skjuter.
  if (p && atWar(state, tag, p.controller)) aa += (p.aa ?? 0) * AA_DAMAGE * techFactor(state, p.controller, "aaEffect");
  for (const f of Object.values(state.fleets ?? {})) {
    if (f.location !== place || !atWar(state, tag, f.owner)) continue;
    for (const s of f.ships) {
      const t = shipTypeOf(state, s);
      aa += ((t?.airAttack ?? 0) + (t?.role === "carrier" ? CARRIER_AA : 0)) * (s.strength / 100) * SHIP_AA * techFactor(state, f.owner, "aaEffect");
    }
  }
  return aa;
}

/** Radarnivån som hjälper `tag` över platsen (egen eller allierad provins). */
function radarFor(state: GameState, tag: NationTag, place: ProvinceId): number {
  const p = state.provinces[place];
  // Radartekniker (radar_effect) hos den som äger radarn.
  return p && friendly(state, tag, p.controller) ? (p.radar ?? 0) * techFactor(state, p.controller, "radarEffect") : 0;
}

/**
 * Var SORTIE_HOURS:e timme: alla flottiljer med uppdrag flyger ett pass. Luftstrid där
 * fientliga sidor möts, luftvärn, organisationskostnad och uppdragens slut.
 */
export function runAirWar(state: GameState, events: { push(e: AirWarEvent): unknown }) {
  if (!state.wings) return;
  // Uppdrag som löpt ut eller inte längre går (basen flyttad, organisationen slut).
  for (const id of Object.keys(state.wings).sort()) {
    const w = state.wings[id]!;
    if (!w.mission) continue;
    const t = airTypeOf(state, w);
    const reason = state.tick >= w.mission.endTick ? "done" : w.org < (t?.maxOrg ?? 30) * MIN_ORG ? "organisation" : w.rebase || !canBaseAt(state, w.owner, w.base) || targetDistanceKm(state, w, w.mission.target) > wingRange(state, w) ? "range" : null;
    if (reason) {
      w.mission = undefined;
      events.push({ type: "airMissionEnded", wingId: id, owner: w.owner, name: w.name, reason });
    }
  }
  if (state.tick % 24 === 0) repairBombDamage(state);
  if (state.tick % SORTIE_HOURS !== 0) return;
  // Markstöd och förbindelseanfall gäller ett pass i taget.
  state.airSupport = {};
  state.interdiction = {};

  // Vem är över vilken plats.
  const over = new Map<ProvinceId, Wing[]>();
  for (const id of Object.keys(state.wings).sort()) {
    const w = state.wings[id]!;
    if (!w.mission) continue;
    // Storm eller snöstorm över målet: planen står på marken detta pass (weather.ts).
    if (weatherAirFactor(state, w.mission.target) <= 0) continue;
    for (const place of coverage(state, w)) {
      const list = over.get(place);
      if (list) list.push(w);
      else over.set(place, [w]);
    }
    w.org = Math.max(0, w.org - SORTIE_ORG);
  }

  const dmg = new Map<Wing, { str: number; org: number; by?: NationTag }>();
  const hit = (target: Wing, str: number, org: number, by?: NationTag) => {
    const d = dmg.get(target) ?? { str: 0, org: 0 };
    d.str += str;
    d.org += org;
    if (by) d.by = by;
    dmg.set(target, d);
  };
  const reports: AirCombat[] = [];

  // Varje flottilj strider högst en gång per pass: platser som är någons mål först.
  const targets = new Set(Object.values(state.wings).flatMap((w) => (w.mission ? [w.mission.target] : [])));
  const order = [...over.keys()].sort((a, b) => Number(targets.has(b)) - Number(targets.has(a)) || (a < b ? -1 : 1));
  const engaged = new Set<string>();
  /** Bombare som jakten angrep detta pass: faktor på deras verkan. */
  const harassed = new Map<string, number>();
  for (const place of order) {
    const wings = over.get(place)!.filter((w) => !engaged.has(w.id));
    if (wings.length === 0) continue;
    const report: AirCombat = { tick: state.tick, place, sides: [] };
    const lossBefore = new Map<Wing, number>(wings.map((w) => [w, dmg.get(w)?.str ?? 0]));
    let fought = false;
    // Luftvärn mot alla som är över fientlig provins eller fiendens fartyg (bara de som "är där" – målet).
    let aaTotal = 0;
    for (const w of wings) {
      if (coverage(state, w)[0] !== place && AREA_MISSIONS.includes(w.mission!.type)) continue;
      const aa = aaAgainst(state, w.owner, place);
      if (aa <= 0) continue;
      const def = Math.max(1, airTypeOf(state, w)?.surfaceDefense ?? 4);
      const d = ((aa * (0.5 + nextRandom(state))) / def) * airCommandAaLoss(state, w);
      hit(w, d, d);
      aaTotal += d;
    }
    // Luftstrid mellan fientliga sidor.
    const lead = wings[0]!.owner;
    const enemies = (w: Wing) => wings.filter((o) => atWar(state, w.owner, o.owner));
    if (wings.some((w) => enemies(w).length > 0)) {
      // Sannolikheten att mötas styrs av den bästa radarn bland jakten.
      let radar = 0;
      // Flygbefälhavare med luftförsvar hittar fienden lättare (aircommands.ts).
      let spot = 1;
      for (const w of wings) {
        if (!FIGHTER_MISSIONS.includes(w.mission!.type)) continue;
        radar = Math.max(radar, radarFor(state, w.owner, place));
        spot = Math.max(spot, airCommandDetection(state, w));
      }
      // En flottilj som mött fienden här (hittat den eller inte) söker inte strid på fler platser detta pass.
      for (const w of wings) if (enemies(w).length > 0) engaged.add(w.id);
      // I mörker hittar jakten fienden mycket sämre utan radar (daylight.ts).
      const light = daylight(state, place);
      if (nextRandom(state) < Math.min(0.95, (DETECT_BASE * (0.3 + 0.7 * light) + RADAR_DETECT * radar) * spot)) {
        fought = true;
        // Stapling: per sida skjuter de första AIR_STACK_LIMIT flottiljerna fullt, resten allt mindre.
        const shooterIndex = new Map<NationTag, number>();
        for (const w of wings) {
          const t = airTypeOf(state, w);
          if (!t || w.strength <= 0) continue;
          const foes = enemies(w);
          if (foes.length === 0) continue;
          const fighter = FIGHTER_MISSIONS.includes(w.mission!.type);
          // Jakt tar fiendens jakt först (eskort och luftöverlägsenhet), avvärjning bara bombare och eskort.
          let targets: Wing[];
          if (fighter) {
            const theirFighters = foes.filter((o) => FIGHTER_MISSIONS.includes(o.mission!.type) && o.mission!.type !== "intercept");
            const theirBombers = foes.filter((o) => !FIGHTER_MISSIONS.includes(o.mission!.type));
            if (w.mission!.type === "intercept") targets = theirBombers.length && nextRandom(state) < 0.6 ? theirBombers : theirFighters.length ? theirFighters : theirBombers;
            else targets = theirFighters.length && nextRandom(state) < 0.7 ? theirFighters : theirBombers.length ? theirBombers : foes;
          } else {
            // Bombare skjuter bara tillbaka på jakt som anfaller.
            targets = foes.filter((o) => FIGHTER_MISSIONS.includes(o.mission!.type));
          }
          if (targets.length === 0) targets = foes;
          const target = targets[Math.floor(nextRandom(state) * targets.length)]!;
          const tt = airTypeOf(state, target);
          if (!tt) continue;
          const ready = 0.4 + (0.6 * w.org) / t.maxOrg;
          // Luftdoktriner för jaktens uppdrag (luftöverlägsenhet, avvärjning, eskort).
          const k = shooterIndex.get(w.owner) ?? 0;
          shooterIndex.set(w.owner, k + 1);
          const shot = t.airAttack * (w.strength / 100) * ready * (1 + (w.experience ?? 0) / 200) * (0.5 + nextRandom(state)) * airMissionFactor(state, w.owner, w.mission!.type) * airCommandFire(state, w) * stackWeight(k, AIR_STACK_LIMIT, AIR_STACK_DECAY);
          const def = Math.max(1, tt.airDefense) * airCommandProtection(state, target);
          hit(target, (shot * AIR_STRENGTH_DAMAGE) / def, (shot * AIR_ORG_DAMAGE) / def, w.owner);
          if (fighter && !FIGHTER_MISSIONS.includes(target.mission!.type)) {
            // Bombare under jaktanfall träffar sämre; egen jakt i samma strid tar en del av trycket.
            const covered = wings.some((o) => o !== target && friendly(state, o.owner, target.owner) && FIGHTER_MISSIONS.includes(o.mission!.type));
            harassed.set(target.id, Math.min(harassed.get(target.id) ?? 1, covered ? HARASSED_COVERED : HARASSED));
          }
          w.experience = Math.min(100, (w.experience ?? 0) + 0.5);
        }
      }
    }
    if (!fought && aaTotal <= 0) continue;
    // Rapport: sidorna och förlusterna på platsen.
    const tags = [...new Set(wings.map((w) => w.owner))];
    const sideOf = new Map<NationTag, NationTag>();
    for (const t of tags) {
      const leader = [...sideOf.values()].find((l) => friendly(state, t, l)) ?? t;
      sideOf.set(t, leader);
    }
    for (const leader of [...new Set(sideOf.values())].sort((a, b) => (a === lead ? -1 : b === lead ? 1 : a < b ? -1 : 1))) {
      report.sides.push({
        tag: leader,
        wings: wings
          .filter((w) => sideOf.get(w.owner) === leader && (enemies(w).length > 0 || (dmg.get(w)?.str ?? 0) > lossBefore.get(w)!))
          .map((w) => ({ id: w.id, name: w.name, owner: w.owner, type: w.type, loss: Math.round(((dmg.get(w)?.str ?? 0) - lossBefore.get(w)!) * 10) / 10 })),
      });
    }
    if (aaTotal > 0) report.aa = Math.round(aaTotal * 10) / 10;
    reports.push(report);
  }

  // Skadan läggs på efteråt; nedskjutna flottiljer försvinner.
  for (const [w, d] of dmg) {
    w.strength = Math.max(0, w.strength - d.str);
    w.org = Math.max(0, w.org - d.org);
    if (w.strength <= 0.5) {
      delete state.wings[w.id];
      events.push({ type: "wingShotDown", owner: w.owner, name: w.name, place: w.mission?.target ?? w.base, by: d.by });
      for (const r of reports) for (const s of r.sides) for (const x of s.wings) if (x.id === w.id) x.shotDown = true;
    }
  }
  runStrikes(state, events, reports, harassed);
  if (reports.length > 0) {
    state.airLog = [...(state.airLog ?? []), ...reports].slice(-AIR_LOG_MAX);
  }
}

/** Reparerar bombskador och flygbasskador en dag. */
function repairBombDamage(state: GameState) {
  for (const id of Object.keys(state.provinces)) {
    const p = state.provinces[id]!;
    if (p.bombed) {
      p.bombed = Math.round(Math.max(0, p.bombed - BOMB_REPAIR) * 1000) / 1000;
      if (p.bombed <= 0) delete p.bombed;
    }
    if (p.airBaseHit) {
      p.airBaseHit = Math.round(Math.max(0, p.airBaseHit - AIRBASE_REPAIR) * 1000) / 1000;
      if (p.airBaseHit <= 0) delete p.airBaseHit;
    }
  }
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/**
 * Bombarnas verkan efter luftstriden: markstöd, förbindelser, strategisk bombning,
 * flygbasanfall och sjöanfall. Verkan = typens värde × styrka × beredskap × erfarenhet,
 * sänkt av jaktanfall (HARASSED) och luftvärn (AA_ACCURACY).
 */
function runStrikes(state: GameState, events: { push(e: AirWarEvent): unknown }, reports: AirCombat[], harassed: Map<string, number>) {
  const note = (place: ProvinceId, w: Wing, text: string) => {
    let r = reports.find((x) => x.place === place);
    if (!r) reports.push((r = { tick: state.tick, place, sides: [] }));
    (r.strikes ??= []).push({ tag: w.owner, wing: w.name, mission: w.mission!.type, text });
  };
  // Divisioner per provins, en gång per pass (markstöd och förbindelser).
  let unitsAt: Map<ProvinceId, Unit[]> | null = null;
  const unitsIn = (pid: ProvinceId) => {
    if (!unitsAt) {
      unitsAt = new Map();
      for (const u of Object.values(state.units)) {
        const list = unitsAt.get(u.location);
        if (list) list.push(u);
        else unitsAt.set(u.location, [u]);
      }
    }
    return unitsAt.get(pid) ?? [];
  };
  // Stapling: per nation, mål och uppdrag gör de första AIR_STACK_LIMIT flottiljerna full verkan.
  const strikeIndex = new Map<string, number>();
  for (const id of Object.keys(state.wings ?? {}).sort()) {
    const w = state.wings![id]!;
    const m = w.mission;
    if (!m || FIGHTER_MISSIONS.includes(m.type) || w.strength <= 0.5) continue;
    const key = `${w.owner}|${m.target}|${m.type}`;
    const k = strikeIndex.get(key) ?? 0;
    strikeIndex.set(key, k + 1);
    const t = airTypeOf(state, w);
    if (!t) continue;
    const target = m.target;
    const flying = weatherAirFactor(state, target);
    if (flying <= 0) continue;
    const p = state.provinces[target];
    const aaLevel = p && atWar(state, w.owner, p.controller) ? (p.aa ?? 0) * techFactor(state, p.controller, "aaEffect") : 0;
    const f =
      (w.strength / 100) *
      (0.4 + (0.6 * w.org) / t.maxOrg) *
      (1 + (w.experience ?? 0) / 200) *
      (harassed.get(id) ?? 1) *
      flying *
      (1 / (1 + AA_ACCURACY * aaLevel)) *
      (0.75 + 0.5 * nextRandom(state)) *
      stackWeight(k, AIR_STACK_LIMIT, AIR_STACK_DECAY) *
      // Luftdoktriner för uppdraget.
      airMissionFactor(state, w.owner, m.type) *
      // Flygbefälhavaren (aircommands.ts).
      airCommandStrike(state, w, m.type) *
      // Mörker: sämre träff (daylight.ts); nattoperationer halverar straffet.
      airCommandNight(state, w, nightMissionFactor(state, target, m.type));
    if (m.type === "ground_support" && p) {
      const foes = unitsIn(target).filter((u) => atWar(state, w.owner, u.owner));
      if (foes.length === 0) continue;
      const total = foes.reduce((n, u) => n + u.strength, 0) || 1;
      const soft = foes.reduce((n, u) => n + statsOf(state, u).softness * u.strength, 0) / total;
      const fire = (t.softAttack * soft + t.hardAttack * (1 - soft)) * f;
      const b = state.battles[target];
      const inBattle = b && [...b.attackers, ...b.defenders].some((uid) => {
        const u = state.units[uid];
        return u && friendly(state, u.owner, w.owner);
      });
      if (inBattle) {
        const sup = ((state.airSupport ??= {})[target] ??= {});
        sup[w.owner] = (sup[w.owner] ?? 0) + fire;
        note(target, w, `Ground support: +${Math.round(fire * 10) / 10} fire in the battle`);
      } else {
        // Ingen strid: planen anfaller divisionerna direkt (kan inte förinta dem).
        for (const u of foes) {
          const dmgPts = fire * GROUND_ATTACK_HOURS * 0.36 * (u.strength / total) * mitigation(statsOf(state, u).defense);
          damageUnit(u, dmgPts);
          u.strength = Math.max(1, u.strength);
        }
        note(target, w, `Ground attack on ${foes.length} ${foes.length === 1 ? "division" : "divisions"}`);
      }
    } else if (m.type === "interdiction" && p) {
      const v = ((t.softAttack + t.hardAttack) / 2) * f * INTERDICTION;
      const add = (pid: ProvinceId, x: number) => {
        const row = ((state.interdiction ??= {})[pid] ??= {});
        row[w.owner] = Math.round(((row[w.owner] ?? 0) + x) * 1000) / 1000;
      };
      add(target, v);
      for (const n of p.neighbors) if (state.provinces[n]) add(n, v / 2);
      // Kolonner på väg tar också organisationsförluster.
      for (const u of unitsIn(target)) if (atWar(state, w.owner, u.owner)) u.org = Math.max(0, u.org - v * 20);
      note(target, w, `Interdiction: enemy supply −${pct(v)} here, −${pct(v / 2)} around`);
    } else if (m.type === "strategic_bombing" && p && atWar(state, w.owner, p.controller)) {
      const before = p.bombed ?? 0;
      p.bombed = Math.round(Math.min(0.9, before + t.strategicAttack * f * STRATEGIC_DAMAGE) * 1000) / 1000;
      note(target, w, `Strategic bombing: industry and infrastructure damage ${pct(before)} → ${pct(p.bombed)}`);
    } else if (m.type === "airbase_strike" && p && atWar(state, w.owner, p.controller)) {
      const before = p.airBaseHit ?? 0;
      p.airBaseHit = Math.round(Math.min(0.9, before + (t.softAttack + t.strategicAttack) * f * AIRBASE_DAMAGE) * 1000) / 1000;
      let hits = 0;
      for (const o of Object.values(state.wings ?? {})) {
        if (o.base !== target || o.rebase || !atWar(state, w.owner, o.owner)) continue;
        const def = Math.max(1, airTypeOf(state, o)?.surfaceDefense ?? 4);
        // Flottiljer på uppdrag är i luften en del av tiden: halv skada.
        o.strength = Math.max(1, o.strength - ((t.softAttack * f * GROUND_WING_DAMAGE) / def) * (o.mission ? 0.5 : 1));
        hits++;
      }
      note(target, w, `Air base strike: base damage ${pct(before)} → ${pct(p.airBaseHit)}${hits ? `, ${hits} ${hits === 1 ? "wing" : "wings"} hit on the ground` : ""}`);
    } else if (m.type === "naval_strike") {
      const fleets = Object.values(state.fleets ?? {}).filter((fl) => fl.location === target && atWar(state, w.owner, fl.owner) && fl.ships.length > 0);
      if (fleets.length === 0) continue;
      const ships = fleets.flatMap((fl) => fl.ships.map((sh) => ({ fl, sh })));
      const weights = ships.map(({ sh }) => Math.max(1, shipTypeOf(state, sh)?.visibility ?? 10));
      let r = nextRandom(state) * weights.reduce((a, b) => a + b, 0);
      let pick = ships[ships.length - 1]!;
      for (let i = 0; i < ships.length; i++) {
        r -= weights[i]!;
        if (r <= 0) {
          pick = ships[i]!;
          break;
        }
      }
      const st = shipTypeOf(state, pick.sh);
      const def = Math.max(1, st?.airDefense ?? 4);
      const shot = t.navalAttack * f;
      // I hamn skyddar hamnens luftvärn, kajer och förtöjning (balans: tyska transporter i
      // Flensburg sänktes annars på några veckor 1939).
      const shelter = state.seaZones?.[target] ? 1 : PORT_SHELTER;
      const loss = ((shot * NAVAL_STRIKE_STR) / def) * shelter;
      pick.sh.strength = Math.max(0, pick.sh.strength - loss);
      pick.sh.org = Math.max(0, pick.sh.org - ((shot * NAVAL_STRIKE_ORG) / def) * shelter);
      if (pick.sh.strength <= 0.5) {
        pick.fl.ships = pick.fl.ships.filter((x) => x !== pick.sh);
        events.push({ type: "shipSunk", owner: pick.fl.owner, name: pick.sh.name, shipType: pick.sh.type, zone: target });
        loseExcessCargo(state, pick.fl, events as { push(e: never): unknown }, pick.fl.ships.length === 0);
        if (pick.fl.ships.length === 0) delete state.fleets![pick.fl.id];
        note(target, w, `Naval strike: ${pick.sh.name} sunk`);
      } else {
        note(target, w, `Naval strike: ${pick.sh.name} hit (−${Math.round(loss * 10) / 10}% strength)`);
      }
    }
  }
}
