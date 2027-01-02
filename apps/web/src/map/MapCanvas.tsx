import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canCommand, armyOf, SORTIE_HOURS,
  airCover,
  allied,
  atWar,
  intelProvinces,
  movementVisible,
  findPath,
  pathHours,
  isHostile,
  nextStepHours,
  RESOURCE_NAMES,
  RESOURCES,
  stepHours,
  supplyAt,
  type GameState,
  type Order,
  type ProvinceId,
  type Resource,
  type Fleet,
  type Wing,
  type AirType,
  type UnitId,
  unitTypeOf,
  zoneController,
  seaRoute,
  routeLoss,
  groundAt,
  groundOf,
  regionOf,
  weatherAt,
  GROUND_NAMES,
  type Ground,
  type WeatherKind,
} from "@otw/sim";
import { expandArmies, formations, sameSet, toggleFormation } from "../armySelect.js";
import { drawWeatherSymbol, shownOnMap, symbolOf, SYMBOL_NAMES, WeatherIcon, type WeatherSymbol } from "../weatherSymbols.js";
import { tickLabel, type Arrival } from "../arrival.js";
import { BattleView } from "../BattleView.js";
import { UnitView } from "../UnitView.js";
import { ProvincePanel, UnitPanel } from "../InfoPanel.js";
import { FleetPanel } from "../FleetPanel.js";
import { SeaBattleView, ShipView } from "../ShipView.js";
import { AirCombatView, AirPanel } from "../AirPanel.js";
import { onShipSpriteLoaded, planeSprite, shipSprite } from "../shipSprites.js";
import { buildStacks, drawFleetCounter, leadShipType, COUNTER_H, COUNTER_W, drawBattleMarker, drawCounter, drawSymbol, orderStack, stackOrder, type Stack } from "./counters.js";
import { loadMap, provinceAt, type LoadedMap } from "./mapData.js";
import { formatHours, knownTo, stackActivity, supplyText, unitStatus } from "../status.js";
import { buildBorders, warBorderPath, landBorderPaths } from "./borders.js";
import { Minimap, type MinimapHandle } from "./Minimap.js";
import { computeCountryLabels, drawCities, drawCountryLabels, drawForts, type CountryLabel } from "./labels.js";
import { MapRenderer, type Camera } from "./renderer.js";

/** På Mac är Ctrl + klick högerklick, så där används Alt/Option för järnvägsordern. */
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export type MapMode = "political" | "supply" | "resources" | "diplomacy" | "naval" | "air" | "weather";

interface Props {
  mapId: string;
  state: GameState;
  you: string;
  onOrder: (order: Order) => void;
  /** Editorläge: tar över klick och drag och ritar egna markeringar. */
  editor?: EditorHooks;
  /** Ändras när kartfilerna ändrats (editorn) – kartan laddas då om utan cache. */
  mapVersion?: number;
  onMapLoaded?: (map: LoadedMap) => void;
  /** Markerad provins (styr markeringen i stället för spelets provinsval), t.ex. i editorn. */
  highlight?: string | null;
  /** Anropas när valet av enheter ändras (t.ex. för Armies-fönstret). */
  onSelectionChange?: (ids: UnitId[]) => void;
  /** Välj dessa enheter (och visa den första); n ändras för varje ny begäran. */
  selectRequest?: { ids: UnitId[]; n: number } | null;
}

/** Det editorn får tillgång till i sina anrop. */
export interface EditorApi {
  map: LoadedMap;
  renderer: MapRenderer;
  requestDraw: () => void;
  /** Skärmpixlar per kartpixel. */
  zoom: number;
  /** Kartkoordinat → skärmkoordinat (närmaste kopia när kartan går runt). */
  toScreen: (wx: number, wy: number) => { x: number; y: number };
  /** Centrera kartan på en punkt (och zooma, om angivet). */
  focus: (wx: number, wy: number, zoom?: number) => void;
}

export interface EditorHooks {
  /** Returnerar true om editorn tar över draget (då panoreras inte kartan). */
  pointerDown?: (w: { x: number; y: number }, e: PointerEvent, api: EditorApi) => boolean;
  pointerMove?: (w: { x: number; y: number }, e: PointerEvent, api: EditorApi) => void;
  pointerUp?: (w: { x: number; y: number }, e: PointerEvent, api: EditorApi) => void;
  /** Klick utan drag. `province` kan vara en havszon. */
  click?: (w: { x: number; y: number }, province: string | null, mods: { shift: boolean }, api: EditorApi) => void;
  /** Pekarens läge (mus) – för penselns förhandsvisning. */
  hover?: (w: { x: number; y: number } | null, api: EditorApi) => void;
  drawOverlay?: (ctx: CanvasRenderingContext2D, api: EditorApi) => void;
  /** Anropas en gång när kartvyn är klar. */
  ready?: (api: EditorApi) => void;
}

/**
 * Håller kameran inom kartan: längst ut fyller kartan vyn (en karta som går runt behöver bara
 * fylla höjden), och kartans kanter hålls utanför vyn.
 */
function clampCamera(map: LoadedMap, cam: Camera, w: number, h: number) {
  const W = map.meta.width, H = map.meta.height;
  const zs = zoomScale(map);
  const fit = map.wrapX ? h / H : Math.max(MIN_ZOOM, Math.min(w / W, h / H));
  cam.zoom = Math.min(Math.min(MAX_ZOOM, MAX_ZOOM / zs), Math.max(fit, cam.zoom));
  const halfW = w / 2 / cam.zoom, halfH = h / 2 / cam.zoom;
  if (map.wrapX) cam.cx = ((cam.cx % W) + W) % W;
  else cam.cx = halfW * 2 >= W ? W / 2 : Math.min(W - halfW, Math.max(halfW, cam.cx));
  cam.cy = halfH * 2 >= H ? H / 2 : Math.min(H - halfH, Math.max(halfH, cam.cy));
}

/** Färg för försörjningsnivå 0–1: rött → gult → grönt. */
/** Nationer utanför fraktionerna i kartläget Factions. */
const NEUTRAL_COLOR = "#c9c2ad";

function supplyColor(level: number): string {
  const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
  const [r, g, b] =
    level < 0.5
      ? [lerp(0xb8, 0xd8, level * 2), lerp(0x40, 0xb3, level * 2), lerp(0x2e, 0x43, level * 2)]
      : [lerp(0xd8, 0x5f, (level - 0.5) * 2), lerp(0xb3, 0x9e, (level - 0.5) * 2), lerp(0x43, 0x4f, (level - 0.5) * 2)];
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 6;
const TAP_SLOP = 6; // px – rörelse under detta räknas som klick/tryck, inte drag
const LONG_PRESS_MS = 550;
const KEY_PAN = 120; // px per tangenttryck

/** Under denna zoom slås staplar ihop till grupper. */
const CLUSTER_ZOOM = 0.34;

/** Animation när en marschorder ges: rutten växer fram till målet. */
interface RouteAnim {
  unitIds: Set<UnitId>;
  paths: ProvinceId[][];
  target: ProvinceId;
  start: number;
}
const ROUTE_GROW_MS = 420;
/** Flygbas utan flottiljer: mörk bricka med en stiliserad landningsbana (korsande banor) och nivån. */
function drawAirBaseMarker(ctx: CanvasRenderingContext2D, x: number, y: number, level: number) {
  ctx.save();
  const w = 26, h = 15;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
  ctx.fillStyle = "rgba(60, 62, 58, 0.88)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#e9e1c8";
  ctx.stroke();
  // Två korsande banor.
  ctx.strokeStyle = "#e9e1c8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 4);
  ctx.lineTo(x - 1, y - 4);
  ctx.moveTo(x - 10, y - 3);
  ctx.lineTo(x - 1, y + 3);
  ctx.stroke();
  ctx.fillStyle = "#f3ecd8";
  ctx.font = "bold 9px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(level), x + 6, y + 1);
  ctx.restore();
}

/** Markör för flygverksamhet: blå ring vid luftstrid, orange vid bara bombning, med två korsade streck. */
function drawAirCombatMarker(ctx: CanvasRenderingContext2D, x: number, y: number, combat = true) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = combat ? "rgba(40, 70, 100, 0.92)" : "rgba(170, 95, 30, 0.92)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#f3ecd8";
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 5);
  ctx.lineTo(x + 5, y + 5);
  ctx.moveTo(x + 5, y - 5);
  ctx.lineTo(x - 5, y + 5);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/** Den "tyngsta" flygtypen bland flottiljerna (för siluett och beteckning på countern). */
const AIR_ORDER = ["strategic", "tactical", "naval_bomber", "cas", "heavy_fighter", "fighter", "transport"];
function leadWingType(state: GameState, wings: Wing[]) {
  let best: AirType | undefined;
  for (const w of wings) {
    const t = state.airTypes?.[w.type];
    if (t && (!best || AIR_ORDER.indexOf(t.role) < AIR_ORDER.indexOf(best.role))) best = t;
  }
  return best;
}

/** Kartläget Naval: färger för herraväldet till sjöss. */
const NAVAL_OWN = "#3f8a52";
const NAVAL_ENEMY = "#b23b2e";
const NAVAL_OTHER = "#8a8a8a";

/** Kartläget Air: jakttäckning per provins. */
const AIR_OWN = "#5b86b8";
const AIR_ENEMY = "#b8503f";
const AIR_CONTESTED = "#8d6aa0";
const AIR_NONE = "#aaa592";
const AIR_NONE_HOSTILE = "#8a8274";
/** Övertag som räknas som luftherravälde (annars omstritt). */
const AIR_EDGE = 1.5;

function airCoverColor(own: number, enemy: number, hostile: boolean): string {
  if (own <= 0 && enemy <= 0) return hostile ? AIR_NONE_HOSTILE : AIR_NONE;
  if (enemy <= 0 || own >= enemy * AIR_EDGE) return AIR_OWN;
  if (own <= 0 || enemy >= own * AIR_EDGE) return AIR_ENEMY;
  return AIR_CONTESTED;
}

/** Kartläget Air: luftvärn, radar och bombskada per provins (små etiketter under provinsens mitt). */
/** Kartläget Weather: markens färg per provins och vädrets färg per havszon. */
const GROUND_COLOR: Record<Ground, string> = { dry: "#d6cba3", mud: "#8b6a43", frozen: "#b9cfdc", snow: "#f3f5f7" };
const SEA_WEATHER_COLOR: Record<WeatherKind, string> = { clear: "#7fa6c2", overcast: "#6f8ea8", rain: "#56708c", storm: "#34404f", snow: "#c3d0da", blizzard: "#8d9aa6" };

/** Regionernas mitt i kartkoordinater (snitt av platserna i regionen), cachad per karta. */
let regionXYCache: { provinces: unknown; xy: Map<string, { x: number; y: number }> } | null = null;
function regionXY(state: GameState): Map<string, { x: number; y: number }> {
  if (regionXYCache && regionXYCache.provinces === state.seaZones) return regionXYCache.xy;
  const acc = new Map<string, { x: number; y: number; n: number }>();
  const add = (p: { x: number; y: number; lat?: number; lon?: number }) => {
    const id = regionOf(p);
    if (!id) return;
    const a = acc.get(id) ?? { x: 0, y: 0, n: 0 };
    a.x += p.x;
    a.y += p.y;
    a.n += 1;
    acc.set(id, a);
  };
  for (const p of Object.values(state.provinces)) add(p as { x: number; y: number; lat?: number; lon?: number });
  for (const z of Object.values(state.seaZones ?? {})) add(z);
  const xy = new Map([...acc].map(([id, a]) => [id, { x: a.x / a.n, y: a.y / a.n }]));
  regionXYCache = { provinces: state.seaZones, xy };
  return xy;
}

/**
 * Observationer (krigsdimma, intel.ts nivå 1): en "?"-counter i ägarens färg per plats och slag.
 * "??" betyder många. Flottor och flyg får en liten etikett under.
 */
