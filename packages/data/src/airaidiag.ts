/**
 * Diagnostik för flyg-AI:n: kör World 1939 med bara AI i N dagar och skriver ut uppdrag per
 * nation och typ, luftstrider, nedskjutna flottiljer, sänkta fartyg och bombskador.
 * Kör:  pnpm --filter @otw/data exec tsx src/airaidiag.ts [dagar]
 */
import { step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario("world_1939"));
const days = Number(process.argv[2] ?? 60);
const missions: Record<string, number> = {};
const counts: Record<string, number> = {};
const t0 = performance.now();
const seen = new Set<unknown>();
let combats = 0;
for (let h = 0; h < days * 24; h++) {
  for (const e of step(s)) {
    if (e.type === "wingShotDown" || e.type === "shipSunk" || e.type === "wingDeployed") {
      counts[e.type] = (counts[e.type] ?? 0) + 1;
      if (e.type !== "wingDeployed") console.log(new Date(Date.UTC(1939, 8, 1) + s.tick * 3600e3).toISOString().slice(0, 10), e.type, e.owner, e.name);
    }
  }
  for (const r of s.airLog ?? []) if (!seen.has(r)) {
    seen.add(r);
    if (r.sides.length > 1) combats++;
  }
  if (s.tick % 4 === 0) for (const w of Object.values(s.wings ?? {})) if (w.mission) missions[`${w.owner} ${w.mission.type}`] = (missions[`${w.owner} ${w.mission.type}`] ?? 0) + 1;
}
console.log(counts, ((performance.now() - t0) / days).toFixed(0), "ms/dag");
console.log(Object.entries(missions).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${k}: ${v}`).join("\n"));
console.log("luftstrider", combats);
const bombed = Object.values(s.provinces).filter((p) => p.bombed).map((p) => `${p.name} ${Math.round(p.bombed! * 100)}%`);
console.log("bombskador:", bombed.join(", "));
const byOwner: Record<string, number> = {};
for (const w of Object.values(s.wings ?? {})) byOwner[w.owner] = (byOwner[w.owner] ?? 0) + 1;
console.log("flottiljer:", JSON.stringify(byOwner));
