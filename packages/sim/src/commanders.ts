/**
 * Nya divisions- och kårchefer.
 *
 * De namngivna befälhavarna räcker till arméer och en del kårer, men inte till hundratals
 * divisioner. När de är slut utnämns nya ur officerskåren: generalmajorer för enskilda divisioner
 * (rank 0) och generallöjtnanter för kårer (rank 1). Hur skickliga de är beror på hur väl
 * officerskåren räcker till (officers.ts): en utrensad eller utblödd armé får sämre chefer.
 * De får erfarenhet och kan befordras som alla andra.
 */
import { namePool } from "./commanderNames.js";
import { officerCoverage } from "./officers.js";
import { nextRandom } from "./rng.js";
import type { GameState, Leader, LeaderTrait, NationTag } from "./state.js";

/** Sannolikhet för skicklighet 3 respektive minst 2 när officerskåren är full. */
const SKILL_3 = 0.1;
const SKILL_2 = 0.5;
/** Andel som har en egenskap. */
const TRAIT_SHARE = 0.25;
const TRAITS: LeaderTrait[] = ["offensive_doctrine", "defensive_doctrine", "organiser", "mountaineer", "winter_specialist", "night_fighter"];

/** Utnämner en ny befälhavare i armén. */
export function commission(state: GameState, tag: NationTag, rank: 0 | 1): Leader {
  state.leaders ??= {};
  const pool = namePool(tag);
  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(nextRandom(state) * list.length))]!;
  const used = new Set(Object.values(state.leaders).filter((l) => l.nation === tag).map((l) => l.name));
  let name = `${pick(pool.first)} ${pick(pool.last)}`;
  for (let i = 0; i < 20 && used.has(name); i++) name = `${pick(pool.first)} ${pick(pool.last)}`;
  // Slut på kombinationer: en mellaninitial.
  for (let i = 0; i < 26 && used.has(name); i++) name = `${pick(pool.first)} ${String.fromCharCode(65 + i)}. ${pick(pool.last)}`;
  const quality = Math.min(1, officerCoverage(state, tag));
  const r = nextRandom(state);
  const skill = r < SKILL_3 * quality ? 3 : r < SKILL_2 * quality ? 2 : 1;
  const traits = nextRandom(state) < TRAIT_SHARE ? [pick(TRAITS)] : [];
  state.nextLeader ??= 1;
  const id = `x${state.nextLeader++}`;
  const l: Leader = { id, nation: tag, name, rank, skill, traits, commissioned: true };
  state.leaders[id] = l;
  return l;
}
