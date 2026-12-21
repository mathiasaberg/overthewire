/**
 * Reglage och statsskick (plan/design-inrikes.md § 4).
 *
 * - Sex reglage −5 … +5 per nation: demokratisk–auktoritär, vänster–höger, hök–duva,
 *   interventionism–isolationism, fri marknad–planekonomi, yrkesarmé–värnplikt.
 * - Spelaren flyttar ett reglage ett steg i taget, och sedan inte igen förrän efter 180 dagar.
 *   AI:n rör inte reglagen; events kan flytta dem (effekten `policy`).
 * - Statsskicket följer av de två första reglagen (som i HoI2) och begränsar några andra.
 * - Verkan (per steg): se POLICY_INFO. Den räknas in i techFactor (produktion, IC, forskning,
 *   rekrytering), konsumtionskravet, krigsgränsen, diplomatins kostnad, organisationens
 *   återhämtning, missnöjet av förluster, neutraliteten och relationerna.
 */
import type { GameState, NationTag, PolicySlider, Policy } from "./state.js";
import type { SimEvent } from "./tick.js";
import { HOURS_PER_DAY } from "./time.js";

export const POLICY_SLIDERS: PolicySlider[] = ["democratic", "political_left", "hawk_dove", "interventionism", "free_market", "standing_army"];
export const POLICY_MIN = -5;
export const POLICY_MAX = 5;
/** Dagar mellan två ändringar av reglagen. */
export const POLICY_COOLDOWN_DAYS = 180;

/** Ändarna (−5 och +5) och vad ett steg mot respektive ände gör (engelska, för gränssnittet). */
export const POLICY_INFO: Record<PolicySlider, { name: string; low: string; high: string; lowText: string; highText: string }> = {
  democratic: {
    name: "Democratic – Authoritarian",
    low: "Democratic",
    high: "Authoritarian",
    lowText: "Higher consumer demand, needs more provocation for war, less resistance in occupied land",
    highText: "Lower consumer demand, a freer hand to declare war, more resistance in occupied land",
  },
  political_left: {
    name: "Political left – right",
    low: "Left",
    high: "Right",
    lowText: "Together with the first slider decides the form of government",
    highText: "Together with the first slider decides the form of government",
  },
  hawk_dove: {
    name: "Hawk lobby – Dove lobby",
    low: "Hawk",
    high: "Dove",
    lowText: "Cheaper production, more recruits, less dissent from losses",
    highText: "Better accepted consumer goods, neutrality rises in peace",
  },
  interventionism: {
    name: "Interventionism – Isolationism",
    low: "Interventionism",
    high: "Isolationism",
    lowText: "Cheaper diplomacy, easier to go to war",
    highText: "Dearer diplomacy; cannot join factions or alliances at +4 and +5",
  },
  free_market: {
    name: "Free market – Central planning",
    low: "Free market",
    high: "Central planning",
    lowText: "Faster research, the people expect more consumer goods",
    highText: "More industry and cheaper production, lower consumer demand",
  },
  standing_army: {
    name: "Standing army – Draft army",
    low: "Standing army",
    high: "Draft army",
    lowText: "Faster organisation recovery",
    highText: "More recruits",
  },
};

export type Government =
  | "social_democrat"
  | "left_liberal"
  | "social_liberal"
  | "market_liberal"
  | "social_conservative"
  | "paternal_autocrat"
  | "fascist"
  | "national_socialist"
  | "leninist"
  | "stalinist";

export const GOVERNMENT_NAMES: Record<Government, string> = {
  social_democrat: "Social Democracy",
  left_liberal: "Left Liberalism",
  social_liberal: "Social Liberalism",
  market_liberal: "Market Liberalism",
  social_conservative: "Social Conservatism",
  paternal_autocrat: "Paternal Autocracy",
  fascist: "Fascism",
  national_socialist: "National Socialism",
  leninist: "Leninism",
  stalinist: "Stalinism",
};

/** Ideologiska läger för relationerna. */
export type Camp = "democracy" | "autocracy" | "fascism" | "communism";
export const GOVERNMENT_CAMP: Record<Government, Camp> = {
  social_democrat: "democracy",
  left_liberal: "democracy",
  social_liberal: "democracy",
  market_liberal: "democracy",
  social_conservative: "democracy",
  paternal_autocrat: "autocracy",
  fascist: "fascism",
  national_socialist: "fascism",
  leninist: "communism",
  stalinist: "communism",
};