function drawSightings(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }, m?: number) => boolean,
  scale: number,
) {
  if (!state.sightings?.length) return;
  ctx.save();
  const slots = new Map<string, number>();
  const w = 26 * scale, h = 18 * scale;
  for (const s of state.sightings) {
    const pos = state.provinces[s.place] ?? state.seaZones?.[s.place];
    if (!pos) continue;
    const slot = slots.get(s.place) ?? 0;
    slots.set(s.place, slot + 1);
    const c = toScreen(pos.x, pos.y);
    const x = c.x - w / 2 + slot * (w + 4 * scale), y = c.y - h / 2 - (s.kind === "land" ? 0 : 22 * scale);
    if (!visible({ x, y }, 40)) continue;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = state.nations[s.owner]?.color ?? "#777";
    ctx.strokeStyle = "rgba(30, 30, 26, 0.85)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fbf6e6";
    ctx.font = `bold ${Math.round(12 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.size === "many" ? "??" : "?", x + w / 2, y + h / 2 + 1);
    if (s.kind !== "land" && scale >= 0.7) {
      ctx.font = `bold ${Math.round(8 * scale)}px system-ui, sans-serif`;
      ctx.fillStyle = "rgba(30, 30, 26, 0.85)";
      ctx.fillText(s.kind === "sea" ? "SHIPS" : "AIR", x + w / 2, y + h + 6 * scale);
    }
  }
  ctx.restore();
}

/** Vädret som symboler per region (väderkartornas symboler; bara regn, storm, snö, snöstorm och sandstorm). */
function drawWeather(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }, m?: number) => boolean,
  zoom: number,
  scale: number,
) {
  if (!state.weather || zoom < 0.15) return;
  // Ungefär lika stor som en bricka, så att symbolen syns bland trupperna.
  const size = Math.max(22, Math.min(46, 36 * scale));
  for (const [id, xy] of regionXY(state)) {
    const r = state.weather[id];
    if (!r) continue;
    const sym = symbolOf(r);
    if (!shownOnMap(sym)) continue;
    const c = toScreen(xy.x, xy.y);
    if (!visible(c, 40)) continue;
    drawWeatherSymbol(ctx, sym, c.x, c.y, size * 0.8, { disc: true });
  }
}

function drawAirDefences(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }, m?: number) => boolean,
  zoom: number,
) {
  if (zoom < 0.3) return;
  ctx.save();
  ctx.font = "bold 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of Object.values(state.provinces)) {
    if (!p.aa && !p.radar && !p.bombed) continue;
    const c = toScreen(p.x, p.y);
    const at = { x: c.x, y: c.y + 22 };
    if (!visible(at, 30)) continue;
    const parts = [p.aa ? `AA ${p.aa}` : "", p.radar ? `R ${p.radar}` : "", p.bombed ? `bombed ${Math.round(p.bombed * 100)}%` : ""].filter(Boolean);
    const text = parts.join(" · ");
    const w = ctx.measureText(text).width + 8;
    ctx.fillStyle = "rgba(40, 42, 40, 0.82)";
    ctx.beginPath();
    ctx.roundRect(at.x - w / 2, at.y - 8, w, 16, 3);
    ctx.fill();
    ctx.fillStyle = "#f3ecd8";
    ctx.fillText(text, at.x, at.y + 1);
  }
  ctx.restore();
}

/** Rädare per havszon och våra sjöhandelsvägar (med förlust längs vägen). */
function drawNaval(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  you: string,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (c: { x: number; y: number }, m?: number) => boolean,
  worldW: number,
) {
  const zones = state.seaZones ?? {};
  // Handelsvägar: genom zonernas mittpunkter, kortaste vägen runt kartan.
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const t of state.trades ?? []) {
    if (t.route !== "sea" || (t.importer !== you && t.exporter !== you)) continue;
    const route = seaRoute(state, t.exporter, t.importer);
    if (!route || route.length === 0) continue;
    const pts: { x: number; y: number }[] = [];
    let px: number | null = null;
    for (const zid of route) {
      const z = zones[zid];
      if (!z) continue;
      let x = z.x;
      if (worldW && px !== null) x -= worldW * Math.round((x - px) / worldW);
      px = x;
      pts.push(toScreen(x, z.y));
    }
    const lost = routeLoss(state, route, t.importer);
    if (pts.length === 1) {
      // En enda zon (grannar över samma hav): en ring i zonen.
      ctx.beginPath();
      ctx.arc(pts[0]!.x, pts[0]!.y, 7, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = lost > 0 ? "#e07a5f" : "#f3ecd8";
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      continue;
    }
    for (const [w, col] of [
      [5, "rgba(20, 24, 28, 0.45)"],
      [2.2, lost > 0 ? "#e07a5f" : "#f3ecd8"],
    ] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = col;
      ctx.setLineDash(w > 3 ? [] : [7, 5]);
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
  }
  ctx.restore();
  // Rädare: röd ring (fiende), blå (egen sida) med rädstyrkan.
  ctx.save();
  ctx.font = "bold 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [zid, c] of Object.entries(state.seaControl ?? {})) {
    if (!c.raid) continue;
    const z = zones[zid];
    if (!z) continue;
    let enemy = 0, ours = 0;
    for (const [tag, r] of Object.entries(c.raid)) {
      if (tag === you || allied(state, you, tag)) ours += r;
      else if (atWar(state, you, tag)) enemy += r;
    }
    const s = toScreen(z.x, z.y);
    if (!visible(s, 30)) continue;
    for (const [v, col, dx] of [
      [enemy, NAVAL_ENEMY, -11],
      [ours, "#2f5f8a", 11],
    ] as const) {
      if (v <= 0) continue;
      ctx.beginPath();
      ctx.arc(s.x + (enemy > 0 && ours > 0 ? dx : 0), s.y + 26, 10, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = "#f3ecd8";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#f3ecd8";
      ctx.fillText(String(Math.round(v)), s.x + (enemy > 0 && ours > 0 ? dx : 0), s.y + 26.5);
    }
  }
  ctx.restore();
}

const ROUTE_ANIM_MS = 700;

/** En flottcounter på kartan (alla flottor från samma nation på samma plats). */
interface FleetHit {
  fleetIds: string[];
  owner: string;
  location: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Markör för ett sjöslag i zonen (klick öppnar sjöslagsvyn). */
  seaBattle?: string;
  /** Flygflottiljer på en bas (i stället för flottor). */
  wingIds?: string[];
  /** Markör för luftstrider på platsen. */
  airPlace?: string;
  /** Markören för en landstrid. */
  battle?: string;
}

interface Hit {
  stack: Stack;
  /** Satt för en grupp av flera provinser (utzoomat läge): mittpunkt i kartkoordinater. */
  cluster?: { wx: number; wy: number };
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Förhandsvisning av en flytt: vägar, restid och om det blir anfall. */
export interface MovePreview {
  target: ProvinceId;
  paths: ProvinceId[][];
  hours: number | null;
  kind: "move" | "attack" | "capture" | "none" | "here";
  defenders: number;
  /** Sista steget går över en stor flod. */
  river: boolean;
}

export const TERRAIN_NAMES: Record<string, string> = {
  plains: "Plains",
  forest: "Forest",
  hills: "Hills",
  mountain: "Mountains",
  marsh: "Marsh",
  urban: "Urban",
  desert: "Desert",
  jungle: "Jungle",
};

function computePreview(state: GameState, you: string, ids: UnitId[], target: ProvinceId): MovePreview {
  const units = ids.flatMap((id) => state.units[id] ?? []).slice(0, 16);
  const province = state.provinces[target];
  if (!province || units.length === 0) return { target, paths: [], hours: null, kind: "none", defenders: 0, river: false };
  if (units.every((u) => u.location === target && u.path.length === 0)) {
    return { target, paths: [], hours: null, kind: "here", defenders: 0, river: false };
  }
  const seen = new Set<string>();
  const paths: ProvinceId[][] = [];
  let hours: number | null = null;
  for (const u of units) {
    const path = findPath(state, u, target);
    if (!path || path.length === 0) continue;
    let h = 0;
    let from = state.provinces[u.location]!;
    for (const pid of path) {
      const to = state.provinces[pid]!;
      h += stepHours(state, u, from, to) ?? 0;
      from = to;
    }
    hours = Math.max(hours ?? 0, h);
    const full = [u.location, ...path];
    const key = full.join(">");
    if (!seen.has(key)) {
      seen.add(key);
      paths.push(full);
    }
  }
  if (paths.length === 0) return { target, paths, hours: null, kind: "none", defenders: 0, river: false };
  const defenders = Object.values(state.units).filter((u) => u.location === target && atWar(state, you, u.owner)).length;
  const kind = defenders > 0 ? "attack" : isHostile(state, you, province) ? "capture" : "move";
  const river = paths.some((p) => p.length >= 2 && (state.provinces[p[p.length - 2]!]?.rivers?.includes(target) ?? false));
  return { target, paths, hours, kind, defenders, river };
}


const isCoarsePointer = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/**
 * Kartvyn: WebGL-karta underst, ett 2D-lager ovanpå för counters, namn, rutter och strider.
 *
 * Desktop (huvudfokus):
 *   vänsterklick på enhet = välj (shift = lägg till), vänsterklick på provins = avmarkera,
 *   högerklick på provins = flytta/anfalla, vänsterdrag = panorera, shift+drag = markera med ruta,
 *   hjul = zoom, M = flyttläge, H = stoppa, Esc = avmarkera, pilar/WASD = panorera.
 *   Med enheter valda visar muspekaren väg, restid och om det blir anfall.
 * Touch:
 *   tryck på enhet = välj, tryck på provins = avmarkera, knappen Move och sedan målet = flytta,
 *   långt tryck på en provins = flytta dit. Ett finger panorerar, två zoomar.
 */
export function MapCanvas({ mapId, state, you, onOrder, editor, mapVersion, onMapLoaded, highlight, onSelectionChange, selectRequest }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LoadedMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelectedRaw] = useState<UnitId[]>([]);
  // Arméer väljs alltid hela (armySelect.ts).
  const setSelected = useCallback(
    (next: UnitId[] | ((s: UnitId[]) => UnitId[])) => setSelectedRaw((prev) => expandArmies(latest.current.state, typeof next === "function" ? next(prev) : next)),
    [],
  );
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  // Valda flottor (egna eller främmande, för att titta). Utesluter valda divisioner.
  const [selectedFleets, setSelectedFleets] = useState<string[]>([]);
  const [selectedWings, setSelectedWings] = useState<string[]>([]);
  // Välj ett mål på kartan (flyguppdrag): nästa vänsterklick anropar callbacken.
  const [pickTarget, setPickTarget] = useState<{ cb: (place: string) => void; label?: string } | null>(null);
  const pickRef = useRef(pickTarget);
  pickRef.current = pickTarget;
  const [airPlace, setAirPlace] = useState<string | null>(null);
  const fleetHitsRef = useRef<FleetHit[]>([]);
  const onOrderRef = useRef(onOrder);
  onOrderRef.current = onOrder;
  const [moveMode, setMoveMode] = useState(false);
  // Ankomst för marschorder (som i HoI2): ASAP, tillsammans eller vid en vald tid. Läget sparas, tiden inte.
  const [arrival, setArrivalState] = useState<Arrival>(() => {
    try {
      const m = localStorage.getItem("otw.arrival");
      return { mode: m === "together" || m === "at" ? m : localStorage.getItem("otw.syncArrival") === "1" ? "together" : "asap", at: null };
    } catch {
      return { mode: "asap", at: null };
    }
  });
  const setArrival = (a: Arrival) => {
    setArrivalState(a);
    try {
      localStorage.setItem("otw.arrival", a.mode);
    } catch {
      /* ignorera */
    }
  };
  const arrivalRef = useRef(arrival);
  arrivalRef.current = arrival;
  // Kort besked efter en order med vald ankomsttid (t.ex. att några inte hinner).
  const [arrivalNote, setArrivalNote] = useState<string | null>(null);
  useEffect(() => {
    if (!arrivalNote) return;
    const t = setTimeout(() => setArrivalNote(null), 5000);
    return () => clearTimeout(t);
  }, [arrivalNote]);
  const [hover, setHover] = useState<ProvinceId | null>(null);
  const [hoverStack, setHoverStack] = useState<UnitId[] | null>(null);
  const [areaMode, setAreaMode] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>("political");
  const [detailUnit, setDetailUnit] = useState<UnitId | null>(null);
  const [detailShip, setDetailShip] = useState<string | null>(null);
  const [seaBattle, setSeaBattle] = useState<string | null>(null);
  const [battleProvince, setBattleProvince] = useState<string | null>(null);
  const coarse = useMemo(isCoarsePointer, []);
  // Panelen för valda enheter: ihopfälld som standard på mobil, utfälld på desktop. Valet sparas.
  const [panelOpen, setPanelOpenState] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("otw.panelOpen");
      if (v !== null) return v === "1";
    } catch {
      /* lagring ej tillgänglig */
    }
    return !isCoarsePointer();
  });
  const setPanelOpen = (open: boolean) => {
    setPanelOpenState(open);
    try {
      localStorage.setItem("otw.panelOpen", open ? "1" : "0");
    } catch {
      /* ignorera */
    }
  };

  const rendererRef = useRef<MapRenderer | null>(null);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const onMapLoadedRef = useRef(onMapLoaded);
  onMapLoadedRef.current = onMapLoaded;
  const lastMapIdRef = useRef<string | null>(null);
  const camRef = useRef<Camera>({ cx: 1450, cy: 2850, zoom: 0.6 });
  const sizeRef = useRef({ w: 1, h: 1, dpr: 1 });
  const minimapRef = useRef<MinimapHandle>(null);
  const hitsRef = useRef<Hit[]>([]);
  const frameRef = useRef(0);

  // Förhandsvisning av flytt när man har enheter valda och pekar på en provins.
  // Precis beordrat mål: ingen förhandsvisning där förrän pekaren flyttats (rutten syns ändå).
  const [orderedTarget, setOrderedTarget] = useState<ProvinceId | null>(null);
  useEffect(() => setOrderedTarget((t) => (t === hover ? t : null)), [hover]);
  const preview = useMemo(
    () => (hover && hover !== orderedTarget && selected.length > 0 ? computePreview(state, you, selected, hover) : null),
    [hover, orderedTarget, selected, state, you],
  );
  const animRef = useRef<RouteAnim | null>(null);

  // Landsnamn räknas om när kontrollen över provinser ändras.
  const countryLabels = useMemo(
    () => (map ? computeCountryLabels(state, map) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, state.provinces, state.nations],
  );

  // Gränslinjer som vektorer (en gång per karta) och de som just nu är krigsgränser.
  const borders = useMemo(() => (map ? buildBorders(map) : null), [map]);
  const warBorders = useMemo(
    () =>
      map && borders
        ? warBorderPath(
            borders,
            map,
            (id) => state.provinces[id]?.controller,
            (a, b) => atWar(state, a, b),
            (t) => t === you || allied(state, you, t),
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, borders, state.provinces, state.wars, state.factions, you],
  );

  // Landgränserna som vektorer (inte i editorn, där pixelkanterna i shadern är det man redigerar).
  const landBorders = useMemo(
    () => (map && borders && !editor ? landBorderPaths(borders, map, (id) => state.provinces[id]?.owner) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, borders, state.provinces, !!editor],
  );

  // Vilken division som ligger överst i varje stapel ("provins|ägare" → enhet). Sätts när
  // spelaren väljer en enskild division (klick i stapeln, Tab eller i sidopanelen).
  const topsRef = useRef<Record<string, UnitId>>({});
  const tops = topsRef.current;
  const latest = useRef({ state, you, selected, selectedFleets, selectedWings, moveMode, preview, areaMode, coarse, countryLabels, warBorders, landBorders, mapMode, tops });
  latest.current = { state, you, selected, selectedFleets, selectedWings, moveMode, preview, areaMode, coarse, countryLabels, warBorders, landBorders, mapMode, tops };

  // Rensa bort valda enheter som inte längre finns (förintade).
  useEffect(() => {
    setSelected((sel) => {
      const kept = sel.filter((id) => state.units[id]);
      return kept.length === sel.length ? sel : kept;
    });
  }, [state.units]);
  useEffect(() => {
    if (selected.length === 0) setMoveMode(false);
  }, [selected]);

  // --- Ladda kartan ---------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setMap(null);
    loadMap(mapId, mapVersion)
      .then((m) => {
        if (cancelled) return;
        setMap(m);
        onMapLoadedRef.current?.(m);
      })
      .catch((e: unknown) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [mapId, mapVersion]);

  // --- Rita (bara när något ändrats) -----------------------------------------
  const draw = useCallback(() => {
    frameRef.current = 0;
    const r = rendererRef.current;
    const overlay = overlayRef.current;
    if (!r || !overlay || !map) return;
    const { w, h, dpr } = sizeRef.current;
    const cam = camRef.current;
    r.render(cam, w, h);
    const now = performance.now();
    if (animRef.current && now - animRef.current.start > ROUTE_ANIM_MS) animRef.current = null;
    const ctx = overlay.getContext("2d")!;
    drawOverlay(ctx, map, cam, w, h, dpr, { ...latest.current, anim: animRef.current, now }, hitsRef, fleetHitsRef);
    const ed = editorRef.current;
    if (ed?.drawOverlay) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ed.drawOverlay(ctx, editorApi());
      ctx.restore();
    }
    minimapRef.current?.redraw();
    if (animRef.current) frameRef.current = requestAnimationFrame(draw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  /** Editorns gränssnitt mot kartvyn. */
  const editorApi = (): EditorApi => {
    const cam = camRef.current;
    const { w, h } = sizeRef.current;
    const W = map!.meta.width;
    return {
      map: map!,
      renderer: rendererRef.current!,
      requestDraw: () => requestDrawRef.current(),
      zoom: cam.zoom,
      toScreen: (wx, wy) => {
        let dx = wx - cam.cx;
        if (map!.wrapX) dx = ((((dx + W / 2) % W) + W) % W) - W / 2;
        return { x: w / 2 + dx * cam.zoom, y: h / 2 + (wy - cam.cy) * cam.zoom };
      },
      focus: (wx, wy, zoom) => {
        cam.cx = wx;
        cam.cy = wy;
        if (zoom) cam.zoom = zoom;
        requestDrawRef.current();
      },
    };
  };

  const requestDraw = useCallback(() => {
    if (!frameRef.current) frameRef.current = requestAnimationFrame(draw);
  }, [draw]);
  const requestDrawRef = useRef(requestDraw);
  requestDrawRef.current = requestDraw;
  useEffect(() => onShipSpriteLoaded(() => requestDrawRef.current()), []);

  // --- Skapa renderaren och hantera storleksändring ---------------------------
  useEffect(() => {
    if (!map || !glRef.current || !wrapRef.current) return;
    try {
      rendererRef.current = new MapRenderer(glRef.current, map);
      rendererRef.current.landBorders = !editorRef.current;
      map.onTileLoaded = () => requestDraw();
      // Starta över den egna huvudstaden (eller kartans mitt). Laddas samma karta om
      // (editorn) behålls kameran.
      if (lastMapIdRef.current !== map.meta.id) {
        const st = latest.current.state;
        const cap = st.nations[latest.current.you]?.capital;
        const capP = cap ? st.provinces[cap] : undefined;
        camRef.current = {
          cx: capP?.x ?? map.meta.width / 2,
          cy: capP?.y ?? map.meta.height / 2,
          zoom: 0.6 / zoomScale(map),
        };
        lastMapIdRef.current = map.meta.id;
      }
      // Urbana provinser: stadskärnan ligger vid staden, radien efter provinsens storlek.
      rendererRef.current.setUrbanCenters(
        map.meta.provinces
          .filter((p) => p.terrain === "urban")
          .map((p) => [p.x, p.y, Math.max(25, (0.6 * Math.sqrt(p.areaKm2 / Math.PI)) / map.meta.kmPerPixel)]),
      );
    } catch (e) {
      setError(String(e));
      return;
    }
    const wrap = wrapRef.current;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth, h = wrap.clientHeight;
      sizeRef.current = { w, h, dpr };
      clampCamera(map, camRef.current, w, h);
      for (const c of [glRef.current!, overlayRef.current!]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      requestDraw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    editorRef.current?.ready?.(editorApi());
    return () => {
      ro.disconnect();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, [map, requestDraw]);

  // Jakttäckningen för kartläget Air räknas bara om när jaktens baser eller styrka (i tiotal) ändrats.
  const airSig =
    mapMode === "air"
      ? Object.values(state.wings ?? {})
          .filter((w) => w.type.includes("fighter"))
          .map((w) => `${w.id}:${w.rebase?.to ?? w.base}:${Math.round(w.strength / 10)}`)
          .sort()
          .join("|") + `#${JSON.stringify(state.wars)}`
      : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const airCoverMap = useMemo(() => (mapMode === "air" ? airCover(state, you) : null), [airSig, you, mapMode]);

  // --- Färger per provins: uppdatera när kontroll eller val ändras -----------
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    const mySupply = state.supply?.[you] ?? {};
    const nationIndex = new Map(Object.keys(state.nations).sort().map((t, i) => [t, i + 1]));
    const factionColor = new Map<string, string>();
    for (const f of state.factions ?? []) for (const m of f.members) factionColor.set(m, f.color);
    const cover = mapMode === "air" ? airCoverMap : null;
    r.terrainTint = mapMode !== "weather";
    r.setProvinceColors((id) => {
      const p = state.provinces[id];
      if (!p) return undefined;
      if (cover) {
        const c = cover.get(id);
        return airCoverColor(c?.own ?? 0, c?.enemy ?? 0, atWar(state, you, p.controller));
      }
      if (mapMode === "weather") {
        const w = weatherAt(state, p);
        return w ? GROUND_COLOR[groundAt(state, p) ?? groundOf(w)] : "#aaa592";
      }
      if (mapMode === "supply") {
        if (p.controller !== you) return atWar(state, you, p.controller) ? "#8a8274" : "#aaa592";
        return supplyColor(mySupply[id] ?? 0);
      }
      // Politiskt och fraktioner: ägarens färg; ockuperat land får ränder i ockupantens (stripeOf).
      if (mapMode === "diplomacy") return factionColor.get(p.owner) ?? NEUTRAL_COLOR;
      return state.nations[p.owner]?.color;
    },
    // Nationsgränserna följer ägaren (i försörjningsläget den som håller provinsen).
    (id) => nationIndex.get((mapMode === "supply" || mapMode === "air" ? state.provinces[id]?.controller : state.provinces[id]?.owner) ?? "") ?? 0,
    highlight !== undefined ? highlight : selectedProvince,
    (id) => state.provinces[id]?.terrain === "urban",
    (id) => {
      const p = state.provinces[id];
      if (!p || p.controller === p.owner || mapMode === "supply" || mapMode === "resources" || mapMode === "air" || mapMode === "weather") return undefined;
      if (mapMode === "diplomacy") {
        const a = factionColor.get(p.owner) ?? NEUTRAL_COLOR, b = factionColor.get(p.controller) ?? NEUTRAL_COLOR;
        return a === b ? undefined : b;
      }
      return state.nations[p.controller]?.color;
    },
    (id) => {
      if (mapMode === "weather") {
        const w = weatherAt(state, id);
        return w ? SEA_WEATHER_COLOR[w.weather] : undefined;
      }
      if (mapMode !== "naval") return undefined;
      const c = zoneController(state, id);
      if (!c) return undefined;
      return c === you || allied(state, you, c) ? NAVAL_OWN : atWar(state, you, c) ? NAVAL_ENEMY : NAVAL_OTHER;
    });
    requestDraw();
  }, [map, state.provinces, state.nations, state.supply, state.wars, state.factions, state.seaControl, state.weather, airCoverMap, selectedProvince, highlight, mapMode, you, requestDraw]);

  useEffect(() => onSelectionChange?.(selected), [selected, onSelectionChange]);
  // Flottor som slagits ihop eller sänkts försvinner ur valet.
  useEffect(() => {
    setSelectedFleets((sel) => {
      const keep = sel.filter((id) => state.fleets?.[id]);
      return keep.length === sel.length ? sel : keep;
    });
  }, [state.fleets]);
  useEffect(() => {
    setSelectedWings((sel) => {
      const keep = sel.filter((id) => state.wings?.[id]);
      return keep.length === sel.length ? sel : keep;
    });
  }, [state.wings]);
  useEffect(() => {
    if (!selectRequest) return;
    const ids = selectRequest.ids.filter((id) => latest.current.state.units[id]?.owner === latest.current.you);
    setSelected(ids);
    setSelectedProvince(null);
    const first = ids.length ? latest.current.state.provinces[latest.current.state.units[ids[0]!]!.location] : undefined;
    if (first) {
      camRef.current.cx = first.x;
      camRef.current.cy = first.y;
      requestDraw();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectRequest]);
  useEffect(() => {
    if (selected.length !== 1) return;
    const u = state.units[selected[0]!];
    if (u) topsRef.current[`${u.location}|${u.owner}`] = u.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  useEffect(requestDraw, [state.units, state.battles, state.fleets, state.wings, selected, selectedFleets, selectedWings, preview, countryLabels, warBorders, requestDraw]);

  const orderMove = useCallback(
    (target: ProvinceId) => {
      const { selected: sel, state: st, you: me } = latest.current;
      const pv = computePreview(st, me, sel, target);
      if (pv.paths.length > 0) {
        animRef.current = { unitIds: new Set(sel), paths: pv.paths, target, start: performance.now() };
        setOrderedTarget(target);
        requestDraw();
      }
      // Ankomst: tillsammans (alla når målet med den långsammaste) eller vid en vald tid.
      let arriveTick: number | undefined;
      const arr = arrivalRef.current;
      const hours = new Map<string, number>();
      for (const id of sel) {
        const u = st.units[id];
        const path = u && u.owner === me ? findPath(st, u, target) : null;
        if (u && path) hours.set(id, pathHours(st, u, path));
      }
      if (arr.mode === "together" && hours.size > 1) {
        const max = Math.max(...hours.values());
        if (max > 0) arriveTick = st.tick + Math.ceil(max);
      } else if (arr.mode === "at" && arr.at !== null && arr.at > st.tick) {
        arriveTick = arr.at;
        const late = [...hours.values()].filter((h) => st.tick + Math.ceil(h) > arr.at!);
        const when = tickLabel(st, arr.at);
        if (hours.size === 0) setArrivalNote(null);
        else if (late.length === 0) setArrivalNote(`${hours.size === 1 ? "The division" : `All ${hours.size} divisions`} will arrive ${when}.`);
        else {
          const latest = st.tick + Math.ceil(Math.max(...late));
          const who =
            late.length === hours.size
              ? hours.size === 1
                ? "The division cannot"
                : `None of the ${hours.size} divisions can`
              : `${late.length} of ${hours.size} divisions cannot`;
          setArrivalNote(`!${who} arrive by ${when} – ${late.length === 1 ? "it leaves" : "they leave"} at once (the last arrives ${tickLabel(st, latest)}).`);
        }
      }
      // Divisioner i samma armé och provins går som en enhet (moveGroup), i den långsammastes takt.
      const groups = new Map<string, string[]>();
      const single: string[] = [];
      for (const id of sel) {
        const u = st.units[id];
        const army = u && u.owner === me ? armyOf(st, id) : undefined;
        if (!u || !army) {
          single.push(id);
          continue;
        }
        const key = `${army.id}|${u.location}`;
        const g = groups.get(key);
        if (g) g.push(id);
        else groups.set(key, [id]);
      }
      for (const ids of groups.values()) {
        if (ids.length > 1) onOrder({ type: "moveGroup", unitIds: ids, target, ...(arriveTick !== undefined ? { arriveTick } : {}) });
        else single.push(ids[0]!);
      }
      for (const id of single) onOrder({ type: "move", unitId: id, target, ...(arriveTick !== undefined ? { arriveTick } : {}) });
      setMoveMode(false);
    },
    [onOrder, requestDraw],
  );

  // --- Interaktion ------------------------------------------------------------
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || !map) return;
    type Ptr = { x: number; y: number; sx: number; sy: number; t: number; button: number; shift: boolean; ctrl?: boolean; touch: boolean; moved: boolean; editor?: boolean };
    const pointers = new Map<number, Ptr>();
    let pinch: { dist: number; zoom: number; wx: number; wy: number } | null = null;
    let longPress: ReturnType<typeof setTimeout> | null = null;
    let longPressed = false;
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;

    const toWorld = (sx: number, sy: number) => {
      const cam = camRef.current;
      const { w, h } = sizeRef.current;
      return { x: cam.cx + (sx - w / 2) / cam.zoom, y: cam.cy + (sy - h / 2) / cam.zoom };
    };
    const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const clampCam = () => clampCamera(map, camRef.current, sizeRef.current.w, sizeRef.current.h);
    const hitAt = (sx: number, sy: number) =>
      [...hitsRef.current].reverse().find((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
    const provinceAtScreen = (sx: number, sy: number) => {
      const hit = hitAt(sx, sy);
      if (hit) return hit.stack.province;
      const w = toWorld(sx, sy);
      const id = provinceAt(map, w.x, w.y);
      // Havszoner används inte i spelet än (ingen flotta).
      return id && latest.current.state.provinces[id] ? id : null;
    };
    const cancelLongPress = () => {
      if (longPress) clearTimeout(longPress);
      longPress = null;
    };
    const updateHover = (sx: number, sy: number) => {
      const p = provinceAtScreen(sx, sy);
      setHover((cur) => (cur === p ? cur : p));
      const hit = hitAt(sx, sy);
      const ids = hit && !hit.cluster ? hit.stack.units.map((u) => u.id) : null;
      setHoverStack((cur) => (cur?.join() === ids?.join() ? cur : ids));
      const tip = tooltipRef.current;
      if (tip) {
        tip.style.transform = `translate(${Math.round(sx + 16)}px, ${Math.round(sy + 18)}px)`;
        tip.style.display = p ? "block" : "none";
      }
    };
    const hideHover = () => {
      setHover(null);
      setHoverStack(null);
      if (tooltipRef.current) tooltipRef.current.style.display = "none";
    };

    const onClick = (sx: number, sy: number, shift: boolean) => {
      const ed = editorRef.current;
      if (ed?.click) {
        const w = toWorld(sx, sy);
        ed.click(w, provinceAt(map, w.x, w.y), { shift }, editorApi());
        return;
      }
      const { you, selected, moveMode } = latest.current;
      if (pickRef.current) {
        // Mål för ett flyguppdrag: provins eller havszon.
        const w = toWorld(sx, sy);
        const place = provinceAt(map, w.x, w.y);
        const pick = pickRef.current;
        setPickTarget(null);
        if (place) pick.cb(place);
        return;
      }
      const province = provinceAtScreen(sx, sy);
      if (moveMode) {
        if (province) orderMove(province);
        return;
      }
      const fh = [...fleetHitsRef.current].reverse().find((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
      if (fh?.battle) {
        setBattleProvince(fh.battle);
        return;
      }
      if (fh?.seaBattle) {
        setSeaBattle(fh.seaBattle);
        return;
      }
      if (fh?.airPlace) {
        setAirPlace(fh.airPlace);
        return;
      }
      if (fh?.wingIds) {
        // Flygflottiljer: klick väljer alla på basen; klick igen bläddrar en i taget.
        const cur = latest.current.selectedWings;
        const ids = fh.wingIds;
        const same = cur.length > 0 && cur.every((id) => ids.includes(id));
        let next = ids;
        if (same && ids.length > 1) {
          if (cur.length === ids.length) next = [ids[0]!];
          else if (cur.length === 1) {
            const i = ids.indexOf(cur[0]!);
            next = i >= ids.length - 1 ? ids : [ids[i + 1]!];
          }
        }
        setSelectedWings(next);
        setSelectedFleets([]);
        setSelected([]);
        setSelectedProvince(null);
        return;
      }
      if (fh) {
        // Flottor: klick väljer flottorna på platsen; klick igen bläddrar mellan dem en i taget.
        const cur = latest.current.selectedFleets;
        const same = cur.length > 0 && cur.every((id) => fh.fleetIds.includes(id));
        let next = fh.fleetIds;
        if (same && fh.fleetIds.length > 1) {
          if (cur.length === fh.fleetIds.length) next = [fh.fleetIds[0]!];
          else if (cur.length === 1) {
            const i = fh.fleetIds.indexOf(cur[0]!);
            next = i >= fh.fleetIds.length - 1 ? fh.fleetIds : [fh.fleetIds[i + 1]!];
          }
        }
        setSelectedFleets(next);
        setSelectedWings([]);
        setSelected([]);
        setSelectedProvince(null);
        return;
      }
      setSelectedFleets([]);
      setSelectedWings([]);
      const hit = hitAt(sx, sy);
      if (hit?.cluster) {
        // Grupp i utzoomat läge: zooma in dit.
        const cam = camRef.current;
        cam.cx = hit.cluster.wx;
        cam.cy = hit.cluster.wy;
        cam.zoom = Math.max(0.6, cam.zoom * 2.2);
        clampCam();
        requestDraw();
        return;
      }
      if (hit && canCommand(state, you, hit.stack.owner)) {
        const ids = hit.stack.units.map((u) => u.id);
        // På pekskärm lägger varje tryck till/tar bort stapeln (flerval utan shift).
        if (shift || latest.current.coarse) {
          const all = ids.every((id) => selected.includes(id));
          setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
        } else {
          // Klick på en stapel som redan är vald bläddrar mellan formationerna: hela stapeln →
          // första armén (eller fria divisionen) → nästa … → hela stapeln igen. Arméer väljs hela.
          const st = latest.current.state;
          const order = stackOrder(st, hit.stack.units);
          const forms = formations(st, order.flatMap((id) => st.units[id] ?? []));
          const inStack = selected.filter((id) => ids.includes(id));
          const onlyThis = selected.length > 0 && inStack.length === selected.length;
          if (forms.length === 1) setSelected(onlyThis && inStack.length === ids.length ? [] : ids);
          else if (onlyThis && inStack.length === ids.length) setSelected(forms[0]!);
          else if (onlyThis) {
            const i = forms.findIndex((f) => sameSet(f, inStack));
            setSelected(i < 0 || i >= forms.length - 1 ? ids : forms[i + 1]!);
          } else setSelected(ids);
        }
        setSelectedProvince(null);
        return;
      }
      // Klick på en provins avmarkerar alltid enheterna och visar provinsinfo.
      setSelected([]);
      setSelectedProvince(province);
    };

    const finishBox = () => {
      if (!box) return;
      const { you } = latest.current;
      const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
      const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
      const ids = hitsRef.current
        .filter((h) => canCommand(state, you, h.stack.owner) && h.x + h.w > x0 && h.x < x1 && h.y + h.h > y0 && h.y < y1)
        .flatMap((h) => h.stack.units.map((u) => u.id));
      // Flottor och flygflottiljer i rutan (egna). Divisioner går före, sedan flottor, sist flyget,
      // så att bara en sidopanel öppnas.
      const inBox = fleetHitsRef.current.filter((h) => canCommand(state, you, h.owner) && !h.seaBattle && !h.airPlace && h.x + h.w > x0 && h.x < x1 && h.y + h.h > y0 && h.y < y1);
      const fleetIds = [...new Set(inBox.flatMap((h) => h.fleetIds))];
      const wingIds = [...new Set(inBox.flatMap((h) => h.wingIds ?? []))];
      if (ids.length > 0) {
        setSelected((sel) => [...new Set([...sel, ...ids])]);
        setSelectedFleets([]);
        setSelectedWings([]);
      } else if (fleetIds.length > 0) {
        setSelected([]);
        setSelectedWings([]);
        setSelectedFleets((sel) => [...new Set([...sel, ...fleetIds])]);
      } else if (wingIds.length > 0) {
        setSelected([]);
        setSelectedFleets([]);
        setSelectedWings((sel) => [...new Set([...sel, ...wingIds])]);
      }
      setSelectedProvince(null);
      setAreaMode(false);
      box = null;
      if (boxRef.current) boxRef.current.style.display = "none";
    };

    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const p = local(e);
      const touch = e.pointerType !== "mouse";
      pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), button: e.button, shift: e.shiftKey, ctrl: e.altKey || (e.ctrlKey && !IS_MAC), touch, moved: false });
      longPressed = false;
      const ed = editorRef.current;
      if (ed?.pointerDown && pointers.size === 1 && e.button === 0 && ed.pointerDown(toWorld(p.x, p.y), e, editorApi())) {
        pointers.get(e.pointerId)!.editor = true;
        requestDraw();
        return;
      }
      if (pointers.size === 2) {
        cancelLongPress();
        const [a, b] = [...pointers.values()];
        const mid = toWorld((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: camRef.current.zoom, wx: mid.x, wy: mid.y };
        return;
      }
      if (editorRef.current) return; // i editorn: bara panorering, zoom och klick
      if (touch && latest.current.selected.length > 0) {
        longPress = setTimeout(() => {
          const target = provinceAtScreen(p.x, p.y);
          if (target) {
            longPressed = true;
            navigator.vibrate?.(15);
            orderMove(target);
          }
        }, LONG_PRESS_MS);
      }
      if ((!touch && e.button === 0 && e.shiftKey) || (latest.current.areaMode && pointers.size === 1)) {
        box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        cancelLongPress();
      }
    };

    const move = (e: PointerEvent) => {
      const p = local(e);
      const ptr = pointers.get(e.pointerId);
      const ed = editorRef.current;
      if (ed?.hover && e.pointerType === "mouse") {
        ed.hover(toWorld(p.x, p.y), editorApi());
        requestDraw();
      }
      if (ptr?.editor) {
        ed?.pointerMove?.(toWorld(p.x, p.y), e, editorApi());
        ptr.x = p.x;
        ptr.y = p.y;
        requestDraw();
        return;
      }
      if (!ptr) {
        if (e.pointerType === "mouse") updateHover(p.x, p.y);
        return;
      }
      if (Math.hypot(p.x - ptr.sx, p.y - ptr.sy) > TAP_SLOP) {
        ptr.moved = true;
        cancelLongPress();
      }
      const cam = camRef.current;
      if (box) {
        box.x1 = p.x;
        box.y1 = p.y;
        const b = boxRef.current;
        if (b) {
          b.style.display = "block";
          b.style.left = `${Math.min(box.x0, box.x1)}px`;
          b.style.top = `${Math.min(box.y0, box.y1)}px`;
          b.style.width = `${Math.abs(box.x1 - box.x0)}px`;
          b.style.height = `${Math.abs(box.y1 - box.y0)}px`;
        }
      } else if (pointers.size === 1 && ptr.moved && ptr.button !== 2) {
        cam.cx -= (p.x - ptr.x) / cam.zoom;
        cam.cy -= (p.y - ptr.y) / cam.zoom;
      }
      ptr.x = p.x;
      ptr.y = p.y;
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        cam.zoom = pinch.zoom * (dist / Math.max(1, pinch.dist));
        clampCam();
        const { w, h } = sizeRef.current;
        const mx = (a!.x + b!.x) / 2, my = (a!.y + b!.y) / 2;
        cam.cx = pinch.wx - (mx - w / 2) / cam.zoom;
        cam.cy = pinch.wy - (my - h / 2) / cam.zoom;
      }
      clampCam();
      if (!ptr.touch) updateHover(p.x, p.y);
      requestDraw();
    };

    const up = (e: PointerEvent) => {
      cancelLongPress();
      const ptr = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (ptr?.editor) {
        const p = local(e);
        editorRef.current?.pointerUp?.(toWorld(p.x, p.y), e, editorApi());
        requestDraw();
        return;
      }
      if (!ptr || pointers.size > 0) return;
      if (box) return finishBox();
      if (longPressed || ptr.moved) return;
      if (ptr.button === 2) {
        // Högerklick med egna flygflottiljer valda: ombasera till flygbasen.
        const wings = latest.current.selectedWings.filter((id) => latest.current.state.wings?.[id]?.owner === latest.current.you);
        if (wings.length > 0) {
          const target = provinceAtScreen(ptr.x, ptr.y);
          if (target) for (const id of wings) onOrderRef.current({ type: "rebaseWing", wingId: id, to: target });
          return;
        }
        // Högerklick med egna flottor valda: segla till havszonen eller marinbasen.
        const fleets = latest.current.selectedFleets.filter((id) => latest.current.state.fleets?.[id]?.owner === latest.current.you);
        if (fleets.length > 0) {
          const w = toWorld(ptr.x, ptr.y);
          const id = provinceAt(map, w.x, w.y);
          if (id) for (const f of fleets) onOrderRef.current({ type: "moveFleet", fleetId: f, to: id });
          return;
        }
        // Ctrl + högerklick (Alt/Option + högerklick, på Mac där Ctrl + klick redan är högerklick):
        // strategisk omgruppering med järnväg (som i HoI2).
        const target = provinceAtScreen(ptr.x, ptr.y);
        if (target && ptr.ctrl && latest.current.selected.length > 0) {
          const { selected: sel, state: st, you: me } = latest.current;
          for (const id of sel) if (st.units[id] && canCommand(st, me, st.units[id]!.owner)) onOrderRef.current({ type: "railMove", unitId: id, target });
          return;
        }
        // Högerklick: flytta/anfalla med valda enheter.
        if (target && latest.current.selected.length > 0) orderMove(target);
        return;
      }
      if (ptr.button === 0) onClick(ptr.x, ptr.y, ptr.shift);
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      const before = toWorld(p.x, p.y);
      const cam = camRef.current;
      cam.zoom *= Math.exp(-e.deltaY * 0.0015);
      clampCam();
      const { w, h } = sizeRef.current;
      cam.cx = before.x - (p.x - w / 2) / cam.zoom;
      cam.cy = before.y - (p.y - h / 2) / cam.zoom;
      clampCam();
      requestDraw();
    };

    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const cam = camRef.current;
      const k = e.key.toLowerCase();
      const pan = KEY_PAN / cam.zoom;
      if (k === "escape") {
        setDetailUnit(null);
        setDetailShip(null);
        setSeaBattle(null);
        setAirPlace(null);
        setPickTarget(null);
        setBattleProvince(null);
        setAreaMode(false);
        setSelected([]);
        setSelectedFleets([]);
        setSelectedWings([]);
        setMoveMode(false);
        setSelectedProvince(null);
      } else if (k === "tab" && latest.current.selected.length > 0) {
        // Tab / Shift+Tab: nästa/föregående division i den valda stapeln.
        const { state: st, selected: sel } = latest.current;
        const first = st.units[sel[0]!];
        if (!first || !sel.every((id) => st.units[id]?.location === first.location)) return;
        const order = stackOrder(
          st,
          Object.values(st.units).filter((u) => u.location === first.location && u.owner === first.owner),
        );
        const forms = formations(st, order.flatMap((id) => st.units[id] ?? []));
        if (forms.length < 2) return;
        const cur = forms.findIndex((f) => sameSet(f, sel));
        const i = cur >= 0 ? cur : e.shiftKey ? 0 : -1;
        const next = (i + (e.shiftKey ? -1 : 1) + forms.length) % forms.length;
        setSelected(forms[next]!);
      } else if (k === "m" && latest.current.selected.length > 0) setMoveMode((m) => !m);
      else if (k === "v") setMapMode((m) => (m === "political" ? "supply" : "political"));
      else if (k === "r") setMapMode((m) => (m === "resources" ? "political" : "resources"));
      else if (k === "g") setMapMode((m) => (m === "diplomacy" ? "political" : "diplomacy"));
      else if (k === "b") setMapMode((m) => (m === "naval" ? "political" : "naval"));
      else if (k === "l") setMapMode((m) => (m === "air" ? "political" : "air"));
      else if (k === "e") setMapMode((m) => (m === "weather" ? "political" : "weather"));
      else if (k === "h") latest.current.selected.forEach((id) => onOrder({ type: "halt", unitId: id }));
      else if (k === "i") {
        const sel = latest.current.selected;
        const fl = latest.current.selectedFleets;
        if (sel.length === 0 && fl.length > 0) {
          const first = latest.current.state.fleets?.[fl[0]!]?.ships[0]?.id ?? null;
          setDetailShip((d) => (d ? null : first));
        } else setDetailUnit((d) => (d ? null : sel.length > 0 ? sel[0]! : null));
      }
      else if (k === "arrowleft" || k === "a") cam.cx -= pan;
      else if (k === "arrowright" || k === "d") cam.cx += pan;
      else if (k === "arrowup" || k === "w") cam.cy -= pan;
      else if (k === "arrowdown" || k === "s") cam.cy += pan;
      else if (k === "+" || k === "=") cam.zoom *= 1.25;
      else if (k === "-") cam.zoom /= 1.25;
      else return;
      e.preventDefault();
      clampCam();
      requestDraw();
    };

    const noMenu = (e: MouseEvent) => e.preventDefault();
    // iOS Safari startar textmarkering/förstoringsglas vid långa tryck om inte touchstart stoppas.
    // Pointer events (som vi använder) påverkas inte.
    const noTouchDefault = (e: TouchEvent) => e.preventDefault();
    const noSelect = (e: Event) => e.preventDefault();

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", hideHover);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", noMenu);
    el.addEventListener("touchstart", noTouchDefault, { passive: false });
    el.addEventListener("selectstart", noSelect);
    window.addEventListener("keydown", key);
    return () => {
      cancelLongPress();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", hideHover);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", noMenu);
      el.removeEventListener("touchstart", noTouchDefault);
      el.removeEventListener("selectstart", noSelect);
      window.removeEventListener("keydown", key);
    };
  }, [map, onOrder, orderMove, requestDraw]);

  // --- Panel ------------------------------------------------------------------
  const selUnits = selected.flatMap((id) => state.units[id] ?? []);
  const province = selectedProvince ? state.provinces[selectedProvince] : undefined;
  const hoverProvince = hover ? state.provinces[hover] : undefined;

  return (
    <div className={`mapwrap ${moveMode ? "movemode" : ""} ${selUnits.length > 0 ? "hasselection" : ""}`} ref={wrapRef}>
      <canvas ref={glRef} className="maplayer" />
      <canvas ref={overlayRef} className="maplayer overlay" />
      <div ref={boxRef} className="selectbox" />
      {map && !editor && (
        <Minimap
          ref={minimapRef}
          map={map}
          state={state}
          view={() => {
            const cam = camRef.current, { w, h } = sizeRef.current;
            return { cx: cam.cx, cy: cam.cy, w: w / cam.zoom, h: h / cam.zoom };
          }}
          onJump={(x, y) => {
            camRef.current.cx = x;
            camRef.current.cy = y;
            const { w, h } = sizeRef.current;
            clampCamera(map, camRef.current, w, h);
            requestDraw();
          }}
        />
      )}
      {!map && !error && <div className="maploading">Loading map…</div>}
      {error && <div className="maploading error">{error}</div>}
      {moveMode && (
        <div className="modebanner">
          <span>
            {coarse ? "Tap" : "Click"} the destination for {selUnits.length === 1 ? selUnits[0]!.name : `${selUnits.length} units`}
          </span>
          <button onClick={() => setMoveMode(false)}>Cancel</button>
        </div>
      )}
      {pickTarget && (
        <div className="modebanner">
          <span>
            {coarse ? "Tap" : "Click"} {pickTarget.label ?? "the target province or sea zone for the mission"}
          </span>
          <button onClick={() => setPickTarget(null)}>Cancel</button>
        </div>
      )}
      {areaMode && (
        <div className="modebanner">
          <span>Drag to select an area</span>
          <button onClick={() => setAreaMode(false)}>Cancel</button>
        </div>
      )}
      {!moveMode && (
        <div className="maptools">
          <div className="mapmodes" role="group" aria-label="Map mode">
            {MAP_MODES.map((m) => (
              <button key={m.id} className={mapMode === m.id ? "active" : ""} onClick={() => setMapMode(m.id)} title={m.title} aria-label={m.title} aria-pressed={mapMode === m.id}>
                <MapModeIcon mode={m.id} />
              </button>
            ))}
          </div>
          {coarse && (
            <button className={`areabtn${areaMode ? " active" : ""}`} onClick={() => setAreaMode((a) => !a)} title="Area select" aria-label="Area select">
              ⬚
            </button>
          )}
        </div>
      )}
      {mapMode === "resources" && !moveMode && (
        <div className="supplylegend reslegendbar">
          {RESOURCES.filter((r) => r !== "food").map((r) => (
            <span key={r} className="reslegend">
              <ResourceIcon resource={r} /> {RESOURCE_NAMES[r]}
            </span>
          ))}
        </div>
      )}
      {mapMode === "diplomacy" && !moveMode && (
        <div className="supplylegend reslegendbar">
          {(state.factions ?? []).map((f) => (
            <span key={f.id} className="reslegend">
              <span style={{ background: f.color }} /> {f.name}
            </span>
          ))}
          <span className="reslegend">
            <span style={{ background: NEUTRAL_COLOR }} /> Not aligned
          </span>
        </div>
      )}
      {mapMode === "naval" && !moveMode && (
        <div className="supplylegend reslegendbar">
          <span className="reslegend">
            <span style={{ background: NAVAL_OWN }} /> Our side holds the sea
          </span>
          <span className="reslegend">
            <span style={{ background: NAVAL_ENEMY }} /> Enemy holds the sea
          </span>
          <span className="reslegend">
            <span style={{ background: NAVAL_OTHER }} /> Other navies
          </span>
          <span className="reslegend">
            <span className="raidkey" /> Raiders
          </span>
          <span className="reslegend">
            <span className="routekey" /> Our sea trade
          </span>
        </div>
      )}
      {mapMode === "air" && !moveMode && (
        <div className="supplylegend reslegendbar">
          <span className="reslegend" title="Our and allied fighters within range clearly outnumber the enemy's">
            <span style={{ background: AIR_OWN }} /> Our air cover
          </span>
          <span className="reslegend" title="Both sides' fighters reach; neither has a clear edge">
            <span style={{ background: AIR_CONTESTED }} /> Contested
          </span>
          <span className="reslegend" title="Enemy fighters within range clearly outnumber ours">
            <span style={{ background: AIR_ENEMY }} /> Enemy air cover
          </span>
          <span className="reslegend">
            <span style={{ background: AIR_NONE }} /> No fighters in range
          </span>
          <span className="reslegend">AA · R = anti-aircraft and radar level</span>
        </div>
      )}
      {arrivalNote && (
        <div className={`toast arrivalnote${arrivalNote.startsWith("!") ? "" : " ok"}`} role="status">
          {arrivalNote.replace(/^!/, "")}
        </div>
      )}
      {mapMode === "weather" && !moveMode && (
        <div className="supplylegend reslegendbar">
          {(Object.keys(GROUND_COLOR) as Ground[]).map((g) => (
            <span key={g} className="reslegend">
              <span style={{ background: GROUND_COLOR[g] }} /> {GROUND_NAMES[g]}
            </span>
          ))}
          {(["rain", "storm", "snow", "blizzard", "sandstorm"] as WeatherSymbol[]).map((w) => (
            <span key={w} className="reslegend wxlegend">
              <WeatherIcon symbol={w} size={18} /> {SYMBOL_NAMES[w]}
            </span>
          ))}
          <span className="reslegend" title="Sea zones are coloured by today's weather; storms halve detection and stop landings">
            <span style={{ background: SEA_WEATHER_COLOR.storm }} /> Storm at sea
          </span>
          <span className="reslegend dim">Mud and snow slow movement and weaken attacks; storms ground aircraft</span>
        </div>
      )}
      {mapMode === "supply" && !moveMode && (
        <div className="supplylegend">
          <span style={{ background: supplyColor(1) }} /> Full <span style={{ background: supplyColor(0.5) }} /> Low{" "}
          <span style={{ background: supplyColor(0) }} /> None
        </div>
      )}

      {detailUnit && (
        state.units[detailUnit] && knownTo(state, you, state.units[detailUnit]!.owner, state.units[detailUnit]!.seen) ? (
          <UnitView state={state} you={you} unitId={detailUnit} onOrder={onOrder} onClose={() => setDetailUnit(null)} />
        ) : null
      )}
      {airPlace && !detailShip && !detailUnit && <AirCombatView state={state} you={you} place={airPlace} onClose={() => setAirPlace(null)} />}
      {detailShip && !detailUnit && <ShipView state={state} you={you} shipId={detailShip} onClose={() => setDetailShip(null)} />}
      {seaBattle && !detailShip && !detailUnit && (
        <SeaBattleView state={state} you={you} zone={seaBattle} onClose={() => setSeaBattle(null)} onShip={setDetailShip} />
      )}
      {battleProvince && !detailUnit && (
        <BattleView state={state} you={you} province={battleProvince} onClose={() => setBattleProvince(null)} onUnit={setDetailUnit} />
      )}

      {!coarse && (
        <div ref={tooltipRef} className="maptooltip">
          {hoverProvince && (!hoverStack || selected.length > 0) && (
            <TooltipText state={state} you={you} province={hoverProvince.id} preview={preview} arrival={arrival} />
          )}
          {hoverStack && selected.length === 0 && <StackTooltip state={state} you={you} ids={hoverStack} />}
        </div>
      )}

      {/* I flyttläget döljs panelen helt, så att hela kartan går att trycka på. */}
      {selUnits.length > 0 && !moveMode && (
        <UnitPanel
          state={state}
          you={you}
          selected={selected}
          coarse={coarse}
          open={panelOpen}
          onOpen={setPanelOpen}
          onToggle={(id) => setSelected((sel) => toggleFormation(latest.current.state, sel, id))}
          onSelectOnly={(id) => setSelected([id])}
          onDetails={setDetailUnit}
          onMove={() => setMoveMode(true)}
          onHalt={() => selUnits.forEach((u) => onOrder({ type: "halt", unitId: u.id }))}
          onDeselect={() => setSelected([])}
          onOrder={onOrder}
          onPickTarget={(cb, label) => setPickTarget({ cb, label })}
          arrival={arrival}
          onSelectMany={setSelected}
          onArrival={setArrival}
        />
      )}

      {selectedFleets.length > 0 && (
        <FleetPanel
          state={state}
          you={you}
          fleetIds={selectedFleets}
          onOrder={onOrder}
          onSelect={setSelectedFleets}
          onClose={() => setSelectedFleets([])}
          onShipDetails={(id) => {
            setDetailUnit(null);
            setDetailShip(id);
          }}
          onSeaBattle={setSeaBattle}
        />
      )}

      {selectedWings.length > 0 && (
        <AirPanel
          state={state}
          you={you}
          wingIds={selectedWings}
          onOrder={onOrder}
          onSelect={setSelectedWings}
          onClose={() => setSelectedWings([])}
          onPickTarget={(cb) => setPickTarget({ cb })}
        />
      )}

      {selUnits.length === 0 && selectedFleets.length === 0 && selectedWings.length === 0 && province && (
        <ProvincePanel
          key={province.id}
          state={state}
          you={you}
          provinceId={province.id}
          onClose={() => setSelectedProvince(null)}
          onOrder={onOrder}
          onDetails={setDetailUnit}
          onBattle={setBattleProvince}
          onSelectUnit={(id) => {
            setSelected([id]);
            setSelectedProvince(null);
          }}
        />
      )}
    </div>
  );
}

