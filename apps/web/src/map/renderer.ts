/**
 * WebGL2-renderare för provinskartan.
 *
 * Teknik (som i Paradox-spelen): varje tile är en textur där pixelns RGB kodar ett provinsindex.
 * En liten uppslagstextur (256 × N) ger färg per provins. Att byta ägare på en provins är alltså
 * en uppdatering av en enda texel – kartan behöver aldrig ritas om på CPU:n.
 * Gränser hittas i shadern genom att jämföra provinsindex med grannpixlar.
 */
import type { LoadedMap } from "./mapData.js";

const VERT = `#version 300 es
in vec2 aPos;          // 0..1 över tile-quadden
uniform vec2 uTileOrigin; // kartkoordinat för tile-innehållets övre vänstra hörn (exkl. marginal)
uniform vec2 uTileSize;   // innehållets storlek i kartpixlar (exkl. marginal)
uniform vec2 uCenter;     // kamerans mittpunkt i kartkoordinater
uniform vec2 uScale;      // kartpixel → clip space
out vec2 vTex;            // texelkoordinat inkl. marginal
out vec2 vWorld;          // kartkoordinat (för terräng och mönster)
void main() {
  vec2 world = uTileOrigin + aPos * uTileSize;
  vTex = aPos * uTileSize + vec2(1.0);
  vWorld = world;
  vec2 clip = (world - uCenter) * uScale;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIds;
uniform sampler2D uLookup;   // RGB = färg, A = nationsindex 0–63 (0 = ingen) + 64 om urban
uniform int uSelected;       // valt provinsindex (0 = inget)
uniform int uStep;        // gränsbredd i texlar (växer när man zoomar ut)
uniform ivec2 uTexSize;
uniform sampler2D uTerrain;  // terrängklass per pixel (R), låg upplösning
uniform float uTerrainScale; // kartpixlar per terrängtexel (0 = ingen terräng)
uniform ivec2 uTerrainSize;
uniform float uZoom;         // skärmpixlar per kartpixel
uniform vec3 uUrban[32];     // stadskärnor: x, y, radie (kartpixlar)
uniform int uUrbanCount;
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
const int T_PLAINS = 0, T_FOREST = 1, T_MARSH = 2, T_HILLS = 3, T_MOUNTAIN = 4;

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
  ivec2 t = clamp(ivec2(w / uTerrainScale), ivec2(0), uTerrainSize - 1);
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
  float tint = 0.25 + 0.75 * smoothstep(0.14, 0.4, uZoom);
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
  }
  return col;
}

/** Urban terräng: gråare ton och ett oregelbundet kvartersmönster. */
vec3 paintUrban(vec3 col, vec2 w) {
  float detail = smoothstep(0.16, 0.42, uZoom);
  float tint = 0.25 + 0.75 * smoothstep(0.14, 0.4, uZoom);
  // Täthet: hög i stadskärnan, glesnar utåt med en ojämn (brusig) kant.
  float dens = 0.0;
  for (int i = 0; i < 32; i++) {
    if (i >= uUrbanCount) break;
    float d = length(w - uUrban[i].xy) / uUrban[i].z;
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
  float grain = (hash(floor(vTex / 2.0)) - 0.5) * 0.035;

  if (id == 0u) {
    // Hav: dämpat blågrått med svag struktur, mörkare nära kusten.
    vec3 sea = vec3(0.32, 0.43, 0.48) + grain;
    bool nearLand = idAt(p + ivec2(uStep * 2, 0)) != 0u || idAt(p - ivec2(uStep * 2, 0)) != 0u ||
                    idAt(p + ivec2(0, uStep * 2)) != 0u || idAt(p - ivec2(0, uStep * 2)) != 0u;
    outColor = vec4(nearLand ? sea * 0.86 : sea, 1.0);
    return;
  }

  vec4 me = info(id);
  int meA = int(round(me.a * 255.0));
  int myNation = meA & 63;
  vec3 paper = vec3(0.86, 0.82, 0.70);
  vec3 col = mix(paper, me.rgb, 0.78) + grain;
  col = (meA & 64) != 0 ? paintUrban(col, vWorld) : paintTerrain(col, terrainAt(vWorld), vWorld);
  if (int(id) == uSelected) col = mix(col, vec3(1.0, 0.95, 0.6), 0.35); // vald provins

  // Gränser: jämför med grannarna. Krigsgränser ritas streckade i 2D-lagret ovanpå.
  float edge = 1.0;
  for (int i = 0; i < 4; i++) {
    ivec2 d = i == 0 ? ivec2(uStep, 0) : i == 1 ? ivec2(-uStep, 0) : i == 2 ? ivec2(0, uStep) : ivec2(0, -uStep);
    uint o = idAt(p + d);
    if (o == id) continue;
    if (o == 0u) { edge = min(edge, 0.35); continue; }                  // kust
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

export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private tileTextures: WebGLTexture[] = [];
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
    for (const u of ["uSelected", "uIds", "uLookup", "uStep", "uTexSize", "uTileOrigin", "uTileSize", "uCenter", "uScale", "uTerrain", "uTerrainScale", "uTerrainSize", "uZoom", "uUrban", "uUrbanCount"]) {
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
    for (const bmp of map.bitmaps) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      this.setNearest();
      this.tileTextures.push(tex);
    }

    this.terrainTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    if (map.terrain) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, map.terrain);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.setNearest();

    this.lookupRows = Math.ceil((map.meta.provinces.length + 1) / 256);
    this.lookupData = new Uint8Array(256 * this.lookupRows * 4);
    this.lookupTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, this.lookupRows, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.lookupData);
    this.setNearest();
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
   * `nationOf` ger ett nationsindex 1–63 (0 = ingen); används för nations- och krigsgränser.
   */
  setProvinceColors(
    colorOf: (id: string) => string | undefined,
    nationOf: (id: string) => number,
    selectedId: string | null,
    isUrban: (id: string) => boolean = () => false,
  ) {
    const d = this.lookupData;
    d.fill(0);
    this.selectedIndex = 0;
    for (const p of this.map.meta.provinces) {
      const hex = colorOf(p.id) ?? "#888888";
      const o = p.index * 4;
      d[o] = parseInt(hex.slice(1, 3), 16);
      d[o + 1] = parseInt(hex.slice(3, 5), 16);
      d[o + 2] = parseInt(hex.slice(5, 7), 16);
      d[o + 3] = Math.max(0, Math.min(63, nationOf(p.id))) | (isUrban(p.id) ? 64 : 0);
      if (p.id === selectedId) this.selectedIndex = p.index;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.lookupRows, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }

  /** Stadskärnor för urban terräng: [x, y, radie] i kartkoordinater (högst 32). */
  setUrbanCenters(centers: [number, number, number][]) {
    this.urban = centers.slice(0, 32);
  }
  private urban: [number, number, number][] = [];

  render(cam: Camera, cssWidth: number, cssHeight: number) {
    const gl = this.gl;
    const dpr = this.canvas.width / Math.max(1, cssWidth);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.32, 0.43, 0.48, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniform2f(u.uCenter!, cam.cx, cam.cy);
    gl.uniform2f(u.uScale!, (2 * cam.zoom) / cssWidth, (2 * cam.zoom) / cssHeight);
    // Gränsbredd: minst 1 texel, och minst ~1 skärmpixel när man zoomar ut.
    gl.uniform1i(u.uStep!, Math.max(1, Math.round(1 / (cam.zoom * dpr))));
    gl.uniform1i(u.uIds!, 0);
    gl.uniform1i(u.uLookup!, 1);
    gl.uniform1i(u.uTerrain!, 2);
    gl.uniform1i(u.uSelected!, this.selectedIndex);
    gl.uniform1f(u.uZoom!, cam.zoom);
    gl.uniform1i(u.uUrbanCount!, this.urban.length);
    if (this.urban.length) gl.uniform3fv(u.uUrban!, this.urban.flat());
    const tt = this.map.meta.terrainTexture;
    gl.uniform1f(u.uTerrainScale!, this.map.terrain && tt ? tt.scale : 0);
    gl.uniform2i(u.uTerrainSize!, this.map.terrain?.width ?? 1, this.map.terrain?.height ?? 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);

    const halfW = cssWidth / 2 / cam.zoom, halfH = cssHeight / 2 / cam.zoom;
    const view = [cam.cx - halfW, cam.cy - halfH, cam.cx + halfW, cam.cy + halfH];
    this.map.meta.tiles.forEach((t, i) => {
      const x0 = t.ox + 1, y0 = t.oy + 1, w = t.w - 2, h = t.h - 2;
      if (x0 > view[2]! || y0 > view[3]! || x0 + w < view[0]! || y0 + h < view[1]!) return; // utanför bild
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tileTextures[i]!);
      gl.uniform2f(u.uTileOrigin!, x0, y0);
      gl.uniform2f(u.uTileSize!, w, h);
      gl.uniform2i(u.uTexSize!, t.w, t.h);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    });
  }

  dispose() {
    const gl = this.gl;
    for (const t of this.tileTextures) gl.deleteTexture(t);
    gl.deleteTexture(this.lookupTex);
    gl.deleteTexture(this.terrainTex);
    gl.deleteProgram(this.program);
  }
}
