/**
 * Stridsfönstrets underlag: övertaget och varje divisions faktorer. Läser bara; striden avgörs i
 * combat.ts, och ett test håller faktorerna lika med den eld och det skydd som räknas där.
 */
import { BREAK_OFF_ORG, ENTRENCH_MAX_BONUS, EXPERIENCE_MAX_BONUS, RIVER_ATTACK_FACTOR, battleReport, brigadeOf, crossesRiver, entrenchFactor, fortFactor, type BattleReport } from "./combat.js";
import { dissentCombatFactor } from "./dissent.js";
import { allied } from "./factions.js";
import { amphibiousFactor } from "./landing.js";
import { commandOf, leaderFire, leaderProtection } from "./leaders.js";
import { modifierFactor } from "./modifiers.js";
import { statsOf } from "./research.js";
import type { Battle, GameState, NationTag, Unit } from "./state.js";
import { supplyAttackFactor, supplyCombatFactor } from "./supply.js";

export interface BattleFactor {
  label: string;
  /** Multiplikator. */
  value: number;
}
export interface UnitFactors {
  /** Eld mot den här motståndaren före faktorerna (mjuk och hård attack efter deras mjukhet). */
  baseFire: number;
  fire: BattleFactor[];
  /** Försvar eller tålighet före faktorerna. */
  baseProtection: number;
  protection: BattleFactor[];
}

/** Allt som påverkar en divisions eld och skydd i striden. */
export function unitFactors(state: GameState, b: Battle, r: BattleReport, u: Unit, attacking: boolean): UnitFactors {
  const t = statsOf(state, u);
  const p = state.provinces[b.province]!;
  const soft = (attacking ? r.defenders : r.attackers).softness;
  const known = b.commanders?.[u.id];
  const fire: BattleFactor[] = [
    { label: "Strength", value: u.strength / 100 },
    { label: "Organisation", value: 0.4 + (0.6 * u.org) / t.maxOrg },
    { label: "Supply", value: supplyCombatFactor(state, u) },
    { label: "Experience", value: 1 + (EXPERIENCE_MAX_BONUS * (u.experience ?? 0)) / 100 },
    { label: "Commander", value: known?.fire ?? leaderFire(state, u, attacking, p.terrain, p) },
    { label: "Troop quality", value: state.nations[u.owner]?.quality ?? 1 },
    { label: "National modifiers", value: modifierFactor(state, u.owner, "landCombat") },
    { label: "Dissent at home", value: dissentCombatFactor(state, u.owner) },
  ];
  if (attacking) {
    fire.push({ label: "Ammunition for the attack", value: supplyAttackFactor(state, u) });
    if (crossesRiver(state, u.location, b.province)) fire.push({ label: "River crossing", value: 1 - (1 - RIVER_ATTACK_FACTOR) * (brigadeOf(state, u)?.riverFactor ?? 1) });
    else if (u.landing) fire.push({ label: "Landing from the sea", value: amphibiousFactor(state, u) });
  }
  const protection: BattleFactor[] = [{ label: "Commander", value: known?.protection ?? leaderProtection(state, u, attacking, p) }];
  if (!attacking) {
    protection.push({ label: `Entrenched (up to +${Math.round(ENTRENCH_MAX_BONUS * 100)}%)`, value: entrenchFactor(u) });
    protection.push({ label: `Fortifications level ${r.fort}`, value: fortFactor(r.fort) });
  }
  return { baseFire: t.softAttack * soft + t.hardAttack * (1 - soft), fire, baseProtection: attacking ? t.toughness : t.defense, protection };
}

export interface BattleOutlook {
  /** Timmar tills sidans organisation är slut i nuvarande takt. */
  attackers: number;
  defenders: number;
}
const MAX_HOURS = 24 * 60;

/**
 * Hur länge var sida håller. Anfallare bryter av vid BREAK_OFF_ORG av sin organisation, försvarare
 * retirerar när den är slut. Sidan som håller längst har övertaget.
 */
export function battleOutlook(state: GameState, b: Battle, r = battleReport(state, b)): BattleOutlook {
  const hours = (side: BattleReport["attackers"], floor: number) => {
    let org = 0, loss = 0;
    for (const x of side.units) {
      const u = state.units[x.id];
      if (!u) continue;
      org += Math.max(0, u.org - floor * statsOf(state, u).maxOrg);
      loss += x.damage;
    }
    return loss > 0 ? Math.min(MAX_HOURS, org / loss) : MAX_HOURS;
  };
  return { attackers: hours(r.attackers, BREAK_OFF_ORG), defenders: hours(r.defenders, 0) };
}

/** Anfallarens andel av övertaget, 0–1 (0,5 = jämnt). */
export function advantage(o: BattleOutlook): number {
  const sum = o.attackers + o.defenders;
  return sum > 0 ? o.attackers / sum : 0.5;
}

/** Den som slåss mot oss lär vi känna: en sida i striden är `viewer` eller en allierad. */
export function inBattleWith(state: GameState, viewer: NationTag, b: Battle): boolean {
  return [...b.attackers, ...b.defenders].some((id) => {
    const o = state.units[id]?.owner;
    return o !== undefined && (o === viewer || allied(state, viewer, o));
  });
}

/**
 * Striden som en deltagare ser den: fiendens befälhavare och övertaget kommer från servern, eftersom
 * klienten inte känner fiendens arméer. Avrundat, så att det inte skickas varje timme.
 */
export function battleForParticipant(state: GameState, viewer: NationTag, b: Battle): Battle {
  const commanders: NonNullable<Battle["commanders"]> = {};
  const p = state.provinces[b.province]!;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  for (const [ids, attacking] of [[b.attackers, true], [b.defenders, false]] as const) {
    for (const id of ids) {
      const u = state.units[id];
      const c = u && u.owner !== viewer && !allied(state, viewer, u.owner) ? commandOf(state, u) : null;
      if (c) commanders[id] = { leader: c.leader.id, fire: r2(leaderFire(state, u!, attacking, p.terrain, p)), protection: r2(leaderProtection(state, u!, attacking, p)) };
    }
  }
  const o = battleOutlook(state, b);
  return { ...b, commanders, outlook: { attackers: Math.round(o.attackers), defenders: Math.round(o.defenders) } };
}