function StackTooltip({ state, you, ids }: { state: GameState; you: string; ids: UnitId[] }) {
  const units = ids.flatMap((id) => state.units[id] ?? []);
  if (units.length === 0) return null;
  const own = canCommand(state, you, units[0]!.owner);
  return (
    <div className="stacktip">
      {units.map((u) => {
        const st = unitStatus(state, u);
        const show = own || st.activity === "attacking" || st.activity === "defending";
        return (
          <div key={u.id}>
            {knownTo(state, you, u.owner, u.seen) ? (
              <>
                <strong>{u.name}</strong> <span>{Math.round(u.strength)}%</span>
              </>
            ) : (
              <strong>{state.unitTypes[u.type]?.name ?? "Division"}</strong>
            )}
            {show && <em className={`st-${st.activity}`}> {st.text}</em>}
            {own && supplyText(state, u) && <em className={supplyAt(state, u) <= 0 ? "nosupply" : "lowsupply"}> · {supplyText(state, u)}</em>}
          </div>
        );
      })}
    </div>
  );
}

function TooltipText({
  state,
  you,
  province,
  preview,
  arrival,
}: {
  state: GameState;
  you: string;
  province: ProvinceId;
  preview: MovePreview | null;
  arrival?: Arrival;
}) {
  const p = state.provinces[province]!;
  const supply = p.controller === you ? state.supply?.[you]?.[province] : undefined;
  const owner = state.nations[p.controller]?.name ?? p.controller;
  if (!preview) {
    return (
      <>
        <strong>{p.name}</strong>
        <span>
          {owner}
          {p.controller !== p.owner && ` (occupied)`} · {TERRAIN_NAMES[p.terrain] ?? p.terrain}
          {supply !== undefined && ` · supply ${Math.round(supply * 100)}%`}
        </span>
      </>
    );
  }
  // Med vald ankomsttid: visa när divisionerna når fram, eller att de inte hinner.
  const at = arrival?.mode === "at" && arrival.at !== null && arrival.at > state.tick ? arrival.at : null;
  const eta =
    preview.hours === null
      ? ""
      : at !== null
        ? state.tick + Math.ceil(preview.hours) <= at
          ? ` · arrive ${tickLabel(state, at)}`
          : ` · too far for ${tickLabel(state, at)} (earliest ${tickLabel(state, state.tick + Math.ceil(preview.hours))})`
        : ` · ${formatHours(preview.hours)}`;
  const line =
    preview.kind === "attack"
      ? `Attack ${p.name} (${preview.defenders} defending${preview.river ? ", across river" : ""})${eta}`
      : preview.kind === "capture"
        ? `Capture ${p.name}${eta}`
        : preview.kind === "move"
          ? `Move to ${p.name}${eta}`
          : preview.kind === "here"
            ? `Already in ${p.name}`
            : atWar(state, you, p.controller) || p.controller === you
              ? `No route to ${p.name}`
              : `${p.name}: ${owner} – not at war`;
  return <strong className={`tip-${preview.kind}`}>{line}</strong>;
}

