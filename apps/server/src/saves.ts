/**
 * Sparfiler. En sparfil är JSON med hela spelets state plus lite metadata, i SAVE_DIR.
 * Spelaren ser dem i fönstret Saved games och kan spara, ladda, hämta, ta bort och lägga till egna
 * filer (match.ts). Namn från klienten går alltid genom cleanName, så att inget hamnar utanför katalogen.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SaveInfo } from "@otw/protocol";
import { dateAt, type GameState } from "@otw/sim";

export const SAVE_DIR = resolve(process.env.SAVE_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "saves"));
export const AUTOSAVE = "autosave";
/** De äldre autosparningarna: autosave-2 och autosave-3. */
const AUTOSAVES = 3;
export const isAutosave = (name: string) => /^autosave(-\d+)?$/i.test(name);
/** Partiet som pågick när ett annat laddades sparas med detta prefix; de senaste BACKUPS behålls. */
const BACKUP_PREFIX = "before-load-";
const BACKUPS = 5;

export interface SaveFile {
  version: 1;
  scenarioId: string;
  mapId: string;
  savedAt: string;
  state: GameState;
}

/** Ett säkert filnamn (utan .json), eller null. */
export function cleanName(name: string): string | null {
  const n = name.replace(/\.json$/i, "").replace(/[^\p{L}\p{N} ._()-]+/gu, "-").replace(/^[. -]+/, "").trim().slice(0, 60).trim();
  return n || null;
}
const pathOf = (name: string) => join(SAVE_DIR, `${name}.json`);

function writeText(name: string, text: string): string {
  mkdirSync(SAVE_DIR, { recursive: true });
  const file = pathOf(name);
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
  return file;
}

/** Skriver en sparfil atomärt (via temporär fil) och returnerar filnamnet. */
export function writeSave(name: string, scenarioId: string, mapId: string, state: GameState): string {
  const data: SaveFile = { version: 1, scenarioId, mapId, savedAt: new Date().toISOString(), state };
  return writeText(name, JSON.stringify(data));
}

function parseSave(text: string, label: string): SaveFile {
  const data = JSON.parse(text) as SaveFile;
  const s = data?.state;
  const record = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
  if (data?.version !== 1 || typeof data.scenarioId !== "string" || typeof data.mapId !== "string" || !record(s) || typeof s.tick !== "number" || typeof s.startDate !== "string" || !record(s.provinces) || !record(s.nations) || !record(s.units)) {
    throw new Error(`Ogiltig sparfil: ${label}`);
  }
  return data;
}

/** Läser en sparfil från en sökväg (LOAD=). */
export function readSave(path: string): SaveFile {
  const data = parseSave(readFileSync(resolve(path), "utf8"), path);
  // Fält som tillkommit efter att sparfilen skrevs.
  data.state.peaceOffers ??= [];
  data.state.peaceCooldowns ??= {};
  data.state.warStart ??= {};
  data.state.economy ??= {};
  return data;
}

/** Sökvägen till en sparfil i listan, eller null om den inte finns. */
export function findSave(name: string): string | null {
  const n = cleanName(name);
  return n === name && existsSync(pathOf(n)) ? pathOf(n) : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Filnamn för en manuell sparning, t.ex. "save-1939-09-14-06". */
export function saveName(state: GameState): string {
  const d = dateAt(state.startDate, state.tick);
  return `save-${d.year}-${pad(d.month)}-${pad(d.day)}-${pad(d.hour)}`;
}

// --- Listan --------------------------------------------------------------------------------------

/** Uppgifterna per fil: filerna är flera MB, så de läses bara när de ändrats. */
const infoCache = new Map<string, { mtime: number; bytes: number; info: SaveInfo | null }>();

/** Alla sparade spel, senast sparade först. Filer som inte är sparfiler hoppas över. */
export function listSaves(): SaveInfo[] {
  if (!existsSync(SAVE_DIR)) return [];
  const out: SaveInfo[] = [];
  for (const file of readdirSync(SAVE_DIR)) {
    if (!file.endsWith(".json")) continue;
    const name = file.slice(0, -5);
    if (cleanName(name) !== name) continue;
    const st = statSync(join(SAVE_DIR, file));
    let c = infoCache.get(name);
    if (!c || c.mtime !== st.mtimeMs || c.bytes !== st.size) {
      let info: SaveInfo | null = null;
      try {
        const d = parseSave(readFileSync(join(SAVE_DIR, file), "utf8"), file);
        const day = dateAt(d.state.startDate, d.state.tick);
        info = { name, scenario: d.scenarioId, date: `${day.year}-${pad(day.month)}-${pad(day.day)}`, savedAt: String(d.savedAt ?? ""), bytes: st.size, nations: Array.isArray(d.state.humanNations) ? d.state.humanNations : [] };
      } catch {
        /* inte en sparfil */
      }
      infoCache.set(name, (c = { mtime: st.mtimeMs, bytes: st.size, info }));
    }
    if (c.info) out.push(c.info);
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.name.localeCompare(b.name));
}

export function deleteSave(name: string): boolean {
  const file = findSave(name);
  if (!file) return false;
  unlinkSync(file);
  infoCache.delete(name);
  return true;
}

/** Lägger till en fil från spelaren. Finns namnet redan med annat innehåll får den nya en siffra. */
export function importSave(rawName: string, text: string): string {
  parseSave(text, rawName);
  const base = cleanName(rawName.split(/[\\/]/).pop() ?? "") ?? "imported";
  let name = base;
  for (let i = 2; existsSync(pathOf(name)); i++) {
    if (readFileSync(pathOf(name), "utf8") === text) return name;
    name = `${base.slice(0, 54)} (${i})`;
  }
  writeText(name, text);
  return name;
}

/**
 * Autosparar och behåller de två förra. `first` är partiets första autosparning sedan det startades
 * eller laddades: då sparas den tidigare undan som before-load-…, så att ett nytt parti aldrig
 * skriver över det gamla.
 */
export function writeAutosave(scenarioId: string, mapId: string, state: GameState, first: boolean): string {
  const last = findSave(AUTOSAVE);
  if (last && first) {
    try {
      const old = readSave(last);
      writeBackup(old.scenarioId, old.mapId, old.state);
    } catch {
      /* inte en läsbar sparfil */
    }
  }
  for (let i = AUTOSAVES; i > 1; i--) {
    const from = pathOf(i === 2 ? AUTOSAVE : `${AUTOSAVE}-${i - 1}`);
    if (existsSync(from)) renameSync(from, pathOf(`${AUTOSAVE}-${i}`));
  }
  return writeSave(AUTOSAVE, scenarioId, mapId, state);
}

/** Sparar partiet som ska ersättas och städar bort de äldsta. */
export function writeBackup(scenarioId: string, mapId: string, state: GameState): string {
  const name = saveName(state).replace(/^save-/, BACKUP_PREFIX);
  writeSave(name, scenarioId, mapId, state);
  const old = readdirSync(SAVE_DIR)
    .filter((f) => f.startsWith(BACKUP_PREFIX) && f.endsWith(".json"))
    .sort((a, b) => statSync(join(SAVE_DIR, b)).mtimeMs - statSync(join(SAVE_DIR, a)).mtimeMs)
    .slice(BACKUPS);
  for (const f of old) deleteSave(f.slice(0, -5));
  return name;
}
