/**
 * Upprustning i fred (plan/design-1936.md § 7 steg 6).
 *
 * AI:n bygger annars bara i krig. Med historisk AI rustar nationerna i stället upp mot
 * scenariots mål (`rearmament`: antal divisioner och flygflottiljer vid ett datum, i World 1936
 * styrkan i september 1939), i jämn takt från antalet vid start. Det är ett tak för vad AI:n
 * beställer, inte en gåva: förbanden kostar IC, arbetskraft och tid som vanligt. I krig gäller
 * kapprustningen (production.ts) om den ger mer.
 */
import type { GameState, NationTag } from "./state.js";
const ms = (d: string) => Date.parse(d.length === 10 ? `${d}T00:00:00Z` : d);

function countOf(state: GameState, tag: NationTag) {
  let divisions = 0, wings = 0;
  for (const u of Object.values(state.units)) if (u.owner === tag && !u.lentFrom) divisions++;
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) wings++;
  return { divisions, wings };
}

/** Andel av vägen mot målet just nu (0–1). */
function progress(state: GameState, tag: NationTag): number | null {
  const r = state.rearmament?.[tag];
  if (!r || state.settings?.historicalAI === false || state.humanNations.includes(tag)) return null;
  r.start ??= { ...countOf(state, tag), tick: state.tick };
  const base = ms(state.startDate);
  const startMs = base + r.start.tick * 3600_000;
  const byMs = ms(r.by);
  const nowMs = base + state.tick * 3600_000;
  if (byMs <= startMs) return 1;
  return Math.max(0, Math.min(1, (nowMs - startMs) / (byMs - startMs)));
}

/** Antal divisioner AI:n ska ha nu enligt upprustningen, eller null. */
export function rearmamentDivisions(state: GameState, tag: NationTag): number | null {
  const f = progress(state, tag);
  if (f === null) return null;
  const r = state.rearmament![tag]!;
  return Math.round(r.start!.divisions + (r.divisions - r.start!.divisions) * f);
}

/** Antal flygflottiljer AI:n ska ha nu enligt upprustningen, eller null. */
export function rearmamentWings(state: GameState, tag: NationTag): number | null {
  const f = progress(state, tag);
  const r = state.rearmament?.[tag];
  if (f === null || r?.wings === undefined) return null;
  return Math.round(r.start!.wings + (r.wings - r.start!.wings) * f);
}