export function SymbolIcon({ symbol, color }: { symbol: Parameters<typeof drawSymbol>[1]; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = 26 * dpr;
    c.height = 18 * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 26, 18);
    drawSymbol(ctx, symbol, 4, 3, 18, 12);
  }, [symbol, color]);
  return <canvas ref={ref} className="symbolicon" />;
}

// ---------------------------------------------------------------------------

/** Hur mycket större kartpixlarna är än på testkartan (0,75 km/px): 1 där, ~0,36 på världskartan. */
/** Counterns storlek (andel av full storlek) vid en viss provinszoom. */
function counterScale(nz: number) {
  return Math.max(0.55, Math.min(1, nz / 0.55));
}

/** Zoomnivåer för counter-layouten: provinszoom 0,55 × 1,5^k. */
const LAYOUT_STEP = 1.5;

interface LaidOut {
  stack: Stack;
  provinces: string[];
  /** Ankare (provinsens eller gruppens mittpunkt) och counterns mitt, i kartkoordinater. */
  ax: number;
  ay: number;
  cx: number;
  cy: number;
}

let layoutCache: { key: string; units: unknown; provinces: unknown; out: LaidOut[] } | null = null;

/**
 * Var counters ska stå, i kartkoordinater. Layouten görs för den närmast lägre zoomnivån
 * (0,55 × 1,5^k i provinsskala) där counters tar störst plats, så att de inte överlappar inom nivån;
 * den ändras alltså bara när man zoomar förbi en nivå, inte när kartan flyttas. Alla staplar i
 * världen räknas (inte bara de synliga), annars skulle platserna bero på utsnittet.
 */
