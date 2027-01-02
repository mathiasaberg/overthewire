import { pauseReasons, wantedPause } from "./autopause.js";
import { playSound, soundFor } from "./sound.js";
import type { DiploResult } from "./NationDialog.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyPatch, type ClientMessage, type PlayerInfo, type SaveInfo, type ServerMessage } from "@otw/protocol";
import { allied, atWar, bindText, CRISIS_OPTION_TEXT, type GameState, type SimEvent, GOVERNMENT_NAMES, POLICY_INFO } from "@otw/sim";

export type ConnStatus = "connecting" | "open" | "closed";

export interface GameView {
  status: ConnStatus;
  state: GameState | null;
  mapId: string | null;
  you: PlayerInfo | null;
  players: PlayerInfo[];
  speed: number;
  paused: boolean;
  pausedBy: string[];
  /** Varför spelet pausades automatiskt (tills det startas igen). */
  pauseNote: string | null;
  lastError: string | null;
  log: LogEntry[];
  /** Chatt mellan spelarna (nyast först). */
  chat: ChatEntry[];
  send: (msg: ClientMessage) => void;
  /** Diplomatiska besked som väntar på att visas (svarsrutan). */
  diploResults: DiploResult[];
  dismissDiploResult: () => void;
  /** Lobbyns scenarioval. */
  /** Utvecklarläget, om servern har det: krigsdimman i den egna vyn. */
  dev: { fog: boolean } | null;
  scenarios: { current: string; list: { id: string; name: string; startDate: string }[] };
  /** Sparade spel på servern (null tills de hämtats) och senaste beskedet om dem. */
  saves: SaveInfo[] | null;
  savesNote: string | null;
  /** Ökar när partiet bytts ut (en sparfil laddats): fönster och val nollställs. */
  gameNo: number;
}

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? `ws://${window.location.hostname}:8787`;

export interface LogEntry {
  id: number;
  tick: number;
  text: string;
  /** "good" = bra för spelaren, "bad" = dåligt, "info" = neutralt. */
  tone: "good" | "bad" | "info";
  /** Typ av händelse (för valet popup eller bara logg). */
  cat?: LogCategory;
}

/** Typer av händelser i loggen; spelaren väljer vilka som också visas som popup. */
export type LogCategory = "war" | "land" | "naval" | "air" | "production" | "research" | "economy" | "logistics" | "other";
export const LOG_CATEGORIES: { id: LogCategory; name: string }[] = [
  { id: "war", name: "War and diplomacy" },
  { id: "land", name: "Land combat" },
  { id: "naval", name: "Naval" },
  { id: "air", name: "Air" },
  { id: "production", name: "Production" },
  { id: "research", name: "Research" },
  { id: "economy", name: "Trade and industry" },
  { id: "logistics", name: "Railways" },
  { id: "other", name: "Other" },
];
/** Standard: allt bara i loggen; spelaren väljer själv vilka typer som också blir popups. */
export const DEFAULT_POPUPS: LogCategory[] = [];

/** Vilken typ en simhändelse hör till. */
export function categoryOf(type: string): LogCategory {
  if (/^(warDeclared|faction|diplo|influenced|puppet|nationLiberated|nationAnnexed|peace|pact|guarantee|access|controlChanged|unitsLent|unitsRecalled|blueprintGiven|capitulated|eventResolved)/.test(type)) return "war";
  if (/^(battle|unitDestroyed|unitRetreated|provinceCaptured|provinceTransferred|attackStalled|airdrop)/.test(type)) return "land";
  if (/^(seaBattle|ship|fleet)/.test(type)) return "naval";
  if (/^(air|wing)/.test(type)) return "air";
  if (/^(unitDeployed|buildingCompleted)/.test(type)) return "production";
  if (/^tech/.test(type)) return "research";
  if (/^(trade|evacuation|dissent|unrest)/.test(type)) return "economy";
  if (/^rail/.test(type)) return "logistics";
  return "other";
}

