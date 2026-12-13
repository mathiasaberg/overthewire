// Fartygssiluetter (SVG i public/sprites/ships, genererade av tools/sprites/ships.py).
// Kartan ritar dem med drawImage; tills en bild laddats ritas den gamla enkla siluetten.

const cache = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();

export function shipSpriteUrl(typeId: string): string {
  return `${import.meta.env.BASE_URL}sprites/ships/${typeId}.svg`;
}

/** Laddad bild för fartygstypen, eller undefined medan den laddas (eller saknas). */
export function shipSprite(typeId: string): HTMLImageElement | undefined {
  let img = cache.get(typeId);
  if (!img) {
    img = new Image();
    img.onload = () => listeners.forEach((f) => f());
    img.src = shipSpriteUrl(typeId);
    cache.set(typeId, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : undefined;
}

/** Anropas när en siluett blivit klar, så att kartan kan ritas om. */
export function onShipSpriteLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
