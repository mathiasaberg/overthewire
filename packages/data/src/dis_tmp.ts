import { step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario("world_1939"));
const T = ["GER", "ENG", "FRA", "SOV", "ITA", "POL", "CHI", "JAP", "FIN", "USA"];
for (let d = 1; d <= 300; d++) {
  for (let i = 0; i < 24; i++) step(s);
  if (d % 30 === 0) {
    const unrest = Object.values(s.provinces).filter((p) => p.unrest).length;
    const res = Object.values(s.provinces).filter((p) => (p.resistance ?? 0) > 0);
    const avgRes = res.length ? res.reduce((a, p) => a + p.resistance!, 0) / res.length : 0;
    console.log(`day ${d}`, T.map((t) => `${t}:${s.economy?.[t]?.dissent ?? "x"}`).join(" "), `unrest ${unrest} occ ${res.length} res ${avgRes.toFixed(1)}`);
  }
}
for (const t of ["GER", "FRA", "CHI", "ENG"]) console.log(t, JSON.stringify(s.economy?.[t]?.dissentDrivers), s.economy?.[t]?.consumerGoods, s.economy?.[t]?.consumerNeed);
