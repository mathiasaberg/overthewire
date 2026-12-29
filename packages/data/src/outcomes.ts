/**
 * Utfallsmått (plan/design-spelarbalans.md): provkörningar med bara AI till krigsslutet, mätta som
 * fördelningen av utfall över många frön i stället för historiska datum. Visar vem som faller och
 * när, när stormakterna går i krig med varandra, och styrkekurvor per spelarnation (divisioner,
 * IC, krigsproduktionens del av IC, krigsekonomin, flyg, fartyg och andel av segerpoängen per
 * fraktion).
 *
 * Kör:  pnpm --filter @otw/data outcomes [scenario-id] [slutdatum] [frön, t.ex. 0,1,2,3,4]
 *         [--jobs N] [--from ÅÅÅÅ-MM-DD] [--refresh] [--every månader]
 *
 * - **slutdatum** (standard 1946-01-01). Körningen slutar tidigare om kriget är avgjort: Tyskland
 *   och Japan har fallit, eller Sovjet och Storbritannien.
 * - **--jobs N** (standard 2): fröna körs i N parallella processer.
 * - **--from DATUM**: börjar från ett sparat läge (snapshots/outcomes-<scenario>-<datum>-<frö>.json),
 *   skapas första gången; se milestones.ts. **--refresh** sparar om.
 * - **--every N** (standard 6): styrkorna mäts var N:e månad (den första i månaden).
 * - **--saves KATALOG**: skriver en sparfil vid varje mätning (case-<frö>-<datum>.json, samma format
 *   som serverns sparfiler), så att förloppet kan öppnas i spelet: LOAD=<fil> pnpm dev.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HOURS_PER_DAY, dateAt, formatDate, step, type GameState, type NationTag } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

/** Nationerna som spelare väntas styra. */
const PLAYERS: NationTag[] = ["GER", "ITA", "JAP", "ENG", "USA", "SOV", "FRA", "CHI", "AST"];
/** Kriget är avgjort när alla i någon av grupperna har fallit. */
const DECIDED: NationTag[][] = [["GER", "JAP"], ["SOV", "ENG"]];
/** Par av stormakter vars krig redovisas. */
const PAIRS: [NationTag, NationTag][] = [
  ["GER", "POL"], ["GER", "FRA"], ["GER", "ENG"], ["GER", "SOV"], ["GER", "USA"], ["ITA", "ENG"], ["JAP", "CHI"], ["JAP", "USA"], ["JAP", "ENG"], ["JAP", "SOV"],
];

interface Sample {
  date: string;
  /** Per spelarnation: divisioner, IC, flygflottiljer, fartyg. */
  nations: Record<NationTag, { div: number; ic: number; mil?: number; war?: number; air: number; ships: number }>;
  /** Andel av alla segerpoäng som fraktionen kontrollerar (neutral = utanför fraktion). */
  vp: Record<string, number>;
}
interface Result {
  /** Nation → datum då den föll (kapitulation, annektering eller vapenstillestånd). */
  fell: Record<NationTag, string>;
  /** "A-B" → datum då kriget mellan dem började. */
  wars: Record<string, string>;
  samples: Sample[];
  end: string;
  seconds: number;
  note: string;
}
interface Snapshot {
  state: GameState;
  tracking: { fell: Record<NationTag, string>; wars: Record<string, string>; samples: Sample[] };
  fingerprint: string;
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
const every = Number(flag("--every") ?? 6);
const savesDir = flag("--saves");
const id = args[0] ?? "world_1939";
const endDate = args[1] ?? "1946-01-01";
const seeds = (args[2] ?? "0").split(",").filter(Boolean).map(Number);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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
  return h.digest("hex").slice(0, 12);
}

