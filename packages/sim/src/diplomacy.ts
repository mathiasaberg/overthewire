import type { GameState, NationTag, Province } from "./state.js";

function pair(a: NationTag, b: NationTag): [NationTag, NationTag] {
  return a < b ? [a, b] : [b, a];
}

export function atWar(state: GameState, a: NationTag, b: NationTag): boolean {
  if (a === b) return false;
  const [x, y] = pair(a, b);
  return state.wars.some(([p, q]) => p === x && q === y);
}

/** Lägger till ett krig. Returnerar false om det redan finns eller är ogiltigt. */
export function addWar(state: GameState, a: NationTag, b: NationTag): boolean {
  if (a === b || !state.nations[a] || !state.nations[b] || atWar(state, a, b)) return false;
  const [x, y] = pair(a, b);
  state.wars.push([x, y]);
  (state.warStart ??= {})[`${x}-${y}`] = state.tick;
  state.wars.sort((p, q) => (p[0] + p[1] < q[0] + q[1] ? -1 : 1));
  return true;
}

/** Har `guest` militär passage genom `host`s område? (Upphör om de är i krig.) */
export function hasAccess(state: GameState, guest: NationTag, host: NationTag): boolean {
  return !!state.access?.some(([g, h]) => g === guest && h === host) && !atWar(state, guest, host);
}

/**
 * Får `nation` gå in i provinsen? Ja om den kontrolleras av nationen själv,
 * eller av någon den är i krig med (då blir det anfall/ockupation).
 * eller av ett land som gett nationen militär passage.
 */
export function canEnter(state: GameState, nation: NationTag, province: Province): boolean {
  return (
    province.controller === nation ||
    atWar(state, nation, province.controller) ||
    hasAccess(state, nation, province.controller)
  );
}

/** Är provinsen fientlig för nationen (kontrolleras av någon den är i krig med)? */
export function isHostile(state: GameState, nation: NationTag, province: Province): boolean {
  return atWar(state, nation, province.controller);
}