function counterLayout(
  state: GameState,
  stacks: Stack[],
  you: string,
  nz: number,
  zoom: number,
  clusterMode: boolean,
  map: LoadedMap,
): LaidOut[] {
  const level = Math.floor(Math.log(nz / 0.55) / Math.log(LAYOUT_STEP) + 1e-9);
  const lnz = 0.55 * LAYOUT_STEP ** level;
  const lzoom = zoom * (lnz / nz); // kamerazoom vid nivåns undre gräns
  const key = `${level}|${clusterMode}|${you}|${stacks.length}`;
  if (layoutCache && layoutCache.key === key && layoutCache.units === state.units && layoutCache.provinces === state.provinces) {
    return layoutCache.out;
  }
  const scale = counterScale(lnz);
  const W = (COUNTER_W * scale) / lzoom, H = (COUNTER_H * scale) / lzoom; // counterns storlek i kartkoordinater
  const gap = (4 * scale) / lzoom;
  const MW = map.meta.width;
  const out: LaidOut[] = [];

  if (!clusterMode) {
    const byProvince = new Map<string, Stack[]>();
    for (const s of stacks) byProvince.set(s.province, [...(byProvince.get(s.province) ?? []), s]);
    for (const [pid, list] of [...byProvince].sort(([a], [b]) => a.localeCompare(b))) {
      const p = state.provinces[pid]!;
      list.sort((a, b) => (a.owner === you ? -1 : b.owner === you ? 1 : a.owner.localeCompare(b.owner)));
      list.forEach((stack, i) => {
        const cx = p.x - ((list.length - 1) * (W + gap)) / 2 + i * (W + gap);
        out.push({ stack, provinces: [pid], ax: p.x, ay: p.y, cx, cy: p.y });
      });
    }
  } else {
    // Gruppera per nation i ett rutnät i kartkoordinater (70 px på skärmen vid nivån).
    const cell = 70 / lzoom;
    const groups = new Map<string, { units: Stack["units"]; provinces: string[]; owner: string; sx: number; sy: number; n: number }>();
    for (const s of stacks) {
      const p = state.provinces[s.province]!;
      const key = `${s.owner}|${Math.floor(p.x / cell)}|${Math.floor(p.y / cell)}`;
      const g = groups.get(key) ?? { units: [], provinces: [], owner: s.owner, sx: 0, sy: 0, n: 0 };
      g.units.push(...s.units);
      g.provinces.push(s.province);
      g.sx += p.x;
      g.sy += p.y;
      g.n++;
      groups.set(key, g);
    }
    for (const [, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const ax = g.sx / g.n, ay = g.sy / g.n;
      out.push({ stack: { province: g.provinces[0]!, owner: g.owner, units: g.units }, provinces: g.provinces, ax, ay, cx: ax, cy: ay });
    }
  }

  // Knuffa isär counters som överlappar (rutnät för grannskap; deterministiskt).
  const minDx = W + gap, minDy = H + gap + (8 * scale) / lzoom;
  const dx = (a: LaidOut, b: LaidOut) => {
    let d = b.cx - a.cx;
    if (map.wrapX) d -= MW * Math.round(d / MW);
    return d;
  };
  for (let iter = 0; iter < 8; iter++) {
    let moved = false;
    const grid = new Map<string, number[]>();
    const cellOf = (it: LaidOut) => [Math.floor((map.wrapX ? ((it.cx % MW) + MW) % MW : it.cx) / minDx), Math.floor(it.cy / minDy)] as const;
    out.forEach((it, i) => {
      const [gx, gy] = cellOf(it);
      const k = `${gx},${gy}`;
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    });
    const cols = Math.ceil(MW / minDx);
    for (let i = 0; i < out.length; i++) {
      const a = out[i]!;
      const [gx, gy] = cellOf(a);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          let nx = gx + ox;
          if (map.wrapX) nx = ((nx % cols) + cols) % cols;
          for (const j of grid.get(`${nx},${gy + oy}`) ?? []) {
            if (j <= i) continue;
            const b = out[j]!;
            const ddx = dx(a, b);
            const ovx = minDx - Math.abs(ddx);
            const ovy = minDy - Math.abs(b.cy - a.cy);
            if (ovx <= 0 || ovy <= 0) continue;
            moved = true;
            if (ovx * 0.6 < ovy) {
              const d = (ovx / 2) * (ddx >= 0 ? -1 : 1);
              a.cx += d;
              b.cx -= d;
            } else {
              const d = (ovy / 2) * (a.cy <= b.cy ? -1 : 1);
              a.cy += d;
              b.cy -= d;
            }
          }
        }
      }
    }
    if (!moved) break;
  }
  layoutCache = { key, units: state.units, provinces: state.provinces, out };
  return out;
}

