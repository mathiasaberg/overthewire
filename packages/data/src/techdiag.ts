/**
 * Diagnostik för forskningen: kör World 1939 med bara AI och skriver ut vad stormakterna forskat,
 * vilka skolor de valt och hur många enheter som väntar på uppgradering.
 * Kör:  pnpm --filter @otw/data exec tsx src/techdiag.ts [dagar]
 */
import { exclusiveRoot, nationModel, step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario("world_1939"));
const days = Number(process.argv[2] ?? 365);
for (let h = 0; h < days * 24; h++) step(s);
for (const tag of ["GER", "ENG", "FRA", "SOV", "USA", "ITA", "JAP"]) {
  const r = s.research?.[tag];
  if (!r) continue;
  const schools = r.done.map((id) => s.technologies![id]!).filter((t) => t.exclusive).map((t) => t.name);
  const e = s.economy?.[tag];
  console.log(
    tag,
    `klara ${r.done.length}`,
    `aktiva ${r.active.map((id) => s.technologies![id]!.name).join(", ")}`,
    `skolor: ${schools.join(", ")}`,
    `infanteri nivå ${nationModel(s, tag, "infantry")}`,
    `uppgraderar ${e?.upgradeIc ?? 0} IC (${e?.upgradeWaiting ?? 0} väntar)`,
  );
}
void exclusiveRoot;
