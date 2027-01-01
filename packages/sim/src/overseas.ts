/**
 * Hamnkapacitet: hur stor armé ett område på andra sidan havet kan bära.
 *
 * Ett sammanhängande landområde utan landväg till den egna huvudstaden lever på det som kommer
 * över havet:
 * - varje användbar marinbas bär PORT_DIVISIONS infanteridivisioner per nivå (en sprängd bär inget),
 * - stränderna bär BEACH_BASE plus landstigningsfarkosterna (pråmar, konstgjorda hamnar),
 * - landet självt bär lite: en division per OWN_LAND egna eller OCCUPIED_LAND ockuperade provinser.
 *
 * Alla allierade förband i området delar på kapaciteten, utom de som har sin egen huvudstad där
 * (britterna i Storbritannien, fransmännen i Frankrike). Pansar räknas efter sin förbrukning. Räcker
 * den inte sjunker försörjningen för alla i samma mån, ned till OVERLOAD_FLOOR. Regeln gäller alla
 * nationer lika: de allierade i Normandie, Rommel i Libyen och Japan på öarna.
 */
import { accessHosts, hasAccess } from "./diplomacy.js";
import { allied } from "./factions.js";
import { landingCraft } from "./landing.js";
import { canDock } from "./naval.js";
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";

/** Infanteridivisioner per nivå av marinbas (Cherbourg, nivå 6: femton divisioner). */
export const PORT_DIVISIONS = 2.5;
export const BEACH_BASE = 3;
const OWN_LAND = 3;
const OCCUPIED_LAND = 8;
/** Lägsta andel av försörjningen när området är överfullt. */
export const OVERLOAD_FLOOR = 0.35;
/** Infanteridivisionens förbrukning: måttenheten för kapaciteten. */
const UNIT_SUPPLY = 0.4;

export interface OverseasArea {
  provinces: Set<ProvinceId>;
  /** Så många infanteridivisioner området bär. */
  capacity: number;
  /** Så många (omräknade) divisioner som står där, egna och allierades. */
  load: number;
  /** Användbara hamnar i området. */
  ports: ProvinceId[];
}

/** Hur mycket av kapaciteten en division tar (infanteri 1, pansar 2). */
export const portLoad = (state: GameState, u: Pick<Unit, "type">) => (state.unitTypes[u.type]?.supplyUse ?? UNIT_SUPPLY) / UNIT_SUPPLY;

/** Andelen av försörjningen som når fram. */
export const overseasFactor = (a: OverseasArea) => (a.load <= a.capacity ? 1 : Math.max(OVERLOAD_FLOOR, a.capacity / a.load));

/**
 * Området på andra sidan havet som provinsen hör till, eller null om det har landväg till det egna
 * hemlandet. Är huvudstaden förlorad är allt eget land hemland (som i supply.ts).
 */
export function overseasArea(state: GameState, tag: NationTag, start: ProvinceId): OverseasArea | null {
  const P = state.provinces;
  const hosts = new Set<NationTag>([tag, ...accessHosts(state, tag)]);
  if (!P[start] || !hosts.has(P[start]!.controller)) return null;
  const capitalOf = (t: NationTag) => {
    const c = state.nations[t]?.capital;
    return c && P[c]?.owner === t && P[c]!.controller === t ? c : undefined;
  };
  const home = capitalOf(tag);
  const provinces = new Set([start]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const here = P[queue[i]!]!;
    if (home ? here.id === home : here.owner === tag && here.controller === tag) return null;
    for (const n of P[queue[i]!]!.neighbors) {
      if (!provinces.has(n) && P[n] && hosts.has(P[n]!.controller)) {
        provinces.add(n);
        queue.push(n);
      }
    }
  }
  const ports: ProvinceId[] = [];
  let capacity = 0, coast = false;
  for (const id of [...provinces].sort()) {
    const p = P[id]!;
    if (p.coastal || p.port) coast = true;
    capacity += 1 / (p.owner === p.controller ? OWN_LAND : OCCUPIED_LAND);
    if (canDock(state, tag, id)) {
      ports.push(id);
      capacity += p.navalBase! * PORT_DIVISIONS;
    }
  }
  if (coast) capacity += BEACH_BASE + landingCraft(state, tag).total;
  let load = 0;
  const athome = new Set([...hosts].filter((h) => provinces.has(capitalOf(h) ?? "")));
  for (const u of Object.values(state.units)) {
    if (provinces.has(u.location) && !u.landing && !athome.has(u.owner) && (u.owner === tag || allied(state, u.owner, tag) || hasAccess(state, tag, u.owner))) load += portLoad(state, u);
  }
  return { provinces, capacity, load, ports };
}
