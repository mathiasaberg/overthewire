/**
 * Ritning av counters (enhetsbrickor) i NATO-liknande stil.
 * En counter representerar en stapel: alla enheter från samma nation i en provins.
 */
import type { Fleet, GameState, ShipType, Unit, UnitSymbol } from "@otw/sim";
import type { UnitActivity } from "../status.js";

export const COUNTER_W = 44;
export const COUNTER_H = 26;

/** Ordning för vilken enhetstyp som visas överst i en stapel. */
const SYMBOL_PRIORITY: Record<UnitSymbol, number> = {
  heavy_armor: 0,
  armor: 1,
  light_armor: 2,
  mechanized: 3,
  motorized: 4,
  mountain: 5,
  paratrooper: 5.5,
  infantry: 6,
  cavalry: 7,
  militia: 8,
  garrison: 9,
};

export interface Stack {
  province: string;
  owner: string;
  units: Unit[];
}

/** Grupperar enheter i staplar per (provins, ägare), med "viktigaste" enheten först. */
export function buildStacks(state: GameState): Stack[] {
  const map = new Map<string, Stack>();
  for (const u of Object.values(state.units)) {
    if (u.landing) continue; // landstigande divisioner ligger i havszonen (syns i stridsmarkören)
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

/**
 * Ordnar stapeln: `top` (den division spelaren valt att ha överst) först, sedan efter typ och id.
 * Utan `top` blir det standardordningen. Sorterar på plats och returnerar stapeln.
 */
export function orderStack(state: GameState, stack: Stack, top?: string): Stack {
  const symbolOf = (u: Unit) => state.unitTypes[u.type]?.symbol ?? "infantry";
  stack.units.sort(
    (a, b) => Number(b.id === top) - Number(a.id === top) || SYMBOL_PRIORITY[symbolOf(a)] - SYMBOL_PRIORITY[symbolOf(b)] || a.id.localeCompare(b.id),
  );
  return stack;
}

/** Standardordningen i en stapel (utan vald överst), som id:n. */
export function stackOrder(state: GameState, units: Unit[]): string[] {
  return orderStack(state, { province: "", owner: "", units: [...units] }).units.map((u) => u.id);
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
  const letter = (t: string) => {
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = "#1d1b16";
    ctx.font = `600 ${Math.max(7, h * 0.42)}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(t, x + w / 2, y + h / 2 + 0.5);
  };
  const track = (rx: number, ry: number) => ctx.ellipse(x + w / 2, y + h / 2, w * rx, h * ry, 0, 0, Math.PI * 2);
  switch (symbol) {
    case "infantry":
      cross();
      break;
    case "militia":
      // Infanterikryss med "M" (milis).
      cross();
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = "#f3ecd8";
      ctx.fillRect(x + w / 2 - 5, y + h / 2 - 5, 10, 10);
      letter("M");
      break;
    case "garrison":
      // Infanterikryss med "G" (garnison, stationär).
      cross();
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = "#f3ecd8";
      ctx.fillRect(x + w / 2 - 5, y + h / 2 - 5, 10, 10);
      letter("G");
      break;
    case "mechanized":
      // Infanterikryss med bandsymbol (pansrat infanteri).
      cross();
      ctx.moveTo(x + w / 2 + w * 0.3, y + h / 2);
      track(0.3, 0.26);
      break;
    case "light_armor":
      // Bandsymbol med lodrätt streck.
      track(0.32, 0.28);
      ctx.moveTo(x + w / 2, y + h / 2 - h * 0.28);
      ctx.lineTo(x + w / 2, y + h / 2 + h * 0.28);
      break;
    case "heavy_armor":
      // Dubbel bandsymbol.
      track(0.36, 0.32);
      ctx.moveTo(x + w / 2 + w * 0.22, y + h / 2);
      track(0.22, 0.17);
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
    case "paratrooper":
      // Infanterikryss med luftburen-symbolen (två bågar, "vingar") nertill.
      cross();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + w / 2 - 8, y + h - 2);
      ctx.quadraticCurveTo(x + w / 2 - 4, y + h - 7, x + w / 2, y + h - 2);
      ctx.quadraticCurveTo(x + w / 2 + 4, y + h - 7, x + w / 2 + 8, y + h - 2);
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
  /** Skalning (1 = full storlek). Counters krymper när man zoomar ut. */
  scale: number;
  /** Statusikon i hörnet (null = ingen). */
  activity: UnitActivity | null;
  /** Antal provinser i en grupp (utzoomat läge). 1 = vanlig stapel. */
  provinces: number;
  /** Lägsta försörjning i stapeln (0–1), eller null om den inte ska visas (fiender). */
  supply: number | null;
  /** Styrka och organisation kända (egna och allierades); annars inga staplar. */
  known: boolean;
}

/** Ritar en counter för en stapel med övre vänstra hörnet i (x, y). */
export function drawCounter(ctx: CanvasRenderingContext2D, state: GameState, stack: Stack, ox: number, oy: number, style: CounterStyle) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(style.scale, style.scale);
  const x = 0,
    y = 0;
  const top = stack.units[0]!;
  const type = state.unitTypes[top.type];
  const strength = stack.units.reduce((s, u) => s + u.strength, 0);
  const orgRatio = stack.units.reduce((s, u) => s + u.org / (state.unitTypes[u.type]?.maxOrg ?? 1), 0) / stack.units.length;

  // Stapeleffekt: en eller två brickor bakom när det finns flera divisioner (eller när flera
  // provinser är sammanslagna i utzoomat läge), förskjutna snett uppåt höger.
  const layers = Math.min(2, Math.max(stack.units.length, style.provinces) - 1);
  for (let i = layers; i >= 1; i--) {
    const dx = 3 * i,
      dy = -3 * i;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(x + dx + 2, y + dy + 2, COUNTER_W, COUNTER_H);
    ctx.fillStyle = style.color;
    ctx.fillRect(x + dx, y + dy, COUNTER_W, COUNTER_H);
    // Lite mörkare ju längre bak, så att kanterna syns.
    ctx.fillStyle = `rgba(0,0,0,${0.12 * i})`;
    ctx.fillRect(x + dx, y + dy, COUNTER_W, COUNTER_H);
    ctx.strokeStyle = "#1d1b16";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + dx, y + dy, COUNTER_W, COUNTER_H);
  }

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

  // Antal divisioner till höger (önskemål: tydligare än samlad styrka ÷ 10). Styrkan syns som stapel.
  ctx.fillStyle = "#fff";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(stack.units.length), x + 33, y + 11);

  // Styrka (snitt) och organisation som staplar längst ner, som i divisionslistan.
  const barW = COUNTER_W - 8;
  const avgStrength = strength / Math.max(1, stack.units.length) / 100;
  if (style.known) {
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(x + 4, y + COUNTER_H - 9, barW, 2.5);
  ctx.fillStyle = "#e9dfb8";
  ctx.fillRect(x + 4, y + COUNTER_H - 9, barW * Math.max(0, Math.min(1, avgStrength)), 2.5);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(x + 4, y + COUNTER_H - 6, barW, 3);
  ctx.fillStyle = orgRatio > 0.6 ? "#7fc46a" : orgRatio > 0.3 ? "#e0c04a" : "#d0573f";
  ctx.fillRect(x + 4, y + COUNTER_H - 6, barW * Math.max(0, Math.min(1, orgRatio)), 3);
  }

  // Framsteg mot nästa provins.
  if (style.progress !== null) {
    ctx.fillStyle = "#f5e663";
    ctx.fillRect(x, y + COUNTER_H + 1, COUNTER_W * style.progress, 3);
  }

  if (style.activity && style.activity !== "idle") drawActivityBadge(ctx, style.activity, x - 4, y - 4);
  if (style.supply !== null && style.supply < 0.5) drawSupplyWarning(ctx, style.supply, x - 4, y + COUNTER_H - 2);

  // Stridsmarkering.
  if (style.inBattle) {
    ctx.strokeStyle = "#d0573f";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(x - 3, y - 3, COUNTER_W + 6, COUNTER_H + 6);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

const BADGE_COLORS: Record<UnitActivity, string> = {
  attacking: "#b2301e",
  defending: "#2f5f3a",
  moving: "#285082",
  retreated: "#c4781e",
  reorganizing: "#6b6658",
  idle: "#6b6658",
};

/** Liten rund statusikon: pil (på väg), svärd (anfaller), sköld (försvarar), bakåtpil (retirerat), z (omorganiserar). */
export function drawActivityBadge(ctx: CanvasRenderingContext2D, activity: UnitActivity, cx: number, cy: number) {
  ctx.save();
  ctx.fillStyle = BADGE_COLORS[activity];
  ctx.strokeStyle = "#f3ecd8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f3ecd8";
  ctx.strokeStyle = "#f3ecd8";
  ctx.lineCap = "round";
  ctx.beginPath();
  switch (activity) {
    case "moving":
      ctx.moveTo(cx - 3, cy - 4);
      ctx.lineTo(cx + 4, cy);
      ctx.lineTo(cx - 3, cy + 4);
      ctx.closePath();
      ctx.fill();
      break;
    case "retreated":
      ctx.moveTo(cx + 3, cy - 4);
      ctx.lineTo(cx - 4, cy);
      ctx.lineTo(cx + 3, cy + 4);
      ctx.closePath();
      ctx.fill();
      break;
    case "attacking":
      ctx.lineWidth = 1.8;
      ctx.moveTo(cx - 3.5, cy - 3.5);
      ctx.lineTo(cx + 3.5, cy + 3.5);
      ctx.moveTo(cx + 3.5, cy - 3.5);
      ctx.lineTo(cx - 3.5, cy + 3.5);
      ctx.stroke();
      break;
    case "defending":
      ctx.moveTo(cx - 3.5, cy - 3.5);
      ctx.lineTo(cx + 3.5, cy - 3.5);
      ctx.lineTo(cx + 3.5, cy);
      ctx.quadraticCurveTo(cx + 3, cy + 3.5, cx, cy + 4.5);
      ctx.quadraticCurveTo(cx - 3, cy + 3.5, cx - 3.5, cy);
      ctx.closePath();
      ctx.fill();
      break;
    case "reorganizing":
      ctx.font = "bold 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("z", cx, cy + 0.5);
      break;
  }
  ctx.restore();
}

/** Försörjningsvarning: orange (låg) eller röd (ingen) romb med utropstecken. */
export function drawSupplyWarning(ctx: CanvasRenderingContext2D, supply: number, cx: number, cy: number) {
  ctx.save();
  ctx.fillStyle = supply <= 0 ? "#c0301e" : "#d98a1c";
  ctx.strokeStyle = "#f3ecd8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx + 8, cy);
  ctx.lineTo(cx, cy + 8);
  ctx.lineTo(cx - 8, cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", cx, cy + 0.5);
  ctx.restore();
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

/** Ritordning för vilken fartygsroll som visas på en flottcounter. */
const ROLE_PRIORITY: Record<string, number> = { carrier: 0, capital: 1, cruiser: 2, screen: 3, submarine: 4, transport: 5 };

/** Flottiljen som representerar en grupp flottor på countern (hangarfartyg före slagskepp osv.). */
export function leadShipType(state: GameState, fleets: Fleet[]): ShipType | undefined {
  let best: ShipType | undefined;
  for (const f of fleets)
    for (const s of f.ships) {
      const t = state.shipTypes?.[s.type];
      if (t && (!best || (ROLE_PRIORITY[t.role] ?? 9) < (ROLE_PRIORITY[best.role] ?? 9))) best = t;
    }
  return best;
}

/**
 * Flottcounter: samma format som divisionernas, med en fartygssiluett och typbeteckning
 * (BB, CV, DD …), antal flottiljer och ett märke med antalet flottor om de är flera.
 */
export function drawFleetCounter(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  style: { scale: number; color: string; short: string; ships: number; fleets: number; strength: number; selected: boolean; own: boolean; inPort: boolean; submarine: boolean; sprite?: HTMLImageElement; troops?: number; air?: boolean },
) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(style.scale, style.scale);
  const W = COUNTER_W, H = COUNTER_H;
  // Flera flottor: brickor bakom, som divisionernas stapeleffekt.
  for (let i = Math.min(2, style.fleets - 1); i >= 1; i--) {
    ctx.fillStyle = style.color;
    ctx.fillRect(3 * i, -3 * i, W, H);
    ctx.fillStyle = `rgba(0,0,0,${0.12 * i})`;
    ctx.fillRect(3 * i, -3 * i, W, H);
    ctx.strokeStyle = "#1d1b16";
    ctx.lineWidth = 1;
    ctx.strokeRect(3 * i, -3 * i, W, H);
  }
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(2, 2, W, H);
  ctx.fillStyle = style.color;
  ctx.fillRect(0, 0, W, H);
  // Havsblå list nertill skiljer flottor från divisioner; typbeteckningen står i den.
  ctx.fillStyle = style.air ? "rgba(70, 120, 160, 0.85)" : style.inPort ? "rgba(40, 60, 80, 0.55)" : "rgba(30, 70, 110, 0.8)";
  ctx.fillRect(0, H - 7, W, 7);
  ctx.lineWidth = style.selected ? 3 : style.own ? 1.6 : 1;
  ctx.strokeStyle = style.selected ? "#f5e663" : "#1d1b16";
  ctx.strokeRect(0, 0, W, H);
  // Ljus ruta med svart siluett i sidovy (som divisionernas symbolruta).
  const px = 2.5, py = 2.5, pw = 28, ph = 14.5;
  ctx.fillStyle = "#f3ecd8";
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = "#1d1b16";
  ctx.lineWidth = 0.8;
  ctx.strokeRect(px, py, pw, ph);
  if (style.sprite && style.air) {
    // Flygplan ovanifrån (48 x 36): så högt som rutan tillåter, centrerat.
    const sh = ph - 1.5, sw = (sh * 48) / 36;
    ctx.drawImage(style.sprite, px + (pw - sw) / 2, py + 0.75, sw, sh);
  } else if (style.sprite) {
    // Bilden är 120 x 36 med vattenlinjen vid y = 31; lägg vattenlinjen strax ovanför rutans botten.
    // Lite överhöjd (×1.3) som i HoI2, så att torn och skorstenar syns i countrarnas storlek.
    const sw = pw - 1.5, sh = ((sw * 36) / 120) * 1.3;
    const sy = py + ph - 0.8 - (sh * 31) / 36;
    ctx.drawImage(style.sprite, px + 0.75, sy, sw, sh);
  } else {
    ctx.fillStyle = "#1d1b16";
    ctx.beginPath();
    if (style.submarine) {
      ctx.ellipse(16.5, 14, 11, 2, 0, 0, Math.PI * 2);
      ctx.rect(14, 10, 4, 3);
    } else {
      ctx.moveTo(4.5, 12.5);
      ctx.lineTo(29, 12);
      ctx.lineTo(27, 15.5);
      ctx.lineTo(7, 15.5);
      ctx.closePath();
      ctx.rect(13, 8.5, 8, 4);
      ctx.rect(16, 5.5, 2, 3);
    }
    ctx.fill();
  }
  ctx.fillStyle = "#f3ecd8";
  ctx.font = "bold 7px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(style.short, px + pw / 2, H - 1.6);
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.fillText(String(style.ships), 37, 13);
  // Styrka (snitt) som stapel till höger; negativ = okänd (främmande flotta), ingen stapel.
  if (style.strength >= 0) {
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(32, 15, 10, 2.5);
    ctx.fillStyle = style.strength > 0.6 ? "#7fc46a" : style.strength > 0.3 ? "#e0c04a" : "#d0573f";
    ctx.fillRect(32, 15, 10 * Math.max(0, Math.min(1, style.strength)), 2.5);
  }
  // Trupper ombord: liten divisionsruta med antal nere till vänster.
  if (style.troops) {
    ctx.fillStyle = "#f3ecd8";
    ctx.strokeStyle = "#1d1b16";
    ctx.lineWidth = 1;
    ctx.fillRect(-5, H - 9, 14, 10);
    ctx.strokeRect(-5, H - 9, 14, 10);
    ctx.fillStyle = "#1d1b16";
    ctx.font = "bold 8px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(style.troops), 2, H - 3.8);
  }
  if (style.fleets > 1) {
    ctx.beginPath();
    ctx.arc(W - 2, -2, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#1d1b16";
    ctx.fill();
    ctx.fillStyle = "#f3ecd8";
    ctx.font = "bold 9px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(String(style.fleets), W - 2, -1.5);
  }
  ctx.restore();
}
