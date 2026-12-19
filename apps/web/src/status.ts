/**
 * Vad en enhet håller på med – härlett ur state. Används för statusikoner,
 * panelen och tooltips. Texterna visas för spelaren och är därför på engelska.
 */
import { LOAD_HOURS, railEta, allied, nextStepHours, stepHours, supplyAt, unitTypeOf, type GameState, type ProvinceId, type Unit } from "@otw/sim";

export type UnitActivity = "attacking" | "defending" | "moving" | "retreated" | "reorganizing" | "idle";

export interface UnitStatus {
  activity: UnitActivity;
  /** Mål för förflyttning/anfall. */
  target?: ProvinceId;
  /** Timmar kvar till slutmålet (för förflyttning). */
  eta?: number;
  text: string;
}

/** Hur länge (speltimmar) en reträtt syns som status. */
const RETREAT_VISIBLE_HOURS = 24;

export function formatHours(h: number) {
  const d = Math.floor(h / 24);
  const r = Math.round(h % 24);
  return d > 0 ? `${d}d ${r}h` : `${Math.max(1, r)}h`;
}

/** Återstående restid längs enhetens väg (inklusive pågående steg). */
export function remainingHours(state: GameState, u: Unit): number | null {
  if (u.path.length === 0) return null;
  let total = (nextStepHours(state, u) ?? 0) - u.progress + Math.max(0, (u.waitUntil ?? 0) - state.tick);
  let from = state.provinces[u.path[0]!];
  for (const pid of u.path.slice(1)) {
    const to = state.provinces[pid];
    if (!from || !to) break;
    total += stepHours(state, u, from, to) ?? 0;
    from = to;
  }
  return Math.max(0, total);
}

/** Kort text om försörjning, eller null vid full försörjning. */
export function supplyText(state: GameState, u: Unit): string | null {
  const s = supplyAt(state, u);
  if (s >= 1) return null;
  if (s <= 0) return "OUT OF SUPPLY";
  return `Supply ${Math.round(s * 100)}%`;
}

export function unitStatus(state: GameState, u: Unit): UnitStatus {
  const name = (pid?: string) => (pid ? (state.provinces[pid]?.name ?? pid) : "");
  for (const b of Object.values(state.battles)) {
    if (b.attackers.includes(u.id)) return { activity: "attacking", target: b.province, text: `Attacking ${name(b.province)}` };
    if (b.defenders.includes(u.id)) return { activity: "defending", target: b.province, text: `Defending ${name(b.province)}` };
  }
  if (u.airdrop) {
    const eta = Math.max(0, u.airdrop.arriveTick - state.tick);
    return { activity: "moving", target: u.airdrop.target, eta, text: `Paradrop on ${name(u.airdrop.target)} · ${formatHours(eta)}` };
  }
  if (u.rail) {
    const to = u.rail.to;
    if (u.rail.departTick === undefined) return { activity: "moving", target: to, text: `Waiting for a train to ${name(to)}` };
    const left = Math.max(0, u.rail.departTick - state.tick);
    const full = railEta(state, u, to);
    const eta = full === null ? undefined : full - state.tick - (LOAD_HOURS - left);
    return { activity: "moving", target: to, eta, text: `Loading for ${name(to)} by rail · departs in ${formatHours(left)}${eta !== undefined ? `, arrives in ${formatHours(eta)}` : ""}` };
  }
  if (u.path.length > 0) {
    const target = u.path[u.path.length - 1]!;
    const eta = remainingHours(state, u) ?? 0;
    if (u.waitUntil !== undefined && u.waitUntil > state.tick) {
      return { activity: "moving", target, eta, text: `Waiting to move to ${name(target)} · departs in ${formatHours(u.waitUntil - state.tick)}, arrives in ${formatHours(eta)}` };
    }
    return { activity: "moving", target, eta, text: `Moving to ${name(target)} · ${formatHours(eta)}` };
  }
  const t = state.unitTypes[u.type] ? unitTypeOf(state, u.owner, u.type) : undefined;
  const org = t ? u.org / t.maxOrg : 1;
  if (u.retreatedAt !== undefined && state.tick - u.retreatedAt < RETREAT_VISIBLE_HOURS) {
    return { activity: "retreated", text: "Retreated – reorganizing" };
  }
  if (org < 0.3) return { activity: "reorganizing", text: "Reorganizing" };
  return { activity: "idle", text: `Holding ${name(u.location)}` };
}

/** Den "viktigaste" aktiviteten i en stapel, för statusikonen. */
const PRIORITY: UnitActivity[] = ["attacking", "defending", "retreated", "moving", "reorganizing", "idle"];
export function stackActivity(statuses: UnitStatus[]): UnitActivity {
  return PRIORITY.find((a) => statuses.some((s) => s.activity === a)) ?? "idle";
}

/**
 * Om spelaren känner till detaljerna (styrka, organisation, värden, namn) för trupper: egna och
 * allierades, och främmande som underrättelserna ser helt (`seen` 3, kodknäckningsövertag).
 * Övriga främmande syns som typ och antal; servern skickar bara det (krigsdimma, intel.ts).
 */
export function knownTo(state: GameState, you: string, owner: string, seen?: number): boolean {
  return owner === you || allied(state, you, owner) || seen === 3;
}
