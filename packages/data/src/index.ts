import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type { GameState, Province, Unit } from "@otw/sim";
import { EventSchema, ScenarioSchema, type EventData, type ScenarioData } from "./schemas.js";

export * from "./schemas.js";

const SCENARIO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios");

export function listScenarios(): string[] {
  return readdirSync(SCENARIO_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

export function loadScenario(id: string): { scenario: ScenarioData; events: EventData[] } {
  const dir = join(SCENARIO_ROOT, id);
  const scenario = ScenarioSchema.parse(
    JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8")),
  );
  let events: EventData[] = [];
  try {
    const raw = parseYaml(readFileSync(join(dir, "events.yaml"), "utf8")) as unknown;
    events = EventSchema.array().parse(raw ?? []);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  return { scenario, events };
}

/** Semantiska kontroller som Zod inte kan göra: referenser, symmetri osv. */
export function checkScenario(scenario: ScenarioData, events: EventData[]): string[] {
  const errors: string[] = [];
  const provinces = new Map(scenario.provinces.map((p) => [p.id, p]));
  const tags = new Set(scenario.nations.map((n) => n.tag));

  if (provinces.size !== scenario.provinces.length) errors.push("Dubbletter bland provins-id");
  if (tags.size !== scenario.nations.length) errors.push("Dubbletter bland nationstaggar");

  for (const p of scenario.provinces) {
    if (!tags.has(p.owner)) errors.push(`${p.id}: okänd ägare ${p.owner}`);
    if (p.controller && !tags.has(p.controller)) errors.push(`${p.id}: okänd kontrollant ${p.controller}`);
    for (const n of p.neighbors) {
      const other = provinces.get(n);
      if (!other) errors.push(`${p.id}: okänd granne ${n}`);
      else if (!other.neighbors.includes(p.id)) errors.push(`${p.id} → ${n} saknar motsvarande ${n} → ${p.id}`);
      if (n === p.id) errors.push(`${p.id}: är sin egen granne`);
    }
  }
  for (const u of scenario.units) {
    if (!tags.has(u.owner)) errors.push(`Enhet ${u.name}: okänd ägare ${u.owner}`);
    if (!provinces.has(u.location)) errors.push(`Enhet ${u.name}: okänd provins ${u.location}`);
  }

  const eventIds = new Set(events.map((e) => e.id));
  if (eventIds.size !== events.length) errors.push("Dubbletter bland event-id");
  for (const e of events) {
    for (const t of e.fire_for) if (!tags.has(t)) errors.push(`Event ${e.id}: okänd nation ${t}`);
    const json = JSON.stringify(e);
    for (const m of json.matchAll(/"(?:fire_event|event_fired)":"([a-z0-9_]+)"/g)) {
      if (!eventIds.has(m[1]!)) errors.push(`Event ${e.id}: refererar okänt event ${m[1]}`);
    }
  }
  return errors;
}

/** Skapar ett startläge för simuleringen från scenariodata. */
export function createInitialState(scenario: ScenarioData): GameState {
  const provinces: Record<string, Province> = {};
  for (const p of scenario.provinces) {
    provinces[p.id] = { ...p, controller: p.controller ?? p.owner, neighbors: [...p.neighbors] };
  }
  const units: Record<string, Unit> = {};
  scenario.units.forEach((u, i) => {
    const id = `u${i + 1}`;
    units[id] = { id, ...u, path: [], progress: 0 };
  });
  return {
    tick: 0,
    startDate: scenario.startDate,
    rngState: scenario.seed,
    provinces,
    nations: Object.fromEntries(scenario.nations.map((n) => [n.tag, { ...n }])),
    units,
    nextUnitSeq: scenario.units.length + 1,
  };
}
