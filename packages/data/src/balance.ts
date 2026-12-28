/**
 * Balansdiagnostik (plan/design-ai.md § 6): en provkörning med bara AI som vid givna datum visar
 * styrkorna vid de stora fronterna jämfört med de historiska, ekonomin bakom dem och hur striderna
 * gått sedan förra mätningen. Syftet är att hitta orsaken till en avvikelse (antal, truppkvalitet,
 * försörjning, produktion) i stället för att begränsa AI:n.
 * Kör:  pnpm --filter @otw/data balance [scenario-id] [frö]
 */
import { condition, dateAt, formatDate, statsOf, step, supplyCombatFactor, type GameState, type NationTag, type SimEvent } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

interface Front {
  name: string;
  /** Huvudnationerna; hela deras krigssidor räknas. */
  a: NationTag;
  b: NationTag;
  /** Datum att mäta, med historiska divisioner vid fronten (a, b) som jämförelse. */
  checks: { date: string; hist?: [number, number]; note?: string }[];
}

const FRONTS: Record<string, Front[]> = {
  world_1939: [
    { name: "Poland", a: "GER", b: "POL", checks: [{ date: "1939-09-05", hist: [60, 39], note: "Fall Weiss: ~60 tyska mot ~39 polska divisioner" }] },
    {
      name: "West",
      a: "GER",
      b: "FRA",
      checks: [
        { date: "1940-05-15", hist: [136, 144], note: "Fall Gelb: 136 tyska mot 94 franska, 22 belgiska, 10 nederländska, 10 brittiska (BEF)" },
        { date: "1940-06-10", note: "Paris föll 14 juni" },
      ],
    },
    {
      name: "East",
      a: "GER",
      b: "SOV",
      checks: [
        { date: "1941-06-25", hist: [180, 170], note: "Barbarossa: 153 tyska + ~30 rumänska och finska mot ~170 sovjetiska i väster" },
        { date: "1941-07-20", note: "Minsk föll 28 juni–3 juli, Smolensk mitten av juli–5 augusti" },
        { date: "1941-09-20", note: "Kiev föll 19 september" },
        { date: "1941-12-05", hist: [150, 220], note: "Framför Moskva i december" },
      ],
    },
    {
      name: "China",
      a: "JAP",
      b: "CHI",
      checks: [
        { date: "1939-09-05", hist: [35, 250], note: "Japan hade 25–35 divisioner i Kina mot ~250 svaga kinesiska" },
        { date: "1940-09-01" },
        { date: "1941-06-01", note: "Fronten låg i stort sett still 1939–44" },
      ],
    },
  ],
  world_1936: [
    { name: "Spain", a: "SPN", b: "SPA", checks: [{ date: "1936-10-01" }, { date: "1937-07-01" }, { date: "1938-07-01" }, { date: "1939-03-01", note: "Madrid föll 28 mars 1939" }] },
    { name: "China", a: "JAP", b: "CHI", checks: [{ date: "1937-10-01" }, { date: "1938-10-01", hist: [34, 250], note: "Wuhan och Kanton föll oktober 1938" }] },
  ],
};

const id = process.argv[2] ?? "world_1939";
const seed = Number(process.argv[3] ?? 0);
const state = createInitialState(loadScenario(id));
if (seed) state.rngState = seed;
const fronts = FRONTS[id] ?? [];

const atWarPair = (s: GameState, x: NationTag, y: NationTag) => s.wars.some(([p, q]) => (p === x && q === y) || (p === y && q === x));
/** Krigssidan för `tag` mot `enemy`: `tag` och alla andra i krig med `enemy` som inte är i krig med `tag`. */
function side(s: GameState, tag: NationTag, enemy: NationTag): Set<NationTag> {
  const out = new Set([tag]);
  for (const t of Object.keys(s.nations)) if (t !== tag && atWarPair(s, t, enemy) && !atWarPair(s, t, tag)) out.add(t);
  return out;
}

/** Divisioner inom två steg från en provins som gränsar mot motsidan. */
function frontUnits(s: GameState, mine: Set<NationTag>, theirs: Set<NationTag>) {
  const near = new Map<string, number>();
  for (const p of Object.values(s.provinces)) {
    if (mine.has(p.controller) && p.neighbors.some((n) => theirs.has(s.provinces[n]?.controller ?? ""))) near.set(p.id, 0);
  }
  for (const d of [1, 2]) {
    for (const [pid, dist] of [...near]) {
      if (dist !== d - 1) continue;
      for (const n of s.provinces[pid]!.neighbors) if (!near.has(n) && mine.has(s.provinces[n]?.controller ?? "")) near.set(n, d);
    }
  }
  return Object.values(s.units).filter((u) => mine.has(u.owner) && near.has(u.location) && !u.landing);
}

