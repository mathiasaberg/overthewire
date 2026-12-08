/** Avkodning av indexbilder (RGB = provinsindex), delad mellan bakgrundstråden och huvudtråden. */
export interface DecodeRequest {
  url: string;
  margin: number;
  maxIndex: number;
}

export interface Decoded {
  width: number;
  height: number;
  /** Provinsindex per pixel, utan marginal. */
  raster: Uint16Array;
  /** Texturdata RG8 (index & 255, index >> 8), hela bilden inklusive marginal. */
  rg: Uint8Array;
}

export function decodePixels(px: Uint8ClampedArray, width: number, height: number, margin: number, maxIndex: number): Decoded {
  const w = width - 2 * margin, h = height - 2 * margin;
  const raster = new Uint16Array(w * h);
  const rg = new Uint8Array(width * height * 2);
  for (let y = 0; y < height; y++) {
    const inY = y >= margin && y < height - margin;
    let o = y * width * 4;
    let g = y * width * 2;
    const row = (y - margin) * w - margin;
    for (let x = 0; x < width; x++, o += 4, g += 2) {
      let idx = px[o]! | (px[o + 1]! << 8) | (px[o + 2]! << 16);
      if (idx > maxIndex) idx = 0;
      rg[g] = idx & 255;
      rg[g + 1] = (idx >> 8) & 255;
      if (inY && x >= margin && x < width - margin) raster[row + x] = idx;
    }
  }
  return { width, height, raster, rg };
}
