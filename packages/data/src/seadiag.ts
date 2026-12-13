/**
 * Diagnostik för sjöslag: ställer två flottor i samma havszon och skriver ut slaget.
 * Kör:  pnpm --filter @otw/data exec tsx src/seadiag.ts [flotta-A] [flotta-B] [timmar]
 */
import { addWar, step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

const state = createInitialState(loadScenario("world_1939"));
const byName = (n: string) => Object.values(state.fleets ?? {}).find((f) => f.name === n);
const a = byName(process.argv[2] ?? "Home Fleet");
const b = byName(process.argv[3] ?? "Flottenkommando");
const hours = Number(process.argv[4] ?? 72);
if (!a || !b) {
  console.log("Flottor:", Object.values(state.fleets ?? {}).map((f) => `${f.owner}: ${f.name}`).join(" | "));
  process.exit(1);
}
const zone = state.provinces[b.location]?.seaZones?.[0] ?? b.location;
a.location = b.location = zone;
addWar(state, a.owner, b.owner);
const show = () =>
  [a, b].map((f) => `${f.owner} ${f.name}: ` + (state.fleets?.[f.id] ? f.ships.map((s) => `${s.name} ${Math.round(s.strength)}%/${Math.round(s.org)}`).join(", ") : "sänkt")).join("\n");
console.log(`Zon ${state.seaZones?.[zone]?.name}\n${show()}`);
for (let h = 0; h < hours; h++) {
  for (const e of step(state)) {
    if (e.type === "seaBattleStarted" || e.type === "seaBattleEnded" || e.type === "shipSunk" || e.type === "fleetRetreated") console.log(`h${h}`, JSON.stringify(e));
  }
}
console.log(show());
