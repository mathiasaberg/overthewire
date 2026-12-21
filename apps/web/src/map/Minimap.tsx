/**
 * Minikartan nere till höger: hela kartan i nationsfärger (ägare) med en ruta för det som syns.
 * Klick eller drag flyttar kameran dit. Kan fällas ihop (valet sparas).
 */
import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import type { GameState } from "@otw/sim";
import { coarseIndex, type LoadedMap } from "./mapData.js";

const WIDTH = 240;
const SEA = [61, 90, 108];
const NONE = [150, 145, 130];

export interface MinimapHandle {
  /** Ritar om rutan för vyn (anropas efter varje kartritning). */
  redraw: () => void;
}

interface Props {
  map: LoadedMap;
  state: GameState;
  /** Kartans synliga område i kartkoordinater: mitt, bredd och höjd. */
  view: () => { cx: number; cy: number; w: number; h: number };
  onJump: (x: number, y: number) => void;
}

function hexToRgb(hex: string | undefined): number[] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : NONE;
}

export const Minimap = forwardRef<MinimapHandle, Props>(function Minimap({ map, state, view, onJump }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const [open, setOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("otw.minimap") !== "0";
    } catch {
      return true;
    }
  });
  const setOpen = (o: boolean) => {
    setOpenState(o);
    try {
      localStorage.setItem("otw.minimap", o ? "1" : "0");
    } catch {
      /* ignorera */
    }
  };
  const W = map.meta.width, H = map.meta.height;
  const height = Math.round((WIDTH * H) / W);
  // Minikartans höjd som CSS-variabel: loggen börjar som standard i samma höjd (styles.css).
  useEffect(() => {
    document.documentElement.style.setProperty("--minimap-h", `${height}px`);
  }, [height]);

  const paint = () => {
    const c = canvasRef.current, base = baseRef.current;
    if (!c || !base) return;
    const ctx = c.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== WIDTH * dpr) {
      c.width = WIDTH * dpr;
      c.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(base, 0, 0, WIDTH, height);
    const v = view();
    const k = WIDTH / W;
    ctx.strokeStyle = "#f3ecd8";
    ctx.lineWidth = 1.5;
    const rw = Math.min(WIDTH, v.w * k), rh = Math.min(height, v.h * k);
    const x = (v.cx - v.w / 2) * k, y = (v.cy - v.h / 2) * k;
    // Kartan går runt: rita rutan även förskjuten ett varv.
    for (const dx of map.wrapX ? [-WIDTH, 0, WIDTH] : [0]) ctx.strokeRect(x + dx, y, rw, rh);
  };

  useImperativeHandle(ref, () => ({ redraw: paint }));

  // Grundbilden: provinsrastret färgat efter ägaren. Räknas om när ägarskapet ändras.
  useEffect(() => {
    const r = coarseIndex(map);
    const color = new Map<number, number[]>();
    const rgb = (idx: number) => {
      let c = color.get(idx);
      if (!c) {
        const id = map.indexToId[idx];
        const p = id ? state.provinces[id] : undefined;
        c = !idx || map.isSea[idx] ? SEA : p ? hexToRgb(state.nations[p.owner]?.color) : NONE;
        color.set(idx, c);
      }
      return c;
    };
    const base = baseRef.current ?? document.createElement("canvas");
    base.width = r.w;
    base.height = r.h;
    const ctx = base.getContext("2d")!;
    const img = ctx.createImageData(r.w, r.h);
    for (let i = 0; i < r.w * r.h; i++) {
      const c = rgb(r.data[i]!);
      img.data[i * 4] = c[0]!;
      img.data[i * 4 + 1] = c[1]!;
      img.data[i * 4 + 2] = c[2]!;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    baseRef.current = base;
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, state.provinces, state.nations, open]);

  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onJump(((e.clientX - rect.left) / rect.width) * W, ((e.clientY - rect.top) / rect.height) * H);
  };

  if (!open) {
    return (
      <button className="minimaptoggle" onClick={() => setOpen(true)} title="Show the minimap">
        Map
      </button>
    );
  }
  return (
    <div className="minimap">
      <canvas
        ref={canvasRef}
        style={{ width: WIDTH, height }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          jump(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) jump(e);
        }}
        aria-label="Minimap: click to move the view"
      />
      <button className="minimapclose" onClick={() => setOpen(false)} aria-label="Hide the minimap" title="Hide the minimap">
        ×
      </button>
    </div>
  );
});