function describe(s: GameState, units: ReturnType<typeof frontUnits>) {
  if (!units.length) return "0";
  const n = units.length;
  const avg = (f: (u: (typeof units)[number]) => number) => units.reduce((a, u) => a + f(u), 0) / n;
  const by: Record<string, number> = {};
  for (const u of units) by[u.owner] = (by[u.owner] ?? 0) + 1;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t, c]) => `${t} ${c}`).join(", ");
  return `${n} (${top}) styrka ${avg((u) => u.strength).toFixed(0)} org ${avg((u) => (u.org / statsOf(s, u).maxOrg) * 100).toFixed(0)}% förs ${avg((u) => supplyCombatFactor(s, u)).toFixed(2)} duglighet ${avg((u) => condition(s, u)).toFixed(2)} anfall ${avg((u) => statsOf(s, u).softAttack).toFixed(1)} försvar ${avg((u) => statsOf(s, u).defense).toFixed(1)}`;
}

// Stridsstatistik per front sedan förra mätningen (sidorna som de är när det händer).
const blank = () => ({ capA: 0, capB: 0, lostA: 0, lostB: 0 });
const tally = new Map(fronts.map((f) => [f.name, blank()]));
const watch = (events: SimEvent[]) => {
  for (const e of events) {
    if (e.type !== "provinceCaptured" && e.type !== "unitDestroyed") continue;
    for (const f of fronts) {
      const t = tally.get(f.name)!;
      const A = side(state, f.a, f.b), B = side(state, f.b, f.a);
      if (e.type === "provinceCaptured") {
        if (A.has(e.by) && B.has(e.from)) t.capA++;
        else if (B.has(e.by) && A.has(e.from)) t.capB++;
      } else if (A.has(e.owner)) t.lostA++;
      else if (B.has(e.owner)) t.lostB++;
    }
  }
};

const startMs = Date.parse(`${state.startDate}T00:00:00Z`);
const checks = fronts.flatMap((f) => f.checks.map((c) => ({ f, c, at: Date.parse(`${c.date}T00:00:00Z`) }))).sort((x, y) => x.at - y.at);
const t0 = performance.now();
let next = 0;
while (next < checks.length) {
  watch(step(state));
  const now = startMs + state.tick * 3_600_000;
  while (next < checks.length && now >= checks[next]!.at) {
    const { f, c } = checks[next]!;
    const A = side(state, f.a, f.b), B = side(state, f.b, f.a);
    const war = [...A].some((x) => [...B].some((y) => atWarPair(state, x, y)));
    const t = tally.get(f.name)!;
    console.log(`\n== ${f.name} ${formatDate(dateAt(state.startDate, state.tick)).slice(0, 10)}${war ? "" : " (inte i krig)"}  ${c.note ?? ""}`);
    if (war) {
      console.log(`  ${f.a}-sidan vid fronten: ${describe(state, frontUnits(state, A, B))}${c.hist ? `   [historiskt ~${c.hist[0]}]` : ""}`);
      console.log(`  ${f.b}-sidan vid fronten: ${describe(state, frontUnits(state, B, A))}${c.hist ? `   [historiskt ~${c.hist[1]}]` : ""}`);
      console.log(`  sedan förra: provinser tagna ${f.a}-sidan ${t.capA}, ${f.b}-sidan ${t.capB}; divisioner förlorade ${f.a}-sidan ${t.lostA}, ${f.b}-sidan ${t.lostB}`);
      for (const tag of [f.a, f.b]) {
        const e = state.economy?.[tag];
        const all = Object.values(state.units).filter((u) => u.owner === tag).length;
        const q: Record<string, number> = {};
        for (const it of e?.queue ?? []) {
          const k = it.attachTo ? "brigad" : state.shipTypes?.[it.type] ? "fartyg" : state.airTypes?.[it.type] ? "flyg" : it.type;
          q[k] = (q[k] ?? 0) + 1;
        }
        console.log(`  ${tag}: ${all} divisioner totalt, IC ${e?.ic?.toFixed(0)}, arbetskraft ${Math.round(e?.manpower ?? 0)} (+${(e?.manpowerGrowth ?? 0).toFixed(1)}/dag), kvalitet ${state.nations[tag]?.quality ?? 1}`);
        console.log(`      lager ${Math.round(e?.supplies ?? 0)}, produktion ${e?.production ?? 0}, påfyllning ${e?.reinforce ?? 0}, oanvänt ${e?.unused ?? 0}; kö ${JSON.stringify(q)}`);
      }
    }
    tally.set(f.name, blank());
    next++;
  }
}
console.log(`\n(${((performance.now() - t0) / 1000).toFixed(0)} s)`);
