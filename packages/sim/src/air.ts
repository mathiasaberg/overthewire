/**
 * Flyget, steg 1: flygbaser, flygflottiljer, ombasering och nybyggen (se plan/design-flotta-flyg.md § 2).
 *
 * - **Flygbas** nivå 1–10 i en provins (Province.airBase). En flottilj kan stå på en bas som den
 *   egna nationen, en allierad eller en värd med passage kontrollerar. Varje nivå rymmer en
 *   flottilj fullt; står fler där återhämtar de organisation långsammare (nivå ÷ antal).
 * - **Ombasering:** till en annan bas inom flottiljens räckvidd (fågelvägen). Flygtiden är
 *   avstånd ÷ fart plus en timme; under tiden räknas flottiljen till den nya basen men syns
 *   "i luften".
 * - **Återhämtning** på basen: organisation +2/h (gånger kapacitetsfaktorn; en fjärdedel under uppdrag), styrka +2 %/dag.
 * - **Nya flottiljer** placeras på nationens största flygbas (närmast huvudstaden vid lika).
 * - **Förlorad bas:** faller provinsen flyger flottiljen till närmaste vänliga bas; finns
 *   ingen går den förlorad.
 */
import { pilotTraining } from "./officers.js";
import { airCommandOrgRecovery } from "./aircommands.js";
import { hasAccess } from "./diplomacy.js";
import { allied } from "./factions.js";
import { seaDistanceKm } from "./naval.js";
import { airStats } from "./research.js";
import type { AirType, GameState, NationTag, ProvinceId, Wing } from "./state.js";

export const WING_ORG_PER_HOUR = 2;
export const WING_REPAIR_PER_DAY = 2;
/** Nya flottiljer börjar med halv organisation. */
const NEW_WING_ORG = 0.5;

export function airTypeOf(state: GameState, w: Pick<Wing, "type"> & { owner?: NationTag; model?: number }): AirType | undefined {
  // Med ägarens tekniker och flottiljens modell (research.ts).
  return airStats(state, w);
}

/** Avstånd i km mellan två provinser (storcirkel). */
export function airDistanceKm(state: GameState, a: ProvinceId, b: ProvinceId): number {
  const pa = state.provinces[a], pb = state.provinces[b];
  if (!pa || !pb) return Infinity;
  return seaDistanceKm(state, pa, pb);
}

/** Kan `tag` ha flygflottiljer på basen i provinsen? */
export function canBaseAt(state: GameState, tag: NationTag, pid: ProvinceId): boolean {
  const p = state.provinces[pid];
  if (!p || !p.airBase) return false;
  const c = p.controller;
  return c === tag || allied(state, tag, c) || hasAccess(state, tag, c);
}

/** Flottiljer som står på (eller är på väg till) basen. */
export function wingsAt(state: GameState, pid: ProvinceId): Wing[] {
  return Object.values(state.wings ?? {}).filter((w) => (w.rebase?.to ?? w.base) === pid);
}

/** Basens kapacitetsfaktor för återhämtningen: 1 upp till nivån, sedan nivå ÷ antal. */
/** Flygbasens nivå efter skada från flygbasanfall. */
export function effectiveAirBase(state: GameState, pid: ProvinceId): number {
  const p = state.provinces[pid];
  return (p?.airBase ?? 0) * (1 - (p?.airBaseHit ?? 0));
}

export function baseCapacityFactor(state: GameState, pid: ProvinceId): number {
  const level = Math.max(0.25, effectiveAirBase(state, pid));
  const n = wingsAt(state, pid).length;
  return n <= level ? 1 : level / n;
}

export function wingRange(state: GameState, w: Wing): number {
  return airTypeOf(state, w)?.range ?? 0;
}

/** Varför flottiljen inte kan ombaseras dit, eller null. */
export function rebaseBlocker(state: GameState, w: Wing, to: ProvinceId): string | null {
  const p = state.provinces[to];
  if (!p) return "Unknown province";
  if (!p.airBase) return `${p.name} has no air base`;
  if (!canBaseAt(state, w.owner, to)) return `We cannot use the air base in ${p.name}`;
  if (to === (w.rebase?.to ?? w.base)) return "The wing is already based there";
  const km = airDistanceKm(state, w.rebase ? w.rebase.to : w.base, to);
  const range = wingRange(state, w);
  if (km > range) return `${p.name} is ${Math.round(km)} km away; the wing's range is ${Math.round(range)} km`;
  return null;
}

/** Flygtid i timmar mellan två baser. */
export function flightHours(state: GameState, w: Wing, from: ProvinceId, to: ProvinceId): number {
  const speed = airTypeOf(state, w)?.speed ?? 300;
  return Math.ceil(airDistanceKm(state, from, to) / speed) + 1;
}

function ownWing(state: GameState, tag: NationTag, id: string): Wing | string {
  const w = state.wings?.[id];
  if (!w) return "Unknown wing";
  if (w.owner !== tag) return "That wing is not yours";
  return w;
}

/** Order: ombasera flottiljen. */
export function rebaseWing(state: GameState, tag: NationTag, wingId: string, to: ProvinceId): string | null {
  const w = ownWing(state, tag, wingId);
  if (typeof w === "string") return w;
  const err = rebaseBlocker(state, w, to);
  if (err) return err;
  const from = w.rebase ? w.rebase.to : w.base;
  w.rebase = { to, arriveTick: state.tick + flightHours(state, w, from, to) };
  return null;
}

/** Order: byt namn på flottiljen. */
export function renameWing(state: GameState, tag: NationTag, wingId: string, name: string): string | null {
  const w = ownWing(state, tag, wingId);
  if (typeof w === "string") return w;
  const n = name.trim().slice(0, 40);
  if (!n) return "The name cannot be empty";
  w.name = n;
  return null;
}

