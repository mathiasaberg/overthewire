import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useEscape } from "./escape.js";
import { dateAt, researchSlots, type Order, type Speed, type UnitId } from "@otw/sim";
import { Alerts } from "./Alerts.js";
import { PAUSE_DEFAULT, PAUSE_KEY, PAUSE_TRIGGERS, type PauseTrigger } from "./autopause.js";
import { Flag } from "./Flag.js";
import { usePref } from "./prefs.js";
import { playSound, VOLUME_DEFAULT, VOLUME_KEY } from "./sound.js";
import { StatsPanel } from "./StatsPanel.js";
import { ArmiesPanel } from "./ArmiesPanel.js";
import { DiplomacyPanel, IncomingDiplo } from "./DiplomacyPanel.js";
import { DiploResultDialog, NationDialog, NationProvider } from "./NationDialog.js";
import { ResearchPanel } from "./ResearchPanel.js";
import { EventDialog } from "./EventDialog.js";
import { CrisisDialog } from "./CrisisDialog.js";
import { IncomingPeace, PeaceDialog } from "./PeaceDialog.js";
import { ProductionPanel } from "./ProductionPanel.js";
import { ResourceBar } from "./ResourceBar.js";
import { PoliticsPanel } from "./PoliticsPanel.js";
import { TradePanel } from "./TradePanel.js";
import { SavesDialog } from "./SavesDialog.js";
import { MapCanvas } from "./map/MapCanvas.js";
import { DEFAULT_POPUPS, LOG_CATEGORIES, useGame, type ChatEntry, type LogCategory, type LogEntry } from "./useGame.js";

