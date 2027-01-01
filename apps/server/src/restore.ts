/** Öppnar en sparfil: läser den, fyller i det som tillkommit sedan den skrevs och provkör den. */
import { createInitialState, listScenarios, loadModelNames, loadScenario } from "@otw/data";
import { countForces, step, type GameState } from "@otw/sim";
import { readSave, type SaveFile } from "./saves.js";

export function openSave(path: string): SaveFile {
  const save = readSave(path);
  if (!listScenarios().includes(save.scenarioId)) throw new Error(`Okänt scenario i sparfilen: ${save.scenarioId}`);
  upgrade(save.state, save.scenarioId);
  // En trasig eller för gammal fil ska inte ta ned servern: provkör ett dygn på en kopia.
  const probe = structuredClone(save.state);
  for (let i = 0; i < 24; i++) step(probe);
  return save;
}

function upgrade(state: GameState, scenarioId: string) {
  let base: GameState | null = null;
  const initial = () => (base ??= createInitialState(loadScenario(scenarioId)));
  // Äldre sparfiler saknar industri och produktionskostnader: hämta dem från scenariot.
  if (Object.values(state.provinces).some((p) => p.industry === undefined)) {
    const fresh = initial();
    for (const p of Object.values(state.provinces)) p.industry ??= fresh.provinces[p.id]?.industry;
    for (const t of Object.values(state.unitTypes)) {
      t.cost ??= fresh.unitTypes[t.id]?.cost;
      t.buildDays ??= fresh.unitTypes[t.id]?.buildDays;
    }
  }
  // Äldre sparfiler saknar det offentliga byggläget, kärnprovinser och anspråk: hämta dem från scenariot.
  if (!state.publicBuildings || Object.values(state.provinces).every((p) => p.core === undefined) || Object.values(state.provinces).every((p) => p.gauge === undefined)) {
    const fresh = initial();
    state.publicBuildings ??= fresh.publicBuildings;
    for (const p of Object.values(state.provinces)) {
      const f = fresh.provinces[p.id];
      if (p.core === undefined && f?.core) p.core = f.core;
      if (!p.claims && f?.claims) p.claims = f.claims;
      if (p.gauge === undefined && f?.gauge) p.gauge = f.gauge;
    }
    for (const [tag, n] of Object.entries(fresh.nations)) {
      const cur = state.nations[tag];
      if (cur && n.gauge && !cur.gauge) cur.gauge = n.gauge;
      if (cur && n.evacuationSpeed && !cur.evacuationSpeed) cur.evacuationSpeed = n.evacuationSpeed;
      if (cur && n.government && !cur.government) cur.government = n.government;
    }
  }
  // Äldre sparfiler saknar livsmedel: provinsernas jordbruk hämtas från scenariot.
  if (Object.values(state.provinces).every((p) => p.resources?.food === undefined)) {
    const fresh = initial();
    for (const p of Object.values(state.provinces)) {
      const food = fresh.provinces[p.id]?.resources?.food;
      if (food) p.resources = { ...(p.resources ?? {}), food };
    }
  }
  // Äldre sparfiler saknar inrikespolitikens reglage: hämta dem från scenariot.
  if (!state.policies) state.policies = initial().policies;
  // Befälhavare som tillkommit sedan sparfilen gjordes (t.ex. amiralerna): lägg till de som saknas.
  const freshLeaders = initial().leaders ?? {};
  state.leaders ??= {};
  for (const [id, l] of Object.entries(freshLeaders)) if (!state.leaders[id]) state.leaders[id] = l;
  // Äldre sparfiler saknar räkningen av producerade förband: starten ur scenariot, resten ur numreringen.
  const econ = state.economy ?? {};
  if (Object.values(econ).some((e) => !e.startForces)) {
    const fresh = initial();
    for (const [tag, e] of Object.entries(econ)) {
      if (e.startForces) continue;
      const start = (e.startForces = countForces(fresh, tag));
      e.produced = {};
      for (const [type, n] of Object.entries(e.built ?? {})) {
        const made = state.airTypes?.[type] ? n : n - (start[type] ?? 0); // flottiljernas nummer börjar på noll
        if (made > 0) e.produced[type] = made;
      }
    }
  }
  // Arbetskraften per division är statiska data: alltid den aktuella.
  for (const [id, u] of Object.entries(initial().unitTypes)) if (state.unitTypes[id]) state.unitTypes[id]!.manpower = u.manpower;
  // Modellnamnen är statiska data: alltid de aktuella (äldre sparfiler saknar dem).
  const names = loadModelNames();
  if (names) state.modelNames = names;
}