function zoomScale(map: LoadedMap) {
  return 0.75 / map.meta.kmPerPixel;
}

let intelCache: { units: unknown; provinces: unknown; you: string; seen: Set<string> } | null = null;
/** Provinserna där man ser främmande rörelser, räknade en gång per uppdatering av enheterna. */
function cachedIntel(state: GameState, you: string): Set<string> {
  if (!intelCache || intelCache.units !== state.units || intelCache.provinces !== state.provinces || intelCache.you !== you) {
    intelCache = { units: state.units, provinces: state.provinces, you, seen: intelProvinces(state, you) };
  }
  return intelCache.seen;
}

/** Ett litet pilhuvud vid kanten av countern, riktat (dx, dy) mot nästa provins. */
function drawMoveArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, dx: number, dy: number, scale: number, color: string, own: boolean) {
  const hw = COUNTER_W * scale / 2, hh = COUNTER_H * scale / 2;
  // Avstånd från mitten till kortets kant längs riktningen.
  const t = Math.min(Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity);
  const base = t + 3 * scale, tip = t + 15 * scale, half = 7 * scale;
  const bx = cx + dx * base, by = cy + dy * base;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx + dx * tip, cy + dy * tip);
  ctx.lineTo(bx - dy * half, by + dx * half);
  ctx.lineTo(bx + dy * half, by - dx * half);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = own ? "#f3ecd8" : "#1d1b16";
  ctx.lineWidth = 1.4;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#1d1b16";
  ctx.stroke();
  ctx.restore();
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  map: LoadedMap,
  cam: Camera,
  w: number,
  h: number,
  dpr: number,
  {
    state,
    you,
    selected,
    preview,
    countryLabels,
    warBorders,
    landBorders,
    anim,
    now,
    mapMode,
    tops,
    selectedFleets,
    selectedWings,
  }: {
    state: GameState;
    you: string;
    selected: UnitId[];
    preview: MovePreview | null;
    countryLabels: CountryLabel[];
    warBorders: { own: Path2D | null; other: Path2D | null } | null;
    landBorders: { national: Path2D; provincial: Path2D } | null;
    mapMode: MapMode;
    anim: RouteAnim | null;
    now: number;
    tops: Record<string, UnitId>;
    selectedFleets: string[];
    selectedWings: string[];
  },
  hitsRef: { current: Hit[] },
  fleetHitsRef: { current: FleetHit[] },
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const MW = map.meta.width;
  // Kartan går runt: varje punkt ritas vid den kopia som ligger närmast kameran.
  const near = (x: number) => (map.wrapX ? x + MW * Math.round((cam.cx - x) / MW) : x);
  const toScreen = (x: number, y: number) => ({ x: (near(x) - cam.cx) * cam.zoom + w / 2, y: (y - cam.cy) * cam.zoom + h / 2 });
  const visible = (s: { x: number; y: number }, m = 60) => s.x > -m && s.y > -m && s.x < w + m && s.y < h + m;
  // Zoom i "provinsskala": samma värde ger ungefär samma provinsstorlek på skärmen oavsett karta.
  const nz = cam.zoom * zoomScale(map);
  const clusterMode = nz < CLUSTER_ZOOM;
  // Kopior av kartan i sidled (för sådant som ritas i kartkoordinater).
  const copies: number[] = [];
  if (map.wrapX) {
    const half = w / 2 / cam.zoom;
    for (let k = Math.floor((cam.cx - half) / MW); k <= Math.floor((cam.cx + half) / MW); k++) copies.push(k * MW);
  } else copies.push(0);
  const worldTransform = (dx: number) =>
    ctx.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * (w / 2 - (cam.cx - dx) * cam.zoom), dpr * (h / 2 - cam.cy * cam.zoom));
  const at = (pid: string) => {
    const p = state.provinces[pid]!;
    return toScreen(p.x, p.y);
  };

  // Landsnamn i bakgrunden (i kartkoordinater, skalar med zoomen).
  ctx.save();
  for (const dx of copies) {
    worldTransform(dx);
    drawCountryLabels(ctx, countryLabels, cam.zoom);
  }
  ctx.restore();

  // Floder (ritas i kartkoordinater via en transform).
  if (map.rivers) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const dx of copies) {
      worldTransform(dx);
      // Bredare inzoomat (upp till ~3,6 px), smala utzoomat.
      ctx.strokeStyle = "rgba(52, 86, 112, 0.85)";
      ctx.lineWidth = Math.max(1.5, 3.6 * Math.min(1, nz)) / cam.zoom;
      ctx.stroke(map.rivers.major);
      if (nz >= 0.3) {
        ctx.strokeStyle = "rgba(52, 86, 112, 0.6)";
        ctx.lineWidth = Math.max(1, 1.8 * Math.min(1, nz)) / cam.zoom;
        ctx.stroke(map.rivers.minor);
      }
    }
    ctx.restore();
  }

  // Landgränser som utjämnade vektorer med en mjuk skugga (i stället för shaderns pixelkanter).
  // Provinsgränserna tunna och tonas bort långt utzoomat; nationsgränserna kraftigare.
  if (landBorders) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const f = Math.max(0, Math.min(1, (nz - 0.12) / 0.5));
    const px = 1 / cam.zoom;
    const natW = 1.3 + 1.5 * f;
    for (const dx of copies) {
      worldTransform(dx);
      if (f > 0) {
        ctx.strokeStyle = `rgba(40, 34, 24, ${0.42 * f})`;
        ctx.lineWidth = (0.7 + 0.6 * f) * px;
        ctx.stroke(landBorders.provincial);
      }
      ctx.strokeStyle = "rgba(20, 15, 8, 0.16)";
      ctx.lineWidth = (natW + 3) * px;
      ctx.stroke(landBorders.national);
      ctx.strokeStyle = "rgba(30, 25, 18, 0.85)";
      ctx.lineWidth = natW * px;
      ctx.stroke(landBorders.national);
    }
    ctx.restore();
  }

  // Fronter: heldragna linjer (bredd i skärmpixlar). Andras krig tunna och dämpade; den egna
  // fronten (där du eller en allierad står) kraftig, med en ljus kant under för kontrast.
  if (warBorders && (warBorders.own || warBorders.other)) {
    ctx.save();
    const px = 1 / cam.zoom;
    const lw = Math.max(3.5, 6 * Math.min(1, nz / 0.6));
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const dx of copies) {
      worldTransform(dx);
      if (warBorders.other) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.1)";
        ctx.lineWidth = (lw * 0.55 + 3) * px;
        ctx.stroke(warBorders.other);
        ctx.strokeStyle = "rgba(120, 32, 22, 0.65)";
        ctx.lineWidth = lw * 0.55 * px;
        ctx.stroke(warBorders.other);
      }
      if (warBorders.own) {
        // Mjuk skugga, ljus kant och sedan själva fronten.
        ctx.strokeStyle = "rgba(0, 0, 0, 0.14)";
        ctx.lineWidth = (lw + 8) * px;
        ctx.stroke(warBorders.own);
        ctx.strokeStyle = "rgba(246, 236, 210, 0.8)";
        ctx.lineWidth = (lw + 3.5) * px;
        ctx.stroke(warBorders.own);
        ctx.strokeStyle = "rgba(170, 26, 16, 0.97)";
        ctx.lineWidth = lw * px;
        ctx.stroke(warBorders.own);
      }
    }
    ctx.restore();
  }

  // Huvudstäder och större städer.
  drawCities(ctx, state, map.meta, toScreen, (s) => visible(s), nz);

  // Namn: alla havszoner från SEA_NAMES_ZOOM och alla provinser från LAND_NAMES_ZOOM – samtidigt,
  // inte provins för provins efter storlek (önskemål: alla eller inga).
  if (nz >= LAND_NAMES_ZOOM || (map.wrapX && nz >= SEA_NAMES_ZOOM)) {
    drawProvinceNames(ctx, map, state, cam.zoom, toScreen, visible, nz >= LAND_NAMES_ZOOM);
  }

  // Rutter för egna enheter på väg: tunna för alla, tydliga för valda. ETA vid målet.
  const drawn = new Set<string>();
  const etaByTarget = new Map<string, number>();
  const ownMoving = Object.values(state.units)
    .filter((u) => canCommand(state, you, u.owner) && u.path.length > 0)
    .sort((a, b) => Number(selected.includes(a.id)) - Number(selected.includes(b.id)));
  const animating = anim && now - anim.start < ROUTE_GROW_MS ? anim : null;
  for (const u of ownMoving) {
    const isSel = selected.includes(u.id);
    if (animating?.unitIds.has(u.id)) continue; // ritas av animationen nedan
    const key = `${isSel ? "s" : "o"}:${[u.location, ...u.path].join(">")}`;
    const st = unitStatus(state, u);
    if (st.activity === "moving" && st.target && st.eta !== undefined) {
      etaByTarget.set(st.target, Math.max(etaByTarget.get(st.target) ?? 0, st.eta));
    }
    if (drawn.has(key)) continue;
    drawn.add(key);
    const pts = [u.location, ...u.path].map(at);
    const color = isSel ? "rgba(40, 80, 130, 0.95)" : "rgba(40, 80, 130, 0.45)";
    ctx.strokeStyle = color;
    ctx.lineWidth = isSel ? 3 : 2;
    ctx.setLineDash(isSel ? [8, 6] : [5, 6]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    arrowHead(ctx, pts[pts.length - 2]!, pts[pts.length - 1]!, color, isSel ? 12 : 9);
  }
  if (anim) drawRouteAnim(ctx, anim, now, at);
  if (!clusterMode && !animating) {
    ctx.font = "bold 11px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const [pid, eta] of etaByTarget) {
      const c = at(pid);
      if (!visible(c)) continue;
      const text = formatHours(eta);
      const tw = ctx.measureText(text).width;
      const bx = c.x + 14, by = c.y - 30;
      ctx.fillStyle = "rgba(40, 80, 130, 0.92)";
      ctx.beginPath();
      ctx.roundRect(bx, by - 8, tw + 10, 16, 8);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(text, bx + 5, by + 0.5);
    }
    ctx.textBaseline = "alphabetic";
  }

  // Förhandsvisning av flytt (där muspekaren är).
  if (preview && preview.paths.length > 0) {
    const color = preview.kind === "attack" ? "rgba(178, 48, 30, 0.85)" : preview.kind === "capture" ? "rgba(196, 120, 30, 0.9)" : "rgba(40, 80, 130, 0.85)";
    for (const path of preview.paths) {
      const pts = path.map(at);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);
      arrowHead(ctx, pts[pts.length - 2]!, pts[pts.length - 1]!, color, 14);
    }
    const t = at(preview.target);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Anfallspilar (från anfallarnas provins in i striden).
  for (const b of Object.values(state.battles)) {
    const target = at(b.province);
    const sources = new Set(b.attackers.flatMap((id) => state.units[id]?.location ?? []));
    for (const src of sources) {
      const s = at(src);
      const mid = { x: s.x + (target.x - s.x) * 0.7, y: s.y + (target.y - s.y) * 0.7 };
      ctx.strokeStyle = "rgba(139, 46, 31, 0.9)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(mid.x, mid.y);
      ctx.stroke();
      arrowHead(ctx, s, mid, "rgba(139, 46, 31, 0.9)", 14);
    }
  }

  // Counters. Fast storlek när man är inzoomad; krymper när man zoomar ut, och långt ut
  // slås närliggande staplar från samma nation ihop till grupper (klick zoomar in).
  const scale = counterScale(nz);
  const CW = COUNTER_W * scale, CH = COUNTER_H * scale;
  // Råvarukartan visar bara råvarorna, inga counters.
  const stacks = mapMode === "resources" ? [] : buildStacks(state);
  const seenProvinces = cachedIntel(state, you);
  const inBattle = new Set(Object.values(state.battles).flatMap((b) => [...b.attackers, ...b.defenders]));
  const hits: Hit[] = [];

  // Platserna räknas i kartkoordinater för en fast zoomnivå (se counterLayout), så att counters
  // ligger stilla när kartan flyttas och inte glider medan man zoomar inom samma nivå.
  const layout = counterLayout(state, stacks, you, nz, cam.zoom, clusterMode, map);
  // Den division spelaren valt överst ritas överst (staplarna kan komma ur layoutens cache).
  for (const it of layout) orderStack(state, it.stack, tops[`${it.stack.province}|${it.stack.owner}`]);
  const items: { stack: Stack; provinces: string[]; ax: number; ay: number; wx: number; wy: number; x: number; y: number }[] = [];
  for (const it of layout) {
    const a = toScreen(it.ax, it.ay);
    // Countern ritas relativt sitt ankare (samma kopia av kartan, även vid sömmen).
    const cx = a.x + (it.cx - it.ax) * cam.zoom;
    const cy = a.y + (it.cy - it.ay) * cam.zoom;
    if (!visible({ x: cx, y: cy }, 120) && !visible(a, 120)) continue;
    items.push({ stack: it.stack, provinces: it.provinces, ax: a.x, ay: a.y, wx: it.ax, wy: it.ay, x: cx - CW / 2, y: cy - CH / 2 });
  }

  for (const it of items) {
    const { stack, ax, ay, x, y } = it;
    const cx = x + CW / 2, cy = y + CH / 2;
    if (Math.hypot(cx - ax, cy - ay) > 10 * scale) {
      ctx.strokeStyle = "rgba(29, 27, 22, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.fillStyle = "rgba(29, 27, 22, 0.8)";
      ctx.beginPath();
      ctx.arc(ax, ay, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const own = canCommand(state, you, stack.owner);
    const statuses = stack.units.map((u) => unitStatus(state, u));
    let activity = stackActivity(statuses);
    // Fiendens marschmål visas inte – bara strid syns.
    if (!own && activity !== "attacking" && activity !== "defending") activity = "idle";
    const moving = it.provinces.length === 1 ? stack.units.find((u) => u.path.length > 0) : undefined;
    const hours = moving ? nextStepHours(state, moving) : null;
    drawCounter(ctx, state, stack, x, y, {
      color: state.nations[stack.owner]?.color ?? "#777",
      own,
      selected: stack.units.some((u) => selected.includes(u.id)),
      inBattle: stack.units.some((u) => inBattle.has(u.id)),
      progress: own && moving && hours ? Math.min(1, moving.progress / hours) : null,
      scale,
      activity,
      provinces: it.provinces.length,
      supply: own ? Math.min(...stack.units.map((u) => supplyAt(state, u))) : null,
      known: stack.units.every((u) => knownTo(state, you, stack.owner, u.seen)),
    });
    // Pilhuvuden mot nästa provins för de divisioner vars rörelser man ser (se intel.ts).
    if (it.provinces.length === 1) {
      const nexts = new Set<string>();
      for (const u of stack.units) if (u.path.length > 0 && movementVisible(state, you, u, seenProvinces)) nexts.add(u.path[0]!);
      for (const next of nexts) {
        const np = state.provinces[next];
        if (!np) continue;
        let dx = np.x - it.wx;
        if (map.wrapX) dx -= MW * Math.round(dx / MW);
        const dy = np.y - it.wy;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) continue;
        drawMoveArrow(ctx, cx, cy, dx / len, dy / len, scale, state.nations[stack.owner]?.color ?? "#777", own);
      }
    }
    hits.push({
      stack,
      cluster: it.provinces.length > 1 ? { wx: it.wx, wy: it.wy } : undefined,
      x: x - 6 * scale,
      y: y - 10 * scale,
      w: CW + 12 * scale,
      h: CH + 18 * scale,
    });
  }

  // Flottor: en counter per nation och plats (havszon eller hamn). Valda flottors väg streckad.
  fleetHitsRef.current = [];
  if (mapMode !== "resources" && state.fleets) {
    const fleetPos = (id: string) => {
      const z = state.seaZones?.[id];
      if (z) return { x: z.x, y: z.y };
      const p = state.provinces[id];
      if (!p) return null;
      // I hamn: från hamnpunkten vid kusten en bit ut mot havet (fast avstånd på skärmen).
      if (p.harbor) {
        const [hx, hy, hdx, hdy] = p.harbor;
        const out = 24 / cam.zoom;
        return { x: hx + hdx * out, y: hy + hdy * out };
      }
      // Utan hamnpunkt: en bit ut mot den första havszonen.
      const sz = p.seaZones?.[0] ? state.seaZones?.[p.seaZones[0]] : undefined;
      if (!sz) return { x: p.x, y: p.y };
      let dx = sz.x - p.x;
      if (map.wrapX) dx -= MW * Math.round(dx / MW);
      const dy = sz.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(0.3, 40 / cam.zoom / len);
      return { x: p.x + dx * k, y: p.y + dy * k };
    };
    // Valda flottors väg.
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(245, 230, 99, 0.9)";
    for (const id of selectedFleets) {
      const f = state.fleets[id];
      if (!f || f.path.length === 0) continue;
      const pts = [f.location, ...f.path].map(fleetPos).filter((p): p is { x: number; y: number } => !!p).map((p) => toScreen(p.x, p.y));
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    ctx.restore();
    const groups = new Map<string, Fleet[]>();
    for (const id of Object.keys(state.fleets).sort()) {
      const f = state.fleets[id]!;
      const key = `${f.location}|${f.owner}`;
      const g = groups.get(key);
      if (g) g.push(f);
      else groups.set(key, [f]);
    }
    const perLocation = new Map<string, number>();
    for (const [key, fleets] of groups) {
      const [loc, owner] = key.split("|") as [string, string];
      const pos = fleetPos(loc);
      if (!pos) continue;
      const slot = perLocation.get(loc) ?? 0;
      perLocation.set(loc, slot + 1);
      const c = toScreen(pos.x, pos.y);
      if (!visible(c, 80)) continue;
      const x = c.x - CW / 2 + slot * (CW + 8 * scale), y = c.y - CH / 2;
      const ships = fleets.reduce((n, f) => n + f.ships.length, 0);
      // Främmande flottors styrka är okänd (bara egna och allierades visas).
      const known = fleets.every((f) => knownTo(state, you, owner, f.seen));
      const strength = known ? fleets.reduce((n, f) => n + f.ships.reduce((m, s) => m + s.strength, 0), 0) / Math.max(1, ships) / 100 : -1;
      const lead = leadShipType(state, fleets);
      drawFleetCounter(ctx, x, y, {
        scale,
        color: state.nations[owner]?.color ?? "#777",
        short: lead?.short ?? "?",
        ships,
        fleets: fleets.length,
        strength,
        selected: fleets.some((f) => selectedFleets.includes(f.id)),
        own: canCommand(state, you, owner),
        inPort: !state.seaZones?.[loc],
        submarine: lead?.role === "submarine",
        sprite: lead ? shipSprite(lead.id) : undefined,
        troops: fleets.reduce((n, f) => n + (f.cargo?.length ?? 0), 0),
      });
      // Pil mot nästa nod för flottor på väg (egna och allierade alltid, andra intill egna enheter).
      const moving = fleets.find((f) => f.path.length > 0);
      if (moving && (owner === you || allied(state, you, owner) || seenProvinces.has(loc))) {
        const np = fleetPos(moving.path[0]!);
        if (np) {
          let dx = np.x - pos.x;
          if (map.wrapX) dx -= MW * Math.round(dx / MW);
          const dy = np.y - pos.y;
          const len = Math.hypot(dx, dy);
          if (len > 1e-6) drawMoveArrow(ctx, x + CW / 2, y + CH / 2, dx / len, dy / len, scale, state.nations[owner]?.color ?? "#777", owner === you);
        }
      }
      fleetHitsRef.current.push({ fleetIds: fleets.map((f) => f.id), owner, location: loc, x: x - 4, y: y - 8, w: CW + 8, h: CH + 12 });
    }
    // Sjöslag: markör ovanför flottorna i zonen.
    for (const zone of Object.keys(state.seaBattles ?? {})) {
      const pos = fleetPos(zone);
      if (!pos) continue;
      const c = toScreen(pos.x, pos.y);
      if (!visible(c, 40)) continue;
      const my = c.y - CH / 2 - 16;
      drawBattleMarker(ctx, c.x, my);
      fleetHitsRef.current.push({ fleetIds: [], owner: "", location: zone, x: c.x - 13, y: my - 13, w: 26, h: 26, seaBattle: zone });
    }
  }

  // Flygflottiljer: en counter per nation och flygbas, snett ovanför provinsens divisioner.
  if (mapMode !== "resources" && state.wings) {
    const airPos = (pid: string) => {
      const p = state.provinces[pid];
      if (!p) return null;
      const c = toScreen(p.x, p.y);
      return { x: c.x + CW * 0.55, y: c.y - CH * 1.45 };
    };
    // Uppdrag: streckad linje från basen till målet (egna och allierade flottiljer), med en ring vid målet.
    const placePos = (id: string) => {
      const z = state.seaZones?.[id];
      if (z) return toScreen(z.x, z.y);
      const p = state.provinces[id];
      return p ? toScreen(p.x, p.y) : null;
    };
    ctx.save();
    for (const id of Object.keys(state.wings).sort()) {
      const w = state.wings[id]!;
      if (!w.mission || !(w.owner === you || allied(state, you, w.owner))) continue;
      const a = airPos(w.base), b = placePos(w.mission.target);
      if (!a || !b) continue;
      const fighterMission = w.mission.type === "air_superiority" || w.mission.type === "intercept" || w.mission.type === "escort";
      const col = fighterMission ? "rgba(70, 135, 205, 0.95)" : "rgba(235, 150, 60, 0.95)";
      // Jakt- och bombarlinjer från samma bas förskjuts åt var sitt håll så att båda syns.
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const off = fighterMission ? 3 : -3;
      const ox = (-(b.y - a.y) / len) * off, oy = ((b.x - a.x) / len) * off;
      const sel = selectedWings.includes(id);
      ctx.setLineDash([3, 5]);
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(a.x + ox, a.y + oy);
      ctx.lineTo(b.x + ox, b.y + oy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(b.x, b.y, fighterMission && (w.mission.type !== "escort") ? 14 : 8, 0, Math.PI * 2);
      ctx.stroke();
      // Sortierna: en prick flyger ut till målet och hem igen under varje pass (SORTIE_HOURS).
      const phase = (state.tick % SORTIE_HOURS) / SORTIE_HOURS;
      const t = phase < 0.5 ? phase * 2 : 2 - phase * 2;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(a.x + ox + (b.x - a.x) * t, a.y + oy + (b.y - a.y) * t, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // Valda flottiljers ombasering: streckad linje till den nya basen.
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(180, 215, 240, 0.95)";
    for (const id of selectedWings) {
      const w = state.wings[id];
      if (!w?.rebase) continue;
      const a = airPos(w.base), b = airPos(w.rebase.to);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
    const groups = new Map<string, Wing[]>();
    for (const id of Object.keys(state.wings).sort()) {
      const w = state.wings[id]!;
      const key = `${w.rebase?.to ?? w.base}|${w.owner}`;
      const g = groups.get(key);
      if (g) g.push(w);
      else groups.set(key, [w]);
    }
    const perBase = new Map<string, number>();
    for (const [key, wings] of groups) {
      const [base, owner] = key.split("|") as [string, string];
      const pos = airPos(base);
      if (!pos) continue;
      const slot = perBase.get(base) ?? 0;
      perBase.set(base, slot + 1);
      if (!visible(pos, 80)) continue;
      const x = pos.x - CW / 2 + slot * (CW + 8 * scale), y = pos.y - CH / 2;
      const lead = leadWingType(state, wings);
      drawFleetCounter(ctx, x, y, {
        scale,
        color: state.nations[owner]?.color ?? "#777",
        short: lead?.short ?? "?",
        ships: wings.length,
        fleets: 1,
        // Främmande flygvapens styrka är okänd.
        strength: wings.every((w) => knownTo(state, you, owner, w.seen)) ? wings.reduce((n, w) => n + w.strength, 0) / wings.length / 100 : -1,
        selected: wings.some((w) => selectedWings.includes(w.id)),
        own: canCommand(state, you, owner),
        inPort: false,
        submarine: false,
        sprite: lead ? planeSprite(lead.id) : undefined,
        air: true,
      });
      fleetHitsRef.current.push({ fleetIds: [], wingIds: wings.map((w) => w.id), owner, location: base, x: x - 4, y: y - 8, w: CW + 8, h: CH + 12 });
    }
    // Flygbaser: fältsymbol med nivån, där flygcountern står (till vänster om den när det finns flottiljer).
    if (nz >= 0.3) {
      for (const p of Object.values(state.provinces)) {
        if (!p.airBase) continue;
        const pos = airPos(p.id);
        if (!pos || !visible(pos, 40)) continue;
        if (perBase.has(p.id)) drawAirBaseMarker(ctx, pos.x - CW / 2 - 17, pos.y, p.airBase);
        else drawAirBaseMarker(ctx, pos.x, pos.y, p.airBase);
      }
    }
    // Luftstrider de senaste timmarna: markör vid platsen.
    // Luftstrid (blå) eller bara bombning (orange) de senaste timmarna.
    const recent = new Map<string, boolean>();
    for (const r of state.airLog ?? []) {
      if (state.tick - r.tick > 8) continue;
      const combat = r.sides.length > 1;
      if (combat || (r.strikes?.length ?? 0) > 0) recent.set(r.place, (recent.get(r.place) ?? false) || combat);
    }
    for (const [place, combat] of recent) {
      const c = placePos(place);
      if (!c || !visible(c, 30)) continue;
      const mx = c.x - CW * 0.7, my = c.y - CH * 1.45;
      drawAirCombatMarker(ctx, mx, my, combat);
      fleetHitsRef.current.push({ fleetIds: [], owner: "", location: place, x: mx - 12, y: my - 12, w: 24, h: 24, airPlace: place });
    }
  }

  // Kartläget Naval: fientliga och egna rädare per zon, och våra handelsvägar över havet.
  if (mapMode === "naval") drawNaval(ctx, state, you, toScreen, visible, map.wrapX ? MW : 0);
  if (mapMode === "air") drawAirDefences(ctx, state, toScreen, visible, nz);
  if (mapMode === "weather") drawWeather(ctx, state, toScreen, visible, nz, scale);
  // Krigsdimma: observationer som inte identifierats ("?" i ägarens färg).
  if (mapMode !== "resources") drawSightings(ctx, state, toScreen, visible, scale);

  // Stridsmarkörer ovanför provinsen.
  for (const b of Object.values(state.battles)) {
    const c = at(b.province);
    if (!visible(c)) continue;
    const my = c.y - COUNTER_H / 2 - 16;
    drawBattleMarker(ctx, c.x, my);
    fleetHitsRef.current.push({ fleetIds: [], owner: "", location: b.province, x: c.x - 15, y: my - 15, w: 30, h: 30, battle: b.province });
  }

  // Råvarukartan: ikoner och mängder på provinser med råvarukällor.
  if (mapMode === "resources") drawResources(ctx, map, state, toScreen, visible, nz);

  hitsRef.current = hits;
  // Befästningar ovanpå countrarna, till vänster om provinsens mittpunkt (där countern brukar stå).
  if (mapMode !== "resources") drawForts(ctx, state, toScreen, (s) => visible(s), nz, CW / 2 + 10);
}

/** Rutten växer fram från enheterna till målet, följt av en puls vid målet. */
function drawRouteAnim(ctx: CanvasRenderingContext2D, anim: RouteAnim, now: number, at: (pid: string) => { x: number; y: number }) {
  const age = now - anim.start;
  const color = "rgba(40, 80, 130, 0.95)";
  if (age < ROUTE_GROW_MS) {
    const t = 1 - (1 - age / ROUTE_GROW_MS) ** 3; // snabbt i början, mjukt in mot målet
    for (const path of anim.paths) {
      const pts = path.map(at);
      const seg = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
      let left = t * seg.reduce((s, l) => s + l, 0);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(pts[0]!.x, pts[0]!.y);
      let tip = pts[0]!, from = pts[0]!;
      for (let i = 0; i < seg.length && left > 0; i++) {
        const f = Math.min(1, left / Math.max(1e-6, seg[i]!));
        from = pts[i]!;
        tip = { x: from.x + (pts[i + 1]!.x - from.x) * f, y: from.y + (pts[i + 1]!.y - from.y) * f };
        ctx.lineTo(tip.x, tip.y);
        left -= seg[i]!;
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (tip !== pts[0]) arrowHead(ctx, from, tip, color, 12);
    }
  }
  // Puls vid målet när pilen kommer fram.
  const pulse = (age - ROUTE_GROW_MS * 0.7) / (ROUTE_ANIM_MS - ROUTE_GROW_MS * 0.7);
  if (pulse > 0 && pulse < 1) {
    const c = at(anim.target);
    ctx.strokeStyle = `rgba(40, 80, 130, ${0.8 * (1 - pulse)})`;
    ctx.lineWidth = 3 * (1 - pulse) + 1;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 10 + 22 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number },
  color: string,
  size = 12,
) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - size * Math.cos(ang - 0.45), b.y - size * Math.sin(ang - 0.45));
  ctx.lineTo(b.x - size * Math.cos(ang + 0.45), b.y - size * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
}

/** Textstorlek för provinsnamn i skärmpixlar: under MIN visas inget, över MAX växer det inte. */
const NAME_MIN_PX = 10;
/** Zoomnivåer (normaliserade) då havs- respektive provinsnamnen visas. */
const SEA_NAMES_ZOOM = 0.25;
const LAND_NAMES_ZOOM = 0.55;
const NAME_MAX_PX = 20;

/**
 * Provins- och havsnamn inom provinsen. Platsen är förberäknad av kartans `derive`: ett band
 * som ryms helt inom provinsen och går fritt från counters på provinsens stad. Platsen är fast
 * på kartan, så namnet ligger still när man zoomar; bara storleken (12–20 px) följer zoomen.
 */
function drawProvinceNames(
  ctx: CanvasRenderingContext2D,
  map: LoadedMap,
  state: GameState,
  zoom: number,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }, m?: number) => boolean,
  land: boolean,
) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of map.meta.provinces) {
    if (!land && p.kind !== "sea") continue;
    const [bx, by, hw, hh] = p.label?.[0] ?? [p.x, p.y, 0, 0];
    const c = toScreen(bx!, by!);
    if (!visible(c, 200)) continue;
    const sea = p.kind === "sea";
    const name = state.provinces[p.id]?.name ?? p.name;
    let size = 12;
    let y = c.y;
    if (hw && hh) {
      ctx.font = "italic 100px Georgia, serif";
      const w100 = ctx.measureText(name).width;
      // Storleken följer provinsens namnband, men alla namn visas (minst NAME_MIN_PX).
      size = Math.max(NAME_MIN_PX, Math.min(NAME_MAX_PX + (sea ? 2 : 0), 2 * hh * zoom * 1.15, (0.95 * 2 * hw * zoom * 100) / w100));
    } else if (!sea) {
      y = c.y + COUNTER_H / 2 + 12; // äldre kartor utan namnband: under counter-platsen
    }
    ctx.font = `italic ${Math.round(size)}px Georgia, serif`;
    ctx.fillStyle = sea ? "rgba(220, 232, 238, 0.75)" : "rgba(40, 34, 24, 0.78)";
    ctx.fillText(name, c.x, y);
  }
  ctx.textBaseline = "alphabetic";
}

/** Färg och form per råvara (kartan, panelerna och teckenförklaringen). */
const RESOURCE_STYLE: Record<Resource, { color: string; shape: "square" | "triangle" | "drop" | "diamond" | "circle" }> = {
  coal: { color: "#2b2a26", shape: "square" },
  ore: { color: "#9b4a22", shape: "triangle" },
  oil: { color: "#1f3f5e", shape: "drop" },
  rare: { color: "#2f7a4f", shape: "diamond" },
  food: { color: "#c49a2c", shape: "circle" },
};

function resourcePath(ctx: CanvasRenderingContext2D | Path2D, r: Resource, x: number, y: number, s: number) {
  const shape = RESOURCE_STYLE[r].shape;
  if (shape === "square") {
    ctx.rect(x - s, y - s, 2 * s, 2 * s);
  } else if (shape === "triangle") {
    ctx.moveTo(x, y - s * 1.15);
    ctx.lineTo(x + s * 1.15, y + s);
    ctx.lineTo(x - s * 1.15, y + s);
    ctx.closePath();
  } else if (shape === "circle") {
    ctx.moveTo(x + s, y);
    ctx.arc(x, y, s, 0, Math.PI * 2);
  } else if (shape === "diamond") {
    ctx.moveTo(x, y - s * 1.25);
    ctx.lineTo(x + s * 1.1, y);
    ctx.lineTo(x, y + s * 1.25);
    ctx.lineTo(x - s * 1.1, y);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y - s * 1.3);
    ctx.quadraticCurveTo(x + s * 1.1, y, x + s * 0.9, y + s * 0.45);
    ctx.arc(x, y + s * 0.45, s * 0.9, 0, Math.PI);
    ctx.quadraticCurveTo(x - s * 1.1, y, x, y - s * 1.3);
    ctx.closePath();
  }
}

