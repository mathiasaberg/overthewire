/**
 * Editorserver för provinskartor (bara lokalt, under utveckling).
 *
 *   pnpm editor        (startar denna server på :8790 och webbklienten; öppna http://localhost:5173/?editor)
 *
 * Håller kartan i minnet mellan sparningar, tillämpar editorns ändringar (MapWorkspace i
 * derive.ts) och skriver filerna i packages/data/maps/<karta>/ direkt. Git är ångra-knappen:
 * `git diff`/`git checkout packages/data/maps/world` visar respektive kastar ändringarna.
 *
 * API:
 *   GET  /api/maps/:id            → { version, warnings }
 *   GET  /api/scenarios/:id       → { nations: [{ tag, name, color, capital }] } (för färger och ägare)
 *   POST /api/maps/:id/apply      { ops: EditOp[] } → { version, warnings, created, removed }
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAPS_ROOT, MapWorkspace, type EditOp, type Warning } from "./derive.js";

const PORT = Number(process.env.EDITOR_PORT ?? 8790);
const SCENARIOS_ROOT = join(MAPS_ROOT, "..", "scenarios");

const workspaces = new Map<string, { ws: MapWorkspace; version: number; warnings: Warning[] }>();
/** Ett anrop i taget (sparningar tar några sekunder och ändrar samma filer). */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => T | Promise<T>): Promise<T> => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
};

function open(mapId: string) {
  if (!/^[a-z0-9_]+$/.test(mapId)) throw new Error("Invalid map id");
  let entry = workspaces.get(mapId);
  if (!entry) {
    const t0 = Date.now();
    const ws = new MapWorkspace(mapId);
    console.log(`[editor] ${mapId} inläst (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    entry = { ws, version: Date.now(), warnings: [] };
    // Första gången: räkna om för att få varningarna (utan att skriva något).
    entry.warnings = ws.derive(false);
    workspaces.set(mapId, entry);
  }
  return entry;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 20_000_000) throw new Error("Request too large");
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    let m = url.pathname.match(/^\/api\/maps\/([a-z0-9_]+)$/);
    if (m && req.method === "GET") {
      const e = await serial(() => open(m![1]!));
      return send(res, 200, { version: e.version, warnings: e.warnings });
    }
    m = url.pathname.match(/^\/api\/scenarios\/([a-z0-9_]+)$/);
    if (m && req.method === "GET") {
      const s = JSON.parse(readFileSync(join(SCENARIOS_ROOT, m[1]!, "scenario.json"), "utf8"));
      return send(res, 200, {
        map: s.map,
        nations: (s.nations as { tag: string; name: string; color: string; capital?: string }[]).map(({ tag, name, color, capital }) => ({ tag, name, color, capital })),
      });
    }
    m = url.pathname.match(/^\/api\/maps\/([a-z0-9_]+)\/apply$/);
    if (m && req.method === "POST") {
      const body = (await readBody(req)) as { ops?: EditOp[] };
      if (!Array.isArray(body.ops)) return send(res, 400, { error: "Missing ops" });
      const out = await serial(() => {
        const e = open(m![1]!);
        const t0 = Date.now();
        const result = e.ws.apply(body.ops!);
        e.warnings = e.ws.derive();
        e.version = Date.now();
        console.log(`[editor] ${body.ops!.length} ändringar sparade (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
        return { version: e.version, warnings: e.warnings, ...result };
      });
      return send(res, 200, out);
    }
    send(res, 404, { error: "Not found" });
  } catch (err) {
    // Ett ogiltigt anrop kan ha hunnit ändra kartan i minnet: läs in den på nytt från filerna.
    workspaces.clear();
    send(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => console.log(`[editor] lyssnar på http://localhost:${PORT} – öppna http://localhost:5173/?editor`));
