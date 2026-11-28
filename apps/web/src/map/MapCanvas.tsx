import { useCallback, useEffect, useRef, useState } from "react";
import { moveCostHours, type GameState, type Order, type UnitId } from "@otw/sim";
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
const TAP_SLOP = 10; // px – rörelse under detta räknas som tryck, inte drag
const COUNTER_W = 30;
const COUNTER_H = 20;

interface Hit {
  unitId: UnitId;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Kartvyn: WebGL-karta underst, ett 2D-lager ovanpå för enheter, namn och rutter.
 * Touch först: ett finger panorerar, två fingrar zoomar, tryck väljer.
 */
export function MapCanvas({ mapId, state, you, onOrder }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState<LoadedMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<UnitId | null>(null);
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);

  const rendererRef = useRef<MapRenderer | null>(null);
  const camRef = useRef<Camera>({ cx: 1450, cy: 2850, zoom: 0.6 });
  const sizeRef = useRef({ w: 1, h: 1, dpr: 1 });
  const hitsRef = useRef<Hit[]>([]);
  const frameRef = useRef(0);
  const latest = useRef({ state, you, selectedUnit, selectedProvince });
  latest.current = { state, you, selectedUnit, selectedProvince };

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

  useEffect(requestDraw, [state.units, selectedUnit, requestDraw]);

