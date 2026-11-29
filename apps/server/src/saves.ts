/**
 * Sparfiler. En sparfil är JSON med hela spelets state plus lite metadata.
 * (Komprimering kan läggas till när filerna blir stora – i dag är de några hundra kB.)
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dateAt, type GameState } from "@otw/sim";

export const SAVE_DIR = resolve(process.env.SAVE_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "saves"));

export interface SaveFile {
  version: 1;
  scenarioId: string;
  mapId: string;
  savedAt: string;
  state: GameState;
}

/** Skriver en sparfil atomärt (via temporär fil) och returnerar filnamnet. */
export function writeSave(name: string, scenarioId: string, mapId: string, state: GameState): string {
  mkdirSync(SAVE_DIR, { recursive: true });
  const file = join(SAVE_DIR, `${name}.json`);
  const data: SaveFile = { version: 1, scenarioId, mapId, savedAt: new Date().toISOString(), state };
  writeFileSync(`${file}.tmp`, JSON.stringify(data));
  renameSync(`${file}.tmp`, file);
  return file;
}

export function readSave(path: string): SaveFile {
  const data = JSON.parse(readFileSync(resolve(path), "utf8")) as SaveFile;
  if (data.version !== 1 || !data.state || typeof data.state.tick !== "number") {
    throw new Error(`Ogiltig sparfil: ${path}`);
  }
  // Fält som tillkommit efter att sparfilen skrevs.
  data.state.peaceOffers ??= [];
  data.state.peaceCooldowns ??= {};
  data.state.warStart ??= {};
  data.state.economy ??= {};
  return data;
}

/** Filnamn för en manuell sparning, t.ex. "save-1939-09-14". */
export function saveName(state: GameState): string {
  const d = dateAt(state.startDate, state.tick);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `save-${d.year}-${pad(d.month)}-${pad(d.day)}-${pad(d.hour)}`;
}
