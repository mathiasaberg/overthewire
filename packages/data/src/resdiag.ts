/**
 * Råvarudiagnos: per månad och stormakt produktion, import, export, förbrukning och lager.
 * Kör:  pnpm --filter @otw/data exec tsx src/resdiag.ts [dagar] [nationer]
 */
import { HOURS_PER_DAY, dateAt, formatDate, step, RESOURCES } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

const days = Number(process.argv[2] ?? 365);
const tags = (process.argv[3] ?? "GER,ITA,ENG,FRA,SOV,JAP,USA").split(",");
const state = createInitialState(loadScenario("world_1939"));
const f = (v: number) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
for (let d = 1; d <= days; d++) {
  for (let h = 0; h < HOURS_PER_DAY; h++) step(state);
  if (d % 30 !== 0) continue;
  console.log(`== ${formatDate(dateAt(state.startDate, state.tick)).slice(0, 10)}`);
  for (const t of tags) {
    const e = state.economy[t];
    if (!e || state.capitulated.includes(t)) continue;
    const parts = RESOURCES.map((r) => {
      const imp = (state.trades ?? []).filter((x) => x.importer === t && x.resource === r).reduce((s, x) => s + (x.delivered ?? x.amount), 0);
      const exp = (state.trades ?? []).filter((x) => x.exporter === t && x.resource === r).reduce((s, x) => s + (x.delivered ?? x.amount), 0);
      return `${r} p${f(e.resProduced?.[r] ?? 0)} +${f(imp)} -${f(exp)} u${f(e.resUsed?.[r] ?? 0)} s${f(e.stock?.[r] ?? 0)}`;
    });
    console.log(`${t} IC ${f(e.icBase ?? e.ic)} x${Math.round((e.industryFactor ?? 1) * 100)}% | ${parts.join(" | ")}`);
  }
}
