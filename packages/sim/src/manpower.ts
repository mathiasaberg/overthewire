/**
 * Arbetskraft (manpower), i tusental man.
 *
 * - Varje provins har en befolkning. Egna, kontrollerade provinser ger rekryter varje dag:
 *   befolkning × mobiliseringsgrad per år ÷ 365. Kolonier och annekterat land med
 *   ett annat folk ger 10 %, ockuperat land inget.
 * - Mobiliseringen är en lag som spelaren väljer. Högre mobilisering ger fler rekryter men
 *   tar folk från industrin (lägre IC). Total mobilisering kräver krig.
 * - En division kostar fler män än som står i den: trossen, staberna, ersättningsbataljonerna och
 *   verkstäderna bakom den räknas in (infanteri 25 000, unit_types.json). Med bara divisionens egna
 *   män (12 000) hade alla gott om folk hela kriget, och Sovjets största tillgång var värdelös.
 * - En ny division kostar arbetskraft när den läggs i kön (återbetalas om den avbryts).
 *   Påfyllning kostar typens arbetskraft per förlorad styrkeprocent.
 * - Är poolen tom fylls inget på och inget nytt kan beställas.
 */
import { occupationInfo } from "./occupation.js";
import { techFactor } from "./research.js";
import type { GameState, MobilizationLaw, NationTag, UnitTypeId } from "./state.js";

export interface MobilizationInfo {
  /** Namn som visas för spelaren (engelska). */
  name: string;
  /** Andel av befolkningen som blir rekryter per år. */
  rate: number;
  /** Faktor på industrikapaciteten. */
  icFactor: number;
  /** Kräver att nationen är i krig. */
  warOnly?: boolean;
}

/**
 * Inkallelserna per år följer de verkliga: Tyskland tog in ungefär 3 % av befolkningen om året
 * 1939–43 (tretton miljoner man), Sovjet drygt 4 % 1941–45 och USA drygt 2 % 1942–45.
 */
export const MOBILIZATION: Record<MobilizationLaw, MobilizationInfo> = {
  volunteer: { name: "Volunteer army", rate: 0.0025, icFactor: 1.05 },
  limited: { name: "Limited conscription", rate: 0.006, icFactor: 1 },
  extensive: { name: "Extensive conscription", rate: 0.018, icFactor: 0.95 },
  total: { name: "Total mobilization", rate: 0.032, icFactor: 0.85, warOnly: true },
};
export const MOBILIZATION_LAWS: MobilizationLaw[] = ["volunteer", "limited", "extensive", "total"];

/** Andel av en kolonis befolkning som räknas för rekrytering. */
export const COLONIAL_SHARE = 0.1;
/** Arbetskraft för en division om enhetstypen inte anger något (tusental). */
const DEFAULT_MANPOWER = 12;

export function lawOf(state: GameState, tag: NationTag): MobilizationLaw {
  return state.economy?.[tag]?.mobilization ?? "limited";
}

/** Arbetskraft (tusental) för en ny division av typen. */
export function manpowerCost(state: GameState, type: UnitTypeId): number {
  return state.unitTypes[type]?.manpower ?? DEFAULT_MANPOWER;
}

/** Rekryter per dag (tusental) för alla nationer, med nuvarande mobilisering. */
export function manpowerGrowthAll(state: GameState): Map<NationTag, number> {
  const base = new Map<NationTag, number>();
  // Främmande befolkning under nationens styre: tvångsarbetare frigör egna män (occupation.ts).
  const alien = new Map<NationTag, number>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (!p.population) continue;
    if (!p.colonial && (p.owner !== p.controller || (p.core !== undefined && p.core !== p.owner))) alien.set(p.controller, (alien.get(p.controller) ?? 0) + p.population);
    if (p.owner !== p.controller) continue;
    // Annekterat land med ett annat folk ger frivilliga som en koloni: 276 miljoner kineser ryckte
    // annars in i den japanska armén.
    const foreign = p.core !== undefined && p.core !== p.owner;
    const pop = p.population * (foreign ? COLONIAL_SHARE * occupationInfo(state, p.owner).volunteers : p.colonial ? COLONIAL_SHARE : 1);
    base.set(p.owner, (base.get(p.owner) ?? 0) + pop);
  }
  const out = new Map<NationTag, number>();
  for (const [tag, pop] of base) out.set(tag, (1 + occupationInfo(state, tag).labour * Math.min(1, (alien.get(tag) ?? 0) / Math.max(1, pop))) * ((pop * MOBILIZATION[lawOf(state, tag)].rate) / 365) * techFactor(state, tag, "manpower"));
  return out;
}

/** Byter mobiliseringslag. Returnerar ett felmeddelande (engelska) eller null. */
export function setMobilization(state: GameState, tag: NationTag, law: MobilizationLaw): string | null {
  const info = MOBILIZATION[law];
  if (!info) return "Unknown mobilization law";
  if (info.warOnly && !state.wars.some(([a, b]) => a === tag || b === tag)) return `${info.name} requires being at war`;
  state.economy ??= {};
  const econ = state.economy[tag];
  if (!econ) return "Your nation has no economy";
  econ.mobilization = law;
  return null;
}