export function App() {
  const game = useGame();
  const [name, setName] = useState("");
  const [joining, setJoining] = useState<string | null>(null);
  const [peaceWith, setPeaceWith] = useState<string | null>(null);
  // Diplomatifönstret för ett land (öppnas när man klickar på ett landsnamn).
  const [nationOpen, setNationOpen] = useState<string | null>(null);
  const [panel, setPanel] = useState<"production" | "trade" | "diplomacy" | "research" | "armies" | "politics" | "stats" | null>(null);
  // Valet på kartan (för Armies-fönstret) och begäran om att välja divisioner därifrån.
  const [selection, setSelection] = useState<UnitId[]>([]);
  const [help, setHelp] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  // Stora fönster: produktion, forskning, handel, diplomati och arméer fyller kartytan (sparas).
  const [bigPanels, setBigPanelsState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("otw.bigPanels") !== "0";
    } catch {
      return true;
    }
  });
  const setBigPanels = (on: boolean) => {
    setBigPanelsState(on);
    try {
      localStorage.setItem("otw.bigPanels", on ? "1" : "0");
    } catch {
      /* ignorera */
    }
  };
  const [selectRequest, setSelectRequest] = useState<{ ids: UnitId[]; n: number } | null>(null);
  const armiesOpen = panel === "armies";
  const prodOpen = panel === "production";
  const tradeOpen = panel === "trade";
  const diploOpen = panel === "diplomacy";
  const researchOpen = panel === "research";
  const { state, you, send } = game;
  // En sparfil har laddats: börja om i lobbyn utan öppna fönster.
  useEffect(() => {
    setJoining(null);
    setSavesOpen(false);
    setPanel(null);
    setHelp(false);
    setPeaceWith(null);
    setNationOpen(null);
    setSelection([]);
    setSelectRequest(null);
  }, [game.gameNo]);
  const closeSaves = useCallback(() => setSavesOpen(false), []);
  const savesDialog = savesOpen && (
    <SavesDialog
      saves={game.saves}
      note={game.savesNote}
      error={game.lastError}
      connected={game.status === "open"}
      nationName={(t) => state?.nations[t]?.name ?? t}
      scenarioName={(id) => game.scenarios.list.find((s) => s.id === id)?.name ?? SCENARIO_NAMES[id] ?? id}
      canSave={!!you}
      send={send}
      onClose={closeSaves}
    />
  );
  const togglePanel = (p: NonNullable<typeof panel>) => setPanel((o) => (o === p ? null : p));
  const onOrder = useCallback((order: Order) => send({ type: "order", order }), [send]);

  // Tangentbord: blanksteg = paus, 1–5 = hastighet (som i HoI2).
  const pausedRef = useRef(game.paused);
  pausedRef.current = game.paused;
  const joinedRef = useRef(false);
  joinedRef.current = !!you;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!joinedRef.current || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === " ") {
        e.preventDefault();
        send({ type: "setPaused", paused: !pausedRef.current });
      } else if (e.key === "p" || e.key === "P") {
        setPanel((o) => (o === "production" ? null : "production"));
      } else if (e.key === "t" || e.key === "T") {
        setPanel((o) => (o === "trade" ? null : "trade"));
      } else if (e.key === "f" || e.key === "F") {
        setPanel((o) => (o === "research" ? null : "research"));
      } else if (e.key === "o" || e.key === "O") {
        setPanel((o) => (o === "armies" ? null : "armies"));
      } else if (e.key === "n" || e.key === "N") {
        setPanel((o) => (o === "diplomacy" ? null : "diplomacy"));
      } else if (e.key === "u" || e.key === "U") {
        setPanel((o) => (o === "politics" ? null : "politics"));
      } else if (e.key === "k" || e.key === "K") {
        setPanel((o) => (o === "stats" ? null : "stats"));
      } else if (e.key === "Escape") {
        // Esc stänger alla fönster ovanpå kartan (kartans egna vyer och val stängs i MapCanvas).
        setPanel(null);
        setHelp(false);
        setSavesOpen(false);
        setPeaceWith(null);
        setNationOpen(null);
      } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
        send({ type: "setSpeed", speed: Number(e.key) as Speed });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [send]);

  if (!state) {
    return <div className="center">Connecting to server… ({game.status})</div>;
  }

  if (!you) {
    const taken = new Set(game.players.map((p) => p.nation));
    return (
      <div className="center join">
        <h1>Over the Wire</h1>
        {game.scenarios.list.length > 1 && (
          <div className="scenariopick" role="group" aria-label="Scenario">
            {game.scenarios.list.map((s) => (
              <button key={s.id} className={s.id === game.scenarios.current && state.tick === 0 ? "on" : ""} onClick={() => (s.id !== game.scenarios.current || state.tick > 0) && game.send({ type: "chooseScenario", scenario: s.id })} title={state.tick > 0 ? `New game from ${s.startDate}. The game in progress is saved first` : `Starts ${s.startDate}`}>
                {s.name}
                <span>{s.startDate}</span>
              </button>
            ))}
          </div>
        )}
        <button className="opensaves" onClick={() => setSavesOpen(true)}>
          Load a saved game…
        </button>
        {savesDialog}
        {state.tick > 0 && (
          <p className="inprogress">
            Game in progress: <strong>{longDate(state.startDate, state.tick)}</strong>
          </p>
        )}
        <p>Choose your nation</p>
        <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} />
        {(() => {
          const all = Object.values(state.nations);
          const button = (n: (typeof all)[number], small = false) => (
            <button
              key={n.tag}
              className={small ? "small" : ""}
              disabled={taken.has(n.tag) || state.capitulated.includes(n.tag)}
              style={{ borderColor: n.color }}
              onClick={() => {
                setJoining(n.name);
                game.send({ type: "join", nation: n.tag, name: name.trim() || "Player" });
              }}
            >
              <Flag state={state} tag={n.tag} size={small ? 11 : 16} /> {n.name}
              {taken.has(n.tag) ? " (taken)" : state.capitulated.includes(n.tag) ? " (defeated)" : ""}
              {n.dormant && <span className="dormantnote">{n.dormant}</span>}
            </button>
          );
          const others = all.filter((n) => !n.playable);
          return (
            <>
              <div className="nations">{all.filter((n) => n.playable).map((n) => button(n))}</div>
              {others.length > 0 && (
                <details className="others">
                  <summary>Other nations ({others.length}) – for testing</summary>
                  <div className="nations grid">{others.map((n) => button(n, true))}</div>
                </details>
              )}
            </>
          );
        })()}
        <p className="status">Nations without a player are controlled by the AI.</p>
        {joining && !game.lastError && <p>Joining as {joining}…</p>}
        {game.lastError && <p className="error">{game.lastError}</p>}
        <p className="status">Server: {game.status === "open" ? "connected" : game.status === "connecting" ? "connecting…" : "disconnected"}</p>
      </div>
    );
  }

  const enemies = state.wars.filter(([a, b]) => a === you.nation || b === you.nation).map(([a, b]) => (a === you.nation ? b : a));
  const hasEvent = state.pendingEvents.some((p) => p.nation === you.nation) || (state.commandCrises ?? []).some((c) => c.nation === you.nation);
  const hasRealEvent = state.pendingEvents.some((p) => p.nation === you.nation);
  return (
    <NationProvider value={setNationOpen}>
    <div className={`game${bigPanels ? " bigpanels" : ""}`}>
      {savesDialog}
      <header className="topbar">
        <GameMenu onSave={() => game.send({ type: "save" })} onSaves={() => setSavesOpen(true)} onHelp={() => setHelp(true)} bigPanels={bigPanels} onBigPanels={setBigPanels} dev={game.dev} onFog={(fog) => game.send({ type: "dev", fog })} />
        <span className="nation">
          <Flag state={state} tag={you.nation} size={16} />
          <strong>{state.nations[you.nation]?.name}</strong>
        </span>
        {game.dev && !game.dev.fog && (
          <button className="fogoff" onClick={() => game.send({ type: "dev", fog: true })} title="Developer tool: you see everything. Click to turn fog of war on again">
            Fog off
          </button>
        )}
        <nav className="menubar" aria-label="Game menu">
          <MenuItem active={prodOpen} onClick={() => togglePanel("production")} title="Production (P)">
            Production
            {(state.economy?.[you.nation]?.unused ?? 0) > 0.5 && <span className="idle" title="Industry is standing idle" />}
          </MenuItem>
          <MenuItem active={tradeOpen} onClick={() => togglePanel("trade")} title="Resources and trade (T)">
            Trade
            {((state.economy?.[you.nation]?.industryFactor ?? 1) < 0.999 || (state.economy?.[you.nation]?.oilFactor ?? 1) < 0.999 || (state.economy?.[you.nation]?.foodFactor ?? 1) < 0.999) && (
              <span className="idle short" title="Short of raw materials or food" />
            )}
          </MenuItem>
          <MenuItem active={researchOpen} onClick={() => togglePanel("research")} title="Research (F)">
            Research
            {state.research?.[you.nation] && state.research[you.nation]!.active.length < researchSlots(state, you.nation) && (
              <span className="idle short" title="A research slot is free" />
            )}
          </MenuItem>
          <MenuItem active={diploOpen} onClick={() => togglePanel("diplomacy")} title="Diplomacy (N)">
            Diplomacy
            {enemies.length > 0 && (
              <span className="warcount" title={`At war with ${enemies.map((t) => state.nations[t]?.name ?? t).sort().join(", ")}`}>
                ⚔ {enemies.length}
              </span>
            )}
            {(state.diploRequests ?? []).some((r) => r.to === you.nation) && <span className="idle short" title="A request is waiting for your answer" />}
          </MenuItem>
          <MenuItem active={panel === "politics"} onClick={() => togglePanel("politics")} title="Politics: government and domestic policy (U)">
            Politics
          </MenuItem>
          <MenuItem active={armiesOpen} onClick={() => togglePanel("armies")} title="Forces: armies, commanders, air wings and fleets (O)">
            Forces
          </MenuItem>
          <MenuItem active={panel === "stats"} onClick={() => togglePanel("stats")} title="Statistics over time (K)">
            Statistics
          </MenuItem>
        </nav>
        <Alerts state={state} you={you.nation} onPanel={(p) => setPanel(p)} onUnits={(ids) => (setPanel(null), setSelectRequest((q) => ({ ids, n: (q?.n ?? 0) + 1 })))} />
        <ResourceBar state={state} you={you.nation} onTrade={() => togglePanel("trade")} onProduction={() => togglePanel("production")} />
        <Clock
          date={dateAt(state.startDate, state.tick)}
          paused={game.paused}
          pausedBy={game.pausedBy}
          speed={game.speed as Speed}
          onPause={() => game.send({ type: "setPaused", paused: !game.paused })}
          onSpeed={(sp) => game.send({ type: "setSpeed", speed: sp })}
          connection={game.status}
        />
      </header>

      <div className="mainarea">
        {game.mapId && (
          <MapCanvas
            mapId={game.mapId}
            state={state}
            you={you.nation}
            onOrder={onOrder}
            onSelectionChange={setSelection}
            selectRequest={selectRequest}
          />
        )}
        <EventLog
          entries={game.log}
          chat={game.chat}
          tick={state.tick}
          startDate={state.startDate}
          flag={(t) => <Flag state={state} tag={t} />}
          multiplayer={game.players.length > 1}
          onChat={(text) => game.send({ type: "chat", text })}
          blocked={hasEvent}
        />
        <EventDialog state={state} you={you.nation} onOrder={onOrder} />
        {!hasRealEvent && <CrisisDialog state={state} you={you.nation} onOrder={onOrder} />}
        {help && <HelpPanel onClose={() => setHelp(false)} />}
        {!hasEvent && <IncomingPeace state={state} you={you.nation} onOrder={onOrder} />}
        {!hasEvent && !state.peaceOffers.some((o) => o.to === you.nation) && <IncomingDiplo state={state} you={you.nation} onOrder={onOrder} />}
        {prodOpen && <ProductionPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {researchOpen && <ResearchPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {diploOpen && <DiplomacyPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {nationOpen && state.nations[nationOpen] && (
          <NationDialog
            key={nationOpen}
            state={state}
            you={you.nation}
            target={nationOpen}
            onOrder={onOrder}
            onPeace={(t) => {
              setNationOpen(null);
              setPeaceWith(t);
            }}
            onClose={() => setNationOpen(null)}
          />
        )}
        {game.diploResults[0] && <DiploResultDialog key={game.diploResults[0].id} state={state} result={game.diploResults[0]} onClose={game.dismissDiploResult} />}
        {armiesOpen && (
          <ArmiesPanel
            state={state}
            you={you.nation}
            selection={selection}
            reveal={!!game.dev && !game.dev.fog}
            onOrder={onOrder}
            onSelect={(ids) => setSelectRequest((r) => ({ ids, n: (r?.n ?? 0) + 1 }))}
            onClose={() => setPanel(null)}
          />
        )}
        {tradeOpen && <TradePanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {panel === "stats" && <StatsPanel state={state} you={you.nation} reveal={!!game.dev && !game.dev.fog} onClose={() => setPanel(null)} />}
        {panel === "politics" && <PoliticsPanel state={state} you={you.nation} onOrder={onOrder} onClose={() => setPanel(null)} />}
        {peaceWith && enemies.includes(peaceWith) && (
          <PeaceDialog key={peaceWith} state={state} you={you.nation} target={peaceWith} onOrder={onOrder} onClose={() => setPeaceWith(null)} />
        )}
        {state.capitulated.includes(you.nation) && <div className="capitulated">{state.nations[you.nation]?.name} has capitulated.</div>}
        {/* Felmeddelandet ligger i kartytan (inte som egen rad i .game-rutnätet, där det tryckte ihop kartan så att den flimrade). */}
        {game.pauseNote && game.paused && (
          <div className="pausenote" role="status">
            <strong>Paused:</strong> {game.pauseNote}
            <button onClick={() => game.send({ type: "setPaused", paused: false })}>Resume</button>
          </div>
        )}
        {game.lastError && (
          <div className="toast" role="status">
            {game.lastError}
          </div>
        )}
      </div>
    </div>
    </NationProvider>
  );
}

/** En post i menyraden överst (som en vanlig fönstermeny). */
function MenuItem({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button className={`menuitem ${active ? "active" : ""}`} onClick={onClick} title={title} aria-pressed={active}>
      {children}
    </button>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SPEEDS: Speed[] = [1, 2, 3, 4, 5];

/**
 * Klockan: paus, hastighet (− och + eller klick på en av de fem staplarna) och datum.
 * Ersätter den gamla raden med fem hastighetsknappar.
 */
function Clock({
  date,
  paused,
  pausedBy,
  speed,
  onPause,
  onSpeed,
  connection,
}: {
  date: ReturnType<typeof dateAt>;
  paused: boolean;
  pausedBy: string[];
  speed: Speed;
  onPause: () => void;
  onSpeed: (s: Speed) => void;
  connection: string;
}) {
  const step = (d: number) => onSpeed(Math.max(1, Math.min(5, speed + d)) as Speed);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className={`clock ${paused ? "paused" : ""}`}>
      <button className="clockpause" onClick={onPause} title="Pause / resume (Space)" aria-label={paused ? "Resume" : "Pause"}>
        {paused ? "▶\uFE0E" : "❚❚"}
      </button>
      <div className="speedctl" title={paused && pausedBy.length ? `Paused by ${pausedBy.join(", ")}` : "Game speed (1–5)"}>
        <button className="speedstep" onClick={() => step(-1)} disabled={speed <= 1} aria-label="Slower">
          −
        </button>
        {/* Ett klick på rutan stegar 1 → 5 → 1 (bra på mobil där staplarna är små). */}
        <span className="speedlabel" onClick={() => onSpeed(((speed % 5) + 1) as Speed)}>
          <span className="speedtext">{paused ? "Paused" : `Speed ${speed}`}</span>
          <span className="pips">
            {SPEEDS.map((s) => (
              <span
                key={s}
                className={`pip ${s <= speed ? "on" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpeed(s);
                }}
                title={`Speed ${s} (${s})`}
              />
            ))}
          </span>
        </span>
        <button className="speedstep" onClick={() => step(1)} disabled={speed >= 5} aria-label="Faster">
          +
        </button>
      </div>
      <span className="date">
        <span className="day">
          {date.day} {MONTHS[date.month - 1]} {date.year}
        </span>{" "}
        <span className="time">{pad(date.hour)}:00</span>
      </span>
      <span className={`conn conn-${connection}`} title={`Connection: ${connection}`} />
    </div>
  );
}

/** Spelmenyn bakom en ikon längst till vänster: spara, kortkommandon och lämna spelet. */
function GameMenu({ onSave, onSaves, onHelp, bigPanels, onBigPanels, dev, onFog }: { dev: { fog: boolean } | null; onFog: (on: boolean) => void; onSave: () => void; onSaves: () => void; onHelp: () => void; bigPanels: boolean; onBigPanels: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [volume, setVolume] = usePref(VOLUME_KEY, VOLUME_DEFAULT);
  useEscape(open, closeMenu(setOpen));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div className="gamemenu" ref={ref}>
      <button className={`menuicon ${open ? "active" : ""}`} onClick={() => setOpen((o) => !o)} aria-label="Game menu" aria-expanded={open} title="Game menu">
        <span />
        <span />
        <span />
      </button>
      {open && (
        <div className="menudrop" role="menu">
          <button role="menuitem" onClick={() => (onSave(), setOpen(false))}>
            Save game
          </button>
          <button role="menuitem" onClick={() => (onSaves(), setOpen(false))} title="Load, name, download or add saved games">
            Saved games…
          </button>
          <button role="menuitemcheckbox" aria-checked={bigPanels} onClick={() => (onBigPanels(!bigPanels), setOpen(false))} title="Production, research, trade, diplomacy and forces fill the map area">
            {bigPanels ? "✓ " : ""}Large windows
          </button>
          {dev && (
            <button role="menuitemcheckbox" aria-checked={dev.fog} onClick={() => (onFog(!dev.fog), setOpen(false))} title="Developer tool: see every nation's forces, economy and research. Only when you play alone">
              {dev.fog ? "✓ " : ""}Fog of war (dev)
            </button>
          )}
          <label className="volume">
            Sound {volume === 0 ? "off" : `${volume}%`}
            <input type="range" min={0} max={100} step={10} value={volume} onChange={(e) => setVolume(Number(e.target.value))} onPointerUp={() => playSound("done")} aria-label="Sound volume" />
          </label>
          <button role="menuitem" onClick={() => (onHelp(), setOpen(false))}>
            Keyboard shortcuts
          </button>
          <button role="menuitem" onClick={() => window.location.reload()} title="Leave the game and choose a nation again (the game keeps running on the server)">
            Leave game
          </button>
        </div>
      )}
    </div>
  );
}

/** Kortkommandona (från spelmenyn). */
function HelpPanel({ onClose }: { onClose: () => void }) {
  return (
        <div className="prodpanel helppanel" role="dialog" aria-label="Keyboard shortcuts">
          <button className="closex" onClick={onClose} aria-label="Close">
            ×
          </button>
          <h2>Keyboard shortcuts</h2>
          <dl className="keys">
            {SHORTCUTS.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Space", "Pause / resume"],
  ["1–5", "Game speed"],
  ["P · T · F · N · O · U · K", "Production · Trade · Research · Diplomacy · Forces · Politics · Statistics"],
  ["V · R · G · B · L · E", "Supply · Resources · Factions · Naval · Air · Weather map"],
  ["M", "Move the selected divisions"],
  ["H", "Halt"],
  ["I", "Details for the selected unit"],
  ["Tab / Shift+Tab", "Next / previous division in the stack"],
  ["Shift+drag", "Select with a box (divisions, fleets or air wings)"],
  ["Right-click", "Move, attack or rebase"],
  ["W A S D / arrows", "Pan the map"],
  ["Esc", "Close all windows / deselect"],
];

/**
 * Loggen: de senaste händelserna syns uppe till vänster och tonar ner. Klick öppnar ett
 * scrollbart fönster med hela loggen (de senaste 300) och en flik för chatt mellan spelarna.
 */
function EventLog({
  entries,
  chat,
  tick,
  startDate,
  flag,
  multiplayer,
  onChat,
  blocked,
}: {
  entries: LogEntry[];
  chat: ChatEntry[];
  tick: number;
  startDate: string;
  flag: (tag: string) => ReactNode;
  multiplayer: boolean;
  onChat: (text: string) => void;
  /** Ett event eller en kris visas: popuperna väntar tills den är besvarad. */
  blocked?: boolean;
}) {
  // Loggen ligger dockad längst ned på kartan; minimerad visar den bara senaste händelsen.
  const [open, setOpenRaw] = useState(() => {
    try {
      return localStorage.getItem("otw.logOpen") !== "0";
    } catch {
      return true;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    try {
      localStorage.setItem("otw.logOpen", v ? "1" : "0");
    } catch {
      /* privat läge */
    }
  };
  const [pauseOn, setPauseOn] = usePref<PauseTrigger[]>(PAUSE_KEY, PAUSE_DEFAULT);
  const [tab, setTab] = useState<"events" | "chat" | "popups">("events");
  // Dubbelklick på loggen gör den 50 % högre, och tillbaka (sparas).
  const [tall, setTallRaw] = useState(() => {
    try {
      return localStorage.getItem("otw.logTall") === "1";
    } catch {
      return false;
    }
  });
  const toggleTall = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button, input, select, textarea, label, form")) return;
    window.getSelection()?.removeAllRanges();
    setTallRaw((t) => {
      try {
        localStorage.setItem("otw.logTall", t ? "0" : "1");
      } catch {
        /* privat läge */
      }
      return !t;
    });
  };
  // Vilka typer av händelser som också visas som popup (sparas i webbläsaren).
  const [popupCats, setPopupCats] = useState<LogCategory[]>(() => {
    try {
      // Ny nyckel 2026-12-27: popuperna blev dialoger och standard blev "bara loggen".
      const v = JSON.parse(localStorage.getItem("otw.logPopups2") ?? "null");
      return Array.isArray(v) ? v : DEFAULT_POPUPS;
    } catch {
      return DEFAULT_POPUPS;
    }
  });
  const togglePopup = (c: LogCategory) =>
    setPopupCats((cur) => {
      const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c];
      try {
        localStorage.setItem("otw.logPopups2", JSON.stringify(next));
      } catch {
        /* privat läge: valet gäller bara den här sessionen */
      }
      return next;
    });
  // Popups: nya poster av de valda typerna visas som eventdialoger med OK, en i taget (kö).
  const [popups, setPopups] = useState<LogEntry[]>([]);
  const lastSeen = useRef<number>(entries[0]?.id ?? 0);
  useEffect(() => {
    const fresh = entries.filter((e) => e.id > lastSeen.current && e.cat && popupCats.includes(e.cat));
    if (entries[0]) lastSeen.current = Math.max(lastSeen.current, entries[0].id);
    if (fresh.length === 0) return;
    setPopups((p) => [...p, ...fresh.reverse()].slice(-50));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);
  const first = popups[0];
  const catName = (c?: LogCategory) => LOG_CATEGORIES.find((x) => x.id === c)?.name ?? "Event";
  const popupView = first && !blocked && (
    <div className={`eventdialog lognotice ${first.tone}`} role="dialog" aria-label={catName(first.cat)}>
      <h2>{catName(first.cat)}</h2>
      <p className="lognoticedate">{shortDate(startDate, first.tick)}</p>
      <p>{first.text}</p>
      <div className="lognoticebuttons">
        <button className="primary" autoFocus onClick={() => setPopups((p) => p.slice(1))}>
          OK
        </button>
        {popups.length > 1 && (
          <button onClick={() => setPopups([])} title="Close all waiting popups (they stay in the log)">
            Dismiss all ({popups.length})
          </button>
        )}
      </div>
      <p className="eventfoot">
        Shown because “{catName(first.cat)}” is ticked under Alerts in the log.
      </p>
    </div>
  );
  const [text, setText] = useState("");
  const [seenChat, setSeenChat] = useState(0);
  const unread = open && tab === "chat" ? 0 : chat.filter((c) => c.id > seenChat).length;
  useEffect(() => {
    if (open && tab === "chat" && chat[0]) setSeenChat(chat[0].id);
  }, [open, tab, chat]);
  // Olästa händelser: nya poster sedan fliken senast var öppen (räknas inte vid start).
  const [seenEvent, setSeenEvent] = useState(() => entries[0]?.id ?? 0);
  const unreadEvents = open && tab === "events" ? 0 : entries.filter((e) => e.id > seenEvent).length;
  useEffect(() => {
    if (open && tab === "events" && entries[0]) setSeenEvent(entries[0].id);
  }, [open, tab, entries]);
  const badge = (n: number, label: string) =>
    n > 0 ? (
      <span className="logbadge" aria-label={`${n} new ${label}`}>
        {n > 99 ? "99+" : n}
      </span>
    ) : null;
  const send = () => {
    const t = text.trim();
    if (!t) return;
    onChat(t);
    setText("");
  };
  const latest = entries[0];
  return (
    <>
    {popupView}
    <div className="logdockwrap">
    <div className={`logdock${open ? "" : " min"}${tall ? " tall" : ""}`} role="region" aria-label="Log" onDoubleClick={open ? toggleTall : undefined} title={open ? "Double-click to make the log taller or shorter" : undefined}>
      <div className="logtabs">
        <button className={tab === "events" && open ? "active" : ""} onClick={() => (setTab("events"), setOpen(true))}>
          Events{badge(unreadEvents, "events")}
        </button>
        <button className={tab === "chat" && open ? "active" : ""} onClick={() => (setTab("chat"), setOpen(true))}>
          Chat{badge(unread, "messages")}
        </button>
        <button className={tab === "popups" && open ? "active" : ""} onClick={() => (setTab("popups"), setOpen(true))} title="Choose which events pop up as a dialog or pause the game">
          Alerts
        </button>
        {!open && latest && (
          <span className={`logpeek ${latest.tone}`} onClick={() => (setOpen(true), setTab("events"))} title="Show the log">
            <span className="logdate">{shortDate(startDate, latest.tick)}</span> {latest.text}
          </span>
        )}
        <button className="logmin" onClick={() => setOpen(!open)} aria-label={open ? "Minimize the log" : "Show the log"} title={open ? "Minimize the log" : "Show the log"}>
          {open ? "▾" : "▴"}
        </button>
      </div>
      {!open ? null : tab === "popups" ? (
        <div className="loglist alertprefs">
          <section>
          <p className="prodnote">Pause the game when…{multiplayer ? " (only when you play alone)" : ""}</p>
          {PAUSE_TRIGGERS.map((c) => (
            <label key={c.id} className="popupcat">
              <input type="checkbox" checked={pauseOn.includes(c.id)} onChange={() => setPauseOn(pauseOn.includes(c.id) ? pauseOn.filter((p) => p !== c.id) : [...pauseOn, c.id])} /> {c.name}
            </label>
          ))}
          </section>
          <section>
          <p className="prodnote">Everything goes to the log. Ticked kinds of events also pop up as a dialog that you close with OK.</p>
          {LOG_CATEGORIES.map((c) => (
            <label key={c.id} className="popupcat">
              <input type="checkbox" checked={popupCats.includes(c.id)} onChange={() => togglePopup(c.id)} /> {c.name}
            </label>
          ))}
          </section>
        </div>
      ) : tab === "events" ? (
        <div className="loglist">
          {entries.length === 0 && <p className="prodnote">Nothing has happened yet.</p>}
          {entries.map((e) => (
            <div key={e.id} className={`logentry ${e.tone}`}>
              <span className="logdate">{shortDate(startDate, e.tick)}</span> {e.text}
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="loglist">
            {chat.length === 0 && <p className="prodnote">{multiplayer ? "No messages yet." : "Chat with the other players here once they have joined."}</p>}
            {chat.map((c) => (
              <div key={c.id} className="logentry chatline">
                <span className="logdate">{shortDate(startDate, c.tick)}</span> {flag(c.nation)}{" "}
                <strong>{c.from}</strong>: {c.text}
              </div>
            ))}
          </div>
          <form
            className="chatform"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Message to all players" aria-label="Chat message" />
            <button type="submit" disabled={!text.trim()}>
              Send
            </button>
          </form>
        </>
      )}
    </div>
    </div>
    </>
  );
}

/** Scenarionamn när lobbyns lista inte finns (den skickas bara dit). */
const SCENARIO_NAMES: Record<string, string> = { world_1939: "World 1939", world_1936: "World 1936" };

function longDate(startDate: string, tick: number) {
  const d = dateAt(startDate, tick);
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
}

function shortDate(startDate: string, tick: number) {
  const d = dateAt(startDate, tick);
  return `${d.day}/${d.month} ${String(d.hour).padStart(2, "0")}:00`;
}

/** Stabil stängfunktion för useEscape (setOpen ändras aldrig). */
const closers = new WeakMap<object, () => void>();
function closeMenu(setOpen: (v: boolean) => void): () => void {
  let c = closers.get(setOpen);
  if (!c) closers.set(setOpen, (c = () => setOpen(false)));
  return c;
}