/** Liten råvaruikon för paneler och teckenförklaringar. */
export function ResourceIcon({ resource, size = 12 }: { resource: Resource; size?: number }) {
  const s = size / 2 - 1.5;
  const c = size / 2;
  const st = RESOURCE_STYLE[resource];
  let d = "";
  if (st.shape === "square") d = `M${c - s},${c - s}h${2 * s}v${2 * s}h${-2 * s}z`;
  else if (st.shape === "triangle") d = `M${c},${c - s * 1.15}L${c + s * 1.15},${c + s}L${c - s * 1.15},${c + s}z`;
  else if (st.shape === "circle") d = `M${c + s},${c}A${s},${s} 0 1 1 ${c - s},${c}A${s},${s} 0 1 1 ${c + s},${c}z`;
  else if (st.shape === "diamond") d = `M${c},${c - s * 1.25}L${c + s * 1.1},${c}L${c},${c + s * 1.25}L${c - s * 1.1},${c}z`;
  else d = `M${c},${c - s * 1.3}Q${c + s * 1.1},${c} ${c + s * 0.9},${c + s * 0.45}A${s * 0.9},${s * 0.9} 0 0 1 ${c - s * 0.9},${c + s * 0.45}Q${c - s * 1.1},${c} ${c},${c - s * 1.3}z`;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ verticalAlign: "-1px" }}>
      <path d={d} fill={st.color} stroke="#efe6cf" strokeWidth="1" />
    </svg>
  );
}

