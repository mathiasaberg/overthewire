/**
 * Provinseditor (bara lokalt): http://localhost:5173/?editor  (kräver `pnpm editor`).
 *
 * Verktyg:
 *  - Select: klicka på en provins (eller havszon) och ändra namn, ägare 1939, terräng, nivå, stadsstorlek.
 *  - Brush: måla den valda provinsen över grannarnas pixlar för att flytta gränser. Penseldragen
 *    syns direkt och sparas med Save (då räknas grannar, ytor och gränser om på servern).
 *  - Split: klicka två punkter för att dra en linje genom den valda provinsen; delen till vänster
 *    om linjen (sett från första punkten mot den andra) blir en ny provins.
 *  - Merge: klicka på provinser som ska slås ihop med den valda.
 *
 * Kartfilerna ändras direkt i packages/data/maps/<karta>/. Ångra med git.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, Province } from "@otw/sim";
import { MapCanvas, type EditorApi, type EditorHooks } from "../map/MapCanvas.js";
import { tilePixel, type LoadedMap, type MapProvince } from "../map/mapData.js";
import { TILE_ZOOM } from "../map/renderer.js";

const API = import.meta.env.VITE_EDITOR_API ?? "http://localhost:8790";
const TERRAINS = ["plains", "forest", "hills", "mountain", "marsh", "urban", "desert", "jungle"];
const TIERS = ["S", "A", "B", "C"];

type Tool = "select" | "brush" | "split" | "merge";
interface NationInfo {
  tag: string;
  name: string;
  color: string;
  capital?: string;
}
interface Warning {
  id: string;
  name: string;
  kind: string;
  text: string;
  x: number;
  y: number;
}
type PaintOp = { op: "paint"; id: string; circles: [number, number, number][]; keepCoast: boolean };

/** Ett spelläge utan enheter, byggt ur kartans provinser – bara för att kartvyn ska kunna rita. */
function editorState(meta: LoadedMap["meta"], nations: NationInfo[]): GameState {
  const provinces: Record<string, Province> = {};
  for (const p of meta.provinces) {
    if (p.kind === "sea") continue;
    const owner = p.owner1939 ?? "???";
    provinces[p.id] = {
      id: p.id,
      name: p.name,
      owner,
      controller: owner,
      terrain: (p.terrain ?? "plains") as Province["terrain"],
      infra: 0.5,
      neighbors: p.neighbors ?? [],
      coastal: p.coastal,
      x: p.x,
      y: p.y,
    };
  }
  return {
    tick: 0,
    startDate: "1939-09-01",
    rngState: 1,
    kmPerPixel: meta.kmPerPixel,
    provinces,
    nations: Object.fromEntries(nations.map((n) => [n.tag, { tag: n.tag, name: n.name, color: n.color, capital: n.capital }])),
    unitTypes: {},
    units: {},
    wars: [],
    warStart: {},
    battles: {},
    events: [],
    flags: {},
    firedEvents: {},
    pendingEvents: [],
    humanNations: [],
    capitulated: [],
    peaceOffers: [],
    peaceCooldowns: {},
    supply: {},
    economy: {},
    settings: { historicalAI: true },
    nextUnitSeq: 1,
  };
}

