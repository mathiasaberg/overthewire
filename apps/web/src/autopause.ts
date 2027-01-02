/** Automatisk paus (bara när man spelar ensam): vilka händelser som stannar klockan, och varför. */
import { allied, atWar, type GameState, type NationTag, type SimEvent } from "@otw/sim";
import { getPref } from "./prefs.js";

export type PauseTrigger = "war" | "landing" | "city" | "encircled" | "decision" | "request" | "attacked" | "destroyed" | "naval" | "research" | "deployed";
export const PAUSE_TRIGGERS: { id: PauseTrigger; name: string }[] = [
  { id: "war", name: "War is declared on us or an ally" },
  { id: "landing", name: "The enemy lands or drops on our soil" },
  { id: "city", name: "We lose a city with victory points" },
  { id: "encircled", name: "Our divisions are cut off" },
  { id: "decision", name: "An event or crisis needs a decision" },
  { id: "request", name: "A diplomatic request or peace offer arrives" },
  { id: "attacked", name: "We are attacked on land" },
  { id: "destroyed", name: "We lose a division" },
  { id: "naval", name: "One of our fleets is in battle" },
  { id: "research", name: "Research is completed" },
  { id: "deployed", name: "A new division is ready" },
];
export const PAUSE_KEY = "otw.autopause";
export const PAUSE_DEFAULT: PauseTrigger[] = ["war", "landing", "city", "encircled", "decision"];
/** Segerpoäng som gör en förlorad provins till en storstad. */
const CITY_VP = 3;

/** Skälen att pausa efter en patch, i prioritetsordning, oberoende av vad spelaren valt. */
export function pauseReasons(next: GameState, prev: GameState, you: NationTag, events: SimEvent[]): { id: PauseTrigger; text: string }[] {
  const out: { id: PauseTrigger; text: string }[] = [];
  const nation = (t: string) => next.nations[t]?.name ?? t;
  const place = (id: string) => next.provinces[id]?.name ?? next.seaZones?.[id]?.name ?? id;
  for (const e of events) {
    if (e.type === "warDeclared" && (e.defender === you || (allied(next, you, e.defender) && e.attacker !== you))) out.push({ id: "war", text: `${nation(e.attacker)} declares war on ${e.defender === you ? "us" : nation(e.defender)}` });
    else if (e.type === "airdropLanded" && atWar(next, you, e.owner) && next.provinces[e.province]?.owner === you) out.push({ id: "landing", text: `Enemy paratroopers in ${place(e.province)}` });
    else if (e.type === "provinceCaptured" && e.from === you) {
      const p = next.provinces[e.province];
      const landed = p?.owner === you && Object.values(next.units).some((u) => u.location === e.province && u.owner === e.by && u.landedAt !== undefined && next.tick - u.landedAt <= 48);
      if (landed) out.push({ id: "landing", text: `${nation(e.by)} has landed in ${place(e.province)}` });
      if ((p?.victoryPoints ?? 0) >= CITY_VP) out.push({ id: "city", text: `${place(e.province)} has fallen to ${nation(e.by)}` });
    } else if (e.type === "battleStarted") {
      const b = next.battles[e.province];
      if (b && b.defenders.some((id) => next.units[id]?.owner === you)) {
        const sea = b.attackers.some((id) => next.units[id]?.landing);
        out.push(sea ? { id: "landing", text: `The enemy is landing in ${place(e.province)}` } : { id: "attacked", text: `We are attacked in ${place(e.province)}` });
      }
    } else if (e.type === "unitDestroyed" && e.owner === you) out.push({ id: "destroyed", text: `${e.name} has been destroyed` });
    else if (e.type === "seaBattleStarted" && (e.attacker === you || e.defender === you)) out.push({ id: "naval", text: `Sea battle in ${place(e.zone)}` });
    else if (e.type === "techResearched" && e.nation === you) out.push({ id: "research", text: `Research complete: ${next.technologies?.[e.tech]?.name ?? e.tech}` });
    else if (e.type === "unitDeployed" && e.owner === you) out.push({ id: "deployed", text: `${e.name} is ready` });
    else if (e.type === "diploRequest" && e.request.to === you) out.push({ id: "request", text: `A request from ${nation(e.request.from)}` });
    else if (e.type === "peaceProposed" && e.to === you) out.push({ id: "request", text: `A peace offer from ${nation(e.from)}` });
  }
  if (next.units !== prev.units) {
    const cut = Object.values(next.units).filter((u) => u.owner === you && u.cutSince !== undefined && prev.units[u.id] && prev.units[u.id]!.cutSince === undefined);
    if (cut.length) out.push({ id: "encircled", text: cut.length === 1 ? `${cut[0]!.name} is cut off in ${place(cut[0]!.location)}` : `${cut.length} divisions are cut off around ${place(cut[0]!.location)}` });
  }
  const waiting = (s: GameState) => s.pendingEvents.filter((p) => p.nation === you).length + (s.commandCrises ?? []).filter((c) => c.nation === you).length;
  if (waiting(next) > waiting(prev)) out.push({ id: "decision", text: "A decision is needed" });
  const rank = (id: PauseTrigger) => PAUSE_TRIGGERS.findIndex((t) => t.id === id);
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

/** Det viktigaste skälet bland dem spelaren kryssat för. */
export function wantedPause(reasons: { id: PauseTrigger; text: string }[]): string | null {
  const on = getPref<PauseTrigger[]>(PAUSE_KEY, PAUSE_DEFAULT);
  return reasons.find((r) => on.includes(r.id))?.text ?? null;
}
