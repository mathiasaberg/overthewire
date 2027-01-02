/** Ljudeffekter, gjorda med Web Audio (inga ljudfiler). Volymen ställs i spelmenyn; 0 = av. */
import type { PauseTrigger } from "./autopause.js";
import { getPref } from "./prefs.js";

export const VOLUME_KEY = "otw.volume";
export const VOLUME_DEFAULT = 40;
export type Sound = "war" | "battle" | "done" | "decision" | "loss";

let ctx: AudioContext | null = null;
const last: Partial<Record<Sound, number>> = {};
/** Samma ljud spelas inte tätare än så här (ms). */
const GAP: Record<Sound, number> = { war: 4000, battle: 8000, done: 2500, decision: 2000, loss: 3000 };

/** Telegrafens rytm för "decision": morse för W. */
const MORSE = [0.06, 0.18, 0.18];

export function playSound(s: Sound) {
  const volume = getPref(VOLUME_KEY, VOLUME_DEFAULT) / 100;
  const now = performance.now();
  if (volume <= 0 || document.hidden || now - (last[s] ?? -1e9) < GAP[s]) return;
  last[s] = now;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const out = ctx.createGain();
    out.gain.value = volume * 0.5;
    out.connect(ctx.destination);
    const t = ctx.currentTime + 0.02;
    if (s === "war") [0, 0.28, 0.56].forEach((d, i) => tone(out, t + d, i === 2 ? 0.9 : 0.24, i === 2 ? 147 : 196, "sawtooth", 0.5, 700));
    else if (s === "loss") [0, 0.2].forEach((d, i) => tone(out, t + d, 0.35, i ? 185 : 233, "triangle", 0.7, 1200));
    else if (s === "done") [0, 0.12].forEach((d, i) => tone(out, t + d, 0.3, i ? 784 : 587, "sine", 0.45, 4000));
    else if (s === "battle") [0, 0.35, 0.55, 1.05].forEach((d, i) => rumble(out, t + d, 0.5 + (i % 2) * 0.3, 0.9 - i * 0.12));
    else {
      let at = t;
      for (const len of MORSE) {
        tone(out, at, len, 660, "sine", 0.5, 4000, 0.004);
        at += len + 0.07;
      }
    }
  } catch {
    /* inget ljud i den här webbläsaren */
  }
}

function tone(out: AudioNode, at: number, len: number, freq: number, type: OscillatorType, level: number, cutoff: number, release = 0.12) {
  const o = ctx!.createOscillator(), g = ctx!.createGain(), f = ctx!.createBiquadFilter();
  o.type = type;
  o.frequency.value = freq;
  f.type = "lowpass";
  f.frequency.value = cutoff;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(level, at + 0.015);
  g.gain.setValueAtTime(level, at + Math.max(0.015, len));
  g.gain.linearRampToValueAtTime(0, at + len + release);
  o.connect(f).connect(g).connect(out);
  o.start(at);
  o.stop(at + len + release + 0.02);
}

/** Avlägsen artilleri: filtrerat brus som dör ut. */
function rumble(out: AudioNode, at: number, len: number, level: number) {
  const n = Math.ceil(ctx!.sampleRate * len);
  const buf = ctx!.createBuffer(1, n, ctx!.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-5 * i) / n);
  const src = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
  src.buffer = buf;
  f.type = "lowpass";
  f.frequency.value = 160;
  g.gain.value = level * 1.8;
  src.connect(f).connect(g).connect(out);
  src.start(at);
}

/** Ljudet till det viktigaste som hände. */
export function soundFor(reasons: { id: PauseTrigger }[]): Sound | null {
  const has = (...ids: PauseTrigger[]) => reasons.some((r) => ids.includes(r.id));
  if (has("war")) return "war";
  if (has("decision", "request")) return "decision";
  if (has("landing", "city", "encircled", "destroyed")) return "loss";
  if (has("attacked", "naval")) return "battle";
  if (has("research", "deployed")) return "done";
  return null;
}
