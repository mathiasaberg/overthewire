/**
 * Kärntyper för spelets tillstånd.
 *
 * Regler för all kod i @otw/sim:
 *  - Ingen I/O, inga timers, ingen Date.now(), ingen Math.random().
 *  - All slump går via den seedade RNG:n i state (se rng.ts).
 *  - Samma state + samma ordrar ⇒ exakt samma resultat (determinism).
 */

export type ProvinceId = string;
export type NationTag = string;
export type UnitId = string;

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
  /** Kartposition (provinsens mittpunkt), används för rendering och heuristik. */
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

export interface Unit {
  id: UnitId;
  owner: NationTag;
  name: string;
  location: ProvinceId;
  /** 0–100 */
  strength: number;
  /** Återstående väg (exklusive nuvarande provins). */
  path: ProvinceId[];
  /** Timmar ackumulerade mot nästa provins i path. */
  progress: number;
}

export interface GameState {
  /** Antal spelade timmar sedan scenariots start. 1 tick = 1 timme. */
  tick: number;
  /** ISO-datum för scenariots start, t.ex. "1939-09-01". */
  startDate: string;
  rngState: number;
  provinces: Record<ProvinceId, Province>;
  nations: Record<NationTag, Nation>;
  units: Record<UnitId, Unit>;
  nextUnitSeq: number;
}
