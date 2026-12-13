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
 * - Bombarnas verkan på marken och till sjöss kommer i steg 3; här flyger de, möter jakt och
 *   luftvärn och förbrukar organisation.
 */
import { atWar } from "./diplomacy.js";
import { allied } from "./factions.js";
import { airDistanceKm, airTypeOf, canBaseAt, wingRange } from "./air.js";
import { isSeaZone, seaDistanceKm, shipTypeOf } from "./naval.js";
import { nextRandom } from "./rng.js";
import type { AirCombat, AirMissionType, AirRole, GameState, NationTag, ProvinceId, Wing } from "./state.js";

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
export const AIR_LOG_MAX = 40;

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
  if (p && atWar(state, tag, p.controller)) aa += (p.aa ?? 0) * AA_DAMAGE;
  for (const f of Object.values(state.fleets ?? {})) {
    if (f.location !== place || !atWar(state, tag, f.owner)) continue;
    for (const s of f.ships) aa += (shipTypeOf(state, s)?.airDefense ?? 0) * (s.strength / 100) * SHIP_AA;
  }
  return aa;
}

/** Radarnivån som hjälper `tag` över platsen (egen eller allierad provins). */
function radarFor(state: GameState, tag: NationTag, place: ProvinceId): number {
  const p = state.provinces[place];
  return p && friendly(state, tag, p.controller) ? (p.radar ?? 0) : 0;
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
  if (state.tick % SORTIE_HOURS !== 0) return;

  // Vem är över vilken plats.
  const over = new Map<ProvinceId, Wing[]>();
  for (const id of Object.keys(state.wings).sort()) {
    const w = state.wings[id]!;
    if (!w.mission) continue;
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
      const d = (aa * (0.5 + nextRandom(state))) / def;
      hit(w, d, d);
      aaTotal += d;
    }
    // Luftstrid mellan fientliga sidor.
    const lead = wings[0]!.owner;
    const enemies = (w: Wing) => wings.filter((o) => atWar(state, w.owner, o.owner));
    if (wings.some((w) => enemies(w).length > 0)) {
      // Sannolikheten att mötas styrs av den bästa radarn bland jakten.
      let radar = 0;
      for (const w of wings) if (FIGHTER_MISSIONS.includes(w.mission!.type)) radar = Math.max(radar, radarFor(state, w.owner, place));
      // En flottilj som mött fienden här (hittat den eller inte) söker inte strid på fler platser detta pass.
      for (const w of wings) if (enemies(w).length > 0) engaged.add(w.id);
      if (nextRandom(state) < Math.min(0.95, DETECT_BASE + RADAR_DETECT * radar)) {
        fought = true;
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
          const shot = t.airAttack * (w.strength / 100) * ready * (1 + (w.experience ?? 0) / 200) * (0.5 + nextRandom(state));
          const def = Math.max(1, tt.airDefense);
          hit(target, (shot * AIR_STRENGTH_DAMAGE) / def, (shot * AIR_ORG_DAMAGE) / def, w.owner);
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
  if (reports.length > 0) {
    state.airLog = [...(state.airLog ?? []), ...reports].slice(-AIR_LOG_MAX);
  }
}