/** Råvaruikoner med mängd (per dag) på varje provins som har källor. */
function drawResources(
  ctx: CanvasRenderingContext2D,
  map: LoadedMap,
  state: GameState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  visible: (s: { x: number; y: number }, m?: number) => boolean,
  nz: number,
) {
  const meta = new Map(map.meta.provinces.map((p) => [p.id, p]));
  const s = nz < 0.35 ? 3.5 : 5;
  ctx.font = "bold 10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const p of Object.values(state.provinces)) {
    if (!p.resources) continue;
    const m = meta.get(p.id);
    const [lx, ly] = m?.label?.[0] ?? [p.x, p.y];
    const c = toScreen(lx!, ly!);
    if (!visible(c)) continue;
    // Livsmedel finns nästan överallt: bara de fyra industriråvarorna ritas på kartan.
    const list = RESOURCES.filter((r) => r !== "food" && (p.resources![r] ?? 0) >= 0.05);
    const items = list.map((r) => ({ r, text: nz >= 0.35 ? fmtAmount(p.resources![r]!) : "" }));
    const widths = items.map((it) => 2 * s + 3 + (it.text ? ctx.measureText(it.text).width + 6 : 2));
    let x = c.x - widths.reduce((a, b) => a + b, 0) / 2;
    const y = c.y + (nz >= 0.55 ? 16 : 0);
    for (let i = 0; i < items.length; i++) {
      const { r, text } = items[i]!;
      const bw = widths[i]!;
      ctx.fillStyle = "rgba(239, 230, 207, 0.9)";
      ctx.beginPath();
      ctx.roundRect(x, y - s - 3, bw - 2, 2 * s + 6, 3);
      ctx.fill();
      ctx.beginPath();
      resourcePath(ctx, r, x + s + 3, y, s);
      ctx.fillStyle = RESOURCE_STYLE[r].color;
      ctx.fill();
      if (text) {
        ctx.fillStyle = "#2b2a26";
        ctx.fillText(text, x + 2 * s + 6, y + 0.5);
      }
      x += bw;
    }
  }
  ctx.textBaseline = "alphabetic";
}

function fmtAmount(v: number): string {
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
}

/** Kartlägena i ordning, med kortkommando i titeln. */
const MAP_MODES: { id: MapMode; title: string }[] = [
  { id: "political", title: "Political map (V)" },
  { id: "supply", title: "Supply map (V)" },
  { id: "resources", title: "Resources map (R)" },
  { id: "diplomacy", title: "Factions map (G)" },
  { id: "naval", title: "Naval map: sea control, raiders and our convoy routes (B)" },
  { id: "weather", title: "Weather map: ground and today's weather (E)" },
  { id: "air", title: "Air map: fighter cover, anti-aircraft, radar and bomb damage (L)" },
];

/** Små ikoner för kartlägena (18 px). */
function MapModeIcon({ mode }: { mode: MapMode }) {
  const c = "currentColor";
  const common = { width: 18, height: 18, viewBox: "0 0 18 18", "aria-hidden": true as const };
  switch (mode) {
    case "political":
      // Flagga på stång.
      return (
        <svg {...common}>
          <path d="M3.5 2 v14" stroke={c} strokeWidth="1.6" />
          <path d="M4.3 2.8 h9.5 l-2 3 2 3 h-9.5 z" fill={c} />
        </svg>
      );
    case "supply":
      // Låda med pil.
      return (
        <svg {...common}>
          <rect x="2.5" y="7" width="13" height="8.5" fill="none" stroke={c} strokeWidth="1.5" />
          <path d="M2.5 10 h13 M9 7 v8.5" stroke={c} strokeWidth="1.2" />
          <path d="M9 1.5 v4 M7 3.8 l2 2 2-2" fill="none" stroke={c} strokeWidth="1.5" />
        </svg>
      );
    case "resources":
      // Diamant och kolbit.
      return (
        <svg {...common}>
          <path d="M5 3 h8 l3 4 -7 9 -7-9 z" fill="none" stroke={c} strokeWidth="1.5" />
          <path d="M2 7 h14 M7 3 l2 4 2-4 M9 7 v9" stroke={c} strokeWidth="1.1" />
        </svg>
      );
    case "diplomacy":
      // Två sköldar (allianser).
      return (
        <svg {...common}>
          <path d="M2 3.5 l4.5-1.5 4.5 1.5 v4 c0 3.2-2.3 5.4-4.5 6.5 c-2.2-1.1-4.5-3.3-4.5-6.5 z" fill={c} opacity="0.55" />
          <path d="M7 5 l4.5-1.5 4.5 1.5 v4 c0 3.2-2.3 5.4-4.5 6.5 c-2.2-1.1-4.5-3.3-4.5-6.5 z" fill={c} />
        </svg>
      );
    case "naval":
      // Ankare.
      return (
        <svg {...common}>
          <circle cx="9" cy="3.5" r="1.7" fill="none" stroke={c} strokeWidth="1.4" />
          <path d="M9 5.2 v10.3 M5.5 8 h7 M2.8 10.5 c0.5 3.2 3.2 5 6.2 5 s5.7-1.8 6.2-5" fill="none" stroke={c} strokeWidth="1.5" />
        </svg>
      );
    case "weather":
      // Moln med regn.
      return (
        <svg {...common}>
          <path d="M5 11 h8.5 a3 3 0 0 0 0-6 a4.2 4.2 0 0 0-8 1 a2.6 2.6 0 0 0-0.5 5 z" fill={c} />
          <path d="M6 13 l-1 3 M9.5 13 l-1 3 M13 13 l-1 3" stroke={c} strokeWidth="1.3" />
        </svg>
      );
    case "air":
      // Flygplan uppifrån.
      return (
        <svg {...common}>
          <path d="M9 1.5 c0.8 0 1.1 1 1.1 2.4 v3.3 l6 3.2 v1.6 l-6-1.6 v3.4 l2 1.4 v1.2 l-3.1-0.8 -3.1 0.8 v-1.2 l2-1.4 v-3.4 l-6 1.6 v-1.6 l6-3.2 v-3.3 c0-1.4 0.3-2.4 1.1-2.4 z" fill={c} />
        </svg>
      );
    default:
      return null;
  }
}
