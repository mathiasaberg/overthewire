/**
 * Diagnostik för luftstrid: tysk jakt och bombare mot polsk jakt över Poznań i tre dygn.
 * Kör:  pnpm --filter @otw/data exec tsx src/airdiag.ts
 */
// Diagnos: tysk jakt + bombare över Poznań mot polsk jakt, skriver ut luftstridsloggen.
import { createInitialState, loadScenario } from "./index.js";
import { applyOrder, step } from "@otw/sim";
const s = createInitialState(loadScenario("world_1939"));
const w = Object.values(s.wings ?? {});
const pol = w.find((x) => x.owner === "POL" && x.type === "fighter")!;
const jg = w.find((x) => x.owner === "GER" && x.name.startsWith("Jagdgeschwader 2"))!;
const kg = w.find((x) => x.name === "Kampfgeschwader 2")!;
for (const [tag, o] of [["GER", { type: "airMission", wingId: jg.id, mission: "air_superiority", target: "poznan", days: 5 }], ["GER", { type: "airMission", wingId: kg.id, mission: "ground_support", target: "poznan", days: 5 }], ["POL", { type: "airMission", wingId: pol.id, mission: "intercept", target: "poznan", days: 5 }]] as const)
  console.log(applyOrder(s, tag, o as never));
for (let i = 0; i < 24 * 3; i++) step(s);
for (const r of s.airLog ?? []) console.log(r.tick, r.place, r.aa ?? "", JSON.stringify(r.sides.map((x) => [x.tag, x.wings.map((y) => `${y.name}:${y.loss}${y.shotDown ? "X" : ""}`)])));
