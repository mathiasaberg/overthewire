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
void main() {
  vec2 world = uTileOrigin + aPos * uTileSize;
  vTex = aPos * uTileSize + vec2(1.0);
  vec2 clip = (world - uCenter) * uScale;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uIds;
uniform sampler2D uLookup;
uniform int uStep;        // gränsbredd i texlar (växer när man zoomar ut)
uniform ivec2 uTexSize;
in vec2 vTex;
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
  vec3 paper = vec3(0.86, 0.82, 0.70);
  vec3 col = mix(paper, me.rgb, 0.78) + grain;
  if (me.a > 0.5) col = mix(col, vec3(1.0, 0.95, 0.6), 0.35); // vald provins

  // Gränser: jämför med grannarna.
  uint ids[4] = uint[4](idAt(p + ivec2(uStep, 0)), idAt(p - ivec2(uStep, 0)),
                        idAt(p + ivec2(0, uStep)), idAt(p - ivec2(0, uStep)));
  float edge = 1.0;
  for (int i = 0; i < 4; i++) {
    uint o = ids[i];
    if (o == id) continue;
    if (o == 0u) { edge = min(edge, 0.35); continue; }               // kust
    vec4 other = info(o);
    if (distance(other.rgb, me.rgb) > 0.004) edge = min(edge, 0.18); // nationsgräns
    else edge = min(edge, 0.72);                                    // provinsgräns
  }
  outColor = vec4(col * edge, 1.0);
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
    for (const u of ["uIds", "uLookup", "uStep", "uTexSize", "uTileOrigin", "uTileSize", "uCenter", "uScale"]) {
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

  /** Sätter färg (och markering) per provins. Anropas när kontroll eller val ändras. */
  setProvinceColors(colorOf: (id: string) => string | undefined, selectedId: string | null) {
    const d = this.lookupData;
    d.fill(0);
    for (const p of this.map.meta.provinces) {
      const hex = colorOf(p.id) ?? "#888888";
      const o = p.index * 4;
      d[o] = parseInt(hex.slice(1, 3), 16);
      d[o + 1] = parseInt(hex.slice(3, 5), 16);
      d[o + 2] = parseInt(hex.slice(5, 7), 16);
      d[o + 3] = p.id === selectedId ? 255 : 0;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, this.lookupRows, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }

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
    gl.deleteProgram(this.program);
  }
}
