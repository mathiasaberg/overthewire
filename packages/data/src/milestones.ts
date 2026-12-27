/**
 * Historiska hållpunkter (plan/design-ai.md § 2): en provkörning med bara AI mäts mot
 * milestones/<scenario>.yaml. Används efter varje AI-steg för att balansera löpande.
 * Kör:  pnpm --filter @otw/data milestones [scenario-id] [dagar] [frön, t.ex. 1,2,3]
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { HOURS_PER_DAY, dateAt, formatDate, step } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

type Window = [string, string];
interface Milestone {
  id: string;
  text: string;
  capitulated?: { nation: string; window: Window };
  taken?: { province: string; by: string[]; window: Window };
  held?: { province: string; by: string[]; until: string };
  event?: { id: string; option?: string; window: Window };
  count?: { occupier: string; owner: string; date: string; min?: number; max?: number };
}

const id = process.argv[2] ?? "world_1939";
const days = Number(process.argv[3] ?? 900);
const seeds = (process.argv[4] ?? "").split(",").filter(Boolean).map(Number);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const milestones = (parse(readFileSync(join(root, "milestones", `${id}.yaml`), "utf8")) as Milestone[]).map((m) => ({
  ...m,
  // YAML läser datum som Date: tillbaka till text.
  ...JSON.parse(JSON.stringify(m, (_, v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))),
}));

const loaded = loadScenario(id);
const results = new Map<string, { pass: number; notes: string[] }>();
for (const seed of seeds.length ? seeds : [0]) {
  const state = createInitialState(loaded);
  if (seed) state.rngState = seed;
  const startOwner = new Map(Object.values(state.provinces).map((p) => [p.id, p.owner]));
  const firstTaken = new Map<string, string>();
  const lost = new Map<string, string>();
  const capitulated = new Map<string, string>();
  const eventDate = new Map<string, string>();
  const counts = new Map<string, number>();
  const date = () => formatDate(dateAt(state.startDate, state.tick)).slice(0, 10);
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < HOURS_PER_DAY; h++) {
      for (const e of step(state)) {
        if ((e.type === "capitulated" || e.type === "nationAnnexed") && !capitulated.has(e.nation)) capitulated.set(e.nation, date());
        if (e.type === "eventResolved") eventDate.set(`${e.eventId}:${e.option}`, eventDate.get(`${e.eventId}:${e.option}`) ?? date()), eventDate.set(e.eventId, eventDate.get(e.eventId) ?? date());
      }
    }
    const today = date();
    for (const m of milestones) {
      if (m.taken && !firstTaken.has(m.id) && m.taken.by.includes(state.provinces[m.taken.province]?.controller ?? "")) firstTaken.set(m.id, today);
      if (m.held && !lost.has(m.id) && today <= m.held.until && !m.held.by.includes(state.provinces[m.held.province]?.controller ?? "")) lost.set(m.id, today);
      if (m.count && today === m.count.date) {
        counts.set(m.id, Object.values(state.provinces).filter((p) => startOwner.get(p.id) === m.count!.owner && p.controller === m.count!.occupier).length);
      }
    }
  }
  const end = date();
  for (const m of milestones) {
    let ok = false, note = "";
    const inWin = (d: string | undefined, w: Window) => !!d && d >= w[0] && d <= w[1];
    if (m.capitulated) {
      const d = capitulated.get(m.capitulated.nation);
      ok = inWin(d, m.capitulated.window);
      note = d ?? `not by ${end}`;
    } else if (m.taken) {
      const d = firstTaken.get(m.id);
      ok = inWin(d, m.taken.window);
      note = d ?? `not by ${end}`;
    } else if (m.held) {
      const d = lost.get(m.id);
      ok = !d && end >= m.held.until;
      note = d ? `lost ${d}` : end >= m.held.until ? "held" : `held (run ended ${end})`;
    } else if (m.event) {
      const d = eventDate.get(m.event.option ? `${m.event.id}:${m.event.option}` : m.event.id);
      ok = inWin(d, m.event.window);
      note = d ?? `not by ${end}`;
    } else if (m.count) {
      const n = counts.get(m.id);
      ok = n !== undefined && (m.count.min === undefined || n >= m.count.min) && (m.count.max === undefined || n <= m.count.max);
      note = n === undefined ? `run ended ${end}` : `${n}`;
    }
    const r = results.get(m.id) ?? { pass: 0, notes: [] };
    if (ok) r.pass++;
    r.notes.push(`${ok ? "✓" : "✗"} ${note}`);
    results.set(m.id, r);
  }
}
const runs = seeds.length || 1;
let total = 0;
for (const m of milestones) {
  const r = results.get(m.id)!;
  total += r.pass;
  console.log(`${r.pass === runs ? "✓" : r.pass === 0 ? "✗" : "~"} ${m.text.padEnd(40)} ${r.pass}/${runs}  ${r.notes.join("  ")}`);
}
console.log(`Uppfyllt: ${total} av ${milestones.length * runs} (${Math.round((100 * total) / (milestones.length * runs))} %)`);