function sample(state: GameState, date: string): Sample {
  const nations: Sample["nations"] = {};
  for (const t of PLAYERS) {
    const e = state.economy?.[t];
    // IC, krigsproduktionens del (IC minus konsumtionsvaror) och krigsekonomin i procent.
    nations[t] = { div: 0, ic: Math.round(e?.ic ?? 0), mil: Math.round((e?.ic ?? 0) - (e?.consumerGoods ?? 0)), war: Math.round(100 * (e?.warEconomy ?? 1)), air: 0, ships: 0 };
  }
  for (const u of Object.values(state.units)) if (nations[u.owner]) nations[u.owner]!.div++;
  for (const w of Object.values(state.wings ?? {})) if (nations[w.owner]) nations[w.owner]!.air++;
  for (const f of Object.values(state.fleets ?? {})) if (nations[f.owner]) nations[f.owner]!.ships += f.ships.length;
  const factionOf = new Map<NationTag, string>();
  for (const f of state.factions ?? []) for (const m of f.members) factionOf.set(m, f.name);
  const vp: Record<string, number> = {};
  let total = 0;
  for (const p of Object.values(state.provinces)) {
    const v = p.victoryPoints ?? 0;
    if (!v) continue;
    total += v;
    const k = factionOf.get(p.controller) ?? "neutral";
    vp[k] = (vp[k] ?? 0) + v;
  }
  for (const k of Object.keys(vp)) vp[k] = Math.round((100 * vp[k]!) / total);
  return { date, nations, vp };
}

