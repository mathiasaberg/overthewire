import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { checkScenario, createInitialState, listScenarios, loadScenario } from "@otw/data";
import { ClientMessageSchema, encode } from "@otw/protocol";
import type { GameState } from "@otw/sim";
import { Match, type Connection } from "./match.js";
import { openSave } from "./restore.js";
import { AUTOSAVE, SAVE_DIR } from "./saves.js";

const PORT = Number(process.env.PORT ?? 8787);
const SCENARIO = process.env.SCENARIO ?? "world_1939";
/** Starta från en sparfil: LOAD=apps/server/saves/autosave.json pnpm dev */
const LOAD = process.env.LOAD;

let state: GameState;
let mapId: string;
let scenarioId: string;

if (LOAD) {
  const save = openSave(LOAD);
  state = save.state;
  mapId = save.mapId;
  scenarioId = save.scenarioId;
  console.log(`Laddade sparfil ${LOAD} (${save.savedAt})`);
} else {
  const loaded = loadScenario(SCENARIO);
  const problems = checkScenario(loaded);
  if (problems.length) {
    console.error(`Scenariot ${SCENARIO} har fel:\n - ${problems.join("\n - ")}`);
    process.exit(1);
  }
  state = createInitialState(loaded);
  mapId = loaded.scenario.map;
  scenarioId = loaded.scenario.id;
}

/**
 * Ett nytt parti får ett eget slumpfrö, så att det som avgörs av lotten (t.ex. vilka som
 * drabbas av utrensningarna) blir olika från parti till parti. SEED=n ger samma parti igen.
 */
function newSeed(): number {
  return process.env.SEED ? Number(process.env.SEED) | 0 : (Math.random() * 0x7fffffff) | 0;
}
if (!LOAD) state.rngState = newSeed();

// Ingen människa är ansluten vid start.
state.humanNations = [];
// Scenarion som kan väljas i lobbyn (de på världskartan).
let scenarioList: { id: string; name: string; startDate: string }[] | null = null;
const scenarioLoader = {
  list: () =>
    (scenarioList ??= listScenarios()
      .map((id) => {
        try {
          const s = loadScenario(id).scenario;
          return s.map === "world" ? { id, name: s.name, startDate: s.startDate } : null;
        } catch {
          return null;
        }
      })
      .filter((x): x is { id: string; name: string; startDate: string } => !!x)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))),
  load: (id: string) => {
    if (!listScenarios().includes(id)) return "Unknown scenario";
    const loaded = loadScenario(id);
    const problems = checkScenario(loaded);
    if (problems.length) return `The scenario has errors: ${problems[0]}`;
    const s = createInitialState(loaded);
    s.rngState = newSeed();
    return { state: s, mapId: loaded.scenario.map };
  },
};
const match = new Match(state, mapId, scenarioId, scenarioLoader);
const wss = new WebSocketServer({ port: PORT });

wss.on("connection", (ws) => {
  const conn: Connection = {
    id: randomUUID(),
    player: null,
    send: (msg) => {
      if (ws.readyState === ws.OPEN) ws.send(encode(msg));
    },
  };
  match.connect(conn);

  ws.on("message", (raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(raw));
    } catch {
      return conn.send({ type: "error", message: "Invalid JSON" });
    }
    const msg = ClientMessageSchema.safeParse(parsed);
    if (!msg.success) return conn.send({ type: "error", message: "Invalid message" });
    match.handle(conn, msg.data);
  });

  ws.on("close", () => match.disconnect(conn.id));
});

// Spara vid avstängning (Ctrl+C), så att inget går förlorat.
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    try {
      // Ett orört parti sparas inte: då skrevs förra partiets autosave över.
      if (match.dirty) console.log(`Sparat: ${match.save(AUTOSAVE)}`);
    } catch (err) {
      console.error("Kunde inte spara vid avstängning:", err);
    }
    process.exit(0);
  });
}

console.log(`overthewire-server: ${scenarioId} på ws://localhost:${PORT} (sparfiler i ${SAVE_DIR})`);
