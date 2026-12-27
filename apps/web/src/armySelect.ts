/**
 * Arméer väljs alltid hela (som i HoI2): en armé står i en provins och går som en enhet,
 * så en enskild division ur en armé kan inte väljas.
 */
import { armyOf, type GameState, type Unit, type UnitId } from "@otw/sim";

/** Ersätter varje division i en armé med hela armén på samma plats (ordningen behålls). */
export function expandArmies(state: GameState, ids: UnitId[]): UnitId[] {
  const out: UnitId[] = [];
  const seen = new Set<UnitId>();
  const add = (id: UnitId) => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  for (const id of ids) {
    const u = state.units[id];
    const a = u ? armyOf(state, id) : undefined;
    if (!u || !a) {
      add(id);
      continue;
    }
    for (const m of a.units) if (state.units[m]?.location === u.location) add(m);
  }
  return out;
}

/** Arméns divisioner på samma plats som divisionen (eller bara divisionen själv). */
export function formationOf(state: GameState, id: UnitId): UnitId[] {
  return expandArmies(state, [id]);
}

/** Lägg till eller ta bort hela formationen (armén eller divisionen). */
export function toggleFormation(state: GameState, sel: UnitId[], id: UnitId): UnitId[] {
  const f = formationOf(state, id);
  return sel.includes(id) ? sel.filter((x) => !f.includes(x)) : expandArmies(state, [...sel, ...f]);
}

/** Formationerna i en stapel i bläddringsordning: arméerna först (efter namn), sedan fria divisioner. */
export function formations(state: GameState, ordered: Unit[]): UnitId[][] {
  const armies = new Map<string, UnitId[]>();
  const loose: UnitId[][] = [];
  for (const u of ordered) {
    const a = armyOf(state, u.id);
    if (!a) {
      loose.push([u.id]);
      continue;
    }
    const l = armies.get(a.id);
    if (l) l.push(u.id);
    else armies.set(a.id, [u.id]);
  }
  const named = [...armies.entries()].sort((x, y) => (state.armies?.[x[0]]?.name ?? "").localeCompare(state.armies?.[y[0]]?.name ?? "", undefined, { numeric: true }));
  return [...named.map(([, ids]) => ids), ...loose];
}

export const sameSet = (a: UnitId[], b: UnitId[]) => a.length === b.length && a.every((x) => b.includes(x));
