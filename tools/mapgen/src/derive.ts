/**
 * Frysta kartor: läs, ändra och räkna om.
 *
 * När världskartan väl är genererad från Natural Earth är provinsrastret (tile_*.png) och
 * provinsfilen (provinces.json) sanningen. Editorn ändrar dem direkt, och här räknas allt som
 * går att härleda om ur rastret:
 *   ytor, bbox, mittpunkter, grannar (land, hav, sund), kust, flodgränser, gränslinjer
 *   (borders.json), översikten (overview.png) och förhandsbilden.
 *
 * Index i rastret är stabila: en ny provins (vid delning) får nästa lediga index, och en
 * provins som försvinner (vid sammanslagning) lämnar ett oanvänt index. Bara tiles som
 * ändrats skrivs om.
 *
 *   pnpm --filter @otw/mapgen derive world   (räknar om utan ändringar, t.ex. efter handredigering)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { riverBetween, type RiverLine } from "./terrain.js";
import { buildBordersFromIndex, slugify } from "./vector.js";

const here = dirname(fileURLToPath(import.meta.url));
export const MAPS_ROOT = join(here, "..", "..", "..", "packages", "data", "maps");
const EARTH_KM = 6371;

export const TERRAINS = ["plains", "forest", "hills", "mountain", "marsh", "urban", "desert", "jungle"] as const;
export const TIERS = ["S", "A", "B", "C"] as const;
/** Målstorlek per nivå (km²) – samma som i config-world.ts; används för varningar. */
const TIER_TARGET_KM2: Record<string, number> = { S: 3500, A: 9000, B: 50000, C: 260000 };

/** Det som sparas per provins i provinces.json (både redigerbart och härlett). */
export interface ProvinceRecord {
  index: number;
  id: string;
  name: string;
  kind: "land" | "sea";
  owner1939?: string | null;
  areaKm2: number;
  cityPop: number;
  x: number;
  y: number;
  lon: number;
  lat: number;
  bbox: [number, number, number, number];
  coastal: boolean;
  neighbors: string[];
  seaNeighbors: string[];
  terrain: string;
  tier: string;
  riverNeighbors: string[];
  source?: string[];
  /**
   * Plats för provinsnamnet: [[mitt x, mitt y, halv bredd, halv höjd]] i kartpixlar. Rektangeln
   * ligger helt inom provinsen och undviker counters på provinsens stad.
   */
  label?: number[][];
}

interface TileInfo {
  x: number;
  y: number;
  file: string;
  ox: number;
  oy: number;
  w: number;
  h: number;
}

/** Ändringar från editorn. */
export type EditOp =
  | { op: "props"; id: string; name?: string; owner1939?: string | null; terrain?: string; tier?: string; cityPop?: number }
  /** Måla cirklar [x, y, r] (kartpixlar) med provinsen `id`. Med `keepCoast` målas bara samma slag (land/hav). */
  | { op: "paint"; id: string; circles: [number, number, number][]; keepCoast: boolean }
  /** Dela provinsen längs linjen a → b. Delen till vänster om linjen blir en ny provins. */
  | { op: "split"; id: string; a: [number, number]; b: [number, number]; name: string }
  /** Slå ihop `ids` med `into` (samma slag). */
  | { op: "merge"; into: string; ids: string[] };

export interface EditResult {
  created: { id: string; name: string }[];
  removed: string[];
}

export interface Warning {
  id: string;
  name: string;
  kind: "small" | "large" | "exclave" | "duplicateName" | "noName" | "empty";
  text: string;
  x: number;
  y: number;
}

/** Counters runt provinsens stad, i skärmpixlar (en stapel, se counters.ts och MapCanvas.tsx). */
const COUNTER_HALF_W = 22 + 6;
const COUNTER_UP = 13 + 12; // plus stapelbrickan
const COUNTER_DOWN = 13 + 5;
/** Minsta textstorlek för provinsnamn i klienten (px). */
const NAME_MIN_PX = 12;

export class MapWorkspace {
  readonly dir: string;
  meta: Record<string, unknown> & { width: number; height: number; tiles: TileInfo[]; provinces: ProvinceRecord[] };
  readonly W: number;
  readonly H: number;
  /** Provinsindex per pixel (0 = sjö/tomrum). */
  readonly index: Uint32Array;
  private dirtyTiles = new Set<number>();
  private rowArea: Float64Array;
  private lonAtX: (x: number) => number;
  private latAtY: (y: number) => number;
  private rivers: RiverLine[];

