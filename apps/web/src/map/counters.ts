/**
 * Ritning av counters (enhetsbrickor) i NATO-liknande stil.
 * En counter representerar en stapel: alla enheter från samma nation i en provins.
 */
import type { GameState, Unit, UnitSymbol } from "@otw/sim";

export const COUNTER_W = 44;
export const COUNTER_H = 26;

/** Ordning för vilken enhetstyp som visas överst i en stapel. */
const SYMBOL_PRIORITY: Record<UnitSymbol, number> = { armor: 0, motorized: 1, mountain: 2, infantry: 3, cavalry: 4 };

export interface Stack {
  province: string;
  owner: string;
  units: Unit[];
}

/** Grupperar enheter i staplar per (provins, ägare), med "viktigaste" enheten först. */
export function buildStacks(state: GameState): Stack[] {
  const map = new Map<string, Stack>();
  for (const u of Object.values(state.units)) {
    const key = `${u.location}|${u.owner}`;
    let s = map.get(key);
    if (!s) map.set(key, (s = { province: u.location, owner: u.owner, units: [] }));
    s.units.push(u);
  }
  const symbolOf = (u: Unit) => state.unitTypes[u.type]?.symbol ?? "infantry";
  for (const s of map.values()) {
    s.units.sort((a, b) => SYMBOL_PRIORITY[symbolOf(a)] - SYMBOL_PRIORITY[symbolOf(b)] || a.id.localeCompare(b.id));
  }
  return [...map.values()];
}

/** Ritar NATO-symbolen i en ruta (x, y, w, h). */
export function drawSymbol(ctx: CanvasRenderingContext2D, symbol: UnitSymbol, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = "#f3ecd8";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#1d1b16";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.beginPath();
  const cross = () => {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y);
    ctx.lineTo(x, y + h);
  };
  switch (symbol) {
    case "infantry":
      cross();
      break;
    case "cavalry":
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y);
      break;
    case "armor":
      ctx.ellipse(x + w / 2, y + h / 2, w * 0.32, h * 0.28, 0, 0, Math.PI * 2);
      break;
    case "motorized":
      cross();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w / 2, y + h);
      break;
    case "mountain":
      cross();
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = "#1d1b16";
      ctx.moveTo(x + w / 2, y + h - 5);
      ctx.lineTo(x + w / 2 + 4, y + h);
      ctx.lineTo(x + w / 2 - 4, y + h);
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.stroke();
  ctx.restore();
}

export interface CounterStyle {
  color: string;
  selected: boolean;
  own: boolean;
  inBattle: boolean;
  /** 0–1, visas som stapel under countern när enheten är på väg. */
  progress: number | null;
}

/** Ritar en counter för en stapel med övre vänstra hörnet i (x, y). */
export function drawCounter(ctx: CanvasRenderingContext2D, state: GameState, stack: Stack, x: number, y: number, style: CounterStyle) {
  const top = stack.units[0]!;
  const type = state.unitTypes[top.type];
  const strength = stack.units.reduce((s, u) => s + u.strength, 0);
  const orgRatio =
    stack.units.reduce((s, u) => s + u.org / (state.unitTypes[u.type]?.maxOrg ?? 1), 0) / stack.units.length;

  // Skugga + bricka.
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(x + 2, y + 2, COUNTER_W, COUNTER_H);
  ctx.fillStyle = style.color;
  ctx.fillRect(x, y, COUNTER_W, COUNTER_H);
  ctx.lineWidth = style.selected ? 3 : style.own ? 1.6 : 1;
  ctx.strokeStyle = style.selected ? "#f5e663" : "#1d1b16";
  ctx.strokeRect(x, y, COUNTER_W, COUNTER_H);

  // Symbolruta till vänster.
  drawSymbol(ctx, type?.symbol ?? "infantry", x + 4, y + 4, 18, 13);

  // Styrka (summa, i "divisioner" à 100) till höger.
  ctx.fillStyle = "#fff";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(Math.round(strength / 10)), x + 33, y + 11);

  // Organisation som stapel längst ner (grön → röd).
  const barW = COUNTER_W - 8;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(x + 4, y + COUNTER_H - 6, barW, 3);
  ctx.fillStyle = orgRatio > 0.6 ? "#7fc46a" : orgRatio > 0.3 ? "#e0c04a" : "#d0573f";
  ctx.fillRect(x + 4, y + COUNTER_H - 6, barW * Math.max(0, Math.min(1, orgRatio)), 3);

  // Framsteg mot nästa provins.
  if (style.progress !== null) {
    ctx.fillStyle = "#f5e663";
    ctx.fillRect(x, y + COUNTER_H + 1, COUNTER_W * style.progress, 3);
  }

  // Antal enheter i stapeln.
  if (stack.units.length > 1) {
    const bx = x + COUNTER_W - 6, by = y - 6;
    ctx.fillStyle = "#1d1b16";
    ctx.beginPath();
    ctx.arc(bx, by, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f3ecd8";
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.fillText(String(stack.units.length), bx, by + 0.5);
  }

  // Stridsmarkering.
  if (style.inBattle) {
    ctx.strokeStyle = "#d0573f";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(x - 3, y - 3, COUNTER_W + 6, COUNTER_H + 6);
    ctx.setLineDash([]);
  }
  ctx.textBaseline = "alphabetic";
}

/** Korslagda svärd: markerar en pågående strid. */
export function drawBattleMarker(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.fillStyle = "rgba(139, 46, 31, 0.92)";
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#f3ecd8";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 5);
  ctx.lineTo(x + 5, y + 5);
  ctx.moveTo(x + 5, y - 5);
  ctx.lineTo(x - 5, y + 5);
  ctx.moveTo(x - 6, y + 2);
  ctx.lineTo(x - 2, y + 6);
  ctx.moveTo(x + 6, y + 2);
  ctx.lineTo(x + 2, y + 6);
  ctx.stroke();
  ctx.restore();
}