/** Reglagen för nationer som scenariot inte anger. */
export const DEFAULT_POLICY: Record<"democracy" | "authoritarian", Omit<Policy, "next">> = {
  democracy: { democratic: -3, political_left: 0, hawk_dove: 1, interventionism: 1, free_market: -2, standing_army: -1 },
  authoritarian: { democratic: 3, political_left: 1, hawk_dove: -1, interventionism: 0, free_market: 1, standing_army: 2 },
};

/** Relationernas dragning mellan läger (i stället för 0 när inget annat band finns). */
export const CAMP_DRIFT = { same: 25, hostile: -25 };

export function policyOf(state: GameState, tag: NationTag): Policy | undefined {
  return state.policies?.[tag];
}

/** Reglagets värde (0 om nationen saknar reglage). */
export function slider(state: GameState, tag: NationTag, s: PolicySlider): number {
  return state.policies?.[tag]?.[s] ?? 0;
}

/** Statsskicket av de två första reglagen. */
export function governmentFromSliders(democratic: number, left: number): Government {
  if (democratic <= 0) {
    if (left <= -3) return "social_democrat";
    if (left <= -1) return "left_liberal";
    if (left === 0) return "social_liberal";
    if (left <= 2) return "market_liberal";
    return "social_conservative";
  }
  if (left <= -3) return democratic >= 4 ? "stalinist" : "leninist";
  if (left >= 3) return democratic >= 4 ? "national_socialist" : "fascist";
  return "paternal_autocrat";
}

export function governmentOfNation(state: GameState, tag: NationTag): Government | null {
  const p = state.policies?.[tag];
  return p ? governmentFromSliders(p.democratic, p.political_left) : null;
}

/** Demokrati eller auktoritärt styre (konsumtionskravets grundnivå, dissent.ts). */
export function isDemocracy(state: GameState, tag: NationTag): boolean {
  const p = state.policies?.[tag];
  if (p) return p.democratic <= 0;
  return state.nations[tag]?.government === "democracy";
}

export function campOf(state: GameState, tag: NationTag): Camp | null {
  const g = governmentOfNation(state, tag);
  return g ? GOVERNMENT_CAMP[g] : null;
}

/** Statsskickets begränsningar: varför reglagen inte får stå så (engelska), eller null. */
export function governmentRestriction(p: Omit<Policy, "next">): string | null {
  const g = governmentFromSliders(p.democratic, p.political_left);
  if ((g === "leninist" || g === "stalinist") && p.free_market < 1) return `${GOVERNMENT_NAMES[g]} does not allow a free market`;
  if (p.democratic <= 0 && p.free_market >= 4) return "A democracy cannot run a fully planned economy";
  return null;
}

/** Varför reglaget inte kan flyttas (engelska), eller null. */
export function policyBlocker(state: GameState, tag: NationTag, s: PolicySlider, dir: number): string | null {
  const p = state.policies?.[tag];
  if (!p) return "This nation has no domestic policy";
  if (dir !== 1 && dir !== -1) return "Move one step at a time";
  if (!POLICY_SLIDERS.includes(s)) return "Unknown policy";
  const v = p[s] + dir;
  if (v < POLICY_MIN || v > POLICY_MAX) return "The slider is already at its end";
  if (p.next !== undefined && p.next > state.tick) {
    const days = Math.ceil((p.next - state.tick) / HOURS_PER_DAY);
    return `The next change of policy is possible in ${days} ${days === 1 ? "day" : "days"}`;
  }
  return governmentRestriction({ ...p, [s]: v });
}

/** Flyttar reglaget ett steg och startar väntan; meddelar om statsskicket byts. */
export function movePolicy(state: GameState, tag: NationTag, s: PolicySlider, dir: number, events: SimEvent[]) {
  const p = state.policies![tag]!;
  const before = governmentFromSliders(p.democratic, p.political_left);
  p[s] += dir;
  p.next = state.tick + POLICY_COOLDOWN_DAYS * HOURS_PER_DAY;
  events.push({ type: "policyChanged", nation: tag, slider: s, value: p[s] });
  const after = governmentFromSliders(p.democratic, p.political_left);
  if (after !== before) events.push({ type: "governmentChanged", nation: tag, from: before, to: after });
}

