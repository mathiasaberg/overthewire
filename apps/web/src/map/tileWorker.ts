/**
 * Bakgrundstråd för kartbitar: hämtar en PNG, avkodar den och bygger
 *  - provinsindexet utan marginal (för klick, landsnamn och editorn) och
 *  - texturdata med 2 byte per pixel (RG = index), inklusive marginal, för grafikkortet.
 * Båda skickas tillbaka utan kopiering. Huvudtråden behöver bara ladda upp texturen.
 */
import { decodePixels, type DecodeRequest } from "./decode.js";

const ctx = self as unknown as {
  onmessage: (e: MessageEvent<DecodeRequest & { id: number }>) => void;
  postMessage: (msg: unknown, transfer: Transferable[]) => void;
};

ctx.onmessage = async (e) => {
  const { id, url, margin, maxIndex } = e.data;
  try {
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const c2d = canvas.getContext("2d", { willReadFrequently: true })!;
    c2d.drawImage(bitmap, 0, 0);
    const px = c2d.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const out = decodePixels(px, bitmap.width, bitmap.height, margin, maxIndex);
    bitmap.close();
    ctx.postMessage({ id, ...out }, [out.raster.buffer, out.rg.buffer]);
  } catch (err) {
    ctx.postMessage({ id, error: String(err) }, []);
  }
};
