/** Läser JSON-filerna ur en zip i webbläsaren (utan bibliotek), så att ett helt paket sparfiler kan öppnas. */
export async function readZip(buf: ArrayBuffer): Promise<{ name: string; text: string }[]> {
  const v = new DataView(buf);
  // Slutposten ligger sist, före en kommentar på högst 64 kB.
  let end = -1;
  for (let i = buf.byteLength - 22; i >= 0 && i >= buf.byteLength - 22 - 65535; i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a zip file");
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out: { name: string; text: string }[] = [];
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("Damaged zip file");
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    const local = v.getUint32(p + 42, true);
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    // macOS lägger till skuggfiler (__MACOSX/._namn.json).
    if (!name.toLowerCase().endsWith(".json") || name.startsWith("__MACOSX/")) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(buf, start, size);
    if (method === 0) out.push({ name, text: new TextDecoder().decode(data) });
    else if (method === 8) out.push({ name, text: await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() });
    else throw new Error("Unsupported compression in the zip file");
  }
  return out;
}