/** Event-effekt: flyttar ett reglage utan väntan (inom −5 … +5). */
export function shiftPolicy(state: GameState, tag: NationTag, s: PolicySlider, amount: number, events: SimEvent[]) {
  const p = state.policies?.[tag];
  if (!p) return;
  const before = governmentFromSliders(p.democratic, p.political_left);
  p[s] = Math.max(POLICY_MIN, Math.min(POLICY_MAX, p[s] + amount));
  const after = governmentFromSliders(p.democratic, p.political_left);
  if (after !== before) events.push({ type: "governmentChanged", nation: tag, from: before, to: after });
}

// --- Verkan -----------------------------------------------------------------

/** Faktor från reglagen för en av teknikernas skalära storheter (räknas in i techFactor). */
export function policyFactor(state: GameState, tag: NationTag, key: string): number {
  const p = state.policies?.[tag];
  if (!p) return 1;
  switch (key) {
    case "buildCost":
      return 1 + 0.01 * p.hawk_dove - 0.01 * p.free_market;
    case "industry":
      return 1 + 0.01 * p.free_market;
    case "research":
      return 1 - 0.02 * p.free_market;
    case "manpower":
      return (1 - 0.02 * p.hawk_dove) * (1 + 0.04 * p.standing_army);
    default:
      return 1;
  }
}

/** Tillägg på konsumtionskravet (andel av IC). */
export function policyConsumerDemand(state: GameState, tag: NationTag): number {
  const p = state.policies?.[tag];
  if (!p) return 0;
  return -0.005 * p.democratic + 0.003 * p.hawk_dove - 0.003 * p.free_market;
}

/** Neutraliteten man måste ner till för att förklara krig utan krigsorsak. */
export function warNeutralityFor(state: GameState, tag: NationTag, base: number): number {
  const p = state.policies?.[tag];
  if (!p) return base;
  return Math.max(10, Math.min(70, base + 3 * p.democratic - p.interventionism));
}

/** Isolationism +4 och +5 stänger frivilliga fraktioner och allianser. */
export function isolationBlocker(state: GameState, tag: NationTag): string | null {
  if (slider(state, tag, "interventionism") >= 4) return `${state.nations[tag]?.name ?? tag} is isolationist and stays out of foreign entanglements`;
  return null;
}

/** Diplomatins kostnad (faktor). */
export function diploCostFactor(state: GameState, tag: NationTag): number {
  return 1 + 0.05 * slider(state, tag, "interventionism");
}

/** Organisationens återhämtning (yrkesarmé snabbare). */
export function policyOrgFactor(state: GameState, tag: NationTag): number {
  return 1 - 0.03 * slider(state, tag, "standing_army");
}

/** Missnöjet av förlorade divisioner (hökar tål mer). */
export function policyLossFactor(state: GameState, tag: NationTag): number {
  return 1 + 0.05 * slider(state, tag, "hawk_dove");
}

/** Motstånd i ockuperat land: auktoritära ockupanter väcker mer. */
export function policyResistance(state: GameState, occupier: NationTag): number {
  return 0.01 * slider(state, occupier, "democratic");
}

/** Dagligt: duvor i fred drar neutraliteten uppåt (högst 80). */
export function dailyPolicy(state: GameState) {
  if (!state.policies || !state.neutrality) return;
  for (const tag of Object.keys(state.policies).sort()) {
    const p = state.policies[tag]!;
    if (p.hawk_dove <= 0 || state.capitulated.includes(tag)) continue;
    if (state.wars.some(([a, b]) => a === tag || b === tag)) continue;
    const n = state.neutrality[tag];
    if (n === undefined || n >= 80) continue;
    state.neutrality[tag] = Math.round(Math.min(80, n + 0.02 * p.hawk_dove) * 100) / 100;
  }
}

/** Relationernas dragning från ideologin (används när inget annat band finns). */
export function campDrift(state: GameState, a: NationTag, b: NationTag): number {
  const ca = campOf(state, a), cb = campOf(state, b);
  if (!ca || !cb) return 0;
  if (ca === cb) return CAMP_DRIFT.same;
  const hostile = (x: Camp, y: Camp) => (x === "democracy" && (y === "fascism" || y === "communism")) || (x === "fascism" && y === "communism");
  if (hostile(ca, cb) || hostile(cb, ca)) return CAMP_DRIFT.hostile;
  return 0;
}
