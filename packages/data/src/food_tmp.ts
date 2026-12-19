import { step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario("world_1939"));
for (let d = 1; d <= 120; d++) {
  for (let i = 0; i < 24; i++) step(s);
  if (d % 60 === 0) {
    console.log("day", d);
    for (const t of ["ENG", "GER", "ITA", "JAP", "HOL", "BEL", "NOR", "SWI", "GRE", "SWE", "FIN"]) {
      const e = s.economy?.[t];
      if (!e) { console.log(" ", t, "gone"); continue; }
      const imp = (s.trades ?? []).filter((x: any) => x.importer === t && x.resource === "food").reduce((a: number, x: any) => a + x.amount, 0);
      console.log(" ", t, "need", e.foodNeed, "prod", e.resProduced?.food, "imp", Math.round(imp), "stock", Math.round(e.stock?.food ?? 0), "f", e.foodFactor);
    }
  }
}