/** Varje timme: ombaseringar som är framme, och återhämtning på basen. */
export function moveWings(state: GameState) {
  const ids = Object.keys(state.wings ?? {}).sort();
  for (const id of ids) {
    const w = state.wings![id]!;
    if (w.rebase && state.tick >= w.rebase.arriveTick) {
      w.base = w.rebase.to;
      w.rebase = undefined;
    }
  }
  // Antal flottiljer per bas (som wingsAt) en gång, i stället för en genomgång per flottilj.
  const count = new Map<ProvinceId, number>();
  for (const id of ids) {
    const w = state.wings![id]!;
    const at = w.rebase?.to ?? w.base;
    count.set(at, (count.get(at) ?? 0) + 1);
  }
  for (const id of ids) {
    const w = state.wings![id]!;
    if (w.rebase) continue;
    const max = airTypeOf(state, w)?.maxOrg ?? 30;
    if (w.org >= max) continue;
    // Under ett uppdrag hinner markpersonalen bara en fjärdedel: varje utflygning tär netto på organisationen.
    const level = Math.max(0.25, effectiveAirBase(state, w.base));
    const n = count.get(w.base) ?? 0;
    const capacity = n <= level ? 1 : level / n;
    const rate = WING_ORG_PER_HOUR * capacity * (w.mission ? 0.25 : 1) * airCommandOrgRecovery(state, w);
    w.org = Math.min(max, w.org + rate);
  }
}

/** Närmaste bas som `tag` kan använda (från en provins), eller null. */
export function nearestAirBase(state: GameState, tag: NationTag, from: ProvinceId, maxKm = Infinity): ProvinceId | null {
  let best: ProvinceId | null = null, bd = Infinity;
  for (const pid of Object.keys(state.provinces).sort()) {
    if (pid === from || !canBaseAt(state, tag, pid)) continue;
    const d = airDistanceKm(state, from, pid);
    if (d < bd && d <= maxKm) {
      bd = d;
      best = pid;
    }
  }
  return best;
}

/** Varje dag: reparation på basen, och flottiljer vars bas fallit flyger till närmaste vänliga bas. */
export function dailyWings(state: GameState, events: { push(e: AirEvent): unknown }) {
  for (const id of Object.keys(state.wings ?? {}).sort()) {
    const w = state.wings![id]!;
    const home = w.rebase?.to ?? w.base;
    if (!canBaseAt(state, w.owner, home)) {
      const to = nearestAirBase(state, w.owner, home, wingRange(state, w) * 1.5) ?? nearestAirBase(state, w.owner, home);
      if (!to) {
        delete state.wings![id];
        events.push({ type: "wingLost", owner: w.owner, name: w.name, province: home });
        continue;
      }
      w.rebase = { to, arriveTick: state.tick + flightHours(state, w, home, to) };
      w.org = Math.min(w.org, (airTypeOf(state, w)?.maxOrg ?? 30) * 0.5);
      continue;
    }
    if (!w.rebase && w.strength < 100) {
      const before = w.strength;
      w.strength = Math.min(100, w.strength + WING_REPAIR_PER_DAY);
      // Ersättarna har flygskolornas utbildning (officers.ts), inte veteranernas vana.
      const t = pilotTraining(state, w.owner), exp = w.experience ?? 0;
      if (exp !== t) w.experience = (exp * before + t * (w.strength - before)) / w.strength;
    }
  }
}

export type AirEvent =
  | { type: "wingDeployed"; wingId: string; owner: NationTag; name: string; province: ProvinceId }
  | { type: "wingLost"; owner: NationTag; name: string; province: ProvinceId };

/** Nationens bästa flygbas för nya flottiljer: högst nivå, närmast huvudstaden vid lika. */
export function airfield(state: GameState, tag: NationTag): ProvinceId | null {
  const capital = state.nations[tag]?.capital;
  let best: ProvinceId | null = null, bl = -1, bd = Infinity;
  for (const pid of Object.keys(state.provinces).sort()) {
    const p = state.provinces[pid]!;
    if (!p.airBase || p.controller !== tag) continue;
    const d = capital ? airDistanceKm(state, capital, pid) : 0;
    if (p.airBase > bl || (p.airBase === bl && d < bd)) {
      bl = p.airBase;
      bd = d;
      best = pid;
    }
  }
  return best;
}

/** Ny flottilj (från produktionen eller scenariot). */
export function newWing(state: GameState, owner: NationTag, name: string, type: string, base: ProvinceId, strength = 100, org?: number): Wing {
  state.wings ??= {};
  const seq = (state.nextWingSeq ?? 1);
  state.nextWingSeq = seq + 1;
  const id = `w${String(seq).padStart(3, "0")}`;
  const max = state.airTypes?.[type]?.maxOrg ?? 30;
  const w: Wing = { id, owner, name, type, base, strength, org: org ?? max };
  state.wings[id] = w;
  return w;
}

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** Ny flottilj från produktionen på nationens bästa flygbas, eller null om nationen saknar bas. */
export function deployWing(state: GameState, tag: NationTag, type: string, built: Record<string, number>): Wing | null {
  const base = airfield(state, tag);
  const t = state.airTypes?.[type];
  if (!base || !t) return null;
  const n = (built[type] ?? 0) + 1;
  built[type] = n;
  const wing = newWing(state, tag, `${ORD(n)} ${t.name}`, type, base, 100, t.maxOrg * NEW_WING_ORG);
  const training = pilotTraining(state, tag);
  if (training > 0) wing.experience = training;
  return wing;
}
