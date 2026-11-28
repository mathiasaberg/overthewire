import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { checkScenario, createInitialState, loadScenario } from "@otw/data";
import { ClientMessageSchema, encode } from "@otw/protocol";
import { Match, type Connection } from "./match.js";

const PORT = Number(process.env.PORT ?? 8787);
const SCENARIO = process.env.SCENARIO ?? "fall_weiss_1939";

const loaded = loadScenario(SCENARIO);
const { scenario } = loaded;
const problems = checkScenario(loaded);
if (problems.length) {
  console.error(`Scenariot ${SCENARIO} har fel:\n - ${problems.join("\n - ")}`);
  process.exit(1);
}

const match = new Match(createInitialState(loaded), scenario.map);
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
      return conn.send({ type: "error", message: "Ogiltig JSON" });
    }
    const msg = ClientMessageSchema.safeParse(parsed);
    if (!msg.success) return conn.send({ type: "error", message: "Ogiltigt meddelande" });
    match.handle(conn, msg.data);
  });

  ws.on("close", () => match.disconnect(conn.id));
});

console.log(`overthewire-server: scenario "${scenario.name}" på ws://localhost:${PORT}`);
