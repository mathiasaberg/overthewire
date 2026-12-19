/**
 * WebGL2-renderare för provinskartan.
 *
 * Teknik (som i Paradox-spelen): varje tile är en textur där pixelns RGB kodar ett provinsindex.
 * En liten uppslagstextur (256 × N) ger färg per provins. Att byta ägare på en provins är alltså
 * en uppdatering av en enda texel – kartan behöver aldrig ritas om på CPU:n.
 * Gränser hittas i shadern genom att jämföra provinsindex med grannpixlar.
 */
import type { Decoded } from "./decode.js";
import { requestTile, type LoadedMap } from "./mapData.js";

const VERT = `#version 300 es
in vec2 aPos;          // 0..1 över tile-quadden
uniform vec2 uTileOrigin; // kartkoordinat för tile-innehållets övre vänstra hörn (exkl. marginal)
uniform vec2 uTileSize;   // innehållets storlek i kartpixlar (exkl. marginal)
uniform float uTexScale;  // kartpixlar per texel (1 för tiles, n för översikten)
uniform float uTexMargin; // marginal i texlar (1 för tiles, 0 för översikten)
uniform vec2 uCenter;     // kamerans mittpunkt i kartkoordinater
uniform vec2 uScale;      // kartpixel → clip space
out vec2 vTex;            // texelkoordinat inkl. marginal
out vec2 vWorld;          // kartkoordinat (för terräng och mönster)
void main() {
  vec2 world = uTileOrigin + aPos * uTileSize;
  vTex = aPos * uTileSize / uTexScale + vec2(uTexMargin);
  vWorld = world;
  vec2 clip = (world - uCenter) * uScale;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIds;
uniform sampler2D uLookup;   // RGB = färg, A = nationsindex 0–63 (0 = ingen) + 64 om urban + 128 om hav
uniform sampler2D uStripes;  // RGB = ockupantens färg, A = 255 om provinsen är ockuperad (ränder)
uniform int uLandBorders;    // 1 = shadern ritar landgränser; 0 = de ritas som utjämnade vektorer ovanpå
uniform float uWorldW;       // kartans bredd om den går runt i öst–väst, annars 0
uniform float uTexScale;
uniform int uSelected;       // valt provinsindex (0 = inget)
uniform int uStep;        // gränsbredd i texlar (växer när man zoomar ut)
uniform float uLine;      // gränsbredd i texlar när uStep = 1 (tunnare än en texel när man zoomar in)
uniform ivec2 uTexSize;
uniform sampler2D uTerrain;  // terrängklass per pixel (R), låg upplösning
uniform float uTerrainScale; // kartpixlar per terrängtexel (0 = ingen terräng)
uniform ivec2 uTerrainSize;
uniform float uZoom;         // skärmpixlar per kartpixel
uniform vec3 uUrban[32];     // stadskärnor: x, y, radie (kartpixlar)
uniform int uUrbanCount;
uniform float uTerrainTint;  // 1 = terrängens färgton; 0 = bara mönstret (kartläget Weather: markens färg ska synas)
in vec2 vTex;
in vec2 vWorld;
out vec4 outColor;

uint idAt(ivec2 p) {
  p = clamp(p, ivec2(0), uTexSize - 1);
  uvec4 c = uvec4(round(texelFetch(uIds, p, 0) * 255.0));
  return c.r | (c.g << 8) | (c.b << 16);
}
vec4 info(uint id) {
  return texelFetch(uLookup, ivec2(int(id % 256u), int(id / 256u)), 0);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// Terrängklasser (samma ordning som i tools/mapgen/src/terrain.ts).
const int T_PLAINS = 0, T_FOREST = 1, T_MARSH = 2, T_HILLS = 3, T_MOUNTAIN = 4, T_DESERT = 5, T_JUNGLE = 6;
bool isSea(uint id) { return id == 0u || (int(round(info(id).a * 255.0)) & 128) != 0; }

// Värdebrus (mjukt), för att ge terrängkanterna en organisk form.
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.7) + 0.15 * vnoise(p * 4.3 + 9.1);
}

int terrainAt(vec2 w) {
  if (uTerrainScale <= 0.0) return T_PLAINS;
  // Förskjut uppslaget med brus ("domain warp"): raka kanter och trappsteg blir naturliga konturer.
  vec2 warp = vec2(fbm(w * 0.012), fbm(w * 0.012 + 17.3)) - 0.5;
  w += warp * 46.0;
  // Terrängtexturen har lägre upplösning än kartan (1/4). I stället för att visa dess rutor
  // väljs en av de fyra närmaste texlarna med en brusig tröskel ("stokastisk bilinjär"):
  // gränsen mellan två klasser följer då brusets mjuka konturer, inte rutnätet.
  vec2 tp = w / uTerrainScale - 0.5;
  vec2 f = fract(tp);
  vec2 n = vec2(fbm(w * 0.09 + 3.1), fbm(w * 0.09 + 41.7));
  ivec2 t = ivec2(floor(tp)) + ivec2(f.x > n.x ? 1 : 0, f.y > n.y ? 1 : 0);
  t = clamp(t, ivec2(0), uTerrainSize - 1);
  return int(round(texelFetch(uTerrain, t, 0).r * 255.0));
}

/**
 * Målad terräng i HoI2-anda: en ton per terrängtyp plus ett diskret mönster som tonar
 * bort när man zoomar ut (annars blir det brus).
 */
vec3 paintTerrain(vec3 col, int t, vec2 w) {
  // Mönstret syns från medelzoom; färgtonen tonas ner när man zoomar ut, så att
  // utzoomade länder behåller sin politiska färg i stället för att bli mörkare.
  float detail = smoothstep(0.16, 0.42, uZoom);
  float tint = (0.25 + 0.75 * smoothstep(0.14, 0.4, uZoom)) * uTerrainTint;
  if (t == T_FOREST) {
    col *= mix(vec3(1.0), vec3(0.88, 0.94, 0.82), tint);
    const float S = 15.0;
    vec2 cell = floor(w / S);
    vec2 c = (cell + vec2(0.5) + (vec2(hash(cell), hash(cell + 7.3)) - 0.5) * 0.6) * S;
    float d = length(w - c);
    col *= 1.0 - detail * 0.22 * (1.0 - smoothstep(3.4, 4.8, d));
  } else if (t == T_HILLS) {
    col *= mix(vec3(1.0), vec3(0.96, 0.92, 0.85), tint);
    float wave = sin(w.x * 0.11 + sin(w.y * 0.055) * 2.0) * sin(w.y * 0.13);
    col *= 1.0 - detail * 0.1 * smoothstep(0.55, 0.95, wave);
  } else if (t == T_MOUNTAIN) {
    col *= mix(vec3(1.0), vec3(0.86, 0.82, 0.76), tint);
    const float S = 22.0;
    vec2 cell = floor(w / S);
    vec2 f = fract(w / S) - 0.5;
    f.x += (hash(cell) - 0.5) * 0.3;
    // Små "^"-toppar.
    float peak = abs(abs(f.x) * 1.6 - (0.25 - f.y)) ;
    float inTri = step(-0.35, f.y) * step(f.y, 0.25) * step(abs(f.x), 0.4);
    col *= 1.0 - detail * 0.35 * inTri * (1.0 - smoothstep(0.025, 0.07, peak));
  } else if (t == T_MARSH) {
    col *= mix(vec3(1.0), vec3(0.88, 0.94, 0.93), tint);
    vec2 g = fract(w / vec2(16.0, 9.0));
    float dash = step(0.15, g.x) * step(g.x, 0.65) * step(0.45, g.y) * step(g.y, 0.58);
    col = mix(col, vec3(0.30, 0.45, 0.52), detail * 0.35 * dash);
  } else if (t == T_DESERT) {
    // Sandigare, ljusare ton med glesa sanddyner.
    col = mix(col, col * vec3(1.08, 1.0, 0.82) + vec3(0.05, 0.04, 0.0), tint * 0.8);
    float dune = sin(w.x * 0.09 + sin(w.y * 0.07) * 3.0 + w.y * 0.05);
    col *= 1.0 - detail * 0.07 * smoothstep(0.75, 0.98, dune);
  } else if (t == T_JUNGLE) {
    // Djupare grönt och tätare, mindre prickar än skog.
    col *= mix(vec3(1.0), vec3(0.80, 0.92, 0.74), tint);
    const float S = 9.0;
    vec2 cell = floor(w / S);
    vec2 c = (cell + vec2(0.5) + (vec2(hash(cell), hash(cell + 3.1)) - 0.5) * 0.7) * S;
    col *= 1.0 - detail * 0.25 * (1.0 - smoothstep(2.4, 3.6, length(w - c)));
  }
  return col;
}

/** Urban terräng: gråare ton och ett oregelbundet kvartersmönster. */
vec3 paintUrban(vec3 col, vec2 w) {
  float detail = smoothstep(0.16, 0.42, uZoom);
  float tint = (0.25 + 0.75 * smoothstep(0.14, 0.4, uZoom)) * uTerrainTint;
  // Täthet: hög i stadskärnan, glesnar utåt med en ojämn (brusig) kant.
  float dens = 0.0;
  for (int i = 0; i < 32; i++) {
    if (i >= uUrbanCount) break;
    vec2 dd = w - uUrban[i].xy;
    if (uWorldW > 0.0) dd.x = mod(dd.x + 0.5 * uWorldW, uWorldW) - 0.5 * uWorldW;
    float d = length(dd) / uUrban[i].z;
    dens = max(dens, 1.0 - d);
  }
  dens = clamp(dens * 1.6 + (fbm(w * 0.05) - 0.5) * 0.9, 0.0, 1.0);
  col = mix(col, vec3(0.62, 0.58, 0.52), 0.35 * tint * smoothstep(0.0, 0.5, dens));
  // Kvarter: rutor i två storlekar, med gator emellan; glesare längre ut.
  const float S = 6.0;
  vec2 cell = floor(w / S);
  vec2 f = fract(w / S);
  float h = hash(cell);
  float big = step(0.5, hash(floor(w / (S * 2.0)) + 3.1));
  vec2 f2 = fract(w / (S * 2.0));
  vec2 ff = big > 0.5 ? f2 : f;
  float m = big > 0.5 ? 0.1 : 0.18;
  float block = step(m, ff.x) * step(ff.x, 1.0 - m) * step(m, ff.y) * step(ff.y, 1.0 - m) * step(h, dens * 0.95);
  col *= 1.0 - detail * 0.24 * block;
  return col;
}

void main() {
  ivec2 p = ivec2(floor(vTex));
  uint id = idAt(p);
  vec2 wpos = vWorld;
  if (uWorldW > 0.0) wpos.x = mod(wpos.x, uWorldW);
  float grain = (hash(floor(wpos / (2.0 * uTexScale))) - 0.5) * 0.035;

  if (isSea(id)) {
    // Hav: dämpat blågrått med svag struktur, mörkare nära kusten, ljusa linjer mellan havszoner.
    vec3 sea = vec3(0.32, 0.43, 0.48) + grain;
    bool nearLand = !isSea(idAt(p + ivec2(uStep * 2, 0))) || !isSea(idAt(p - ivec2(uStep * 2, 0))) ||
                    !isSea(idAt(p + ivec2(0, uStep * 2))) || !isSea(idAt(p - ivec2(0, uStep * 2)));
    if (nearLand) sea *= 0.86;
    if (id != 0u) {
      // Havszonens egen ton (kartläget Naval): herraväldets färg.
      vec3 tint = info(id).rgb;
      if (tint != vec3(0.0)) sea = mix(sea, tint, 0.5);
      uint r = idAt(p + ivec2(uStep, 0)), d = idAt(p + ivec2(0, uStep));
      if ((r != id && r != 0u && isSea(r)) || (d != id && d != 0u && isSea(d))) sea = mix(sea, vec3(0.62, 0.70, 0.74), 0.35);
      if (int(id) == uSelected) sea = mix(sea, vec3(0.75, 0.85, 0.9), 0.25);
    }
    outColor = vec4(sea, 1.0);
    return;
  }

  vec4 me = info(id);
  int meA = int(round(me.a * 255.0));
  int myNation = meA & 63;
  vec3 paper = vec3(0.86, 0.82, 0.70);
  vec3 col = mix(paper, me.rgb, uTerrainTint > 0.5 ? 0.78 : 0.95) + grain;
  col = (meA & 64) != 0 ? paintUrban(col, wpos) : paintTerrain(col, terrainAt(wpos), wpos);
  // Ockupation: diagonala ränder i ockupantens färg över ägarens. Ränderna sitter fast i
  // kartkoordinater (flyttar inte vid panorering) och behåller ungefär samma bredd på skärmen.
  vec4 stripe = texelFetch(uStripes, ivec2(int(id % 256u), int(id / 256u)), 0);
  if (stripe.a > 0.5) {
    float period = 11.0 / max(uZoom, 0.05);
    float t = fract((wpos.x + wpos.y) / period);
    float aa = 1.2 * uTexScale / period; // kantutjämning ≈ en texel
    float band = smoothstep(0.0, aa, t) * (1.0 - smoothstep(0.58, 0.58 + aa, t));
    vec3 occ = mix(paper, stripe.rgb, 0.9) + grain;
    col = mix(col, occ, 0.22);          // lätt ton av ockupanten över hela provinsen
    col = mix(col, occ, band);          // breda ränder i ockupantens färg
  }
  if (int(id) == uSelected) col = mix(col, vec3(1.0, 0.95, 0.6), 0.35); // vald provins

  // Gränser: jämför med grannarna. Krigsgränser ritas streckade i 2D-lagret ovanpå.
  float edge = 1.0;
  vec2 f = fract(vTex);
  for (int i = 0; i < 4; i++) {
    ivec2 d = i == 0 ? ivec2(uStep, 0) : i == 1 ? ivec2(-uStep, 0) : i == 2 ? ivec2(0, uStep) : ivec2(0, -uStep);
    uint o = idAt(p + d);
    if (o == id) continue;
    // Inzoomat: rita bara en tunn linje närmast den delade kanten.
    float toEdge = i == 0 ? 1.0 - f.x : i == 1 ? f.x : i == 2 ? 1.0 - f.y : f.y;
    if (uStep == 1 && toEdge > uLine) continue;
    if (isSea(o)) { edge = min(edge, 0.35); continue; }                 // kust
    if (uLandBorders == 0) continue;
    int other = int(round(info(o).a * 255.0)) & 63;
    edge = min(edge, other != myNation ? 0.18 : 0.72);                  // nations- / provinsgräns
  }
  col *= edge;
  outColor = vec4(col, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
  return s;
}

export interface Camera {
  /** Kartkoordinat i skärmens mitt. */
  cx: number;
  cy: number;
  /** CSS-pixlar per kartpixel. */
  zoom: number;
}

/** Från denna zoom (skärmpixlar per kartpixel) ritas tiles i full upplösning på stora kartor. */
export const TILE_ZOOM = 0.5;
/** Längsta tid (ms) per bildruta för att ladda upp tiles till grafikkortet. */
const UPLOAD_BUDGET_MS = 6;
/** Rader per uppladdningsremsa (2050 px × 2 byte × 128 rader ≈ 0,5 MB). */
const UPLOAD_ROWS = 128;

export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private tileTextures: (WebGLTexture | null)[] = [];
  /** Tiles som håller på att laddas upp i remsor. */
  private uploading = new Map<number, { tex: WebGLTexture; data: Decoded; row: number }>();
  private overviewTex: WebGLTexture | null = null;
  private lookupTex: WebGLTexture;
  private terrainTex: WebGLTexture;
  private selectedIndex = 0;
  private lookupData: Uint8Array;
  private lookupRows: number;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  constructor(
    private canvas: HTMLCanvasElement,
    private map: LoadedMap,
  ) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error("WebGL2 is not supported in this browser");
    this.gl = gl;

    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link error");
    this.program = prog;
    for (const u of [
      "uSelected", "uIds", "uLookup", "uStep", "uTexSize", "uTileOrigin", "uTileSize", "uCenter", "uScale", "uTerrain",
      "uTerrainScale", "uTerrainSize", "uZoom", "uUrban", "uUrbanCount", "uTerrainTint", "uWorldW", "uTexScale", "uTexMargin", "uLine", "uStripes", "uLandBorders",
    ]) {
      this.uniforms[u] = gl.getUniformLocation(prog, u);
    }

    // En quad (två trianglar) som återanvänds för alla tiles.
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.tileTextures = map.tiles.map(() => null);
    if (map.overview) this.overviewTex = this.uploadRG(map.overview.rg, map.overview.width, map.overview.height);

    this.terrainTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    if (map.terrain) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, map.terrain);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.setNearest();

    this.lookupRows = Math.ceil((map.maxIndex + 1) / 256);
    this.lookupData = new Uint8Array(256 * this.lookupRows * 4);
    this.lookupTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, this.lookupRows, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.lookupData);
    this.setNearest();
    this.stripeData = new Uint8Array(256 * this.lookupRows * 4);
    this.stripeTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.stripeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, this.lookupRows, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.stripeData);
    this.setNearest();
  }
  private stripeTex: WebGLTexture;
  /** Ritar shadern landgränserna (true) eller görs det med vektorer ovanpå (false)? */
  landBorders = true;
  /** Terrängens färgton (av i kartläget Weather, där mönstren räcker). */
  terrainTint = true;
  private stripeData: Uint8Array;

  /** Indexdata (RG8) till en ny textur i ett svep (för översikten, som är liten). */
  private uploadRG(rg: Uint8Array, w: number, h: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, w, h, 0, gl.RG, gl.UNSIGNED_BYTE, rg);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.setNearest();
    return tex;
  }

  private upload(bmp: ImageBitmap): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    // Enhet 0 är tile-enheten; annars skulle uppladdningen skriva över bindningen av t.ex. färgtabellen.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    this.setNearest();
    return tex;
  }

  private setNearest() {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /**
   * Sätter färg och nation per provins, samt vald provins. Anropas när kontroll, kartläge eller val ändras.
   * `nationOf` ger ett nationsindex 1–63 (0 = ingen); används för nationsgränser.
   */
  setProvinceColors(
    colorOf: (id: string) => string | undefined,
    nationOf: (id: string) => number,
    selectedId: string | null,
    isUrban: (id: string) => boolean = () => false,
    /** Ockupantens färg för provinser som ska ha ränder (annars undefined). */
    stripeOf: (id: string) => string | undefined = () => undefined,
    /** Ton för havszoner (kartläget Naval), annars undefined. */
    seaColorOf: (id: string) => string | undefined = () => undefined,
  ) {
    const d = this.lookupData;
    d.fill(0);
    const sd = this.stripeData;
    sd.fill(0);
    this.selectedIndex = 0;
    for (const p of this.map.meta.provinces) {
      const o = p.index * 4;
      if (p.id === selectedId) this.selectedIndex = p.index;
      if (p.kind === "sea") {
        d[o + 3] = 128;
        const t = seaColorOf(p.id);
        if (t) {
          d[o] = parseInt(t.slice(1, 3), 16) || 1;
          d[o + 1] = parseInt(t.slice(3, 5), 16);
          d[o + 2] = parseInt(t.slice(5, 7), 16);
        }
        continue;
      }
      const hex = colorOf(p.id) ?? "#888888";
      d[o] = parseInt(hex.slice(1, 3), 16);
      d[o + 1] = parseInt(hex.slice(3, 5), 16);
      d[o + 2] = parseInt(hex.slice(5, 7), 16);
      d[o + 3] = Math.max(0, Math.min(63, nationOf(p.id))) | (isUrban(p.id) ? 64 : 0);
      const st = stripeOf(p.id);
      if (st) {
        sd[o] = parseInt(st.slice(1, 3), 16);
        sd[o + 1] = parseInt(st.slice(3, 5), 16);
        sd[o + 2] = parseInt(st.slice(5, 7), 16);
        sd[o + 3] = 255;
      }
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.lookupRows, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.bindTexture(gl.TEXTURE_2D, this.stripeTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.lookupRows, gl.RGBA, gl.UNSIGNED_BYTE, sd);
  }

  /** Stadskärnor för urban terräng: [x, y, radie] i kartkoordinater (de 32 närmast kameran används). */
  setUrbanCenters(centers: [number, number, number][]) {
    this.urban = centers;
  }
  private urban: [number, number, number][] = [];

  render(cam: Camera, cssWidth: number, cssHeight: number) {
    const gl = this.gl;
    const map = this.map;
    const dpr = this.canvas.width / Math.max(1, cssWidth);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.32, 0.43, 0.48, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    const u = this.uniforms;
    const W = map.meta.width;
    gl.uniform2f(u.uCenter!, cam.cx, cam.cy);
    gl.uniform2f(u.uScale!, (2 * cam.zoom) / cssWidth, (2 * cam.zoom) / cssHeight);
    gl.uniform1i(u.uIds!, 0);
    gl.uniform1i(u.uLookup!, 1);
    gl.uniform1i(u.uTerrain!, 2);
    gl.uniform1i(u.uSelected!, this.selectedIndex);
    gl.uniform1f(u.uZoom!, cam.zoom);
    gl.uniform1f(u.uWorldW!, map.wrapX ? W : 0);
    const dist = (c: [number, number, number]) => {
      let dx = Math.abs(c[0] - cam.cx);
      if (map.wrapX) dx = Math.min(dx, W - dx);
      return dx * dx + (c[1] - cam.cy) ** 2;
    };
    const urban = this.urban.length <= 32 ? this.urban : [...this.urban].sort((a, b) => dist(a) - dist(b)).slice(0, 32);
    gl.uniform1i(u.uUrbanCount!, urban.length);
    if (urban.length) gl.uniform3fv(u.uUrban!, urban.flat());
    const tt = map.meta.terrainTexture;
    gl.uniform1f(u.uTerrainScale!, map.terrain && tt ? tt.scale : 0);
    gl.uniform2i(u.uTerrainSize!, map.terrain?.width ?? 1, map.terrain?.height ?? 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.stripeTex);
    gl.uniform1i(u.uStripes!, 3);
    gl.uniform1i(u.uLandBorders!, this.landBorders ? 1 : 0);
    gl.uniform1f(u.uTerrainTint!, this.terrainTint ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);

    const halfW = cssWidth / 2 / cam.zoom, halfH = cssHeight / 2 / cam.zoom;
    const view = [cam.cx - halfW, cam.cy - halfH, cam.cx + halfW, cam.cy + halfH] as const;
    // Kopior av kartan i sidled (kartan går runt): förskjutningar k·W som syns.
    const copies: number[] = [];
    if (map.wrapX) for (let k = Math.floor(view[0] / W); k <= Math.floor(view[2] / W); k++) copies.push(k * W);
    else copies.push(0);
    const visible = (x0: number, y0: number, w: number, h: number, dx: number) =>
      !(x0 + dx > view[2] || y0 > view[3] || x0 + dx + w < view[0] || y0 + h < view[1]);

    const drawQuad = (tex: WebGLTexture, x0: number, y0: number, w: number, h: number, texW: number, texH: number, scale: number, margin: number) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform2f(u.uTileSize!, w, h);
      gl.uniform2i(u.uTexSize!, texW, texH);
      gl.uniform1f(u.uTexScale!, scale);
      gl.uniform1f(u.uTexMargin!, margin);
      // Gränsbredd: minst 1 texel, och minst ~1 skärmpixel när man zoomar ut.
      gl.uniform1i(u.uStep!, Math.max(1, Math.round(1 / (cam.zoom * dpr * scale))));
      gl.uniform1f(u.uLine!, Math.min(1, 1.5 / (cam.zoom * dpr * scale)));
      for (const dx of copies) {
        if (!visible(x0, y0, w, h, dx)) continue;
        gl.uniform2f(u.uTileOrigin!, x0 + dx, y0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    };

    // Släpp texturer för tiles som datalagret har släppt.
    map.tiles.forEach((t, i) => {
      if (!t.raster && this.tileTextures[i]) {
        gl.deleteTexture(this.tileTextures[i]!);
        this.tileTextures[i] = null;
      }
      const up = this.uploading.get(i);
      if (up && up.data !== t.pending) {
        gl.deleteTexture(up.tex);
        this.uploading.delete(i);
      }
    });

    // Laddar upp avkodade tiles till grafikkortet i remsor, med en tidsbudget per bildruta:
    // en hel tile (~8 MB) på en gång ger annars ett ryck. En tile ritas först när den är klar.
    const budgetEnd = performance.now() + UPLOAD_BUDGET_MS;
    let uploaded = false;
    let needsFrame = false;
    const ensureTexture = (i: number): WebGLTexture | null => {
      const done = this.tileTextures[i];
      if (done) return done;
      const t = map.tiles[i]!;
      const d = t.pending;
      if (!d) return null;
      if (performance.now() >= budgetEnd) {
        needsFrame = true;
        return null;
      }
      uploaded = true;
      let up = this.uploading.get(i);
      if (!up || up.data !== d) {
        const tex = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, d.width, d.height);
        this.setNearest();
        if (up) gl.deleteTexture(up.tex);
        up = { tex, data: d, row: 0 };
        this.uploading.set(i, up);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, up.tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      while (up.row < d.height && performance.now() < budgetEnd) {
        const rows = Math.min(UPLOAD_ROWS, d.height - up.row);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, up.row, d.width, rows, gl.RG, gl.UNSIGNED_BYTE, d.rg, up.row * d.width * 2);
        up.row += rows;
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (up.row < d.height) {
        needsFrame = true;
        return null;
      }
      this.uploading.delete(i);
      this.tileTextures[i] = up.tex;
      t.pending = null; // datan behövs inte längre i arbetsminnet
      return up.tex;
    };
    const inView = (t: { ox: number; oy: number; w: number; h: number }, pad: number) => {
      const px = (view[2] - view[0]) * pad, py = (view[3] - view[1]) * pad;
      return copies.some(
        (dx) => !(t.ox + 1 + dx > view[2] + px || t.oy + 1 > view[3] + py || t.ox + 1 + dx + t.w - 2 < view[0] - px || t.oy + 1 + t.h - 2 < view[1] - py),
      );
    };

    const useTiles = !map.overview || cam.zoom >= TILE_ZOOM;
    const now = performance.now();
    let missing = !useTiles;
    if (map.overview) {
      // Förhämtning: hämta och avkoda tiles i och runt vyn redan innan de behövs – när man
      // närmar sig inzoomningen, och runt vyn när tiles används (för panorering).
      const pad = useTiles ? 0.6 : cam.zoom >= TILE_ZOOM * 0.55 ? 0.25 : -1;
      if (pad >= 0) map.meta.tiles.forEach((t, i) => inView(t, pad) && requestTile(map, i, now));
    }
    if (useTiles) {
      map.meta.tiles.forEach((t, i) => {
        if (!copies.some((dx) => visible(t.ox + 1, t.oy + 1, t.w - 2, t.h - 2, dx))) return;
        const tile = map.tiles[i]!;
        if (!tile.raster) {
          missing = true;
          requestTile(map, i, now);
        } else {
          tile.lastUsed = now;
          if (!this.tileTextures[i] && !ensureTexture(i)) missing = true;
        }
      });
    }
    // Översikten under (eller i stället för) tiles som inte är klara än.
    if (missing && this.overviewTex && map.overview) {
      const o = map.overview;
      drawQuad(this.overviewTex, 0, 0, map.meta.width, map.meta.height, o.width, o.height, o.raster.scale, 0);
    }
    if (useTiles) {
      map.meta.tiles.forEach((t, i) => {
        const tex = this.tileTextures[i];
        if (!tex) return;
        if (!copies.some((dx) => visible(t.ox + 1, t.oy + 1, t.w - 2, t.h - 2, dx))) return;
        drawQuad(tex, t.ox + 1, t.oy + 1, t.w - 2, t.h - 2, t.w, t.h, 1, 1);
      });
    }
    // Tid över i den här bildrutan: ladda upp förhämtade tiles nära vyn i förväg.
    if (map.overview) {
      map.meta.tiles.forEach((t, i) => {
        if (map.tiles[i]!.pending && !this.tileTextures[i] && inView(t, 0.6) && !ensureTexture(i)) needsFrame = true;
      });
    }
    void uploaded;
    if (needsFrame) requestAnimationFrame(() => map.onTileLoaded?.());
  }

  /**
   * Laddar upp en tile på nytt från dess (ändrade) raster – för editorns penseldrag innan de
   * sparats. Marginalen fylls med kantpixlarna (gränser mot grannens tile syns först efter sparning).
   */
  refreshTile(i: number) {
    const t = this.map.tiles[i];
    const info = this.map.meta.tiles[i];
    if (!t?.raster || !info) return;
    const gl = this.gl;
    const w = info.w, h = info.h, iw = w - 2, ih = h - 2;
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(ih - 1, Math.max(0, y - 1));
      for (let x = 0; x < w; x++) {
        const idx = t.raster[sy * iw + Math.min(iw - 1, Math.max(0, x - 1))]!;
        const o = (y * w + x) * 4;
        data[o] = idx & 255;
        data[o + 1] = (idx >> 8) & 255;
        data[o + 2] = (idx >> 16) & 255;
        data[o + 3] = 255;
      }
    }
    if (this.tileTextures[i]) gl.deleteTexture(this.tileTextures[i]!);
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.setNearest();
    this.tileTextures[i] = tex;
  }

  dispose() {
    const gl = this.gl;
    for (const t of this.tileTextures) if (t) gl.deleteTexture(t);
    for (const up of this.uploading.values()) gl.deleteTexture(up.tex);
    if (this.overviewTex) gl.deleteTexture(this.overviewTex);
    gl.deleteTexture(this.lookupTex);
    gl.deleteTexture(this.terrainTex);
    gl.deleteProgram(this.program);
  }
}