export interface ChatEntry {
  id: number;
  tick: number;
  from: string;
  nation: string;
  text: string;
}

/** Så många loggposter och chattrader sparas (loggfönstret scrollar). */
const LOG_MAX = 300;

let logSeq = 0;

/** Gör om simhändelser till korta notiser på engelska, ur spelarens perspektiv. */
function describe(state: GameState, prev: GameState, you: string | null, e: SimEvent): LogEntry | null {
  const nation = (t: string) => state.nations[t]?.name ?? t;
  const province = (id: string) => state.provinces[id]?.name ?? id;
  const unit = (id: string) => state.units[id] ?? prev.units[id];
  const entry = (text: string, tone: LogEntry["tone"]): LogEntry => ({ id: ++logSeq, tick: state.tick, text, tone });
  switch (e.type) {
    case "warDeclared":
      return entry(`${nation(e.attacker)} declared war on ${nation(e.defender)}`, e.defender === you ? "bad" : "info");
    case "provinceCaptured":
      return entry(`${nation(e.by)} captured ${province(e.province)}`, e.by === you ? "good" : e.from === you ? "bad" : "info");
    case "unitDestroyed":
      return entry(`${e.name} destroyed${e.encircled ? " (encircled)" : ""} at ${province(e.province)}`, e.owner === you ? "bad" : "good");
    case "unitRetreated": {
      const u = unit(e.unitId);
      if (!u || u.owner !== you) return null;
      return entry(`${u.name} retreated to ${province(e.to)}`, "bad");
    }
    case "attackStalled": {
      const u = unit(e.unitId);
      if (!u || u.owner !== you) return null;
      return entry(`${u.name}: attack on ${province(e.province)} has stalled`, "bad");
    }
    case "eventResolved": {
      const def = state.events.find((d) => d.id === e.eventId);
      const opt = def?.options.find((o) => o.id === e.option);
      if (!def || !opt) return null;
      const bind = e.bind;
      return entry(`${nation(e.nation)}: ${bindText(state, def.title, bind)} – “${bindText(state, opt.text, bind)}”`, "info");
    }
    case "provinceTransferred":
      return entry(`${province(e.province)} transferred to ${nation(e.to)}`, e.to === you ? "good" : e.from === you ? "bad" : "info");
    case "leaderLost": {
      if (e.nation !== you) return null;
      const l = state.leaders?.[e.leader];
      return entry(`${l?.name ?? "A general"} has ${e.reason === "died" ? "died" : e.reason === "killed in action" ? "been killed in action" : e.reason === "taken prisoner" ? "been taken prisoner" : "been relieved of command"}; ${state.armies?.[e.army]?.name ?? state.fleets?.[e.army]?.name ?? state.airCommands?.[e.army]?.name ?? "the army"} needs a new commander`, "bad");
    }
    case "leaderImproved": {
      if (e.nation !== you) return null;
      const l = state.leaders?.[e.leader];
      return entry(`${l?.name ?? "A commander"} has gained experience: skill ${e.skill}`, "good");
    }
    case "capitalMoved":
      return entry(`${nation(e.nation)} moves its capital to ${province(e.to)}`, e.nation === you ? "bad" : "info");
    case "exileFormed":
      return entry(`${nation(e.nation)}: a government in exile with ${nation(e.host)} (${e.divisions} divisions, ${e.manpower}k men)`, e.host === you ? "good" : "info");
    case "leadersPurged": {
      const names = e.leaders.map((id) => state.leaders?.[id]?.name ?? id);
      const back = e.released.length ? `; ${e.released.length} of them may be released later` : "";
      return entry(`${nation(e.nation)} purges ${names.length} commanders: ${names.join(", ")}${back}`, e.nation === you ? "bad" : "info");
    }
    case "crisisResolved": {
      if (e.nation !== you) return null;
      const l = state.leaders?.[e.leader];
      return entry(`${l?.name ?? "A commander"}: “${CRISIS_OPTION_TEXT[e.option]}”`, "info");
    }
    case "armySurrendered":
      return entry(`${e.name} has surrendered in the pocket`, e.nation === you ? "bad" : "info");
    case "governmentChanged":
      return entry(`${nation(e.nation)} is now a ${GOVERNMENT_NAMES[e.to as keyof typeof GOVERNMENT_NAMES] ?? e.to} government`, e.nation === you ? "info" : "info");
    case "policyChanged":
      return e.nation === you ? entry(`Domestic policy changed: ${POLICY_INFO[e.slider].name} now ${e.value > 0 ? "+" : ""}${e.value}`, "info") : null;
    case "dissentHigh":
      return e.nation === you ? entry("Dissent is high: provinces without troops may rise in unrest", "bad") : null;
    case "unrest":
      return e.nation === you ? entry(`Unrest in ${province(e.province)}: station a division there for a week to restore order`, "bad") : null;
    case "capitulated":
      return entry(
        `${nation(e.nation)} has capitulated and is partitioned among the occupiers`,
        e.nation === you ? "bad" : prev.wars.some(([a, b]) => (a === you && b === e.nation) || (b === you && a === e.nation)) ? "good" : "info",
      );
    case "nationAnnexed":
      return entry(
        `${nation(e.nation)} has been annexed${e.by ? ` by ${nation(e.by)}` : ""}`,
        e.nation === you ? "bad" : e.by === you ? "good" : "info",
      );
    case "peaceProposed":
      if (e.to === you) return entry(`${nation(e.from)} proposes peace`, "info");
      if (e.from === you) return entry(`Peace offer sent to ${nation(e.to)}`, "info");
      return null;
    case "peaceRejected":
      if (e.from === you) return entry(`${nation(e.to)} ${e.reason === "expired" ? "did not answer" : "rejected"} our peace offer`, "bad");
      if (e.to === you) return entry(`We ${e.reason === "expired" ? "let the peace offer from" : "rejected the peace offer from"} ${nation(e.from)}${e.reason === "expired" ? " expire" : ""}`, "info");
      return null;
    case "peaceSigned": {
      const terms =
        e.gained === 0 && e.lost === 0
          ? "white peace"
          : [e.gained && `${nation(e.from)} gains ${e.gained} province${e.gained > 1 ? "s" : ""}`, e.lost && `${nation(e.to)} gains ${e.lost}`]
              .filter(Boolean)
              .join(", ");
      const involved = e.from === you || e.to === you;
      return entry(`Peace between ${nation(e.from)} and ${nation(e.to)} (${terms})`, involved ? "good" : "info");
    }
    case "factionJoined": {
      const f = state.factions?.find((x) => x.id === e.faction)?.name ?? e.faction;
      return entry(`${nation(e.nation)} joined the ${f}`, e.nation === you ? "good" : "info");
    }
    case "factionLeft": {
      const f = prev.factions?.find((x) => x.id === e.faction)?.name ?? e.faction;
      return entry(
        `${nation(e.nation)} left the ${f}${e.reason === "separatePeace" ? " after a separate peace" : ""}`,
        e.nation === you ? "bad" : "info",
      );
    }
    case "diploAnswered": {
      const r = e.request;
      if (r.kind === "call" && r.from === you)
        return entry(`${nation(r.to)} ${e.accepted ? "answered our call to war" : "refused our call to war"} against ${nation(r.enemy!)}`, e.accepted ? "good" : "bad");
      if (r.kind === "join" && r.from === you && !e.accepted) return entry(`Our request to join was refused`, "bad");
      if (r.kind === "invite" && r.from === you && !e.accepted) return entry(`${nation(r.to)} declined our invitation`, "bad");
      if (r.kind === "access" && r.from === you)
        return entry(`${nation(r.to)} ${e.accepted ? "granted" : "refused"} us military access`, e.accepted ? "good" : "bad");
      if (r.kind === "blueprint" && (r.from === you || r.to === you)) {
        const t = r.tech ? (state.technologies?.[r.tech]?.name ?? r.tech) : "a technology";
        return entry(`${nation(r.to)} ${e.accepted ? "shared" : "refused to share"} the blueprints for ${t} with ${nation(r.from)}`, e.accepted === (r.from === you) ? "good" : "info");
      }
      if (r.kind === "demand" && (r.from === you || r.to === you)) {
        const n = r.provinces?.length ?? 0;
        if (e.accepted) return entry(`${nation(r.to)} gave in to the demands of ${nation(r.from)} (${n} province${n === 1 ? "" : "s"})`, r.from === you ? "good" : "bad");
        return entry(`${nation(r.to)} rejected the demands of ${nation(r.from)}; ${nation(r.from)} has a casus belli`, r.from === you ? "bad" : "info");
      }
      if (r.kind === "pact" && (r.from === you || r.to === you)) {
        const other = r.from === you ? r.to : r.from;
        return e.accepted ? entry(`Non-aggression pact signed with ${nation(other)}`, "good") : r.from === you ? entry(`${nation(other)} declined a pact`, "bad") : null;
      }
      return null;
    }
    case "railArrived":
      return e.owner === you ? entry(`${e.name} has arrived by rail in ${province(e.province)}`, "info") : null;
    case "railCancelled":
      return e.owner === you ? entry(`${e.name} could not leave by rail for ${province(e.to)}: the line is cut or the division is fighting`, "bad") : null;
    case "evacuationStarted":
      return e.owner === you ? entry(`Evacuating ${Math.round(e.ic * 10) / 10} IC of industry from ${province(e.from)} to ${province(e.to)}`, "info") : null;
    case "evacuationLost":
      return e.owner === you ? entry(`${province(e.province)} fell before its factories were moved: ${e.ic} IC lost`, "bad") : null;
    case "evacuationDone":
      return e.owner === you ? entry(`The factories from ${province(e.from)} are back in full production in ${province(e.to)}`, "good") : null;
    case "unitsLent":
      if (e.from === you) return entry(`We lent ${e.count} division${e.count === 1 ? "" : "s"} to ${nation(e.to)}`, "info");
      if (e.to === you) return entry(`${nation(e.from)} lent us ${e.count} division${e.count === 1 ? "" : "s"} as an expeditionary force`, "good");
      return null;
    case "unitsRecalled":
      if (e.from === you) return entry(`${e.count} division${e.count === 1 ? "" : "s"} returned from ${nation(e.to)}`, "info");
      if (e.to === you) return entry(`${nation(e.from)} recalled ${e.count} division${e.count === 1 ? "" : "s"} of its expeditionary force`, "bad");
      return null;
    case "controlChanged":
      if (e.controller === you) return entry(`We now command the forces of ${nation(e.nation)}`, "good");
      if (e.nation === you) return entry(e.controller ? `${nation(e.controller)} now commands our forces` : `We command our own forces again`, "info");
      return null;
    case "blueprintGiven":
      if (e.from === you) return entry(`We gave ${nation(e.to)} the blueprints for ${state.technologies?.[e.tech]?.name ?? e.tech}`, "info");
      if (e.to === you) return entry(`${nation(e.from)} gave us the blueprints for ${state.technologies?.[e.tech]?.name ?? e.tech}`, "good");
      return null;
    case "puppetCreated":
      return entry(`${nation(e.puppet)} is now a puppet of ${nation(e.master)}`, e.master === you ? "good" : e.puppet === you ? "bad" : "info");
    case "puppetReleased":
      return entry(`${nation(e.master)} released ${nation(e.puppet)} from its rule`, e.puppet === you ? "good" : "info");
    case "nationLiberated":
      return entry(`${nation(e.by)} liberated ${nation(e.nation)}`, e.by === you ? "good" : "info");
    case "techResearched":
      return e.nation === you ? entry(`Research complete: ${state.technologies?.[e.tech]?.name ?? e.tech}`, "good") : null;
    case "pactCancelled":
      return e.by === you || e.other === you
        ? entry(`${nation(e.by)} cancelled the non-aggression pact with ${nation(e.other)} (ends in 30 days)`, e.other === you ? "bad" : "info")
        : entry(`${nation(e.by)} cancelled its pact with ${nation(e.other)}`, "info");
    case "pactEnded":
      return entry(`The pact between ${nation(e.a)} and ${nation(e.b)} has ended`, e.a === you || e.b === you ? "bad" : "info");
    case "guaranteeChanged":
      return entry(
        e.given ? `${nation(e.guarantor)} guarantees the independence of ${nation(e.target)}` : `${nation(e.guarantor)} no longer guarantees ${nation(e.target)}`,
        "info",
      );
    case "accessRevoked":
      return e.guest === you || e.host === you ? entry(`${nation(e.host)} revoked military access for ${nation(e.guest)}`, e.guest === you ? "bad" : "info") : null;
    case "airdropLanded":
      return e.owner === you
        ? entry(`${e.name} has landed in ${province(e.province)}`, "good")
        : you && atWar(state, you, e.owner)
          ? entry(`Enemy paratroopers have landed in ${province(e.province)}`, "bad")
          : null;
    case "airdropAborted":
      return e.owner === you ? entry(`The drop on ${province(e.province)} was called off: enemy troops are there`, "bad") : null;
    case "wingShotDown": {
      const where = state.provinces[e.place]?.name ?? state.seaZones?.[e.place]?.name ?? e.place;
      if (e.owner === you) return entry(`${e.name} has been shot down over ${where}`, "bad");
      if (e.by && you && (e.by === you || allied(state, you, e.by))) return entry(`Enemy ${e.name} shot down over ${where}`, "good");
      return null;
    }
    case "airMissionEnded":
      return e.owner === you
        ? entry(e.reason === "done" ? `${e.name} has completed its mission and landed` : e.reason === "organisation" ? `${e.name} breaks off its mission to recover` : `${e.name} has to break off its mission`, "info")
        : null;
    case "wingDeployed":
      return e.owner === you ? entry(`${e.name} is ready at ${province(e.province)}`, "good") : null;
    case "wingLost":
      return e.owner === you ? entry(`${e.name} has lost its base and been disbanded`, "bad") : null;
    case "seaBattleStarted":
    case "seaBattleEnded": {
      const mine = (t: string) => !!you && (t === you || allied(state, you, t));
      const ours = mine(e.attacker) ? "attackers" : mine(e.defender) ? "defenders" : null;
      if (!ours) return null;
      const where = state.seaZones?.[e.zone]?.name ?? e.zone;
      const enemy = nation(ours === "attackers" ? e.defender : e.attacker);
      if (e.type === "seaBattleStarted") return entry(`Sea battle with ${enemy} in ${where}`, "info");
      const lost = e.sunk?.[ours] ?? 0, sank = e.sunk?.[ours === "attackers" ? "defenders" : "attackers"] ?? 0;
      const tally = lost || sank ? ` (${sank} sunk, ${lost} lost)` : "";
      return entry(
        e.winner === ours ? `Sea battle in ${where} won${tally}` : e.winner === "none" ? `Sea battle in ${where} broken off${tally}` : `Sea battle in ${where} lost to ${enemy}${tally}`,
        e.winner === ours ? "good" : e.winner === "none" ? "info" : "bad",
      );
    }
    case "shipSunk":
      return e.owner === you ? entry(`${e.name} has been sunk in ${state.seaZones?.[e.zone]?.name ?? province(e.zone)}`, "bad") : null;
    case "fleetRetreated":
      return e.owner === you ? entry(`${e.name} breaks off and returns to base`, "bad") : null;
    case "shipLaunched":
      return e.owner === you ? entry(`Ship launched: ${e.name} in ${province(e.province)}`, "good") : null;
    case "buildingCompleted":
      return e.owner === you
        ? entry(
            e.kind === "fort"
              ? `Fortifications in ${province(e.province)} reach level ${e.level}`
              : e.kind === "infra"
                ? `Infrastructure in ${province(e.province)} is now ${Math.round(e.level * 100)}%`
                : e.kind === "airbase"
                  ? `The air base in ${province(e.province)} reaches level ${e.level}`
                  : e.kind === "aa"
                    ? `Anti-aircraft defences in ${province(e.province)} reach level ${e.level}`
                    : e.kind === "radar"
                      ? `Radar in ${province(e.province)} reaches level ${e.level}`
                  : `New industry in ${province(e.province)}: ${Math.round(e.level * 10) / 10} IC`,
            "good",
          )
        : null;
    case "unitDeployed":
      return e.owner === you ? entry(`New division: ${e.name} in ${province(e.province)}`, "good") : null;
    case "battleStarted": {
      const b = state.battles[e.province];
      const involved = b && [...b.attackers, ...b.defenders].some((id) => unit(id)?.owner === you);
      return involved ? entry(`Battle at ${province(e.province)}`, "info") : null;
    }
    default:
      return null;
  }
}

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** WebSocket-anslutning med automatisk återanslutning (viktigt på mobilnät). */
export function useGame(): GameView {
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [state, setState] = useState<GameState | null>(null);
  const [mapId, setMapId] = useState<string | null>(null);
  const [you, setYou] = useState<PlayerInfo | null>(null);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  // Lobbyns scenarioval (tom lista när scenariot inte längre kan bytas).
  const [dev, setDev] = useState<{ fog: boolean } | null>(null);
  const [scenarios, setScenarios] = useState<{ current: string; list: { id: string; name: string; startDate: string }[] }>({ current: "", list: [] });
  const [clock, setClock] = useState({ speed: 2, paused: true, pausedBy: [] as string[] });
  const [lastError, setLastError] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  // Diplomatiska besked till spelaren (svarsrutan, NationDialog.tsx), visas ett i taget.
  const [diploResults, setDiploResults] = useState<DiploResult[]>([]);
  const [saves, setSaves] = useState<SaveInfo[] | null>(null);
  const [savesNote, setSavesNote] = useState<string | null>(null);
  const [gameNo, setGameNo] = useState(0);
  const [pauseNote, setPauseNote] = useState<string | null>(null);
  const pausedRef = useRef(true);
  const aloneRef = useRef(true);
  const youRef = useRef<string | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Felmeddelanden försvinner av sig själva efter en stund.
  useEffect(() => {
    if (!lastError) return;
    const t = setTimeout(() => setLastError(null), 3000);
    return () => clearTimeout(t);
  }, [lastError]);
  const joinRef = useRef<ClientMessage | null>(null);

  useEffect(() => {
    let retry = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const open = () => {
      setStatus("connecting");
      const ws = new WebSocket(SERVER_URL);
      wsRef.current = ws;
      // Händelser från en gammal socket (t.ex. efter React StrictMode eller återanslutning) ignoreras.
      const current = () => wsRef.current === ws;
      ws.onopen = () => {
        if (!current()) return;
        retry = 0;
        setStatus("open");
        // Återanslut till samma nation efter tapp.
        if (joinRef.current) ws.send(JSON.stringify(joinRef.current));
      };
      ws.onmessage = (ev) => {
        if (!current()) return;
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        switch (msg.type) {
          case "welcome":
            if (msg.replaced) {
              // Ett annat parti: glöm nationen (annars togs den tillbaka vid återanslutning) och loggen.
              joinRef.current = null;
              setLog([]);
              setDiploResults([]);
              setLastError(null);
              setSavesNote(null);
              setGameNo((n) => n + 1);
            }
            stateRef.current = msg.snapshot;
            setState(msg.snapshot);
            setDev(msg.dev ?? null);
            setMapId(msg.mapId);
            setYou(msg.you);
            youRef.current = msg.you?.nation ?? null;
            setPlayers(msg.players);
            aloneRef.current = msg.players.length <= 1;
            pausedRef.current = msg.paused;
            setPauseNote(null);
            setClock((c) => ({ ...c, speed: msg.speed, paused: msg.paused }));
            setScenarios({ current: msg.scenarioId ?? "", list: msg.scenarios ?? [] });
            break;
          case "patch":
          {
            const s = stateRef.current;
            if (!s) break;
            const next = applyPatch(s, msg);
            stateRef.current = next;
            setState(next);
            const me = youRef.current;
            if (me) {
              const reasons = pauseReasons(next, s, me, msg.events);
              const sound = soundFor(reasons);
              if (sound) playSound(sound);
              const why = aloneRef.current && !pausedRef.current ? wantedPause(reasons) : null;
              if (why) {
                pausedRef.current = true; // tills servern svarat
                ws.send(JSON.stringify({ type: "setPaused", paused: true }));
                setPauseNote(why);
              }
            }
            const results: DiploResult[] = [];
            for (const e of msg.events) {
              if (e.type === "diploAnswered" && e.request.from === me && e.request.kind !== "call") {
                results.push({ id: ++logSeq, kind: "answer", request: e.request, accepted: e.accepted, reasons: e.reasons, relationChange: e.relationChange, relation: e.relation });
              } else if (e.type === "influenced" && e.from === me) {
                results.push({ id: ++logSeq, kind: "influenced", to: e.to, change: e.change, relation: e.relation });
              } else if (e.type === "diploRequest" && e.request.from === me && e.request.kind !== "call" && next.humanNations.includes(e.request.to)) {
                results.push({ id: ++logSeq, kind: "sent", request: e.request });
              }
            }
            if (results.length) setDiploResults((r) => [...r, ...results]);
            const entries = msg.events
              .flatMap((e) => {
                const x = describe(next, s, youRef.current, e);
                return x ? [{ ...x, cat: categoryOf(e.type) }] : [];
              })
              .reverse();
            if (entries.length) setLog((l) => [...entries, ...l].slice(0, LOG_MAX));
            break;
          }
          case "clock":
            pausedRef.current = msg.paused;
            if (!msg.paused) setPauseNote(null);
            setClock({ speed: msg.speed, paused: msg.paused, pausedBy: msg.pausedBy });
            break;
          case "players":
            aloneRef.current = msg.players.length <= 1;
            setPlayers(msg.players);
            break;
          case "notice": {
            const s = stateRef.current;
            const text = msg.text;
            setLog((l) => [{ id: ++logSeq, tick: s?.tick ?? 0, text, tone: "info" as const }, ...l].slice(0, LOG_MAX));
            break;
          }
          case "saves":
            setSaves(msg.saves);
            setSavesNote(msg.note ?? null);
            break;
          case "saveFile":
            downloadText(`${msg.name}.json`, msg.data);
            break;
          case "chat":
            setChat((c) => [{ id: ++logSeq, tick: msg.tick, from: msg.from, nation: msg.nation, text: msg.text }, ...c].slice(0, LOG_MAX));
            break;
          case "orderRejected":
            setLastError(msg.reason);
            break;
          case "error":
            setLastError(msg.message);
            break;
        }
      };
      ws.onclose = () => {
        if (stopped || !current()) return;
        setStatus("closed");
        timer = setTimeout(open, Math.min(1000 * 2 ** retry++, 10_000));
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (msg.type === "join") joinRef.current = msg;
    setLastError(null);
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setLastError("Not connected to the server – retrying…");
  }, []);

  const dismissDiploResult = useCallback(() => setDiploResults((r) => r.slice(1)), []);
  return { dev, status, state, mapId, you, players, ...clock, pauseNote, lastError, log, chat, send, diploResults, dismissDiploResult, scenarios, saves, savesNote, gameNo };
}