export function EditorApp() {
  const params = new URLSearchParams(location.search);
  const mapId = params.get("map") ?? "world";
  const scenarioId = params.get("scenario") ?? (mapId === "world" ? "world_1939" : "fall_weiss_1939");

  const [nations, setNations] = useState<NationInfo[]>([]);
  const [map, setMap] = useState<LoadedMap | null>(null);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [tool, setTool] = useState<Tool>("select");
  const [selected, setSelected] = useState<string | null>(null);
  const [radius, setRadius] = useState(6);
  const [keepCoast, setKeepCoast] = useState(true);
  const [pending, setPending] = useState<PaintOp[]>([]);
  const [splitPts, setSplitPts] = useState<[number, number][]>([]);
  const [splitName, setSplitName] = useState("");
  const [mergeSet, setMergeSet] = useState<string[]>([]);
  const [warnFilter, setWarnFilter] = useState("all");

  // --- Data från editorservern ------------------------------------------------
  useEffect(() => {
    fetch(`${API}/api/scenarios/${scenarioId}`)
      .then((r) => r.json())
      .then((d: { nations: NationInfo[] }) => setNations(d.nations))
      .catch(() => setServerError(`The editor server is not running. Start it with "pnpm editor".`));
    setBusy("Loading map on the editor server…");
    fetch(`${API}/api/maps/${mapId}`)
      .then((r) => r.json())
      .then((d: { warnings: Warning[] }) => setWarnings(d.warnings))
      .catch(() => setServerError(`The editor server is not running. Start it with "pnpm editor".`))
      .finally(() => setBusy(null));
  }, [mapId, scenarioId]);

  const state = useMemo(() => (map ? editorState(map.meta, nations) : editorState({ provinces: [] } as never, nations)), [map, nations]);
  const byId = useMemo(() => new Map((map?.meta.provinces ?? []).map((p) => [p.id, p])), [map]);
  const sel: MapProvince | undefined = selected ? byId.get(selected) : undefined;

  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** Skickar ändringar; osparade penseldrag följer alltid med först (annars skulle de försvinna vid omladdningen). */
  const send = useCallback(
    async (ops: unknown[], label: string) => {
      setBusy(label);
      setMessage(null);
      try {
        const all = [...pendingRef.current, ...ops.filter((o) => (o as { op: string }).op !== "paint")];
        const r = await fetch(`${API}/api/maps/${mapId}/apply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ops: all }),
        });
        const d = (await r.json()) as { error?: string; version: number; warnings: Warning[]; created: { id: string; name: string }[]; removed: string[] };
        if (!r.ok) throw new Error(d.error ?? r.statusText);
        setWarnings(d.warnings);
        setPending([]);
        setVersion(d.version);
        if (d.created.length) {
          setSelected(d.created[0]!.id);
          setMessage(`Created ${d.created.map((c) => c.name).join(", ")}`);
        } else if (d.removed.length) setMessage(`Merged ${d.removed.length} province(s)`);
        else setMessage("Saved");
        return true;
      } catch (e) {
        setMessage(`Error: ${e instanceof Error ? e.message : String(e)}`);
        // Kartan i webbläsaren kan ha lokala penseldrag; ladda om från filerna.
        setVersion(Date.now());
        setPending([]);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [mapId],
  );

  // --- Kartvyns krokar -------------------------------------------------------
  const apiRef = useRef<EditorApi | null>(null);
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const startedRef = useRef(false);
  const strokeRef = useRef<{ last: { x: number; y: number }; op: PaintOp } | null>(null);
  const latest = useRef({ tool, selected, radius, keepCoast, splitPts, mergeSet, byId });
  latest.current = { tool, selected, radius, keepCoast, splitPts, mergeSet, byId };

  /** Målar en cirkel lokalt (förhandsvisning) i de tiles som är laddade. */
  const paintLocal = (api: EditorApi, target: number, cx: number, cy: number, r: number, coast: boolean, dirty: Set<number>) => {
    const { map: m } = api;
    const targetSea = m.isSea[target] === 1;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      const dy = y + 0.5 - cy;
      const half = Math.sqrt(Math.max(0, r * r - dy * dy));
      for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dy * dy > r * r) continue;
        const tp = tilePixel(m, x, y);
        if (!tp) continue;
        const raster = m.tiles[tp.tile]!.raster!;
        const cur = raster[tp.offset]!;
        if (!cur || cur === target) continue;
        if (coast && (m.isSea[cur] === 1) !== targetSea) continue;
        raster[tp.offset] = target;
        dirty.add(tp.tile);
      }
    }
  };

  const hooks: EditorHooks = {
    ready: (api) => {
      apiRef.current = api;
      // Börja över Europa (Berlin), annars kartans mitt.
      const start = api.map.meta.provinces.find((p) => p.id === "berlin");
      if (start && !startedRef.current) api.focus(start.x, start.y, 1);
      startedRef.current = true;
    },
    hover: (w, api) => {
      apiRef.current = api;
      hoverRef.current = w;
    },
    pointerDown: (w, e, api) => {
      const L = latest.current;
      if (L.tool !== "brush" || !L.selected || e.shiftKey) return false;
      const p = L.byId.get(L.selected);
      if (!p || api.zoom < TILE_ZOOM) return false;
      const op: PaintOp = { op: "paint", id: p.id, circles: [], keepCoast: L.keepCoast };
      strokeRef.current = { last: w, op };
      const dirty = new Set<number>();
      op.circles.push([round1(w.x), round1(w.y), L.radius]);
      paintLocal(api, p.index, w.x, w.y, L.radius, L.keepCoast, dirty);
      for (const t of dirty) api.renderer.refreshTile(t);
      return true;
    },
    pointerMove: (w, _e, api) => {
      const s = strokeRef.current;
      const L = latest.current;
      if (!s) return;
      const p = L.byId.get(s.op.id)!;
      const dist = Math.hypot(w.x - s.last.x, w.y - s.last.y);
      const step = Math.max(1, L.radius / 2);
      const dirty = new Set<number>();
      for (let d = step; d <= dist; d += step) {
        const t = d / dist;
        const x = s.last.x + (w.x - s.last.x) * t, y = s.last.y + (w.y - s.last.y) * t;
        s.op.circles.push([round1(x), round1(y), L.radius]);
        paintLocal(api, p.index, x, y, L.radius, s.op.keepCoast, dirty);
      }
      if (dist >= step) s.last = w;
      for (const t of dirty) api.renderer.refreshTile(t);
    },
    pointerUp: () => {
      const s = strokeRef.current;
      strokeRef.current = null;
      if (s && s.op.circles.length) setPending((ops) => [...ops, s.op]);
    },
    click: (w, province, mods) => {
      const L = latest.current;
      if (L.tool === "split") {
        setSplitPts((pts) => (pts.length >= 2 ? [[w.x, w.y]] : [...pts, [w.x, w.y]]));
        return;
      }
      if (L.tool === "merge" && L.selected && province && province !== L.selected) {
        setMergeSet((set) => (set.includes(province) ? set.filter((x) => x !== province) : [...set, province]));
        return;
      }
      if (L.tool === "brush" && L.selected && !mods.shift) return; // klick = en klick-penselprick (redan målad)
      setSelected(province);
      setMergeSet([]);
      setSplitPts([]);
    },
    drawOverlay: (ctx, api) => {
      apiRef.current = api;
      const L = latest.current;
      const label = (p: MapProvince, color: string) => {
        const s = api.toScreen(p.x, p.y);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "bold 12px system-ui, sans-serif";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.strokeText(p.name, s.x + 8, s.y + 4);
        ctx.fillStyle = "#1a1a1a";
        ctx.fillText(p.name, s.x + 8, s.y + 4);
      };
      const cur = L.selected ? L.byId.get(L.selected) : undefined;
      if (cur) label(cur, "#c0281a");
      for (const id of L.mergeSet) {
        const p = L.byId.get(id);
        if (p) label(p, "#2a6db0");
      }
      if (L.tool === "split" && L.splitPts.length) {
        const pts = L.splitPts.map(([x, y]) => api.toScreen(x, y));
        ctx.strokeStyle = "#c0281a";
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (pts.length === 1 && hoverRef.current) {
          const h = api.toScreen(hoverRef.current.x, hoverRef.current.y);
          ctx.lineTo(h.x, h.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of pts) {
          ctx.fillStyle = "#c0281a";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (L.tool === "brush" && hoverRef.current) {
        const h = api.toScreen(hoverRef.current.x, hoverRef.current.y);
        ctx.strokeStyle = api.zoom >= TILE_ZOOM ? "rgba(20,20,20,0.85)" : "rgba(192,40,26,0.85)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(h.x, h.y, Math.max(2, L.radius * api.zoom), 0, Math.PI * 2);
        ctx.stroke();
      }
    },
  };

  // Kortkommandon för verktygen.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const k = e.key.toLowerCase();
      if (k === "1") setTool("select");
      else if (k === "2" || k === "b") setTool("brush");
      else if (k === "3") setTool("split");
      else if (k === "4") setTool("merge");
      else if (k === "[") setRadius((r) => Math.max(1, r - 1));
      else if (k === "]") setRadius((r) => Math.min(60, r + 1));
      else if (k === "escape") {
        setSplitPts([]);
        setMergeSet([]);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    setSplitPts([]);
    setMergeSet([]);
  }, [tool]);
  useEffect(() => apiRef.current?.requestDraw(), [selected, mergeSet, splitPts, tool, radius]);

  // Varna innan man lämnar sidan med osparade penseldrag.
  useEffect(() => {
    if (!pending.length) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [pending.length]);

  const shownWarnings = warnings.filter((w) => warnFilter === "all" || w.kind === warnFilter);
  const kinds = [...new Set(warnings.map((w) => w.kind))].sort();
  const owners = [...nations].sort((a, b) => a.name.localeCompare(b.name));
  const brushStrokes = pending.reduce((s, o) => s + o.circles.length, 0);

  return (
    <div className="editor">
      <div className="editormap">
        <MapCanvas
          mapId={mapId}
          state={state}
          you=""
          onOrder={() => undefined}
          editor={hooks}
          mapVersion={version}
          onMapLoaded={setMap}
          highlight={selected}
        />
      </div>
      <aside className="editorpanel">
        <h2>Province editor · {mapId}</h2>
        {serverError && <p className="edwarn">{serverError}</p>}
        <div className="edtools">
          {(["select", "brush", "split", "merge"] as Tool[]).map((t, i) => (
            <button key={t} className={tool === t ? "active" : ""} onClick={() => setTool(t)} title={`Key ${i + 1}`}>
              {t[0]!.toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {busy && <p className="edbusy">{busy}</p>}
        {message && !busy && <p className={message.startsWith("Error") ? "edwarn" : "edok"}>{message}</p>}

        {tool === "brush" && (
          <section>
            <p className="edhelp">
              Paint <strong>{sel?.name ?? "the selected province"}</strong> over its neighbours. Zoom in until the full-resolution
              map is shown. Shift-click selects another province.
            </p>
            <label className="edrow">
              Radius {radius}
              <input type="range" min={1} max={60} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
            </label>
            <label className="edrow">
              <input type="checkbox" checked={keepCoast} onChange={(e) => setKeepCoast(e.target.checked)} /> Keep coastline (land only
              paints land, sea only sea)
            </label>
            <div className="edrow">
              <button className="primary" disabled={!pending.length || !!busy} onClick={() => send([], "Saving brush strokes…")}>
                Save {pending.length ? `(${brushStrokes} dabs)` : ""}
              </button>
              <button disabled={!pending.length || !!busy} onClick={() => (setPending([]), setVersion(Date.now()))}>
                Discard
              </button>
            </div>
          </section>
        )}

        {tool === "split" && (
          <section>
            <p className="edhelp">
              Click two points to draw a line through <strong>{sel?.name ?? "the selected province"}</strong>. The part on the left of
              the line (looking from the first point to the second) becomes the new province.
            </p>
            <label className="edrow">
              New name <input value={splitName} onChange={(e) => setSplitName(e.target.value)} placeholder="e.g. Pomerania II" />
            </label>
            <button
              className="primary"
              disabled={!sel || splitPts.length !== 2 || !splitName.trim() || !!busy}
              onClick={() =>
                send([{ op: "split", id: sel!.id, a: splitPts[0], b: splitPts[1], name: splitName.trim() }], "Splitting…").then(
                  (ok) => ok && (setSplitPts([]), setSplitName("")),
                )
              }
            >
              Split
            </button>
          </section>
        )}

        {tool === "merge" && (
          <section>
            <p className="edhelp">
              Click provinces to merge into <strong>{sel?.name ?? "the selected province"}</strong> (click again to remove).
            </p>
            <p>{mergeSet.map((id) => byId.get(id)?.name ?? id).join(", ") || "–"}</p>
            <button
              className="primary"
              disabled={!sel || !mergeSet.length || !!busy}
              onClick={() => send([{ op: "merge", into: sel!.id, ids: mergeSet }], "Merging…").then((ok) => ok && setMergeSet([]))}
            >
              Merge {mergeSet.length} into {sel?.name ?? "…"}
            </button>
          </section>
        )}

        {sel ? (
          <ProvinceForm key={`${sel.id}-${version}`} p={sel} owners={owners} busy={!!busy} onSave={(changes) => send([{ op: "props", id: sel.id, ...changes }], "Saving…")} />
        ) : (
          <p className="edhelp">Click a province or sea zone to select it.</p>
        )}

        <section>
          <h3>
            Warnings <span className="count">{warnings.length}</span>
          </h3>
          <select value={warnFilter} onChange={(e) => setWarnFilter(e.target.value)}>
            <option value="all">All</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k} ({warnings.filter((w) => w.kind === k).length})
              </option>
            ))}
          </select>
          <ul className="edwarnings">
            {shownWarnings.slice(0, 200).map((w, i) => (
              <li key={`${w.id}-${w.kind}-${i}`}>
                <button
                  onClick={() => {
                    setSelected(w.id);
                    apiRef.current?.focus(w.x, w.y, Math.max(apiRef.current.zoom, 0.9));
                  }}
                >
                  {w.text}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <p className="edfoot">Changes are written straight to packages/data/maps/{mapId}/. Undo with git.</p>
      </aside>
    </div>
  );
}

function ProvinceForm({
  p,
  owners,
  busy,
  onSave,
}: {
  p: MapProvince;
  owners: NationInfo[];
  busy: boolean;
  onSave: (c: { name?: string; owner1939?: string | null; terrain?: string; tier?: string; cityPop?: number }) => void;
}) {
  const [name, setName] = useState(p.name);
  const [owner, setOwner] = useState(p.owner1939 ?? "");
  const [terrain, setTerrain] = useState(p.terrain ?? "plains");
  const [tier, setTier] = useState(p.tier ?? "A");
  const [cityPop, setCityPop] = useState(String(p.cityPop ?? 0));
  const land = p.kind !== "sea";
  const changes = {
    ...(name !== p.name ? { name } : {}),
    ...(land && owner !== (p.owner1939 ?? "") ? { owner1939: owner || null } : {}),
    ...(land && terrain !== p.terrain ? { terrain } : {}),
    ...(tier !== p.tier ? { tier } : {}),
    ...(land && Number(cityPop) !== (p.cityPop ?? 0) ? { cityPop: Number(cityPop) } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  return (
    <section className="edform">
      <h3>
        {p.name} <span className="count">{p.kind === "sea" ? "sea zone" : "land"}</span>
      </h3>
      <p className="edmeta">
        {p.id} · index {p.index} · {p.areaKm2.toLocaleString("en")} km² · {(p.neighbors ?? []).length} neighbours
      </p>
      <label className="edrow">
        Name <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {land && (
        <>
          <label className="edrow">
            Owner 1939
            <select value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">– none –</option>
              {owners.map((n) => (
                <option key={n.tag} value={n.tag}>
                  {n.name} ({n.tag})
                </option>
              ))}
              {owner && !owners.some((n) => n.tag === owner) && <option value={owner}>{owner}</option>}
            </select>
          </label>
          <label className="edrow">
            Terrain
            <select value={terrain} onChange={(e) => setTerrain(e.target.value)}>
              {TERRAINS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="edrow">
            Largest city (pop.) <input type="number" min={0} step={1000} value={cityPop} onChange={(e) => setCityPop(e.target.value)} />
          </label>
        </>
      )}
      <label className="edrow">
        Tier
        <select value={tier} onChange={(e) => setTier(e.target.value)}>
          {TIERS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <button className="primary" disabled={!dirty || busy} onClick={() => onSave(changes)}>
        Save province
      </button>
    </section>
  );
}

function round1(x: number) {
  return Math.round(x * 10) / 10;
}
