/**
 * Historiska hållpunkter (plan/design-ai.md § 2, plan/design-balans.md § 1): en provkörning med
 * bara AI mäts mot milestones/<scenario>.yaml.
 *
 * Kör:  pnpm --filter @otw/data milestones [scenario-id] [dagar|auto] [frön, t.ex. 0,2,3,4,5]
 *         [--jobs N] [--from ÅÅÅÅ-MM-DD] [--refresh]
 *
 * - **auto** (standard): körningen slutar när alla hållpunkter är avgjorda (sista fönstret).
 * - **--jobs N** (standard 2): fröna körs i N parallella processer.
 * - **--from DATUM**: börjar från ett sparat läge (snapshots/<scenario>-<datum>-<frö>.json, med
 *   det som hänt före datumet). Finns det inte körs scenariot dit och läget sparas. För experiment
 *   som bara ändrar det som händer efter datumet (t.ex. Barbarossa från 1941-06-20); en varning
 *   skrivs om koden har ändrats sedan läget sparades, och de statiska definitionerna (events,
 *   enhets-, fartygs- och flygtyper, tekniker) byts då till de aktuella. **--refresh** sparar om.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { HOURS_PER_DAY, dateAt, formatDate, step, type GameState } from "@otw/sim";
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
interface Outcome {
  ok: boolean;
  note: string;
}
/** Det som spåras under körningen (sparas med läget). */
interface Tracking {
  startOwner: [string, string][];
  firstTaken: [string, string][];
  lost: [string, string][];
  capitulated: [string, string][];
  eventDate: [string, string][];
  counts: [string, number][];
}

// --- Argument -------------------------------------------------------------------------------
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, v !== undefined && !v.startsWith("--") ? 2 : 1);
  return v !== undefined && !v.startsWith("--") ? v : "";
};
const workerSeed = flag("--worker");
const jobs = Number(flag("--jobs") ?? 2);
const from = flag("--from");
const refresh = flag("--refresh") !== undefined;
const id = args[0] ?? "world_1939";
const daysArg = args[1] ?? "auto";
const seeds = (args[2] ?? "0").split(",").filter(Boolean).map(Number);

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const milestones = (parse(readFileSync(join(root, "milestones", `${id}.yaml`), "utf8")) as Milestone[]).map((m) => ({
  ...m,
  // YAML läser datum som Date: tillbaka till text.
  ...JSON.parse(JSON.stringify(m, (_, v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))),
})) as Milestone[];

/** Sista dagen som någon hållpunkt avgörs. */
const decidedBy = milestones
  .map((m) => m.capitulated?.window[1] ?? m.taken?.window[1] ?? m.event?.window[1] ?? m.held?.until ?? m.count?.date ?? "")
  .sort()
  .at(-1)!;

/** Fingeravtryck av koden och datat som simuleringen bygger på (varning för gamla lägen). */
function fingerprint(): string {
  const h = createHash("sha1");
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (name !== "node_modules" && name !== "snapshots" && name !== "src") walk(p);
      } else if (/\.(ts|json|ya?ml)$/.test(name)) h.update(name).update(readFileSync(p));
    }
  };
  walk(join(root, "..", "sim", "src"));
  walk(join(root, "scenarios"));
  for (const name of readdirSync(root).sort()) if (/\.(json|ya?ml)$/.test(name)) h.update(name).update(readFileSync(join(root, name)));
  if (existsSync(join(root, "events"))) walk(join(root, "events"));
  return h.digest("hex").slice(0, 12);
}

