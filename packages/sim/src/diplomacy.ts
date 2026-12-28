import type { GameState, NationTag, Province } from "./state.js";

function pair(a: NationTag, b: NationTag): [NationTag, NationTag] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Uppslag för atWar, byggt om när krigslistan byts ut eller får ett nytt krig (krig läggs bara
 * till med push och tas bort med filter, så samma lista med samma längd är oförändrad).
 * atWar anropas miljontals gånger per speldag; en linjär sökning tog 5 % av simuleringen.
 */
const warIndex = new WeakMap<GameState["wars"], { length: number; pairs: Set<string> }>();
export function atWar(state: GameState, a: NationTag, b: NationTag): boolean {
  if (a === b) return false;
  const wars = state.wars;
  let idx = warIndex.get(wars);
  if (!idx || idx.length !== wars.length) {
    idx = { length: wars.length, pairs: new Set(wars.flatMap(([p, q]) => [`${p}|${q}`, `${q}|${p}`])) };
    warIndex.set(wars, idx);
  }
  return idx.pairs.has(`${a}|${b}`);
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

/** Är a och b i samma fraktion? (Samma som allied i factions.ts, här för att undvika cirkelberoende.) */
function sameFaction(state: GameState, a: NationTag, b: NationTag): boolean {
  if (!state.factions) return false;
  for (const f of state.factions) if (f.members.includes(a)) return f.members.includes(b);
  return false;
}

/**
 * Har `guest` militär passage genom `host`s område? Ja med avtal (scenariots `access`) eller
 * om de är i samma fraktion. Upphör om de är i krig.
 */
export function hasAccess(state: GameState, guest: NationTag, host: NationTag): boolean {
  if (guest === host) return false;
  const puppet = state.puppets?.[guest] === host || state.puppets?.[host] === guest;
  return (
    (puppet || sameFaction(state, guest, host) || !!state.access?.some(([g, h]) => g === guest && h === host)) &&
    !atWar(state, guest, host)
  );
}

/** Länder där `tag` har passage (avtal eller fraktion), sorterade. */
export function accessHosts(state: GameState, tag: NationTag): NationTag[] {
  const out = new Set<NationTag>();
  for (const [g, h] of state.access ?? []) if (g === tag) out.add(h);
  for (const f of state.factions ?? []) if (f.members.includes(tag)) for (const m of f.members) out.add(m);
  for (const [p, m] of Object.entries(state.puppets ?? {})) {
    if (p === tag) out.add(m);
    if (m === tag) out.add(p);
  }
  out.delete(tag);
  return [...out].filter((h) => !state.capitulated.includes(h) && hasAccess(state, tag, h)).sort();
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