  constructor(readonly mapId: string) {
    this.dir = join(MAPS_ROOT, mapId);
    this.meta = JSON.parse(readFileSync(join(this.dir, "provinces.json"), "utf8"));
    const W = (this.W = this.meta.width), H = (this.H = this.meta.height);
    const proj = this.meta.projection as { type: string; latMin: number; latMax: number } | undefined;
    if (proj?.type !== "miller") throw new Error(`Bara kartor med Miller-projektion kan redigeras (${mapId})`);

    // Projektion (samma formler som world.ts).
    const R = W / (2 * Math.PI);
    const millerY = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * ((lat * Math.PI) / 180)));
    const yTop = millerY(proj.latMax);
    this.latAtY = (y: number) => ((2.5 * Math.atan(Math.exp(0.8 * (yTop - y / R))) - 0.625 * Math.PI) * 180) / Math.PI;
    this.lonAtX = (x: number) => (x / W) * 360 - 180;
    this.rowArea = new Float64Array(H);
    const dLon = (2 * Math.PI) / W;
    for (let y = 0; y < H; y++) {
      const dLat = Math.abs(this.latAtY(y) - this.latAtY(y + 1)) * (Math.PI / 180);
      this.rowArea[y] = EARTH_KM * dLon * Math.cos((this.latAtY(y + 0.5) * Math.PI) / 180) * EARTH_KM * dLat;
    }

    // Rastret ur tiles (utan marginal).
    this.index = new Uint32Array(W * H);
    for (const t of this.meta.tiles) {
      const png = PNG.sync.read(readFileSync(join(this.dir, t.file)));
      for (let y = 1; y < t.h - 1; y++) {
        const gy = t.oy + y;
        if (gy < 0 || gy >= H) continue;
        for (let x = 1; x < t.w - 1; x++) {
          const gx = t.ox + x;
          if (gx < 0 || gx >= W) continue;
          const o = (y * t.w + x) * 4;
          this.index[gy * W + gx] = png.data[o]! | (png.data[o + 1]! << 8) | (png.data[o + 2]! << 16);
        }
      }
    }
    const riversFile = join(this.dir, "rivers.json");
    this.rivers = existsSync(riversFile) ? (JSON.parse(readFileSync(riversFile, "utf8")).rivers as RiverLine[]) : [];
  }

  private byId(id: string) {
    const p = this.meta.provinces.find((q) => q.id === id);
    if (!p) throw new Error(`Okänd provins: ${id}`);
    return p;
  }

  private markDirty(x: number, y: number) {
    const T = (this.meta.tileSize as number) ?? 2048;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    this.meta.tiles.forEach((t, i) => {
      if (t.x === tx && t.y === ty) this.dirtyTiles.add(i);
    });
    // Pixlar nära en tile-kant finns också i grannens marginal.
    const lx = x % T, ly = y % T;
    if (lx === 0 || lx === T - 1 || ly === 0 || ly === T - 1) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]] as const) {
        const nx = ((x + dx) % this.W + this.W) % this.W, ny = y + dy;
        if (ny < 0 || ny >= this.H) continue;
        const ntx = Math.floor(nx / T), nty = Math.floor(ny / T);
        this.meta.tiles.forEach((t, i) => {
          if (t.x === ntx && t.y === nty) this.dirtyTiles.add(i);
        });
      }
    }
  }

  private set(i: number, idx: number) {
    if (this.index[i] === idx) return;
    this.index[i] = idx;
    this.markDirty(i % this.W, Math.floor(i / this.W));
  }

  /** Pixlar i provinsens bbox (med marginal); hanterar provinser som går över kartans kant. */
  private forEachInBox(p: ProvinceRecord, fn: (i: number, x: number, y: number) => void) {
    const [x0, y0, x1, y1] = p.bbox;
    for (let y = Math.max(0, y0 - 1); y <= Math.min(this.H - 1, y1 + 1); y++) {
      for (let x = Math.max(0, x0 - 1); x <= Math.min(this.W - 1, x1 + 1); x++) fn(y * this.W + x, x, y);
    }
  }

  /** Tillämpar ändringar i ordning. Kastar ett fel (engelska, visas i editorn) vid ogiltig ändring. */
  apply(ops: EditOp[]): EditResult {
    const result: EditResult = { created: [], removed: [] };
    for (const op of ops) {
      if (op.op === "props") {
        const p = this.byId(op.id);
        if (op.name !== undefined) {
          const name = op.name.trim();
          if (!name) throw new Error("The name cannot be empty");
          p.name = name;
        }
        if (op.owner1939 !== undefined && p.kind === "land") {
          if (op.owner1939 !== null && !/^[A-Z]{3}$/.test(op.owner1939)) throw new Error("Owner must be a three-letter tag");
          p.owner1939 = op.owner1939;
        }
        if (op.terrain !== undefined) {
          if (!(TERRAINS as readonly string[]).includes(op.terrain)) throw new Error(`Unknown terrain ${op.terrain}`);
          p.terrain = op.terrain;
        }
        if (op.tier !== undefined) {
          if (!(TIERS as readonly string[]).includes(op.tier)) throw new Error(`Unknown tier ${op.tier}`);
          p.tier = op.tier;
        }
        if (op.cityPop !== undefined) p.cityPop = Math.max(0, Math.round(op.cityPop));
      } else if (op.op === "paint") {
        const target = this.byId(op.id);
        const targetSea = target.kind === "sea";
        const sea = this.seaFlags();
        for (const [cx0, cy, r] of op.circles) {
          const cx = ((cx0 % this.W) + this.W) % this.W;
          const rr = Math.max(0.5, Math.min(200, r));
          for (let y = Math.max(0, Math.floor(cy - rr)); y <= Math.min(this.H - 1, Math.ceil(cy + rr)); y++) {
            const dy = y + 0.5 - cy;
            const half = Math.sqrt(Math.max(0, rr * rr - dy * dy));
            for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
              const dx = x + 0.5 - cx;
              if (dx * dx + dy * dy > rr * rr) continue;
              const i = y * this.W + (((x % this.W) + this.W) % this.W);
              const cur = this.index[i]!;
              if (!cur || cur === target.index) continue;
              if (op.keepCoast && !!sea[cur] !== targetSea) continue;
              this.set(i, target.index);
            }
          }
        }
        // Bboxen växer med penseln; den räknas om helt i derive().
        target.bbox = [0, 0, this.W - 1, this.H - 1];
      } else if (op.op === "split") {
        const p = this.byId(op.id);
        const name = op.name.trim();
        if (!name) throw new Error("The new province needs a name");
        const [ax, ay] = op.a, [bx, by] = op.b;
        const wrapDx = (dx: number) => (dx > this.W / 2 ? dx - this.W : dx < -this.W / 2 ? dx + this.W : dx);
        const newIndex = Math.max(...this.meta.provinces.map((q) => q.index)) + 1;
        if (newIndex >= 65536) throw new Error("Too many provinces");
        let moved = 0, kept = 0;
        const pixels: number[] = [];
        this.forEachInBox(p, (i, x, y) => {
          if (this.index[i] !== p.index) return;
          const side = wrapDx(bx - ax) * (y + 0.5 - ay) - (by - ay) * wrapDx(x + 0.5 - ax);
          if (side < 0) {
            pixels.push(i);
            moved++;
          } else kept++;
        });
        if (!moved || !kept) throw new Error("The line must cut through the province");
        for (const i of pixels) this.set(i, newIndex);
        const id = this.uniqueId(name, p.kind === "sea" ? "sea_" : "");
        this.meta.provinces.push({
          ...p,
          index: newIndex,
          id,
          name,
          cityPop: 0,
          neighbors: [],
          seaNeighbors: [],
          riverNeighbors: [],
          source: [],
        });
        result.created.push({ id, name });
      } else if (op.op === "merge") {
        const into = this.byId(op.into);
        for (const id of op.ids) {
          if (id === op.into) continue;
          const p = this.byId(id);
          if (p.kind !== into.kind) throw new Error("Land and sea cannot be merged");
          this.forEachInBox(p, (i) => {
            if (this.index[i] === p.index) this.set(i, into.index);
          });
          into.cityPop = Math.max(into.cityPop, p.cityPop);
          into.bbox = [0, 0, this.W - 1, this.H - 1];
          this.meta.provinces = this.meta.provinces.filter((q) => q !== p);
          result.removed.push(id);
        }
      }
    }
    return result;
  }

  private seaFlags(): Uint8Array {
    const max = Math.max(...this.meta.provinces.map((p) => p.index));
    const sea = new Uint8Array(max + 1);
    for (const p of this.meta.provinces) if (p.kind === "sea") sea[p.index] = 1;
    return sea;
  }

  private uniqueId(name: string, prefix: string) {
    const used = new Set(this.meta.provinces.map((p) => p.id));
    const base = prefix + (slugify(name) || "p");
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    return id;
  }

  /** Räknar om allt härlett och skriver filerna. Returnerar varningar. */
  derive(write = true): Warning[] {
    const { W, H, index } = this;
    const provs = this.meta.provinces;
    const max = Math.max(...provs.map((p) => p.index));
    const byIndex: (ProvinceRecord | undefined)[] = new Array(max + 1);
    for (const p of provs) byIndex[p.index] = p;
    const sea = this.seaFlags();

    // Statistik och grannar.
    const n = new Uint32Array(max + 1), area = new Float64Array(max + 1);
    const sc = new Float64Array(max + 1), ss = new Float64Array(max + 1), sy = new Float64Array(max + 1);
    const minX = new Int32Array(max + 1).fill(W), minY = new Int32Array(max + 1).fill(H);
    const maxX = new Int32Array(max + 1).fill(-1), maxY = new Int32Array(max + 1).fill(-1);
    const nb = Array.from({ length: max + 1 }, () => new Set<number>());
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const a = index[i]!;
        if (!a) continue;
        if (!byIndex[a]) {
          index[i] = 0; // okänt index (t.ex. efter handredigering) blir tomrum
          continue;
        }
        n[a] = n[a]! + 1;
        area[a] = area[a]! + this.rowArea[y]!;
        const ang = (2 * Math.PI * x) / W;
        sc[a] = sc[a]! + Math.cos(ang);
        ss[a] = ss[a]! + Math.sin(ang);
        sy[a] = sy[a]! + y;
        if (x < minX[a]!) minX[a] = x;
        if (x > maxX[a]!) maxX[a] = x;
        if (y < minY[a]!) minY[a] = y;
        if (y > maxY[a]!) maxY[a] = y;
        const r = index[x < W - 1 ? i + 1 : i - W + 1]!;
        if (r && r !== a && byIndex[r]) {
          nb[a]!.add(r);
          nb[r]!.add(a);
        }
        if (y + 1 < H) {
          const d = index[i + W]!;
          if (d && d !== a && byIndex[d]) {
            nb[a]!.add(d);
            nb[d]!.add(a);
          }
        }
      }
    }

    const warnings: Warning[] = [];
    // Provinser utan pixlar försvinner.
    for (const p of [...provs]) {
      if (n[p.index]) continue;
      warnings.push({ id: p.id, name: p.name, kind: "empty", text: `${p.name} has no pixels left and was removed`, x: p.x, y: p.y });
      this.meta.provinces = this.meta.provinces.filter((q) => q !== p);
      byIndex[p.index] = undefined;
    }
    const live = this.meta.provinces;
    const wrapDx = (dx: number) => (dx > W / 2 ? dx - W : dx < -W / 2 ? dx + W : dx);

    for (const p of live) {
      const a = p.index;
      p.areaKm2 = Math.round(area[a]!);
      p.bbox = [minX[a]!, minY[a]!, maxX[a]!, maxY[a]!];
      // Mittpunkten (stadens läge) behålls om den fortfarande ligger i provinsen.
      const at = (x: number, y: number) => index[Math.min(H - 1, Math.max(0, Math.round(y))) * W + ((Math.round(x) % W) + W) % W];
      // Kuststäder kan ligga en bit ut i vattnet; godta läget om provinsen finns inom 4 px.
      let near = false;
      for (let dy = -4; dy <= 4 && !near; dy++) for (let dx = -4; dx <= 4 && !near; dx++) near = at(p.x + dx, p.y + dy) === a;
      if (!near) {
        const cx = ((((Math.atan2(ss[a]!, sc[a]!) * W) / (2 * Math.PI)) % W) + W) % W, cy = sy[a]! / n[a]!;
        let bd = Infinity, bx = cx, by = cy;
        const step = Math.max(1, Math.floor(Math.sqrt(n[a]!) / 50));
        for (let y = minY[a]!; y <= maxY[a]!; y += step) {
          for (let x = minX[a]!; x <= maxX[a]!; x += step) {
            if (index[y * W + x] !== a) continue;
            const d = wrapDx(x - cx) ** 2 + (y - cy) ** 2;
            if (d < bd) {
              bd = d;
              bx = x;
              by = y;
            }
          }
        }
        p.x = Math.round(bx * 10) / 10;
        p.y = Math.round(by * 10) / 10;
      }
      p.lon = Math.round(this.lonAtX(p.x) * 100) / 100;
      p.lat = Math.round(this.latAtY(p.y) * 100) / 100;
    }

    // Grannar, kust och sund.
    const idOf = (i: number) => byIndex[i]!.id;
    const straits = ((this.meta.straits as { note: string; a: string; b: string }[] | undefined) ?? []).filter(
      (s) => live.some((p) => p.id === s.a) && live.some((p) => p.id === s.b),
    );
    this.meta.straits = straits;
    const straitNb = new Map<string, string[]>();
    for (const s of straits) {
      (straitNb.get(s.a) ?? straitNb.set(s.a, []).get(s.a)!).push(s.b);
      (straitNb.get(s.b) ?? straitNb.set(s.b, []).get(s.b)!).push(s.a);
    }
    for (const p of live) {
      const all = [...nb[p.index]!].filter((i) => byIndex[i]);
      const same = all.filter((i) => !!sea[i] === (p.kind === "sea")).map(idOf);
      const other = all.filter((i) => !!sea[i] !== (p.kind === "sea")).map(idOf);
      p.neighbors = [...new Set([...same, ...(straitNb.get(p.id) ?? [])])].sort();
      p.seaNeighbors = other.sort();
      p.coastal = p.kind === "land" && other.length > 0;
    }

    // Flodgränser (mellan landprovinser vars mittpunkter skiljs av en stor flod).
    const byId = new Map(live.map((p) => [p.id, p]));
    for (const p of live) p.riverNeighbors = [];
    for (const p of live) {
      if (p.kind !== "land") continue;
      for (const qid of p.neighbors) {
        const q = byId.get(qid)!;
        if (q.kind !== "land" || q.id < p.id || Math.abs(p.x - q.x) > W / 2) continue;
        if (riverBetween(this.rivers, p, q)) {
          p.riverNeighbors.push(q.id);
          q.riverNeighbors.push(p.id);
        }
      }
    }
    for (const p of live) p.riverNeighbors.sort();

    this.computeLabels(live, max);

    // Varningar: storlek, namn och enklaver.
    const names = new Map<string, number>();
    for (const p of live) names.set(p.name, (names.get(p.name) ?? 0) + 1);
    const pieces = this.countPieces(max);
    for (const p of live) {
      const target = TIER_TARGET_KM2[p.tier] ?? 9000;
      const base = { id: p.id, name: p.name, x: p.x, y: p.y };
      const landNb = p.neighbors.filter((id) => byId.get(id)?.kind === "land").length;
      if (p.kind === "land" && landNb > 0 && p.areaKm2 < target * 0.25) warnings.push({ ...base, kind: "small", text: `${p.name} is small for tier ${p.tier} (${p.areaKm2} km²)` });
      if (p.kind === "land" && p.areaKm2 > target * 3) warnings.push({ ...base, kind: "large", text: `${p.name} is large for tier ${p.tier} (${p.areaKm2} km²)` });
      if ((names.get(p.name) ?? 0) > 1) warnings.push({ ...base, kind: "duplicateName", text: `The name ${p.name} is used ${names.get(p.name)} times` });
      if (!p.name || p.name === "Unknown") warnings.push({ ...base, kind: "noName", text: `${p.id} has no proper name` });
      if ((pieces[p.index] ?? 0) > 0) warnings.push({ ...base, kind: "exclave", text: `${p.name} has ${pieces[p.index]} enclave part(s) surrounded by other land` });
    }

    if (write) this.write();
    return warnings;
  }

  /**
   * Namnplats: för varje provins det horisontella band där namnet får störst text, fritt från
   * counters (se nedan).
   * Ett avståndsfält (schackbrädesavstånd till annan provins) ger för varje tröskel t de
   * sammanhängande radavsnitt där en kvadrat med halva sidan t ryms; ett avsnitt med längd L
   * ger en rektangel L × 2t inom provinsen. Texthöjden som ryms är min(2t, L / textlängd).
   */
  private computeLabels(live: ProvinceRecord[], max: number) {
    const { W, H, index } = this;
    // Lägsta zoom (skärmpixlar per kartpixel) där klienten visar provinsnamn: nz 0,55, där
    // nz = zoom × 0,75 / kmPerPixel (se zoomScale i MapCanvas.tsx).
    const kmPerPixel = (this.meta as { kmPerPixel?: number }).kmPerPixel ?? 2;
    const zMin = (0.55 * kmPerPixel) / 0.75;
    const D = new Uint16Array(W * H);
    const BIG = 65000;
    // Framåt- och bakåtpass (8-grannskap) ger exakt schackbrädesavstånd; kartkanten räknas som gräns.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const a = index[i]!;
        if (!a || x === 0 || y === 0 || x === W - 1 || y === H - 1) {
          D[i] = a ? 1 : 0;
          continue;
        }
        if (index[i - 1] !== a || index[i - W] !== a || index[i - W - 1] !== a || index[i - W + 1] !== a || index[i + 1] !== a || index[i + W] !== a || index[i + W - 1] !== a || index[i + W + 1] !== a) {
          D[i] = 1;
          continue;
        }
        D[i] = Math.min(BIG, D[i - 1]! + 1, D[i - W]! + 1, D[i - W - 1]! + 1, D[i - W + 1]! + 1);
      }
    }
    for (let y = H - 2; y > 0; y--) {
      for (let x = W - 2; x > 0; x--) {
        const i = y * W + x;
        if (D[i]! <= 1) continue;
        const v = Math.min(D[i + 1]! + 1, D[i + W]! + 1, D[i + W + 1]! + 1, D[i + W - 1]! + 1);
        if (v < D[i]!) D[i] = v;
      }
    }
    const dmax = new Uint16Array(max + 1);
    for (let i = 0; i < W * H; i++) {
      const a = index[i]!;
      if (a && D[i]! > dmax[a]!) dmax[a] = D[i]!;
    }
    for (const p of live) {
      const a = p.index;
      const [x0, y0, x1, y1] = p.bbox;
      if (x1 - x0 > W / 2) {
        p.label = [[p.x, p.y, 0, 0]]; // över datumlinjen: bara mittpunkten
        continue;
      }
      // Textlängd i texthöjder (kursiv serif ≈ 0,5 em per tecken).
      const len = 0.5 * Math.max(3, p.name.length) + 0.4;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, span = Math.max(1, x1 - x0, y1 - y0);
      const top = dmax[a]!;
      const ts = [...new Set([1, 0.8, 0.6, 0.45, 0.32].map((f) => Math.max(1, Math.round(top * f))))];
      type Cand = { x: number; y: number; hw: number; hh: number; h: number; score: number };
      // Bästa band som inte når in i rektangeln ex (där counters står), eller utan hinder.
      const search = (ex: { x0: number; x1: number; y0: number; y1: number } | null): Cand | null => {
        let best: Cand | null = null;
        for (let y = y0; y <= y1; y++) {
          for (const t of ts) {
            // Raden plus/minus t vertikalt: korsar bandet hindrets höjd blockeras dess bredd.
            const rowBlocked = !!ex && y + t > ex.y0 && y - t < ex.y1;
            let run = -1;
            for (let x = x0; x <= x1 + 1; x++) {
              const inside =
                x <= x1 && index[y * W + x] === a && D[y * W + x]! >= t && !(rowBlocked && x >= ex!.x0 && x <= ex!.x1);
              if (inside && run < 0) run = x;
              if (!inside && run >= 0) {
                const L = x - run;
                const h = Math.min(2 * t - 1, L / len);
                if (h >= 2) {
                  const mx = (run + x - 1) / 2;
                  const off = Math.hypot(mx - cx, y - cy) / span;
                  const score = h * (1 - 0.3 * off);
                  if (!best || score > best.score) best = { x: mx, y, hw: L / 2, hh: t - 0.5, h, score };
                }
                run = -1;
              }
            }
          }
        }
        return best;
      };
      // Platsen ska vara densamma på alla zoomnivåer, så den väljs här och inte i klienten.
      // Counters har fast storlek på skärmen och står på provinsens stad (x, y). Vid zoom z
      // täcker de en rektangel som är 1/z kartpixlar stor. Välj bandet som går fritt från
      // counters vid lägsta möjliga zoom där namnet ändå blir läsbart; vid större zoom krymper
      // counters på kartan och hamnar ännu längre från namnet.
      let chosen: Cand | null = null;
      let last: Cand | null = null;
      if (p.kind === "land") {
        for (const k of [1, 1.6, 2.5, 4, 6]) {
          const z = k * zMin;
          const ex = {
            x0: p.x - COUNTER_HALF_W / z,
            x1: p.x + COUNTER_HALF_W / z,
            y0: p.y - COUNTER_UP / z,
            y1: p.y + COUNTER_DOWN / z,
          };
          const c = search(ex);
          if (c) last = c;
          if (c && c.h * z * 1.15 >= NAME_MIN_PX) {
            chosen = c;
            break;
          }
        }
      }
      // Hellre ett namn som syns först när man zoomat in än ett som hamnar under counters.
      chosen ??= last ?? search(null);
      const r = (v: number) => Math.round(v * 10) / 10;
      p.label = chosen ? [[r(chosen.x), chosen.y, r(chosen.hw), r(chosen.hh)]] : [[p.x, p.y, 0, 0]];
    }
  }

  /**
   * Antal exklaver per provins: sammanhängande delar (utom den största) som inte rör vatten,
   * alltså helt omgivna av andra landprovinser. Öar och uppbrutna kuster räknas inte.
   */
  private countPieces(max: number): Uint16Array {
    const { W, H, index } = this;
    const seen = new Uint8Array(W * H);
    const pieces = new Uint16Array(max + 1);
    const stack = new Int32Array(W * H);
    const sea = this.seaFlags();
    const largest = new Uint32Array(max + 1);
    const inland: { a: number; size: number }[] = [];
    for (let s = 0; s < W * H; s++) {
      const a = index[s]!;
      if (!a || seen[s]) continue;
      let top = 0, size = 0, wet = false;
      stack[top++] = s;
      seen[s] = 1;
      while (top) {
        const i = stack[--top]!;
        size++;
        const x = i % W;
        const ns = [x > 0 ? i - 1 : i + W - 1, x < W - 1 ? i + 1 : i - W + 1, i >= W ? i - W : -1, i + W < W * H ? i + W : -1];
        for (const j of ns) {
          if (j < 0) continue;
          const b = index[j]!;
          if (b !== a) {
            if (!b || sea[b]) wet = true;
            continue;
          }
          if (!seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
      }
      if (size > largest[a]!) largest[a] = size;
      if (!wet && size >= 20) inland.push({ a, size });
    }
    for (const { a, size } of inland) if (size < largest[a]!) pieces[a] = pieces[a]! + 1;
    return pieces;
  }

  /** Skriver ändrade tiles, översikt, gränser, förhandsbild och provinces.json. */
  private write() {
    const { W, H, index } = this;
    const idxAt = (gx: number, gy: number) => index[Math.min(H - 1, Math.max(0, gy)) * W + (((gx % W) + W) % W)]!;
    for (const ti of [...this.dirtyTiles].sort((a, b) => a - b)) {
      const t = this.meta.tiles[ti]!;
      const png = new PNG({ width: t.w, height: t.h });
      for (let y = 0; y < t.h; y++) {
        for (let x = 0; x < t.w; x++) {
          const idx = idxAt(t.ox + x, t.oy + y);
          const o = (y * t.w + x) * 4;
          png.data[o] = idx & 255;
          png.data[o + 1] = (idx >> 8) & 255;
          png.data[o + 2] = (idx >> 16) & 255;
          png.data[o + 3] = 255;
        }
      }
      writeFileSync(join(this.dir, t.file), PNG.sync.write(png, { colorType: 6 }));
    }
    const anyRaster = this.dirtyTiles.size > 0;
    this.dirtyTiles.clear();

    const overview = this.meta.overview as { file: string; scale: number } | undefined;
    if (overview && (anyRaster || !existsSync(join(this.dir, overview.file)))) {
      const S = overview.scale;
      const ow = Math.ceil(W / S), oh = Math.ceil(H / S);
      const png = new PNG({ width: ow, height: oh });
      for (let y = 0; y < oh; y++) {
        for (let x = 0; x < ow; x++) {
          const idx = idxAt(x * S + (S >> 1), y * S + (S >> 1));
          const o = (y * ow + x) * 4;
          png.data[o] = idx & 255;
          png.data[o + 1] = (idx >> 8) & 255;
          png.data[o + 2] = (idx >> 16) & 255;
          png.data[o + 3] = 255;
        }
      }
      writeFileSync(join(this.dir, overview.file), PNG.sync.write(png, { colorType: 6 }));
    }

    const sea = this.seaFlags();
    if (this.meta.borders) {
      const borders = buildBordersFromIndex(W, H, index, (i) => !sea[i]);
      writeFileSync(join(this.dir, this.meta.borders as string), JSON.stringify(borders));
    }
    // Ägarlistan behåller sin ordning; nya ägare läggs sist.
    const present = new Set(this.meta.provinces.map((p) => p.owner1939).filter((o): o is string => !!o));
    const before = ((this.meta.owners as string[] | undefined) ?? []).filter((o) => present.has(o));
    this.meta.owners = [...before, ...[...present].filter((o) => !before.includes(o)).sort()];
    this.writePreview(sea);

    // Land först, sedan hav, båda efter id (som när kartan genererades).
    this.meta.provinces.sort((a, b) => (a.kind !== b.kind ? (a.kind === "sea" ? 1 : -1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    writeFileSync(join(this.dir, "provinces.json"), JSON.stringify(this.meta));
  }

  private writePreview(sea: Uint8Array) {
    const { W, H, index } = this;
    const S = 8;
    const pw = Math.ceil(W / S), ph = Math.ceil(H / S);
    const owners = (this.meta.owners as string[] | undefined) ?? [];
    const ownerOf = new Map<number, number>(this.meta.provinces.map((p) => [p.index, owners.indexOf(p.owner1939 ?? "")]));
    const color = (k: number) => {
      const h = (k * 137.508) % 360;
      const c = (n: number) => {
        const q = (n + h / 30) % 12;
        return Math.round(255 * (0.62 - 0.22 * Math.max(-1, Math.min(q - 3, 9 - q, 1))));
      };
      return [c(0), c(8), c(4)];
    };
    const png = new PNG({ width: pw, height: ph });
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const gx = x * S, gy = Math.min(H - 1, y * S);
        const l = index[gy * W + gx]!;
        let rgb = [190, 205, 215];
        if (l && !sea[l]) rgb = color(ownerOf.get(l) ?? 0);
        else if (l) rgb = [70, 95, 115];
        const r = index[gy * W + ((gx + S) % W)]!, d = gy + S < H ? index[(gy + S) * W + gx]! : l;
        if (l && (r !== l || d !== l)) rgb = rgb.map((v) => v * 0.65);
        const o = (y * pw + x) * 4;
        png.data[o] = rgb[0]!;
        png.data[o + 1] = rgb[1]!;
        png.data[o + 2] = rgb[2]!;
        png.data[o + 3] = 255;
      }
    }
    writeFileSync(join(this.dir, "preview.png"), PNG.sync.write(png));
  }
}

// Körs som skript: räkna om en karta utan ändringar.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const mapId = process.argv[2] ?? "world";
  const t0 = Date.now();
  const ws = new MapWorkspace(mapId);
  console.log(`[derive] ${mapId} inläst (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const warnings = ws.derive();
  console.log(`[derive] klart (${((Date.now() - t0) / 1000).toFixed(1)} s), ${warnings.length} varningar`);
  const byKind = new Map<string, number>();
  for (const w of warnings) byKind.set(w.kind, (byKind.get(w.kind) ?? 0) + 1);
  console.log(`[derive] ${[...byKind].map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
