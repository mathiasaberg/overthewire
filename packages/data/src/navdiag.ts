/**
 * Diagnostik för den marina AI:n: kör World 1939 i N dagar och skriver ut sjöslag,
 * sänkningar, flottor till sjöss och handelsförluster.
 * Kör:  pnpm --filter @otw/data exec tsx src/navdiag.ts [dagar]
 */
import { step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario("world_1939"));
const days = Number(process.argv[2] ?? 120);
const counts: Record<string, number> = {};
const t0 = performance.now();
for (let h = 0; h < days * 24; h++) {
  for (const e of step(s)) {
    if (["seaBattleStarted", "seaBattleEnded", "shipSunk", "fleetRetreated", "shipLaunched"].includes(e.type)) {
      counts[e.type] = (counts[e.type] ?? 0) + 1;
      if (e.type === "shipSunk") console.log(new Date(Date.UTC(1939, 8, 1) + s.tick * 3600e3).toISOString().slice(0, 10), "SUNK", e.owner, e.name, s.seaZones?.[e.zone]?.name);
      if (e.type === "seaBattleEnded") console.log(new Date(Date.UTC(1939, 8, 1) + s.tick * 3600e3).toISOString().slice(0, 10), "BATTLE", e.attacker, "vs", e.defender, s.seaZones?.[e.zone]?.name, e.winner, JSON.stringify(e.sunk));
    }
  }
}
console.log(counts, ((performance.now() - t0) / days).toFixed(0), "ms/dag");
for (const f of Object.values(s.fleets!)) if (s.seaZones?.[f.location]) console.log("till sjöss:", f.owner, f.name, f.mission, s.seaZones[f.location]!.name);
for (const t of s.trades ?? []) if (t.lost) console.log("förlust", t.exporter, "->", t.importer, t.resource, t.lost);
