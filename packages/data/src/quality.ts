/**
 * Truppernas kvalitet per nation (plan/design-krigsekonomi.md): ett stridsindex för en
 * infanteri- och en pansardivision med nationens tekniker och doktriner, erfarenhet (förbanden
 * som finns och utbildningen för nya), modifierare (utrensningarna) och den fasta kvalitetsfaktorn
 * om scenariot har en. Jämförs med Tyskland.
 *
 * Kör:  pnpm --filter @otw/data quality [scenario-id] [snapshot-fil]
 *
 * Index = √(mjuk attack × försvar) × √(organisation / 60) × kvalitet × modifierare × erfarenhet.
 */
import { readFileSync } from "node:fs";
import { EXPERIENCE_MAX_BONUS, modifierFactor, statsOf, trainingOf, type GameState, type NationTag } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

const id = process.argv[2] ?? "world_1939";
const snap = process.argv[3];
const s: GameState = snap ? (JSON.parse(readFileSync(snap, "utf8")) as { state: GameState }).state : createInitialState(loadScenario(id));
const TAGS: NationTag[] = ["GER", "ENG", "FRA", "USA", "SOV", "ITA", "JAP", "CHI", "POL", "FIN"];

function index(tag: NationTag, type: string, exp: number): number | undefined {
  if (!s.unitTypes[type]) return undefined;
  const st = statsOf(s, { owner: tag, type });
  const q = s.nations[tag]?.quality ?? 1;
  return Math.sqrt(st.softAttack * st.defense) * Math.sqrt(st.maxOrg / 60) * q * modifierFactor(s, tag, "landCombat") * (1 + (EXPERIENCE_MAX_BONUS * exp) / 100);
}

const rows = TAGS.filter((t) => s.nations[t]).map((t) => {
  const us = Object.values(s.units).filter((u) => u.owner === t);
  const exp = us.reduce((a, u) => a + (u.experience ?? 0), 0) / Math.max(1, us.length);
  const train = trainingOf(s, t);
  return { t, exp, train, inf: index(t, "infantry", exp), infNew: index(t, "infantry", train), arm: index(t, "armor", exp), q: s.nations[t]?.quality ?? 1, mod: modifierFactor(s, t, "landCombat") };
});
const ger = rows.find((r) => r.t === "GER")!;
const rel = (x: number | undefined, base: number | undefined) => (x && base ? (x / base).toFixed(2) : "–");
console.log(`${id}${snap ? ` (${snap})` : ""}: index relativt Tysklands förband`);
console.log("     infanteri  nya inf.  pansar   erfarenhet  utbildning  kvalitet  modifierare");
for (const r of rows) {
  console.log(
    `${r.t.padEnd(4)} ${rel(r.inf, ger.inf).padStart(9)} ${rel(r.infNew, ger.inf).padStart(9)} ${rel(r.arm, ger.arm).padStart(7)} ${r.exp.toFixed(0).padStart(11)} ${String(r.train).padStart(11)} ${String(r.q).padStart(9)} ${r.mod.toFixed(2).padStart(12)}`,
  );
}
