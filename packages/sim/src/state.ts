/**
 * Kärntyper för spelets tillstånd.
 *
 * Regler för all kod i @otw/sim:
 *  - Ingen I/O, inga timers, ingen Date.now(), ingen Math.random().
 *  - All slump går via den seedade RNG:n i state (se rng.ts).
 *  - Samma state + samma ordrar ⇒ exakt samma resultat (determinism).
 *  - Iterera alltid i sorterad ordning över objekt-nycklar.
 */

export type ProvinceId = string;
export type NationTag = string;
export type UnitId = string;
export type UnitTypeId = string;

export type Terrain = "plains" | "forest" | "hills" | "mountain" | "marsh" | "urban";

export interface Province {
  id: ProvinceId;
  name: string;
  owner: NationTag;
  controller: NationTag;
  terrain: Terrain;
  /** Infrastruktur 0–1. */
  infra: number;
  neighbors: ProvinceId[];
  /** Kartposition (provinsens mittpunkt) i kartpixlar. */
  x: number;
  y: number;
}

export interface Nation {
  tag: NationTag;
  name: string;
  /** Färg som hex, t.ex. "#6b6b6b". */
  color: string;
  /** Visas som spelbar i lobbyn. */
  playable?: boolean;
}

/** Symbol som klienten ritar på countern (NATO-liknande). */
export type UnitSymbol = "infantry" | "armor" | "motorized" | "cavalry" | "mountain";

export interface UnitType {
  id: UnitTypeId;
  name: string;
  symbol: UnitSymbol;
  /** Marschfart i km/h på slätt med full infrastruktur. */
  speed: number;
  /** Anfallsvärde (skada per timme vid full styrka och organisation). */
  attack: number;
  /** Försvarsvärde. */
  defense: number;
  /** Maximal organisation. Når en enhet 0 måste den retirera. */
  maxOrg: number;
}

export interface Unit {
  id: UnitId;
  owner: NationTag;
  name: string;
  type: UnitTypeId;
  location: ProvinceId;
  /** Styrka 0–100 (manskap och materiel). 0 = förintad. */
  strength: number;
  /** Organisation 0–maxOrg (stridsvilja och ordning). */
  org: number;
  /** Återstående väg (exklusive nuvarande provins). */
  path: ProvinceId[];
  /** Timmar ackumulerade mot nästa provins i path. */
  progress: number;
}

export interface Battle {
  province: ProvinceId;
  attackers: UnitId[];
  defenders: UnitId[];
  startedTick: number;
}

export interface GameState {
  /** Antal spelade timmar sedan scenariots start. 1 tick = 1 timme. */
  tick: number;
  /** ISO-datum för scenariots start, t.ex. "1939-09-01". */
  startDate: string;
  rngState: number;
  /** Kartans skala, för att räkna avstånd mellan provinser. */
  kmPerPixel: number;
  provinces: Record<ProvinceId, Province>;
  nations: Record<NationTag, Nation>;
  unitTypes: Record<UnitTypeId, UnitType>;
  units: Record<UnitId, Unit>;
  /** Pågående krig som sorterade par [a, b] där a < b. */
  wars: [NationTag, NationTag][];
  /** Pågående strider, per provins. */
  battles: Record<ProvinceId, Battle>;
  nextUnitSeq: number;
}