  // --- Interaktion ------------------------------------------------------------
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || !map) return;
    const pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
    let pinch: { dist: number; zoom: number; wx: number; wy: number } | null = null;

    const toWorld = (sx: number, sy: number) => {
      const cam = camRef.current;
      const { w, h } = sizeRef.current;
      return { x: cam.cx + (sx - w / 2) / cam.zoom, y: cam.cy + (sy - h / 2) / cam.zoom };
    };
    const local = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const clampCam = () => {
      const cam = camRef.current;
      cam.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom));
      cam.cx = Math.min(map.meta.width, Math.max(0, cam.cx));
      cam.cy = Math.min(map.meta.height, Math.max(0, cam.cy));
    };

    const onTap = (sx: number, sy: number) => {
      const { state, you, selectedUnit } = latest.current;
      const hit = [...hitsRef.current].reverse().find((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
      const w = toWorld(sx, sy);
      const province = provinceAt(map, w.x, w.y);
      if (hit && state.units[hit.unitId]?.owner === you) {
        setSelectedUnit((cur) => (cur === hit.unitId ? null : hit.unitId));
        setSelectedProvince(null);
        return;
      }
      if (selectedUnit && province) {
        onOrder({ type: "move", unitId: selectedUnit, target: province });
        return;
      }
      setSelectedUnit(null);
      setSelectedProvince(province);
    };

    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now() });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const mid = toWorld((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: camRef.current.zoom, wx: mid.x, wy: mid.y };
      }
    };
    const move = (e: PointerEvent) => {
      const ptr = pointers.get(e.pointerId);
      if (!ptr) return;
      const p = local(e);
      const cam = camRef.current;
      if (pointers.size === 1) {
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
        // Håll punkten mellan fingrarna still.
        const { w, h } = sizeRef.current;
        const mx = (a!.x + b!.x) / 2, my = (a!.y + b!.y) / 2;
        cam.cx = pinch.wx - (mx - w / 2) / cam.zoom;
        cam.cy = pinch.wy - (my - h / 2) / cam.zoom;
      }
      clampCam();
      requestDraw();
    };
    const up = (e: PointerEvent) => {
      const ptr = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (!ptr || pointers.size > 0) return;
      const moved = Math.hypot(ptr.x - ptr.sx, ptr.y - ptr.sy);
      if (moved < TAP_SLOP && performance.now() - ptr.t < 500) onTap(ptr.x, ptr.y);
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

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [map, onOrder, requestDraw]);

  const unit = selectedUnit ? state.units[selectedUnit] : undefined;
  const province = selectedProvince ? state.provinces[selectedProvince] : undefined;

  return (
    <div className="mapwrap" ref={wrapRef}>
      <canvas ref={glRef} className="maplayer" />
      <canvas ref={overlayRef} className="maplayer overlay" />
      {!map && !error && <div className="maploading">Laddar karta…</div>}
      {error && <div className="maploading error">{error}</div>}
      {(unit || province) && (
        <div className="infobar">
          {unit ? (
            <>
              <strong>{unit.name}</strong> i {state.provinces[unit.location]?.name}
              {unit.path.length > 0
                ? ` → ${state.provinces[unit.path[unit.path.length - 1]!]?.name}`
                : " – tryck på en provins för att flytta"}
              {unit.path.length > 0 && (
                <button onClick={() => onOrder({ type: "halt", unitId: unit.id })}>Stoppa</button>
              )}
            </>
          ) : (
            province && (
              <>
                <strong>{province.name}</strong> · {state.nations[province.owner]?.name}
                {province.controller !== province.owner && ` (ockuperad av ${state.nations[province.controller]?.name})`}
                {" · infra "}
                {Math.round(province.infra * 100)}%
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  map: LoadedMap,
  cam: Camera,
  w: number,
  h: number,
  dpr: number,
  { state, you, selectedUnit }: { state: GameState; you: string; selectedUnit: UnitId | null },
  hitsRef: { current: Hit[] },
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const toScreen = (x: number, y: number) => ({ x: (x - cam.cx) * cam.zoom + w / 2, y: (y - cam.cy) * cam.zoom + h / 2 });
  const visible = (s: { x: number; y: number }, m = 60) => s.x > -m && s.y > -m && s.x < w + m && s.y < h + m;

  // Provinsnamn när man zoomat in tillräckligt.
  if (cam.zoom >= 0.55) {
    ctx.font = `italic ${Math.round(Math.min(14, 9 + cam.zoom * 2))}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(40, 34, 24, 0.75)";
    for (const p of map.meta.provinces) {
      const s = toScreen(p.x, p.y);
      if (!visible(s)) continue;
      ctx.fillText(state.provinces[p.id]?.name ?? p.name, s.x, s.y + COUNTER_H + 2);
    }
  }

  // Rutt för vald enhet.
  const sel = selectedUnit ? state.units[selectedUnit] : undefined;
  if (sel && sel.path.length > 0) {
    const pts = [sel.location, ...sel.path].map((id) => {
      const p = state.provinces[id]!;
      return toScreen(p.x, p.y);
    });
    ctx.strokeStyle = "#8b2e1f";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.fillStyle = "#8b2e1f";
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - 12 * Math.cos(ang - 0.4), b.y - 12 * Math.sin(ang - 0.4));
    ctx.lineTo(b.x - 12 * Math.cos(ang + 0.4), b.y - 12 * Math.sin(ang + 0.4));
    ctx.fill();
  }

  // Enheter som brickor med styrka – fast storlek oavsett zoom så de går att trycka på.
  const byProvince = new Map<string, string[]>();
  for (const u of Object.values(state.units)) byProvince.set(u.location, [...(byProvince.get(u.location) ?? []), u.id]);
  const hits: Hit[] = [];
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [pid, ids] of byProvince) {
    const p = state.provinces[pid];
    if (!p) continue;
    const s = toScreen(p.x, p.y);
    if (!visible(s)) continue;
    ids.sort().forEach((uid, i) => {
      const u = state.units[uid]!;
      const x = s.x - ((ids.length - 1) * (COUNTER_W + 3)) / 2 + i * (COUNTER_W + 3) - COUNTER_W / 2;
      const y = s.y - COUNTER_H / 2;
      ctx.fillStyle = state.nations[u.owner]?.color ?? "#777";
      ctx.fillRect(x, y, COUNTER_W, COUNTER_H);
      ctx.lineWidth = uid === selectedUnit ? 3 : u.owner === you ? 1.5 : 1;
      ctx.strokeStyle = uid === selectedUnit ? "#f5e663" : "#1d1b16";
      ctx.strokeRect(x, y, COUNTER_W, COUNTER_H);
      ctx.fillStyle = "#fff";
      ctx.fillText(String(Math.round(u.strength / 10)), x + COUNTER_W / 2, y + COUNTER_H / 2 + 1);
      if (u.path.length > 0) {
        // Framstegsstapel mot nästa provins.
        const next = state.provinces[u.path[0]!];
        const cost = next ? moveCostHours(next) : 1;
        ctx.fillStyle = "#f5e663";
        ctx.fillRect(x, y + COUNTER_H - 3, Math.min(1, u.progress / cost) * COUNTER_W, 3);
      }
      // Träffyta större än brickan (fingrar).
      hits.push({ unitId: uid, x: x - 6, y: y - 8, w: COUNTER_W + 12, h: COUNTER_H + 16 });
    });
  }
  hitsRef.current = hits;
  ctx.textBaseline = "alphabetic";
}
