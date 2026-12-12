/** Diagnostik: segerpoäng och provinsvärde per nation. Kör: pnpm --filter @otw/data exec tsx src/vpdiag.ts */
import { createInitialState, loadScenario } from "./index.js";
const s = createInitialState(loadScenario(process.argv[2] ?? "world_1939"));
for (const tag of ["GER", "FRA", "ENG", "SOV", "ITA", "JAP", "USA", "POL", "CHI", "HOL", "BEL", "NOR", "YUG", "GRE", "FIN"]) {
  const own = Object.values(s.provinces).filter((p) => p.owner === tag);
  const core = own.filter((p) => !p.colonial), col = own.filter((p) => p.colonial);
  const vp = own.reduce((a, p) => a + (p.victoryPoints ?? 0), 0);
  const v1 = core.length + col.length + vp, v2 = core.length + 0.5 * col.length + vp;
  console.log(tag, `prov ${core.length}+${col.length}kol`, `vp ${vp}`, `värde ${v1} / med kolonier×0.5 ${v2}`, `huvudstad ${(100 * (1 + (s.provinces[s.nations[tag]!.capital!]!.victoryPoints ?? 0)) / v2).toFixed(0)}%`);
}
