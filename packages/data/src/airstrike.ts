/**
 * Diagnostik för bombarnas verkan (flyget steg 3): markstöd, förbindelser, strategisk bombning,
 * flygbasanfall och sjöanfall i World 1939, med loggen över verkan.
 * Kör:  pnpm --filter @otw/data exec tsx src/airstrike.ts [mål för strategisk bombning]
 */
import { createInitialState, loadScenario } from "./index.js";
import { applyOrder, step, supplyAt, battleReport } from "@otw/sim";
const s = createInitialState(loadScenario("world_1939"));
const W = Object.values(s.wings ?? {});
const find = (n: string) => W.find((x) => x.name === n)!;
for (let h = 0; h < 72; h++) step(s);
const battle = Object.values(s.battles).find((b) => b.attackers.some((id) => s.units[id]?.owner === "GER"))!;
console.log("battle", battle.province, "airbases POL", Object.values(s.provinces).filter(p=>p.airBase&&p.controller==="POL").map(p=>p.id));
const polFleet = Object.values(s.fleets ?? {}).filter((f) => f.owner === "POL").map((f) => f.location + ":" + f.ships.length);
console.log("pol fleets", polFleet);
const ruhr = Object.values(s.provinces).filter((p) => (p.aa ?? 0) >= 4 && p.owner === "GER").map((p) => p.id);
console.log("ger aa", ruhr);
const o = (tag: string, wing: string, mission: string, target: string, days = 3) =>
  console.log(wing, mission, target, JSON.stringify(applyOrder(s, tag, { type: "airMission", wingId: find(wing).id, mission, target, days } as never)));
o("GER", "Sturzkampfgeschwader 2", "ground_support", battle.province);
const polProv = Object.values(s.provinces).find((p) => p.controller === "POL" && Object.values(s.units).some((u) => u.location === p.id && u.owner === "POL") && p.neighbors.some((n) => s.provinces[n]?.controller === "GER"))!;
o("GER", "Kampfgeschwader 4", "interdiction", polProv.id);
o("ENG", "No. 3 Group", "strategic_bombing", process.argv[2] ?? ruhr[1]!);
const pab = Object.values(s.provinces).find((p) => p.airBase && p.controller === "POL")!;
o("GER", "Kampfgeschwader 1", "airbase_strike", pab.id);
const pf = Object.values(s.fleets ?? {}).find((f) => f.owner === "POL" && f.ships.length)!;
o("GER", "Küstenfliegergruppe 506", "naval_strike", pf.location);
const pu = Object.values(s.units).find((u) => u.location === polProv.id && u.owner === "POL")!;
console.log("pol supply before", supplyAt(s, pu));
for (let h = 0; h < 48; h++) {
  for (const e of step(s)) if (e.type === "shipSunk" || e.type === "airMissionEnded" || e.type === "wingShotDown") console.log(s.tick, JSON.stringify(e));
  if (h === 5) {
    const b = s.battles[battle.province];
    if (b) { const r = battleReport(s, b); console.log("battle air", r.attackers.air, r.defenders.air, "fire", r.attackers.fire); }
    if (s.units[pu.id]) console.log("pol supply after", supplyAt(s, s.units[pu.id]!), JSON.stringify(s.interdiction?.[polProv.id]));
  }
}
for (const r of s.airLog ?? []) if (r.strikes) for (const x of r.strikes) console.log(r.tick, r.place, x.wing, x.text);
