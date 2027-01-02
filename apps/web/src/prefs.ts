/** Små inställningar per webbläsare, med säkert fall i privat läge. */
import { useSyncExternalStore } from "react";

const cache = new Map<string, unknown>();
const listeners = new Set<() => void>();

export function getPref<T>(key: string, fallback: T): T {
  if (!cache.has(key)) {
    let v: unknown = null;
    try {
      v = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      /* privat läge eller trasigt värde */
    }
    cache.set(key, v ?? fallback);
  }
  return cache.get(key) as T;
}
export function setPref<T>(key: string, value: T) {
  cache.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* gäller bara den här sessionen */
  }
  for (const l of listeners) l();
}
export function usePref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const value = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => getPref(key, fallback),
  );
  return [value, (v) => setPref(key, v)];
}
