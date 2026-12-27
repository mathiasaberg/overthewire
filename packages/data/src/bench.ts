/**
 * Prestanda och utfall i ett scenario utan mänskliga spelare (alla styrs av AI).
 * Kör:  pnpm --filter @otw/data bench [scenario-id] [dagar]
 */
import { HOURS_PER_DAY, dateAt, formatDate, step, type SimEvent } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

const id = process.argv[2] ?? "world_1939";
const days = Number(process.argv[3] ?? 60);
const t0 = performance.now();
const state = createInitialState(loadScenario(id));
// SEED=n provkör med ett annat slumpfrö (standard: scenariots).
if (process.env.SEED) state.rngState = Number(process.env.SEED) | 0;
console.log(`Laddat ${id} på ${Math.round(performance.now() - t0)} ms: ${Object.keys(state.units).length} enheter`);

const dayTimes: number[] = [];
const log: string[] = [];
const destroyed: Record<string, number> = {};
for (let d = 0; d < days; d++) {
  const t = performance.now();
  const events: SimEvent[] = [];
  for (let h = 0; h < HOURS_PER_DAY; h++) events.push(...step(state));
  dayTimes.push(performance.now() - t);
  const date = formatDate(dateAt(state.startDate, state.tick)).slice(0, 10);
  for (const e of events) {
    if (e.type === "unitDestroyed") {
      const k = `${e.owner}${e.encircled ? " (utan försörjning)" : ""}`;
      destroyed[k] = (destroyed[k] ?? 0) + 1;
    }
    if (e.type === "warDeclared" || e.type === "nationAnnexed" || e.type === "capitulated" || e.type === "peaceSigned" || e.type === "eventResolved") {
      log.push(`${date} ${JSON.stringify(e)}`);
    }
  }
}
const sorted = [...dayTimes].sort((a, b) => a - b);
const avg = dayTimes.reduce((a, b) => a + b, 0) / dayTimes.length;
console.log(`Per speldag: snitt ${avg.toFixed(1)} ms, median ${sorted[sorted.length >> 1]!.toFixed(1)} ms, max ${sorted[sorted.length - 1]!.toFixed(1)} ms`);
for (const l of log) console.log(l);
const owners: Record<string, number> = {};
for (const p of Object.values(state.provinces)) if (p.owner !== p.controller) owners[`${p.controller} i ${p.owner}`] = (owners[`${p.controller} i ${p.owner}`] ?? 0) + 1;
console.log("Ockuperat:", Object.entries(owners).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
console.log("Krig:", state.wars.map((w) => w.join("–")).join(", "), "| Kapitulerade:", state.capitulated.join(", "));
console.log("Förintade:", Object.entries(destroyed).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
const count: Record<string, number> = {};
for (const u of Object.values(state.units)) count[u.owner] = (count[u.owner] ?? 0) + 1;
console.log("Enheter:", ["GER", "POL", "SOV", "FRA", "ENG", "JAP", "CHI"].map((t) => `${t} ${count[t] ?? 0}`).join(", "));
console.log(
  "Förnödenheter:",
  ["GER", "SOV", "FRA", "ENG", "ITA", "JAP", "CHI"].map((t) => {
    const e = state.economy[t];
    return e ? `${t} lager ${Math.round(e.supplies ?? 0)}, IC ${e.supplyProduced}/${e.ic}, andel ${Math.round((e.supplyFactor ?? 1) * 100)} %` : `${t} –`;
  }).join("; "),
);
console.log(
  "Råvaror (IC-faktor, olja):",
  ["GER", "SOV", "FRA", "ENG", "ITA", "JAP", "USA", "CHI"].map((t) => {
    const e = state.economy[t];
    return e ? `${t} ${Math.round((e.industryFactor ?? 1) * 100)} %/${Math.round((e.oilFactor ?? 1) * 100)} % (${Object.entries(e.stock ?? {}).map(([r, v]) => `${r} ${Math.round(v ?? 0)}`).join(" ")})` : `${t} –`;
  }).join("; "),
);
const trades = state.trades ?? [];
console.log(`Handel: ${trades.length} avtal`);
for (const t of trades.filter((x) => ["GER", "ITA", "JAP", "ENG", "FRA", "USA"].includes(x.importer))) {
  console.log(`  ${t.exporter} → ${t.importer} ${t.amount} ${t.resource}/d för ${t.price} IC`);
}
console.log(
  "Arbetskraft (tusental):",
  ["GER", "SOV", "FRA", "ENG", "ITA", "JAP", "CHI"].map((t) => {
    const e = state.economy[t];
    return e ? `${t} ${Math.round(e.manpower ?? 0)} (${e.mobilization}, påfyllning ${Math.round((e.manpowerFunding ?? 1) * 100)} %)` : `${t} –`;
  }).join(", "),
);
console.log(
  "Forskning (färdiga, aktiva, IC):",
  ["GER", "SOV", "FRA", "ENG", "ITA", "JAP", "USA", "CHI"].map((t) => {
    const r = state.research?.[t];
    return r ? `${t} ${r.done.length} (${r.active.length} aktiva, ${r.icSpent ?? 0} IC)` : `${t} –`;
  }).join(", "),
);
