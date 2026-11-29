import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { atWar, findPath, isHostile, nextStepHours, stepHours, type GameState, type Order, type ProvinceId, type UnitId } from "@otw/sim";
import { buildStacks, COUNTER_H, COUNTER_W, drawBattleMarker, drawCounter, drawSymbol, type Stack } from "./counters.js";
import { loadMap, provinceAt, type LoadedMap } from "./mapData.js";
import { MapRenderer, type Camera } from "./renderer.js";

interface Props {
  mapId: string;
  state: GameState;
  you: string;
  onOrder: (order: Order) => void;
}

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 6;
const TAP_SLOP = 6; // px – rörelse under detta räknas som klick/tryck, inte drag
const LONG_PRESS_MS = 550;
const KEY_PAN = 120; // px per tangenttryck

interface Hit {
  stack: Stack;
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
}

function computePreview(state: GameState, you: string, ids: UnitId[], target: ProvinceId): MovePreview {
  const units = ids.flatMap((id) => state.units[id] ?? []).slice(0, 16);
  const province = state.provinces[target];
  if (!province || units.length === 0) return { target, paths: [], hours: null, kind: "none", defenders: 0 };
  if (units.every((u) => u.location === target && u.path.length === 0)) {
    return { target, paths: [], hours: null, kind: "here", defenders: 0 };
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
  if (paths.length === 0) return { target, paths, hours: null, kind: "none", defenders: 0 };
  const defenders = Object.values(state.units).filter((u) => u.location === target && atWar(state, you, u.owner)).length;
  const kind = defenders > 0 ? "attack" : isHostile(state, you, province) ? "capture" : "move";
  return { target, paths, hours, kind, defenders };
}

function formatHours(h: number) {
  const d = Math.floor(h / 24);
  const r = Math.round(h % 24);
  return d > 0 ? `${d}d ${r}h` : `${r}h`;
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
export function MapCanvas({ mapId, state, you, onOrder }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LoadedMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<UnitId[]>([]);
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  const [moveMode, setMoveMode] = useState(false);
  const [hover, setHover] = useState<ProvinceId | null>(null);
  const [confirmWar, setConfirmWar] = useState(false);
  const coarse = useMemo(isCoarsePointer, []);

  const rendererRef = useRef<MapRenderer | null>(null);
  const camRef = useRef<Camera>({ cx: 1450, cy: 2850, zoom: 0.6 });
  const sizeRef = useRef({ w: 1, h: 1, dpr: 1 });
  const hitsRef = useRef<Hit[]>([]);
  const frameRef = useRef(0);

  // Förhandsvisning av flytt när man har enheter valda och pekar på en provins.
  const preview = useMemo(
    () => (hover && selected.length > 0 ? computePreview(state, you, selected, hover) : null),
    [hover, selected, state, you],
  );

  const latest = useRef({ state, you, selected, moveMode, preview });
  latest.current = { state, you, selected, moveMode, preview };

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
  useEffect(() => setConfirmWar(false), [selectedProvince]);

  // --- Ladda kartan ---------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setMap(null);
    loadMap(mapId)
      .then((m) => !cancelled && setMap(m))
      .catch((e: unknown) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [mapId]);

  // --- Rita (bara när något ändrats) -----------------------------------------
  const draw = useCallback(() => {
    frameRef.current = 0;
    const r = rendererRef.current;
    const overlay = overlayRef.current;
    if (!r || !overlay || !map) return;
    const { w, h, dpr } = sizeRef.current;
    const cam = camRef.current;
    r.render(cam, w, h);
    drawOverlay(overlay.getContext("2d")!, map, cam, w, h, dpr, latest.current, hitsRef);
  }, [map]);

  const requestDraw = useCallback(() => {
    if (!frameRef.current) frameRef.current = requestAnimationFrame(draw);
  }, [draw]);

  // --- Skapa renderaren och hantera storleksändring ---------------------------
  useEffect(() => {
    if (!map || !glRef.current || !wrapRef.current) return;
    try {
      rendererRef.current = new MapRenderer(glRef.current, map);
    } catch (e) {
      setError(String(e));
      return;
    }
    const wrap = wrapRef.current;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth, h = wrap.clientHeight;
      sizeRef.current = { w, h, dpr };
      for (const c of [glRef.current!, overlayRef.current!]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      requestDraw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    return () => {
      ro.disconnect();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, [map, requestDraw]);

  // --- Färger per provins: uppdatera när kontroll eller val ändras -----------
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setProvinceColors((id) => {
      const p = state.provinces[id];
      return p ? state.nations[p.controller]?.color : undefined;
    }, selectedProvince);
    requestDraw();
  }, [map, state.provinces, state.nations, selectedProvince, requestDraw]);

  useEffect(requestDraw, [state.units, state.battles, selected, preview, requestDraw]);

  const orderMove = useCallback(
    (target: ProvinceId) => {
      const { selected: sel } = latest.current;
      for (const id of sel) onOrder({ type: "move", unitId: id, target });
      setMoveMode(false);
    },
    [onOrder],
  );

  // --- Interaktion ------------------------------------------------------------
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || !map) return;
    type Ptr = { x: number; y: number; sx: number; sy: number; t: number; button: number; shift: boolean; touch: boolean; moved: boolean };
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
    const clampCam = () => {
      const cam = camRef.current;
      cam.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom));
      cam.cx = Math.min(map.meta.width, Math.max(0, cam.cx));
      cam.cy = Math.min(map.meta.height, Math.max(0, cam.cy));
    };
    const hitAt = (sx: number, sy: number) =>
      [...hitsRef.current].reverse().find((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
    const provinceAtScreen = (sx: number, sy: number) => {
      const hit = hitAt(sx, sy);
      if (hit) return hit.stack.province;
      const w = toWorld(sx, sy);
      return provinceAt(map, w.x, w.y);
    };
    const cancelLongPress = () => {
      if (longPress) clearTimeout(longPress);
      longPress = null;
    };
    const updateHover = (sx: number, sy: number) => {
      const p = provinceAtScreen(sx, sy);
      setHover((cur) => (cur === p ? cur : p));
      const tip = tooltipRef.current;
      if (tip) {
        tip.style.transform = `translate(${Math.round(sx + 16)}px, ${Math.round(sy + 18)}px)`;
        tip.style.display = p ? "block" : "none";
      }
    };
    const hideHover = () => {
      setHover(null);
      if (tooltipRef.current) tooltipRef.current.style.display = "none";
    };

    const onClick = (sx: number, sy: number, shift: boolean) => {
      const { you, selected, moveMode } = latest.current;
      const province = provinceAtScreen(sx, sy);
      if (moveMode) {
        if (province) orderMove(province);
        return;
      }
      const hit = hitAt(sx, sy);
      if (hit && hit.stack.owner === you) {
        const ids = hit.stack.units.map((u) => u.id);
        if (shift) {
          const all = ids.every((id) => selected.includes(id));
          setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
        } else {
          const same = ids.length === selected.length && ids.every((id) => selected.includes(id));
          setSelected(same ? [] : ids);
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
        .filter((h) => h.stack.owner === you && h.x + h.w > x0 && h.x < x1 && h.y + h.h > y0 && h.y < y1)
        .flatMap((h) => h.stack.units.map((u) => u.id));
      setSelected((sel) => [...new Set([...sel, ...ids])]);
      setSelectedProvince(null);
      box = null;
      if (boxRef.current) boxRef.current.style.display = "none";
    };

    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const p = local(e);
      const touch = e.pointerType !== "mouse";
      pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), button: e.button, shift: e.shiftKey, touch, moved: false });
      longPressed = false;
      if (pointers.size === 2) {
        cancelLongPress();
        const [a, b] = [...pointers.values()];
        const mid = toWorld((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: camRef.current.zoom, wx: mid.x, wy: mid.y };
        return;
      }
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
      if (!touch && e.button === 0 && e.shiftKey) box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    };

    const move = (e: PointerEvent) => {
      const p = local(e);
      const ptr = pointers.get(e.pointerId);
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
      if (!ptr || pointers.size > 0) return;
      if (box) return finishBox();
      if (longPressed || ptr.moved) return;
      if (ptr.button === 2) {
        // Högerklick: flytta/anfalla med valda enheter.
        const target = provinceAtScreen(ptr.x, ptr.y);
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
        setSelected([]);
        setMoveMode(false);
        setSelectedProvince(null);
      } else if (k === "m" && latest.current.selected.length > 0) setMoveMode((m) => !m);
      else if (k === "h") latest.current.selected.forEach((id) => onOrder({ type: "halt", unitId: id }));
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
  const battle = selectedProvince ? state.battles[selectedProvince] : undefined;
  const provinceStacks = selectedProvince ? buildStacks(state).filter((s) => s.province === selectedProvince) : [];
  const hoverProvince = hover ? state.provinces[hover] : undefined;
  const selLocations = [...new Set(selUnits.map((u) => u.location))];

  return (
    <div className={`mapwrap ${moveMode ? "movemode" : ""} ${selUnits.length > 0 ? "hasselection" : ""}`} ref={wrapRef}>
      <canvas ref={glRef} className="maplayer" />
      <canvas ref={overlayRef} className="maplayer overlay" />
      <div ref={boxRef} className="selectbox" />
      {!map && !error && <div className="maploading">Loading map…</div>}
      {error && <div className="maploading error">{error}</div>}
      {moveMode && <div className="modebanner">{coarse ? "Tap" : "Click"} the destination · Esc to cancel</div>}

      {!coarse && (
        <div ref={tooltipRef} className="maptooltip">
          {hoverProvince && <TooltipText state={state} you={you} province={hoverProvince.id} preview={preview} />}
        </div>
      )}

      {selUnits.length > 0 && (
        <div className={`infobar ${moveMode ? "compact" : ""}`}>
          <div className="infohead">
            <strong>{selUnits.length === 1 ? selUnits[0]!.name : `${selUnits.length} units selected`}</strong>
            <span className="hint">
              {coarse ? "Tap Move, then the destination – or long-press a province" : "Right-click a province to move or attack"}
            </span>
            <div className="infobuttons">
              <button className={moveMode ? "active" : ""} onClick={() => setMoveMode((m) => !m)} title="Move (M)">
                Move
              </button>
              <button onClick={() => selUnits.forEach((u) => onOrder({ type: "halt", unitId: u.id }))} title="Halt (H)">
                Halt
              </button>
              <button onClick={() => setSelected([])} title="Deselect (Esc)" aria-label="Deselect">
                ✕
              </button>
            </div>
          </div>
          {!moveMode && (
          <UnitChips
            state={state}
            units={Object.values(state.units).filter((u) => u.owner === you && selLocations.includes(u.location))}
            selected={selected}
            onToggle={(id) => setSelected((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]))}
          />
          )}
        </div>
      )}

      {selUnits.length === 0 && province && (
        <div className="infobar">
          <div className="infohead">
            <strong>{province.name}</strong>
            <span>
              {state.nations[province.owner]?.name}
              {province.controller !== province.owner && ` · occupied by ${state.nations[province.controller]?.name}`}
              {" · infrastructure "}
              {Math.round(province.infra * 100)}%
            </span>
            <div className="infobuttons">
              {province.controller !== you &&
                !atWar(state, you, province.controller) &&
                !state.capitulated.includes(province.controller) &&
                (confirmWar ? (
                  <button
                    className="danger"
                    onClick={() => {
                      onOrder({ type: "declareWar", target: province.controller });
                      setConfirmWar(false);
                    }}
                  >
                    Confirm: declare war on {state.nations[province.controller]?.name}
                  </button>
                ) : (
                  <button onClick={() => setConfirmWar(true)}>Declare war…</button>
                ))}
              <button onClick={() => setSelectedProvince(null)} aria-label="Close">
                ✕
              </button>
            </div>
          </div>
          {battle && (
            <div className="battleinfo">
              Battle: {battle.attackers.length} attacking vs {battle.defenders.length} defending
            </div>
          )}
          {provinceStacks.map((s) => (
            <UnitChips
              key={s.owner}
              state={state}
              units={s.units}
              selected={[]}
              onToggle={
                s.owner === you
                  ? (id) => {
                      setSelected([id]);
                      setSelectedProvince(null);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TooltipText({ state, you, province, preview }: { state: GameState; you: string; province: ProvinceId; preview: MovePreview | null }) {
  const p = state.provinces[province]!;
  const owner = state.nations[p.controller]?.name ?? p.controller;
  if (!preview) {
    return (
      <>
        <strong>{p.name}</strong>
        <span>
          {owner}
          {p.controller !== p.owner && ` (occupied)`}
        </span>
      </>
    );
  }
  const eta = preview.hours !== null ? ` · ${formatHours(preview.hours)}` : "";
  const line =
    preview.kind === "attack"
      ? `Attack ${p.name} (${preview.defenders} defending)${eta}`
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

function UnitChips({
  state,
  units,
  selected,
  onToggle,
}: {
  state: GameState;
  units: GameState["units"][string][];
  selected: UnitId[];
  onToggle?: (id: UnitId) => void;
}) {
  return (
    <div className="chips">
      {units.map((u) => {
        const t = state.unitTypes[u.type];
        const org = t ? u.org / t.maxOrg : 0;
        return (
          <button
            key={u.id}
            className={`chip ${selected.includes(u.id) ? "on" : ""}`}
            disabled={!onToggle}
            onClick={() => onToggle?.(u.id)}
            title={t?.name}
          >
            <SymbolIcon symbol={t?.symbol ?? "infantry"} color={state.nations[u.owner]?.color ?? "#777"} />
            <span className="chipname">{u.name}</span>
            <span className="chipstat">{Math.round(u.strength)}%</span>
            <span className="orgbar">
              <span style={{ width: `${Math.round(org * 100)}%`, background: org > 0.6 ? "#7fc46a" : org > 0.3 ? "#e0c04a" : "#d0573f" }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SymbolIcon({ symbol, color }: { symbol: Parameters<typeof drawSymbol>[1]; color: string }) {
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

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  map: LoadedMap,
  cam: Camera,
  w: number,
  h: number,
  dpr: number,
  { state, you, selected, preview }: { state: GameState; you: string; selected: UnitId[]; preview: MovePreview | null },
  hitsRef: { current: Hit[] },
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const toScreen = (x: number, y: number) => ({ x: (x - cam.cx) * cam.zoom + w / 2, y: (y - cam.cy) * cam.zoom + h / 2 });
  const visible = (s: { x: number; y: number }, m = 60) => s.x > -m && s.y > -m && s.x < w + m && s.y < h + m;
  const at = (pid: string) => {
    const p = state.provinces[pid]!;
    return toScreen(p.x, p.y);
  };

  // Provinsnamn när man zoomat in tillräckligt.
  if (cam.zoom >= 0.55) {
    ctx.font = `italic ${Math.round(Math.min(14, 9 + cam.zoom * 2))}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(40, 34, 24, 0.75)";
    for (const p of map.meta.provinces) {
      const s = toScreen(p.x, p.y);
      if (!visible(s)) continue;
      ctx.fillText(state.provinces[p.id]?.name ?? p.name, s.x, s.y + COUNTER_H / 2 + 14);
    }
  }

  // Rutter för valda enheter (en per unik väg).
  const drawn = new Set<string>();
  for (const id of selected) {
    const u = state.units[id];
    if (!u || u.path.length === 0) continue;
    const key = [u.location, ...u.path].join(">");
    if (drawn.has(key)) continue;
    drawn.add(key);
    const pts = [u.location, ...u.path].map(at);
    ctx.strokeStyle = "#8b2e1f";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    arrowHead(ctx, pts[pts.length - 2]!, pts[pts.length - 1]!, "#8b2e1f");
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

  // Counters: en per stapel (provins + nation). Fast storlek oavsett zoom.
  const stacks = buildStacks(state);
  const byProvince = new Map<string, Stack[]>();
  for (const s of stacks) byProvince.set(s.province, [...(byProvince.get(s.province) ?? []), s]);
  const inBattle = new Set(Object.values(state.battles).flatMap((b) => [...b.attackers, ...b.defenders]));
  const hits: Hit[] = [];
  // 1. Önskade positioner (centrerat på provinsen, staplar från olika nationer bredvid varandra).
  const placed: { stack: Stack; ax: number; ay: number; x: number; y: number }[] = [];
  for (const [pid, list] of [...byProvince].sort(([a], [b]) => a.localeCompare(b))) {
    const c = at(pid);
    if (!visible(c, 120)) continue;
    list.sort((a, b) => (a.owner === you ? -1 : b.owner === you ? 1 : a.owner.localeCompare(b.owner)));
    list.forEach((stack, i) => {
      const x = c.x - ((list.length - 1) * (COUNTER_W + 4)) / 2 + i * (COUNTER_W + 4) - COUNTER_W / 2;
      placed.push({ stack, ax: c.x, ay: c.y, x, y: c.y - COUNTER_H / 2 });
    });
  }
  // 2. Knuffa isär countrar som överlappar (grannprovinser med mittpunkter nära varandra).
  const GAP = 4;
  for (let iter = 0; iter < 8; iter++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]!, b = placed[j]!;
        const ox = COUNTER_W + GAP - Math.abs(a.x - b.x);
        const oy = COUNTER_H + GAP + 8 - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        // Skjut längs den axel där överlappet är minst.
        if (ox * 0.6 < oy) {
          const d = (ox / 2) * (a.x <= b.x ? -1 : 1);
          a.x += d;
          b.x -= d;
        } else {
          const d = (oy / 2) * (a.y <= b.y ? -1 : 1);
          a.y += d;
          b.y -= d;
        }
      }
    }
    if (!moved) break;
  }
  // 3. Rita (med en tunn linje till provinsen om countern flyttats en bit).
  for (const { stack, ax, ay, x, y } of placed) {
    {
      const cx = x + COUNTER_W / 2, cy = y + COUNTER_H / 2;
      if (Math.hypot(cx - ax, cy - ay) > 10) {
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
      const moving = stack.units.find((u) => u.path.length > 0);
      const hours = moving ? nextStepHours(state, moving) : null;
      drawCounter(ctx, state, stack, x, y, {
        color: state.nations[stack.owner]?.color ?? "#777",
        own: stack.owner === you,
        selected: stack.units.some((u) => selected.includes(u.id)),
        inBattle: stack.units.some((u) => inBattle.has(u.id)),
        progress: moving && hours ? Math.min(1, moving.progress / hours) : null,
      });
      hits.push({ stack, x: x - 6, y: y - 10, w: COUNTER_W + 12, h: COUNTER_H + 18 });
    }
  }

  // Stridsmarkörer ovanför provinsen.
  for (const b of Object.values(state.battles)) {
    const c = at(b.province);
    if (visible(c)) drawBattleMarker(ctx, c.x, c.y - COUNTER_H / 2 - 16);
  }

  hitsRef.current = hits;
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
