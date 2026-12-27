/**
 * Evakuering av industri (design i plan/design-logistik.md § 5), efter den sovjetiska evakueringen
 * 1941: drygt 1 500 fabriker flyttades till Ural, Volga, Sibirien och Centralasien. Produktionen
 * föll kraftigt hösten 1941 och kom tillbaka under 1942.
 *
 * Beredskap (vem kan evakuera, och hur bra): det som gjorde den sovjetiska evakueringen möjlig var
 * planekonomin (staten ägde fabrikerna och kunde beordra flytten och fördela vagnar, råvaror och
 * byggmaterial), ett auktoritärt styre med fast grepp om samhället (partiapparaten, NKVD och
 * arbetsdisciplinen flyttade miljoner arbetare med familjer), en organisation för uppgiften
 * (evakueringsrådet) och djupet (industribaser i Ural och Sibirien utom räckhåll för fienden). I
 * spelet: beredskap = (0,7 × planering² + 0,3 × auktoritet) × grepp, där planering och auktoritet
 * är reglagen fri marknad–planekonomi och demokratisk–auktoritär (0–1) och greppet 1 − missnöje.
 * Under EVAC_MIN går det inte; över den blir evakueringen snabbare och förlusterna mindre.
 * Organisationen (`evacuationSpeed`, t.ex. evakueringsrådet via event) multiplicerar farten.
 * Djupet följer av kartan: målet måste nås med järnväg genom eget land.
 *
 * - Order per provins: all industri över grundnivån (0,5 IC) monteras ned under DISMANTLE_DAYS
 *   dagar (lika mycket per dag). Det nedmonterade ger ingen IC förrän det byggts upp igen.
 * - TRANSIT_LOSS av det nedmonterade går förlorat (skador, brist på vagnar).
 * - Lasterna rullar med järnvägens restid till målet, där de startar om gradvis och ger full
 *   kapacitet efter RESTART_DAYS dagar.
 * - Faller provinsen innan nedmonteringen är klar stannar resten kvar (och tas av fienden).
 *   Faller målet innan en last kommit fram går lasten förlorad.
 * - En evakuering under nedmontering tar en plats av järnvägens kapacitet.
 * - Nationens `evacuationSpeed` (Sovjet 1,5: evakueringsrådet 1941) kortar båda tiderna.
 */
import { MAX_PROVINCE_IC } from "./production.js";
import { railRoute } from "./railway.js";
import type { Evacuation, GameState, NationTag, ProvinceId } from "./state.js";
import type { SimEvent } from "./tick.js";
import { HOURS_PER_DAY } from "./time.js";

export const DISMANTLE_DAYS = 21;
export const RESTART_DAYS = 120;
export const TRANSIT_LOSS = 0.25;
/** IC som alltid stannar i provinsen (hantverk, reparationsverkstäder). */
export const BASE_IC = 0.5;
/** Minsta mängd som lönar sig att flytta. */
export const MIN_EVACUATION = 1;


/** IC som kan evakueras från provinsen. */
export function evacuable(state: GameState, from: ProvinceId): number {
  const p = state.provinces[from];
  if (!p) return 0;
  const busy = (state.evacuations ?? []).some((e) => e.from === from && e.remaining > 0);
  return busy ? 0 : Math.max(0, Math.round(((p.industry ?? BASE_IC) - BASE_IC) * 100) / 100);
}

/** IC som är på väg till provinsen (efter förluster, inte uppbyggt än). */
export function incomingIC(state: GameState, to: ProvinceId): number {
  let sum = 0;
  for (const e of state.evacuations ?? []) {
    if (e.to !== to) continue;
    sum += e.remaining * (1 - (e.loss ?? TRANSIT_LOSS));
    for (const s of e.shipments) sum += s.ic - s.applied;
  }
  return sum;
}

/** Beredskap under detta: ingen evakuering. */
export const EVAC_MIN = 0.55;

export interface EvacuationReadiness {
  /** 0–1. */
  score: number;
  possible: boolean;
  /** Faktor på nedmontering och omstart (högre = snabbare). */
  speed: number;
  /** Andel som går förlorad på vägen. */
  loss: number;
  planning: number;
  authority: number;
  grip: number;
  organisation: number;
}

/** Nationens beredskap för att evakuera industri (se filhuvudet). */
export function evacuationReadiness(state: GameState, tag: NationTag): EvacuationReadiness {
  const p = state.policies?.[tag];
  const planning = p ? (p.free_market + 5) / 10 : 0;
  const authority = p ? (p.democratic + 5) / 10 : 0;
  const grip = Math.max(0, 1 - (state.economy?.[tag]?.dissent ?? 0) / 100);
  const organisation = state.nations[tag]?.evacuationSpeed ?? 1;
  const score = Math.round((0.7 * planning * planning + 0.3 * authority) * grip * 1000) / 1000;
  const possible = score >= EVAC_MIN;
  const speed = Math.max(0.4, 0.6 + (score - EVAC_MIN) * 2) * organisation;
  const loss = Math.min(0.4, Math.max(0.15, 0.3 * (1.6 - score)));
  return { score, possible, speed, loss, planning, authority, grip, organisation };
}

function speedOf(state: GameState, tag: NationTag): number {
  return evacuationReadiness(state, tag).speed;
}

