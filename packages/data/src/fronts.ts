/**
 * Frontdiagnostik (plan/design-spelarbalans.md): varför står fronterna still? Kör ett sparat läge
 * (outcomes --from) ett antal dagar och redovisar per front och vecka: förband vid fronten och
 * deras organisation, försörjning och nedgrävning, strider som börjat (vem som anföll), tagna
 * provinser och förlorade divisioner; dessutom de allierades transportflottor och sjöoperationer.
 *
 * Kör:  pnpm --filter @otw/data fronts <läge.json> [dagar] [--amphib TAG]
 */
import { readFileSync } from "node:fs";
import { amphibDebug, dateAt, formatDate, HOURS_PER_DAY, shipTypeOf, statsOf, step, supplyCombatFactor, type GameState, type NationTag } from "@otw/sim";

const args = process.argv.slice(2);
const ai = args.indexOf("--amphib");
const amphibTag = ai >= 0 ? args.splice(ai, 2)[1] : undefined;
const file = args[0]!;
const days = Number(args[1] ?? 60);
const s = (JSON.parse(readFileSync(file, "utf8")) as { state: GameState }).state;
// Hemmaförsvaret sätts första gången en ö-nation skeppar; töm det för att pröva nya regler.
if (process.env.RESET_HOME_GUARD) delete s.homeGuard;
const date = () => formatDate(dateAt(s.startDate, s.tick)).slice(0, 10);

const FRONTS: { name: string; a: NationTag; b: NationTag }[] = [
  { name: "Öst", a: "GER", b: "SOV" },
  { name: "Väst/Medelhavet", a: "GER", b: "ENG" },
  { name: "Kina", a: "JAP", b: "CHI" },
  { name: "Stilla havet", a: "JAP", b: "USA" },
];
const atWar = (x: NationTag, y: NationTag) => s.wars.some(([p, q]) => (p === x && q === y) || (p === y && q === x));
function side(tag: NationTag, enemy: NationTag): Set<NationTag> {
  const out = new Set([tag]);
  for (const t of Object.keys(s.nations)) if (t !== tag && atWar(t, enemy) && !atWar(t, tag)) out.add(t);
  return out;
}
/** Förband som står i en provins som gränsar mot motsidan. */
function frontUnits(mine: Set<NationTag>, theirs: Set<NationTag>) {
  return Object.values(s.units).filter((u) => {
    const p = s.provinces[u.location];
    return p && mine.has(u.owner) && !u.landing && p.neighbors.some((n) => theirs.has(s.provinces[n]?.controller ?? ""));
  });
}
function describe(units: ReturnType<typeof frontUnits>) {
  if (!units.length) return "0";
  const n = units.length;
  const avg = (f: (u: (typeof units)[number]) => number) => units.reduce((a, u) => a + f(u), 0) / n;
  const provs = new Set(units.map((u) => u.location)).size;
  return `${n} div i ${provs} prov, styrka ${avg((u) => u.strength).toFixed(0)} org ${avg((u) => (u.org / statsOf(s, u).maxOrg) * 100).toFixed(0)}% förs ${avg((u) => supplyCombatFactor(s, u)).toFixed(2)} nedgr ${avg((u) => (u.entrench ?? 0) * 100).toFixed(0)}% erf ${avg((u) => u.experience ?? 0).toFixed(0)} i rörelse ${units.filter((u) => u.path.length > 0).length}`;
}

if (amphibTag) {
  amphibDebug.tag = amphibTag;
  amphibDebug.log = (m) => console.log(`  [amfibie ${amphibTag}] ${m}`);
}
const tally = () => new Map(FRONTS.map((f) => [f.name, { startA: 0, startB: 0, capA: 0, capB: 0, lostA: 0, lostB: 0, endA: 0, endB: 0 }]));
let t = tally();
console.log(`Läge ${date()}, ${days} dagar`);
for (let d = 1; d <= days; d++) {
  for (let h = 0; h < HOURS_PER_DAY; h++) {
    // Vem anfaller: förband i rörelse in i provinsen när striden börjar.
    const evs = step(s);
    for (const e of evs) {
      for (const f of FRONTS) {
        const A = side(f.a, f.b), B = side(f.b, f.a);
        const x = t.get(f.name)!;
        if (e.type === "battleStarted") {
          const c = s.provinces[e.province]?.controller ?? "";
          if (B.has(c)) x.startA++;
          else if (A.has(c)) x.startB++;
        } else if (e.type === "battleEnded") {
          const c = s.provinces[e.province]?.controller ?? "";
          if (e.winner === "attackers" && (A.has(c) || B.has(c))) (A.has(c) ? x.endA++ : x.endB++);
        } else if (e.type === "provinceCaptured") {
          if (A.has(e.by) && B.has(e.from)) x.capA++;
          else if (B.has(e.by) && A.has(e.from)) x.capB++;
        } else if (e.type === "unitDestroyed") {
          if (A.has(e.owner)) x.lostA++;
          else if (B.has(e.owner)) x.lostB++;
        }
      }
    }
  }
  if (d % 14 === 0 || d === days) {
    console.log(`\n== ${date()}`);
    for (const f of FRONTS) {
      const A = side(f.a, f.b), B = side(f.b, f.a);
      if (![...A].some((x) => [...B].some((y) => atWar(x, y)))) continue;
      const x = t.get(f.name)!;
      console.log(`  ${f.name}: strider startade av ${f.a}-sidan ${x.startA}, av ${f.b}-sidan ${x.startB}; provinser tagna ${x.capA} / ${x.capB}; divisioner förlorade ${x.lostA} / ${x.lostB}`);
      console.log(`    ${f.a}-sidan vid fronten: ${describe(frontUnits(A, B))}`);
      console.log(`    ${f.b}-sidan vid fronten: ${describe(frontUnits(B, A))}`);
    }
    for (const tag of ["USA", "ENG"]) {
      const fleets = Object.values(s.fleets ?? {}).filter((fl) => fl.owner === tag);
      const transports = fleets.filter((fl) => fl.ships.length > 0 && fl.ships.every((sh) => shipTypeOf(s, sh)?.role === "transport"));
      const ops = (s.seaOps ?? []).filter((o) => o.nation === tag);
      console.log(`  ${tag}: ${fleets.length} flottor, varav ${transports.length} transportflottor (${transports.reduce((a, fl) => a + fl.ships.length, 0)} fartyg); sjöoperationer ${ops.map((o) => `${o.kind}→${o.target}:${o.stage}`).join(", ") || "inga"}`);
    }
    t = tally();
  }
}