// --- En körning (ett frö) -------------------------------------------------------------------
function runSeed(seed: number): { outcomes: Record<string, Outcome>; seconds: number; note: string } {
  const t0 = performance.now();
  let state: GameState;
  let tr: Tracking;
  let note = "";
  const snapFile = from ? join(root, "snapshots", `${id}-${from}-${seed}.json`) : "";
  if (from && existsSync(snapFile) && !refresh) {
    const snap = JSON.parse(readFileSync(snapFile, "utf8")) as { state: GameState; tracking: Tracking; fingerprint: string };
    state = snap.state;
    tr = snap.tracking;
    if (snap.fingerprint !== fingerprint()) {
      note = `läget från ${from} sparades med annan kod (de statiska definitionerna är aktuella)`;
      // Definitionerna (events, enhets-, fartygs- och flygtyper, tekniker) ligger i läget: byt till
      // de aktuella, så att en ändring i datat efter datumet verkligen prövas.
      const fresh = createInitialState(loadScenario(id));
      state.events = fresh.events;
      state.unitTypes = fresh.unitTypes;
      state.brigadeTypes = fresh.brigadeTypes;
      state.shipTypes = fresh.shipTypes;
      state.airTypes = fresh.airTypes;
      state.technologies = fresh.technologies;
    }
  } else {
    state = createInitialState(loadScenario(id));
    if (seed) state.rngState = seed;
    tr = { startOwner: Object.values(state.provinces).map((p) => [p.id, p.owner]), firstTaken: [], lost: [], capitulated: [], eventDate: [], counts: [] };
  }
  const startOwner = new Map(tr.startOwner);
  const firstTaken = new Map(tr.firstTaken);
  const lost = new Map(tr.lost);
  const capitulated = new Map(tr.capitulated);
  const eventDate = new Map(tr.eventDate);
  const counts = new Map(tr.counts);
  const date = () => formatDate(dateAt(state.startDate, state.tick)).slice(0, 10);
  const save = () => {
    mkdirSync(join(root, "snapshots"), { recursive: true });
    const tracking: Tracking = { startOwner: tr.startOwner, firstTaken: [...firstTaken], lost: [...lost], capitulated: [...capitulated], eventDate: [...eventDate], counts: [...counts] };
    writeFileSync(snapFile, JSON.stringify({ scenarioId: id, seed, date: from, fingerprint: fingerprint(), tracking, state }));
  };
  const maxDays = daysArg === "auto" ? Infinity : Number(daysArg);
  let saved = !from || (existsSync(snapFile) && !refresh);
  for (let d = 0; d < maxDays; d++) {
    if (!saved && date() >= from!) {
      save();
      saved = true;
    }
    if (daysArg === "auto" && date() > decidedBy) break;
    for (let h = 0; h < HOURS_PER_DAY; h++) {
      for (const e of step(state)) {
        if ((e.type === "capitulated" || e.type === "nationAnnexed") && !capitulated.has(e.nation)) capitulated.set(e.nation, date());
        if (e.type === "eventResolved") {
          if (!eventDate.has(`${e.eventId}:${e.option}`)) eventDate.set(`${e.eventId}:${e.option}`, date());
          if (!eventDate.has(e.eventId)) eventDate.set(e.eventId, date());
        }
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
  const outcomes: Record<string, Outcome> = {};
  const inWin = (d: string | undefined, w: Window) => !!d && d >= w[0] && d <= w[1];
  for (const m of milestones) {
    let ok = false, n = "";
    if (m.capitulated) {
      const d = capitulated.get(m.capitulated.nation);
      ok = inWin(d, m.capitulated.window);
      n = d ?? `not by ${end}`;
    } else if (m.taken) {
      const d = firstTaken.get(m.id);
      ok = inWin(d, m.taken.window);
      n = d ?? `not by ${end}`;
    } else if (m.held) {
      const d = lost.get(m.id);
      ok = !d && end >= m.held.until;
      n = d ? `lost ${d}` : end >= m.held.until ? "held" : `held (run ended ${end})`;
    } else if (m.event) {
      const d = eventDate.get(m.event.option ? `${m.event.id}:${m.event.option}` : m.event.id);
      ok = inWin(d, m.event.window);
      n = d ?? `not by ${end}`;
    } else if (m.count) {
      const c = counts.get(m.id);
      ok = c !== undefined && (m.count.min === undefined || c >= m.count.min) && (m.count.max === undefined || c <= m.count.max);
      n = c === undefined ? `run ended ${end}` : `${c}`;
    }
    outcomes[m.id] = { ok, note: n };
  }
  return { outcomes, seconds: (performance.now() - t0) / 1000, note };
}

// --- Arbetare eller ledare --------------------------------------------------------------------
if (workerSeed !== undefined) {
  process.stdout.write(JSON.stringify(runSeed(Number(workerSeed))) + "\n");
} else {
  const script = fileURLToPath(import.meta.url);
  const passOn = [id, daysArg, "0", ...(from ? ["--from", from] : []), ...(refresh ? ["--refresh"] : [])];
  const runOne = (seed: number) =>
    new Promise<ReturnType<typeof runSeed>>((resolve, reject) => {
      const child = spawn(process.execPath, [...process.execArgv, script, ...passOn, "--worker", String(seed)], { stdio: ["ignore", "pipe", "inherit"] });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("exit", (code) => {
        const line = out.trim().split("\n").at(-1) ?? "";
        if (code === 0 && line.startsWith("{")) resolve(JSON.parse(line));
        else reject(new Error(`frö ${seed} avbröts (kod ${code})`));
      });
    });
  const t0 = performance.now();
  const results = new Map<number, ReturnType<typeof runSeed>>();
  const queue = [...seeds];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs, seeds.length)) }, async () => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift()) results.set(s, await runOne(s));
    }),
  );
  let total = 0;
  for (const m of milestones) {
    const rs = seeds.map((s) => results.get(s)!.outcomes[m.id]!);
    const pass = rs.filter((r) => r.ok).length;
    total += pass;
    console.log(`${pass === seeds.length ? "✓" : pass === 0 ? "✗" : "~"} ${m.text.padEnd(40)} ${pass}/${seeds.length}  ${rs.map((r) => `${r.ok ? "✓" : "✗"} ${r.note}`).join("  ")}`);
  }
  for (const s of seeds) if (results.get(s)!.note) console.log(`Obs (frö ${s}): ${results.get(s)!.note}`);
  console.log(`Uppfyllt: ${total} av ${milestones.length * seeds.length} (${Math.round((100 * total) / (milestones.length * seeds.length))} %)`);
  console.log(`Tid: ${((performance.now() - t0) / 60000).toFixed(1)} min (frön ${seeds.map((s) => `${s}: ${(results.get(s)!.seconds / 60).toFixed(1)}`).join(", ")} min)`);
}