// --- En körning (ett frö) -------------------------------------------------------------------
function runSeed(seed: number): Result {
  const t0 = performance.now();
  let state: GameState;
  let tr: Snapshot["tracking"];
  let note = "";
  const snapFile = from ? join(root, "snapshots", `outcomes-${id}-${from}-${seed}.json`) : "";
  if (from && existsSync(snapFile) && !refresh) {
    const snap = JSON.parse(readFileSync(snapFile, "utf8")) as Snapshot;
    state = snap.state;
    tr = snap.tracking;
    if (snap.fingerprint !== fingerprint()) {
      note = `läget från ${from} sparades med annan kod (de statiska definitionerna är aktuella)`;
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
    tr = { fell: {}, wars: {}, samples: [] };
  }
  const date = () => formatDate(dateAt(state.startDate, state.tick)).slice(0, 10);
  let saved = !from || (existsSync(snapFile) && !refresh);
  const pairKey = (a: NationTag, b: NationTag) => [a, b].sort().join("-");
  const wanted = new Set(PAIRS.map(([a, b]) => pairKey(a, b)));
  if (tr.samples.length === 0) tr.samples.push(sample(state, date()));
  const decided = () => DECIDED.some((g) => g.every((t) => tr.fell[t]));
  const writeCase = () => {
    if (!savesDir) return;
    mkdirSync(savesDir, { recursive: true });
    const save = { version: 1, scenarioId: id, mapId: loadScenario(id).scenario.map, savedAt: new Date().toISOString(), state };
    writeFileSync(join(savesDir, `case-${seed}-${date()}.json`), JSON.stringify(save));
  };
  while (date() < endDate && !decided()) {
    if (!saved && date() >= from!) {
      mkdirSync(join(root, "snapshots"), { recursive: true });
      writeFileSync(snapFile, JSON.stringify({ scenarioId: id, seed, date: from, fingerprint: fingerprint(), tracking: tr, state }));
      saved = true;
    }
    for (let h = 0; h < HOURS_PER_DAY; h++) {
      for (const e of step(state)) {
        if ((e.type === "capitulated" || e.type === "nationAnnexed" || e.type === "armistice") && !tr.fell[e.nation]) tr.fell[e.nation] = date();
        if (e.type === "warDeclared") {
          const k = pairKey(e.attacker, e.defender);
          if (wanted.has(k) && !tr.wars[k]) tr.wars[k] = date();
        }
      }
    }
    const today = date();
    const [y, m, d] = today.split("-").map(Number) as [number, number, number];
    if (d === 1 && (m - 1) % every === 0 && tr.samples.at(-1)!.date !== today) {
      tr.samples.push(sample(state, today));
      writeCase();
    }
    void y;
  }
  const end = date();
  if (tr.samples.at(-1)!.date !== end) tr.samples.push(sample(state, end));
  writeCase();
  return { fell: tr.fell, wars: tr.wars, samples: tr.samples, end, seconds: (performance.now() - t0) / 1000, note };
}

// --- Rapport ----------------------------------------------------------------------------------
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const span = (xs: number[]) => (xs.length === 0 ? "–" : `${median(xs)} (${Math.min(...xs)}–${Math.max(...xs)})`);

function report(results: Map<number, Result>) {
  const rs = seeds.map((s) => results.get(s)!);
  const n = rs.length;
  console.log(`\n== Utfall (${n} frön)`);
  for (const g of DECIDED) {
    const k = rs.filter((r) => g.every((t) => r.fell[t])).length;
    console.log(`  ${g.join(" och ")} har fallit: ${k}/${n}`);
  }
  console.log(`  Slut: ${rs.map((r, i) => `${seeds[i]}: ${r.end}`).join(", ")}`);
  console.log(`\n== Faller (antal frön, datum per frö)`);
  for (const t of PLAYERS) {
    const ds = rs.map((r) => r.fell[t] ?? "–");
    console.log(`  ${t.padEnd(4)} ${String(ds.filter((d) => d !== "–").length).padStart(2)}/${n}  ${ds.join("  ")}`);
  }
  console.log(`\n== Krig börjar (datum per frö)`);
  for (const [a, b] of PAIRS) {
    const k = [a, b].sort().join("-");
    console.log(`  ${`${a}–${b}`.padEnd(8)} ${rs.map((r) => r.wars[k] ?? "–").join("  ")}`);
  }
  console.log(`\n== Styrka per spelarnation: median (min–max) över fröna`);
  const dates = [...new Set(rs.flatMap((r) => r.samples.map((s) => s.date)))].sort();
  const at = (r: Result, d: string) => r.samples.find((s) => s.date === d);
  for (const d of dates) {
    const ss = rs.map((r) => at(r, d)).filter((s): s is Sample => !!s);
    if (ss.length < Math.ceil(n / 2)) continue;
    console.log(`  ${d} (${ss.length} frön)`);
    for (const t of PLAYERS) {
      const v = (f: (x: Sample["nations"][string]) => number) => span(ss.map((s) => f(s.nations[t]!)));
      console.log(
        `    ${t.padEnd(4)} div ${v((x) => x.div).padEnd(16)} IC ${v((x) => x.ic).padEnd(16)} krig ${v((x) => x.mil ?? x.ic).padEnd(16)} omst % ${v((x) => x.war ?? 100).padEnd(14)} flyg ${v((x) => x.air).padEnd(14)} fartyg ${v((x) => x.ships)}`,
      );
    }
    const keys = [...new Set(ss.flatMap((s) => Object.keys(s.vp)))].sort();
    console.log(`    segerpoäng %: ${keys.map((k) => `${k} ${span(ss.map((s) => s.vp[k] ?? 0))}`).join(", ")}`);
  }
}

// --- Arbetare eller ledare --------------------------------------------------------------------
if (workerSeed !== undefined) {
  process.stdout.write(JSON.stringify(runSeed(Number(workerSeed))) + "\n");
} else {
  const script = fileURLToPath(import.meta.url);
  const passOn = [id, endDate, "0", "--every", String(every), ...(from ? ["--from", from] : []), ...(refresh ? ["--refresh"] : []), ...(savesDir ? ["--saves", savesDir] : [])];
  const runOne = (seed: number) =>
    new Promise<Result>((resolve, reject) => {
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
  const results = new Map<number, Result>();
  const queue = [...seeds];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs, seeds.length)) }, async () => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
        results.set(s, await runOne(s));
        // Delresultat sparas så att en avbruten körning inte går förlorad.
        writeFileSync(join(root, "snapshots", `outcomes-${id}-result.json`), JSON.stringify(Object.fromEntries(results)));
      }
    }),
  );
  report(results);
  for (const s of seeds) if (results.get(s)!.note) console.log(`Obs (frö ${s}): ${results.get(s)!.note}`);
  console.log(`\nTid: ${((performance.now() - t0) / 60000).toFixed(1)} min (frön ${seeds.map((s) => `${s}: ${(results.get(s)!.seconds / 60).toFixed(1)}`).join(", ")} min)`);
}