export function evacuationBlocker(state: GameState, issuer: NationTag, from: ProvinceId, to: ProvinceId): string | null {
  const a = state.provinces[from], b = state.provinces[to];
  if (!a || !b) return "Unknown province";
  if (a.owner !== issuer || a.controller !== issuer) return `${a.name} is not in your hands`;
  if (b.owner !== issuer || b.controller !== issuer) return `${b.name} is not in your hands`;
  if (from === to) return "Choose another province";
  // Unika förutsättningar (design-events § 9.5): planekonomi, auktoritärt styre och fast grepp.
  const ready = evacuationReadiness(state, issuer);
  if (!ready.possible) return `Moving whole factories needs a planned economy, authoritarian rule and a firm grip on society (readiness ${Math.round(ready.score * 100)}%, ${Math.round(EVAC_MIN * 100)}% needed)`;
  if ((state.evacuations ?? []).some((e) => e.from === from && e.remaining > 0)) return `${a.name} is already being evacuated`;
  const amount = evacuable(state, from);
  if (amount < MIN_EVACUATION) return `${a.name} has too little industry to move`;
  const room = MAX_PROVINCE_IC - (b.industry ?? BASE_IC) - incomingIC(state, to);
  if (room < amount * (1 - ready.loss)) return `${b.name} has room for only ${Math.max(0, Math.floor(room * 10) / 10)} more IC`;
  if (!railRoute(state, issuer, from, to)) return "No rail link through friendly territory";
  return null;
}

/** Order: evakuera industrin i `from` till `to`. */
export function evacuateIndustry(state: GameState, issuer: NationTag, from: ProvinceId, to: ProvinceId, events: SimEvent[]): string | null {
  const err = evacuationBlocker(state, issuer, from, to);
  if (err) return err;
  const amount = evacuable(state, from);
  const speed = speedOf(state, issuer);
  const route = railRoute(state, issuer, from, to)!;
  const seq = (state.evacuations ?? []).reduce((m, e) => Math.max(m, Number(e.id.split(":")[1] ?? 0)), 0) + 1;
  const e: Evacuation = {
    id: `evac:${seq}`,
    owner: issuer,
    from,
    to,
    remaining: amount,
    perDay: Math.round((amount / (DISMANTLE_DAYS / speed)) * 1000) / 1000,
    travelHours: route.hours,
    restartDays: Math.round(RESTART_DAYS / speed),
    loss: Math.round(evacuationReadiness(state, issuer).loss * 1000) / 1000,
    shipments: [],
    startTick: state.tick,
  };
  (state.evacuations ??= []).push(e);
  events.push({ type: "evacuationStarted", owner: issuer, from, to, ic: amount });
  return null;
}

/** Order: avbryt nedmonteringen (det som redan är på väg fortsätter). */
export function cancelEvacuation(state: GameState, issuer: NationTag, id: string): string | null {
  const e = state.evacuations?.find((x) => x.id === id);
  if (!e || e.owner !== issuer) return "Unknown evacuation";
  if (e.remaining <= 0) return "Dismantling is already finished";
  e.remaining = 0;
  return null;
}

/** En gång per dag: nedmontering, transport och omstart. */
export function runEvacuations(state: GameState, events: SimEvent[]) {
  if (!state.evacuations?.length) return;
  const keep: Evacuation[] = [];
  for (const e of state.evacuations) {
    if (state.capitulated.includes(e.owner)) continue;
    const from = state.provinces[e.from]!, to = state.provinces[e.to]!;
    // Nedmontering, så länge provinsen är i egna händer.
    if (e.remaining > 0) {
      if (from.controller !== e.owner) {
        events.push({ type: "evacuationLost", owner: e.owner, province: e.from, ic: Math.round(e.remaining * 10) / 10 });
        e.remaining = 0;
      } else {
        const d = e.remaining - e.perDay < 0.01 ? e.remaining : e.perDay;
        from.industry = Math.max(BASE_IC, Math.round(((from.industry ?? BASE_IC) - d) * 1000) / 1000);
        e.remaining = Math.max(0, Math.round((e.remaining - d) * 1000) / 1000);
        if (e.remaining < 1e-6) e.remaining = 0;
        e.shipments.push({ ic: Math.round(d * (1 - (e.loss ?? TRANSIT_LOSS)) * 1000) / 1000, arriveTick: state.tick + e.travelHours, applied: 0 });
      }
    }
    // Lasterna: förlorade om målet fallit innan de kom fram, annars gradvis omstart.
    const left: Evacuation["shipments"] = [];
    for (const s of e.shipments) {
      if (state.tick < s.arriveTick) {
        left.push(s);
        continue;
      }
      if (s.applied === 0 && to.controller !== e.owner) continue; // målet föll innan lasten kom fram
      const share = Math.min(1, (state.tick - s.arriveTick) / (e.restartDays * HOURS_PER_DAY));
      const delta = s.ic * share - s.applied;
      if (delta > 0 && to.controller === e.owner) {
        to.industry = Math.min(MAX_PROVINCE_IC, Math.round(((to.industry ?? BASE_IC) + delta) * 1e6) / 1e6);
        s.applied += delta;
      }
      if (share < 1) left.push(s);
    }
    e.shipments = left;
    if (e.remaining > 0 || e.shipments.length > 0) keep.push(e);
    else events.push({ type: "evacuationDone", owner: e.owner, from: e.from, to: e.to });
  }
  state.evacuations = keep;
}

