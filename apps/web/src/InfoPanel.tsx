import { GenBadge } from "./generation.js";
import { NationLink } from "./NationDialog.js";
import { ArrivalPicker, tickLabel, type Arrival } from "./arrival.js";
import { formations } from "./armySelect.js";
import { SYMBOL_NAMES, symbolOf, WeatherIcon } from "./weatherSymbols.js";
import { brigadeModelLabel, unitModelLabel, modelOf, nationModel, canCommand, daylight, lightName, DISMANTLE_DAYS, distanceKm, evacuable, evacuationBlocker, evacuationReadiness, gaugeMismatch, MIN_EVACUATION, partners, railCapacity, railUsed, recallBlocker, RESTART_DAYS,
  CLIMATE_NAMES,
  GROUND_NAMES,
  groundAt,
  groundOf,
  weatherAt,
  allied,
  armyOf,
  autoArmyName,
  availableLeaders,
  COMMAND_LIMIT,
  leaderArmy,
  leaderRank,
  rankTitle,
  TRAIT_INFO,
  type Army,
  isAirborne,
  freeTransports,
  DROP_READY,
  fleetCapacity,
  atWar,
  condition,
  industryShare,
  isAnnexed,
  RESOURCE_NAMES,
  RESOURCES,
  statsOf,
  supplyAt,
  overseasArea,
  overseasFactor,
  TERRAIN_DEFENSE,
  victoryPointsOf,
  buildingBlocker,
  FORT_DEFENSE,
  itemCost,
  MAX_FORT,
  type BuildingKind,
  warBlocker,
  type GameState,
  type NationTag,
  type Order,
  type Unit,
  type UnitId,
} from "@otw/sim";
import { Fragment, useEffect, useMemo, useState } from "react";
import { warNote } from "./DiplomacyPanel.js";
import { ResourceIcon, SymbolIcon, TERRAIN_NAMES } from "./map/MapCanvas.js";
import { knownTo, supplyText, unitStatus } from "./status.js";
import { CommandLine, Meter, ModelLine } from "./UnitView.js";
import { stackOrder } from "./map/counters.js";

/*
 * Sidopanelen till vänster (som i HoI2): visar de valda divisionerna eller den valda provinsen.
 * På en smal skärm blir den ett fällbart blad längst ner i stället (se .sidepanel i styles.css).
 */

const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (v: number) => `${Math.round(v * 100)}%`;

function Flag({ state, tag }: { state: GameState; tag: NationTag }) {
  return <span className="sideflag" style={{ background: state.nations[tag]?.color ?? "#777" }} />;
}

/** Snabbvy för en division: mätare och de viktigaste stridsvärdena. Fördjupning via ⓘ. */
function UnitCard({ state, you, unit, onDetails }: { state: GameState; you: NationTag; unit: Unit; onDetails: (id: UnitId) => void }) {
  const t = statsOf(state, unit);
  const type = state.unitTypes[unit.type];
  const brigade = unit.brigade ? state.brigadeTypes?.[unit.brigade] : undefined;
  const own = canCommand(state, you, unit.owner);
  const supply = supplyAt(state, unit);
  const status = unitStatus(state, unit);
  const stats: [string, string, string][] = [
    ["Soft attack", r1(t.softAttack).toString(), "Firepower against soft targets (infantry, cavalry)"],
    ["Hard attack", r1(t.hardAttack).toString(), "Firepower against hard targets (armour)"],
    ["Defence", r1(t.defense).toString(), "Reduces losses when defending"],
    ["Toughness", r1(t.toughness).toString(), "Reduces losses when attacking"],
    ["Softness", pct(t.softness), "Share of the division that is a soft target"],
    ["Speed", `${r1(t.speed)} km/h`, "On plains with full infrastructure"],
    ["Morale", `×${r1(t.morale ?? 1)}`, "How fast organisation recovers"],
    ["Readiness", pct(condition(state, unit)), "Strength × organisation × supply × quality × experience"],
  ];
  return (
    <div className="unitcard">
      <div className="unitcardhead">
        <SymbolIcon symbol={t.symbol} color={state.nations[unit.owner]?.color ?? "#777"} />
        <div>
          <div className="ucname">{unit.name}</div>
          <div className="ucsub">
            {type?.name ?? unit.type}
            {brigade && <> · +{brigadeModelLabel(state, unit.owner, brigade.id) ?? brigade.name}</>}
          </div>
          {unit.lentFrom && <div className="ucsub dim">Expeditionary force from {state.nations[unit.lentFrom]?.name ?? unit.lentFrom}</div>}
          {unit.owner !== you && state.militaryControl?.[unit.owner] === you && <div className="ucsub dim">Under our military control</div>}
          <ModelLine state={state} owner={unit.owner} x={unit} you={you} />
        </div>
        <button className="chipinfo big" onClick={() => onDetails(unit.id)} title="All combat values (I)" aria-label={`Details for ${unit.name}`}>
          i
        </button>
      </div>
      {(own || status.activity === "attacking" || status.activity === "defending") && (
        <div className={`ucstatus st-${status.activity}`}>
          {status.text}
          {own && supplyText(state, unit) && <span className={supply <= 0 ? "nosupply" : "lowsupply"}> · {supplyText(state, unit)}</span>}
        </div>
      )}
      {own && <CommandLine state={state} unit={unit} />}
      <div className="unitmeters">
        <Meter label="Strength" value={unit.strength / 100} text={`${Math.round(unit.strength)}%`} />
        <Meter label="Organisation" value={unit.org / t.maxOrg} text={`${Math.round(unit.org)}/${Math.round(t.maxOrg)}`} />
        <Meter label="Experience" value={(unit.experience ?? 0) / 100} text={`${Math.round(unit.experience ?? 0)}`} />
        <Meter label="Entrenchment" value={unit.entrench ?? 0} text={pct(unit.entrench ?? 0)} />
        {own && <Meter label="Supply" value={supply} text={pct(supply)} />}
      </div>
      <dl className="sidestats">
        {stats.map(([k, v, help]) => (
          <div key={k} title={help}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Lastning: valda egna divisioner i en hamn där en egen flotta med lediga transporter ligger. */
function EmbarkButton({ state, you, units, onOrder }: { state: GameState; you: NationTag; units: Unit[]; onOrder: (o: Order) => void }) {
  const own = units.filter((u) => canCommand(state, you, u.owner) && !u.landing);
  if (own.length === 0 || new Set(own.map((u) => u.location)).size !== 1) return null;
  const port = own[0]!.location;
  const fleets = Object.values(state.fleets ?? {})
    .filter((f) => canCommand(state, you, f.owner) && fleetCapacity(state, f) > 0 && (f.location === port || (f.path.length === 0 && !!state.seaZones?.[f.location]?.coasts.includes(port))))
    .sort((a, b) => fleetCapacity(state, b) - (b.cargo?.length ?? 0) - (fleetCapacity(state, a) - (a.cargo?.length ?? 0)));
  const f = fleets[0];
  if (!f) return null;
  const room = fleetCapacity(state, f) - (f.cargo?.length ?? 0);
  const blocked = room <= 0 ? "The transports are full" : own.length > room ? `Room for ${room} more division${room === 1 ? "" : "s"}` : undefined;
  return (
    <button
      disabled={!!blocked}
      title={blocked ?? `Take the selected divisions aboard ${f.name} (${room} free)${f.location === port ? "" : ". From an open beach they lose half their organisation and some equipment"}`}
      onClick={() => onOrder({ type: "embark", fleetId: f.id, unitIds: own.map((u) => u.id) })}
    >
      {f.location === port ? "Embark" : "Evacuate"}
    </button>
  );
}

/** Fallskärmshopp: valda egna fallskärmsdivisioner på en flygbas med lediga transportplan. */
function ParadropButton({
  state,
  you,
  units,
  onOrder,
  onPickTarget,
}: {
  state: GameState;
  you: NationTag;
  units: Unit[];
  onOrder: (o: Order) => void;
  onPickTarget?: (cb: (place: string) => void, label: string) => void;
}) {
  const para = units.filter((u) => canCommand(state, you, u.owner) && isAirborne(state, u) && !u.airdrop);
  if (!onPickTarget || para.length === 0) return null;
  const at = para[0]!.location;
  const base = state.provinces[at];
  let blocked: string | undefined;
  if (!base?.airBase) blocked = "Paratroopers jump from an air base with transport planes";
  else if (freeTransports(state, para[0]!).length < para.length) blocked = `Not enough transport planes ready in ${base.name} (one wing per division)`;
  else if (para.some((u) => u.org < (state.unitTypes[u.type]?.maxOrg ?? 60) * DROP_READY)) blocked = "The division must recover its organisation first";
  else if (new Set(para.map((u) => u.location)).size > 1) blocked = "Select paratroopers at one air base";
  return (
    <button
      disabled={!!blocked}
      title={blocked ?? "Drop the paratroopers on a province without enemy troops within the transport planes' range"}
      onClick={() =>
        onPickTarget((place) => {
          // Servern prövar varje hopp (paradropBlocker) och svarar med orsaken om det inte går.
          for (const u of para) onOrder({ type: "paradrop", unitId: u.id, target: place });
        }, "the province to drop the paratroopers on")
      }
    >
      Paradrop…
    </button>
  );
}

/**
 * Expeditionsstyrkor: låna ut de valda egna divisionerna till en allierad, eller kalla hem
 * divisioner som vi lånat ut (de ägs då av mottagaren).
 */
function LendPicker({ state, you, units, onOrder }: { state: GameState; you: NationTag; units: Unit[]; onOrder: (o: Order) => void }) {
  const own = units.filter((u) => u.owner === you && !u.lentFrom);
  const lent = units.filter((u) => u.lentFrom === you);
  const allies = Object.keys(state.nations)
    .filter((t) => t !== you && !state.capitulated.includes(t) && partners(state, you, t))
    .sort((a, b) => (state.nations[a]?.name ?? a).localeCompare(state.nations[b]?.name ?? b));
  if (lent.length > 0) {
    const err = recallBlocker(state, you, lent.map((u) => u.id));
    return (
      <div className="lendpicker">
        <button className="small" disabled={!!err} title={err ?? "They return to our command where they stand"} onClick={() => onOrder({ type: "recallUnits", unitIds: lent.map((u) => u.id) })}>
          Recall {lent.length === 1 ? lent[0]!.name : `${lent.length} divisions`}
        </button>
      </div>
    );
  }
  if (own.length === 0 || allies.length === 0) return null;
  const lend = (to: string) => {
    if (!to) return;
    // Felet (t.ex. en division i strid) kommer tillbaka från servern som ett meddelande.
    onOrder({ type: "lendUnits", to, unitIds: own.map((u) => u.id) });
  };
  return (
    <label className="armypicker" title="Expeditionary force: the ally commands, supplies and reinforces the divisions until we recall them">
      <span>Lend to</span>
      <select value="" onChange={(e) => lend(e.target.value)}>
        <option value="">Choose an ally…</option>
        {allies.map((t) => (
          <option key={t} value={t}>
            {state.nations[t]?.name ?? t}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Strategisk omgruppering: välj en egen provins, divisionerna åker tåg dit. */
function RailButton({ state, you, units, onOrder, onPickTarget }: { state: GameState; you: NationTag; units: Unit[]; onOrder: (o: Order) => void; onPickTarget?: (cb: (place: string) => void, label: string) => void }) {
  const own = units.filter((u) => canCommand(state, you, u.owner) && !u.landing && !u.airdrop);
  if (!onPickTarget || own.length === 0) return null;
  const owner = own[0]!.owner;
  const cap = railCapacity(state, owner), used = railUsed(state, owner);
  return (
    <button
      title={`Strategic redeployment: the divisions load (1 day), travel off the map through friendly territory and unload (1 day). Rail capacity ${used} / ${cap}; others wait for a train. Ctrl + right-click (Alt/Option + right-click on a Mac) also orders it.`}
      onClick={() =>
        onPickTarget((place) => {
          for (const u of own) onOrder({ type: "railMove", unitId: u.id, target: place });
        }, "the destination for the redeployment by rail (a province you control)")
      }
    >
      By rail…
    </button>
  );
}

/** Armén de valda divisionerna utgör: alla egna valda i samma armé, och alla arméns divisioner på de valda platserna valda. */
function selectedArmy(state: GameState, you: NationTag, units: Unit[]): { army: Army; whole: boolean } | null {
  const own = units.filter((u) => canCommand(state, you, u.owner));
  if (own.length === 0 || own.length !== units.length) return null;
  const a = armyOf(state, own[0]!.id);
  if (!a || own.some((u) => armyOf(state, u.id)?.id !== a.id)) return null;
  const locs = new Set(own.map((u) => u.location));
  const here = a.units.filter((id) => state.units[id] && locs.has(state.units[id]!.location));
  return { army: a, whole: here.length === own.length };
}

/**
 * Armén som en enhet (som HoI2): namn, befälhavare med val, befälsgräns och bonus, och
 * hantering – slå ihop de valda, dela av de valda eller upplös armén.
 */
function ArmyBlock({ state, you, units, onOrder, onSelectMany }: { state: GameState; you: NationTag; units: Unit[]; onOrder: (o: Order) => void; onSelectMany?: (ids: UnitId[]) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  // Delning: bocka för de divisioner som ska lämna armén.
  const [splitting, setSplitting] = useState<UnitId[] | null>(null);
  const own = units.filter((u) => canCommand(state, you, u.owner));
  if (own.length === 0) return null;
  const sel = selectedArmy(state, you, units);
  const unitIds = own.map((u) => u.id);
  // Merge: flera valda som inte redan är en och samma armé. Den största armén bland dem tar emot resten.
  const groups = new Map<string, number>();
  for (const u of own) {
    const a = armyOf(state, u.id)?.id ?? "";
    groups.set(a, (groups.get(a) ?? 0) + 1);
  }
  // Bara divisioner i samma provins kan slås ihop (en armé står i en provins).
  const canMerge = own.length > 1 && (groups.size > 1 || groups.has("")) && new Set(own.map((u) => u.location)).size === 1;
  const target = [...groups].filter(([a]) => a).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  // En ensam division med egen chef är ingen armé att gå med i: då bildas en ny formation.
  const targetArmy = target && (state.armies?.[target]?.units.length ?? 0) > 1 ? state.armies?.[target] : undefined;
  const merge = canMerge && (
    <button
      className="small"
      title={targetArmy ? `Put all selected divisions in ${targetArmy.name}` : `Merge the selected divisions into a new ${autoArmyName(state, own[0]!.owner, own.length).replace(/^\S+ /, "").toLowerCase()} – it gets a name automatically`}
      onClick={() => (targetArmy ? onOrder({ type: "addToArmy", armyId: targetArmy.id, unitIds }) : onOrder({ type: "createArmy", name: "", unitIds }))}
    >
      {targetArmy ? `Merge into ${targetArmy.name}` : "Merge"}
    </button>
  );
  if (!sel) return merge ? <div className="sideactions armyactions">{merge}</div> : null;

  const a = sel.army;
  const all = a.units.filter((id) => state.units[id]);
  const l = a.leader ? state.leaders?.[a.leader] : undefined;
  const limit = l ? COMMAND_LIMIT[leaderRank(state, l)] : null;
  const bonus = l ? Math.round(5 * l.skill * Math.min(1, (limit ?? 1) / Math.max(1, all.length))) : 0;
  const generals = availableLeaders(state, a.owner);
  if (!sel.whole) {
    // En del av armén vald: dela av, eller välj hela armén igen.
    return (
      <div className="sideactions armyactions">
        <span className="armypart">
          Part of <strong>{a.name}</strong>
        </span>
        {onSelectMany && (
          <button className="small" onClick={() => onSelectMany(all)} title={`Select all ${all.length} divisions of ${a.name}`}>
            Select army
          </button>
        )}
        <button
          className="small"
          title={own.length > 1 ? `Detach the selected divisions from ${a.name} as a new formation` : `Detach the division from ${a.name}`}
          onClick={() => onOrder(own.length > 1 ? { type: "createArmy", name: "", unitIds } : { type: "removeFromArmy", unitIds })}
        >
          Split off
        </button>
      </div>
    );
  }
  return (
    <div className="armyblock" style={{ borderLeftColor: state.nations[a.owner]?.color ?? "#777" }}>
      <div className="armyblockhead">
        {renaming !== null ? (
          <input
            className="armyname"
            autoFocus
            value={renaming}
            maxLength={40}
            onChange={(e) => setRenaming(e.target.value)}
            onBlur={() => {
              if (renaming.trim() && renaming !== a.name) onOrder({ type: "renameArmy", armyId: a.id, name: renaming });
              setRenaming(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(null);
            }}
          />
        ) : (
          <strong className="armyblockname" onClick={() => setRenaming(a.name)} title="Click to rename">
            {a.name} <span className="pencil">✎</span>
          </strong>
        )}
        <span className={limit !== null && all.length > limit ? "warn" : "dim"} title={limit !== null ? `The commander leads up to ${limit} divisions at full effect` : "No commander"}>
          {all.length} div{limit !== null ? ` / ${limit}` : ""}
        </span>
      </div>
      {l ? (
        <div className="armycommander" title={l.traits.map((t) => `${TRAIT_INFO[t].name}: ${TRAIT_INFO[t].text}`).join("\n") || undefined}>
          <span>{rankTitle(state, l)}</span> <strong>{l.name}</strong> <span className="stars">{"★".repeat(l.skill)}<span className="dim">{"★".repeat(5 - l.skill)}</span></span>
          <span className="good"> +{bonus}%</span>
          {l.traits.length > 0 && <div className="dim">{l.traits.map((t) => TRAIT_INFO[t].name).join(", ")}</div>}
        </div>
      ) : (
        <div className="armycommander dim">No commander – it fights without a general's bonus.</div>
      )}
      <label className="armypicker" style={{ padding: 0 }}>
        <span>Commander</span>
        <select value={l?.id ?? ""} onChange={(e) => onOrder({ type: "setArmyLeader", armyId: a.id, leaderId: e.target.value || null })}>
          <option value="">No commander</option>
          {generals.map((g) => {
            const busy = leaderArmy(state, g.id);
            return (
              <option key={g.id} value={g.id}>
                {g.name} – {rankTitle(state, g)}, {"★".repeat(g.skill)}
                {busy && busy.id !== a.id ? ` (leads ${busy.name})` : ""}
              </option>
            );
          })}
        </select>
      </label>
      {splitting ? (
        <div className="armysplit">
          <p className="sidenote">Tick the divisions that leave {a.name}:</p>
          {all.map((id) => {
            const u = state.units[id]!;
            return (
              <label key={id} className="armysplitrow">
                <input type="checkbox" checked={splitting.includes(id)} onChange={(e) => setSplitting(e.target.checked ? [...splitting, id] : splitting.filter((x) => x !== id))} />
                {u.name}
              </label>
            );
          })}
          <div className="armyactions">
            <button
              className="small primary"
              disabled={splitting.length === 0 || splitting.length === all.length}
              title={splitting.length > 1 ? "The ticked divisions form a new formation with a name of its own" : "The ticked division leaves the army"}
              onClick={() => {
                onOrder(splitting.length > 1 ? { type: "createArmy", name: "", unitIds: splitting } : { type: "removeFromArmy", unitIds: splitting });
                setSplitting(null);
              }}
            >
              Split off {splitting.length || ""}
            </button>
            <button className="small" onClick={() => setSplitting(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="armyactions">
          {merge}
          {all.length > 1 && (
            <button className="small" onClick={() => setSplitting([])} title="Choose divisions to detach from the army">
              Split…
            </button>
          )}
          <button className="small" onClick={() => onOrder({ type: "disbandArmy", armyId: a.id })} title="Dissolve the army: the divisions stay where they are, without army or commander">
            Dissolve
          </button>
        </div>
      )}
      <p className="sidenote">The army moves as one: every step together, at the pace of its slowest division.</p>
    </div>
  );
}

/** Det man ser av främmande divisioner: nation och typer med antal. */
function ForeignUnits({ state, units }: { state: GameState; units: Unit[] }) {
  const types = new Map<string, number>();
  for (const u of units) types.set(u.type, (types.get(u.type) ?? 0) + 1);
  const owners = [...new Set(units.map((u) => u.owner))];
  return (
    <>
      <h4>Sighted · {owners.map((o) => state.nations[o]?.name ?? o).join(", ")}</h4>
      <ul className="foreignships">
        {[...types].map(([t, n]) => (
          <li key={t}>
            <SymbolIcon symbol={state.unitTypes[t]?.symbol ?? "infantry"} color={state.nations[owners[0]!]?.color ?? "#777"} /> {n} × {state.unitTypes[t]?.name ?? t}
          </li>
        ))}
      </ul>
      <p className="sidehint">Names, strength, organisation and values of foreign troops are not known.</p>
    </>
  );
}

/** Summering för flera divisioner: sammanlagd eldkraft och svagaste länken. */
function GroupSummary({ state, units }: { state: GameState; units: Unit[] }) {
  let sa = 0,
    ha = 0,
    def = 0,
    str = 0,
    org = 0,
    speed = Infinity;
  for (const u of units) {
    const t = statsOf(state, u);
    const f = u.strength / 100;
    sa += t.softAttack * f;
    ha += t.hardAttack * f;
    def += t.defense * f;
    str += u.strength;
    org += u.org / t.maxOrg;
    speed = Math.min(speed, t.speed);
  }
  const n = Math.max(1, units.length);
  return (
    <dl className="sidestats">
      <div title="Sum over the selected divisions, scaled by strength">
        <dt>Soft attack</dt>
        <dd>{r1(sa)}</dd>
      </div>
      <div title="Sum over the selected divisions, scaled by strength">
        <dt>Hard attack</dt>
        <dd>{r1(ha)}</dd>
      </div>
      <div title="Sum over the selected divisions, scaled by strength">
        <dt>Defence</dt>
        <dd>{r1(def)}</dd>
      </div>
      <div title="The slowest division sets the pace">
        <dt>Speed</dt>
        <dd>{units.length ? `${r1(speed)} km/h` : "–"}</dd>
      </div>
      <div>
        <dt>Avg strength</dt>
        <dd>{Math.round(str / n)}%</dd>
      </div>
      <div>
        <dt>Avg org</dt>
        <dd>{pct(org / n)}</dd>
      </div>
    </dl>
  );
}

export function UnitPanel({
  state,
  you,
  selected,
  coarse,
  open,
  onOpen,
  onToggle,
  onSelectOnly,
  onDetails,
  onMove,
  onHalt,
  onDeselect,
  onOrder,
  onPickTarget,
  arrival,
  onArrival,
  onSelectMany,
}: {
  state: GameState;
  you: NationTag;
  selected: UnitId[];
  coarse: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onToggle: (id: UnitId) => void;
  /** Välj bara den här divisionen (vanligt klick i listan, som i HoI2). */
  onSelectOnly: (id: UnitId) => void;
  onDetails: (id: UnitId) => void;
  onMove: () => void;
  onHalt: () => void;
  onDeselect: () => void;
  /** Välj ett mål på kartan (fallskärmshopp). */
  onPickTarget?: (cb: (place: string) => void, label: string) => void;
  /** Ankomst för marschorder: ASAP, tillsammans eller vid en vald tid (arrival.tsx). */
  arrival?: Arrival;
  onArrival?: (a: Arrival) => void;
  /** Välj flera divisioner (hela armén). */
  onSelectMany?: (ids: UnitId[]) => void;
  onOrder: (o: Order) => void;
}) {
  const units = selected.flatMap((id) => state.units[id] ?? []);
  const locations = [...new Set(units.map((u) => u.location))];
  const nearby = Object.values(state.units).filter((u) => canCommand(state, you, u.owner) && locations.includes(u.location));
  const single = units.length === 1 ? units[0]! : undefined;
  const where = locations.length === 1 ? state.provinces[locations[0]!]?.name : `${locations.length} provinces`;
  // Främmande trupper (varken egna eller allierades): bara typ och antal.
  const foreign = units.length > 0 && units.every((u) => !knownTo(state, you, u.owner, u.seen));
  const armySelected = selectedArmy(state, you, units);
  const armySel = armySelected?.whole ? armySelected.army : undefined;

  return (
    <aside className={`sidepanel ${open ? "" : "collapsed"} ${armySel ? "armyselected" : ""}`} aria-label="Selected units">
      <div className="sidehead">
        <button className="collapse" onClick={() => onOpen(!open)} aria-label={open ? "Collapse panel" : "Expand panel"} title={open ? "Collapse" : "Expand"}>
          {open ? "▾" : "▴"}
        </button>
        <div className="sidetitle" onClick={() => onOpen(!open)}>
          <strong>{armySel ? armySel.name : single && !foreign ? single.name : `${units.length} ${units.length === 1 ? "division" : "divisions"}`}</strong>
          <span>{armySel ? `${armySel.leader && state.leaders?.[armySel.leader] ? state.leaders[armySel.leader]!.name : "No commander"} · ${units.length} ${units.length === 1 ? "division" : "divisions"} · ${where}` : where}</span>
        </div>
        <button onClick={onDeselect} title="Deselect (Esc)" aria-label="Deselect">
          ✕
        </button>
      </div>
      <div className="sidebuttons">
        <button className="primary" onClick={onMove} title="Move (M)">
          Move
        </button>
        <button onClick={onHalt} title="Halt (H)">
          Halt
        </button>
        <EmbarkButton state={state} you={you} units={units} onOrder={onOrder} />
        <ParadropButton state={state} you={you} units={units} onOrder={onOrder} onPickTarget={onPickTarget} />
        <RailButton state={state} you={you} units={units} onOrder={onOrder} onPickTarget={onPickTarget} />
      </div>
      {onArrival && arrival && units.some((u) => canCommand(state, you, u.owner)) && (
        <ArrivalPicker state={state} arrival={arrival} several={!armySel && units.filter((u) => canCommand(state, you, u.owner)).length > 1} onChange={onArrival} />
      )}
      <ArmyBlock state={state} you={you} units={units} onOrder={onOrder} onSelectMany={onSelectMany} />
      <LendPicker state={state} you={you} units={units} onOrder={onOrder} />
      {/* Fälld panel (bara på smal skärm) döljer innehållet med CSS. */}
      <div className="sidebody">
        {/* Listan ligger överst och i samma ordning hela tiden, så att den inte flyttar sig medan
            man klickar och shift-klickar i den. Detaljerna kommer under. */}
        {nearby.length > 1 && (
          <>
            <h4>Divisions here · {units.length} selected</h4>
            <UnitChips
              state={state}
              you={you}
              units={formations(state, stackSorted(state, nearby)).flat().flatMap((id) => state.units[id] ?? [])}
              selected={selected}
              onToggle={(id, additive) => (additive || coarse ? onToggle(id) : onSelectOnly(id))}
              onDetails={onDetails}
            />
          </>
        )}
        {foreign ? (
          <ForeignUnits state={state} units={units} />
        ) : single ? (
          <>
            {nearby.length > 1 && <h4>Selected division</h4>}
            <UnitCard state={state} you={you} unit={single} onDetails={onDetails} />
          </>
        ) : (
          <>
            <h4>Selected divisions</h4>
            <GroupSummary state={state} units={units} />
          </>
        )}
        <p className="sidehint">
          {coarse
            ? "Tap more units to add them · Move, then the destination – or long-press a province"
            : "Right-click a province to move or attack · Click a division or army to pick it (an army is always picked whole), Shift+click to add · Click the stack again or Tab to cycle · I for details"}
        </p>
      </div>
    </aside>
  );
}

export function ProvincePanel({
  state,
  you,
  provinceId,
  onClose,
  onOrder,
  onSelectUnit,
  onDetails,
  onBattle,
}: {
  state: GameState;
  you: NationTag;
  provinceId: string;
  onClose: () => void;
  onOrder: (o: Order) => void;
  onSelectUnit: (id: UnitId) => void;
  onDetails: (id: UnitId) => void;
  onBattle: (province: string) => void;
}) {
  const [confirmWar, setConfirmWar] = useState(false);
  const p = state.provinces[provinceId];
  if (!p) return null;
  const battle = state.battles[provinceId];
  const occupied = p.controller !== p.owner;
  const friendly = p.controller === you || allied(state, you, p.controller);
  const supply = friendly ? state.supply?.[p.controller]?.[provinceId] : undefined;
  const ic = p.industry ?? 0.5;
  const resources = RESOURCES.filter((r) => (p.resources?.[r] ?? 0) > 0);
  const capitalOf = Object.values(state.nations).find((n) => n.capital === provinceId);
  const here = Object.values(state.units).filter((u) => u.location === provinceId);
  const owners = [...new Set(here.map((u) => u.owner))].sort((a, b) => Number(b === you) - Number(a === you));
  const c = p.controller;
  const canDeclare = c !== you && !atWar(state, you, c) && !allied(state, you, c) && !state.capitulated.includes(c);
  const blocker = canDeclare ? warBlocker(state, you, c) : null;

  const wx = weatherAt(state, p);
  // Hamnkapaciteten där egna divisioner står, eller i eget land, på andra sidan havet.
  const overseas = friendly && (c === you || here.some((u) => u.owner === you)) ? overseasArea(state, you, provinceId) : null;
  return (
    <aside className="sidepanel" aria-label={p.name}>
      <div className="sidehead">
        <div className="sidetitle">
          <strong>
            {p.name}
            {capitalOf && (
              <span className="capitalstar" title={`Capital of ${capitalOf.name}`}>
                {" "}
                ★
              </span>
            )}
          </strong>
          <span>
            <Flag state={state} tag={p.owner} /> <NationLink state={state} tag={p.owner} />
            {occupied && (
              <>
                {" · occupied by "}
                <Flag state={state} tag={c} /> {state.nations[c]?.name ?? c}
              </>
            )}
            {p.core && p.core !== p.owner && (
              <span className="dim" title="Core province: the original owner can demand or liberate it">
                {" · core of "}
                <NationLink state={state} tag={p.core} />
              </span>
            )}
            {p.claims?.length ? (
              <span className="dim" title="Historical claim: can be demanded through diplomacy">
                {" · claimed by "}
                {p.claims.map((t, i) => (
                  <span key={t}>
                    {i > 0 && ", "}
                    <NationLink state={state} tag={t} />
                  </span>
                ))}
              </span>
            ) : null}
          </span>
        </div>
        <button onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="sidebody">
        <dl className="sidestats">
          <div title="Terrain multiplies the defender's protection">
            <dt>Terrain</dt>
            <dd>
              {TERRAIN_NAMES[p.terrain] ?? p.terrain}
              {TERRAIN_DEFENSE[p.terrain] !== 1 && <span className="dim"> ×{TERRAIN_DEFENSE[p.terrain]}</span>}
            </dd>
          </div>
          <div title="Infrastructure speeds up movement and supply">
            <dt>Infrastructure</dt>
            <dd>{pct(p.infra)}</dd>
          </div>
          {(state.sightings ?? []).some((x) => x.place === p.id) && (
            <div title="Detected but not identified: our intelligence knows something is there, not what. Get closer, fly over it or read their codes.">
              <dt>Sighted</dt>
              <dd>
                {(state.sightings ?? [])
                  .filter((x) => x.place === p.id)
                  .map((x) => `${state.nations[x.owner]?.name ?? x.owner} ${x.kind === "land" ? "troops" : x.kind === "sea" ? "ships" : "aircraft"} (${x.size === "many" ? "many" : "a few"})`)
                  .join(", ")}
              </dd>
            </div>
          )}
          {wx && (
            <div title={`${CLIMATE_NAMES[wx.climate]} climate. Rain, storms, snow and mud slow movement and weaken attacks; storms and blizzards ground aircraft.`}>
              <dt>Weather</dt>
              <dd>
                <WeatherIcon symbol={symbolOf(wx)} size={15} /> {SYMBOL_NAMES[symbolOf(wx)]} <span className="dim">· {GROUND_NAMES[groundAt(state, p) ?? groundOf(wx)]}</span>
                {(() => {
                  const l = lightName(daylight(state, provinceId));
                  return l === "day" ? null : (
                    <span className="dim" title="Darkness: attacks on land are weaker, most air missions hit far less and fighters find the enemy only with radar; at sea, ships are found less often and torpedoes count for more">
                      {" "}
                      · {l === "night" ? "Night" : "Dusk"}
                    </span>
                  );
                })()}
              </dd>
            </div>
          )}
          <div title={occupied || isAnnexed(p) ? `${state.nations[p.controller]?.name ?? "The occupier"} gets ${pct(industryShare(state, p))} of it (occupation policy, see Politics)` : "Industrial capacity"}>
            <dt>Industry</dt>
            <dd>
              {r1(ic)} IC{(occupied || isAnnexed(p)) && <span className="dim"> ({r1(ic * industryShare(state, p))} used)</span>}
            </dd>
          </div>
          <div title={`Fortifications 0–${MAX_FORT}: each level gives defenders +${Math.round(FORT_DEFENSE * 100)}% protection and costs attackers more losses`}>
            <dt>Fortifications</dt>
            <dd>
              {p.fort ? `${p.fort} / ${MAX_FORT}` : "None"}
              {p.seenTick !== undefined && <span className="dim">?</span>}
            </dd>
          </div>
          {p.seenTick !== undefined && (
            <div title="We have no eyes here: fortifications, air bases, anti-air and radar are shown as last seen. Contact, air reconnaissance or allied control reveals the current state.">
              <dt>Intelligence</dt>
              <dd className="dim">{p.seenTick === 0 ? "Pre-war information" : `Last seen ${tickLabel(state, p.seenTick).replace(/ \d\d:00$/, "")}`}</dd>
            </div>
          )}
          {(p.airBase ?? 0) > 0 && (
            <div title="Air base 0–10: each level holds one air wing at full organisation recovery">
              <dt>Air base</dt>
              <dd>
                {p.airBase} / 10 · {Object.values(state.wings ?? {}).filter((w) => (w.rebase?.to ?? w.base) === p.id).length} wings
                {p.airBaseHit ? <span className="lossy" title="Damage from enemy air base strikes; repaired over time"> · {Math.round(p.airBaseHit * 100)}% damaged</span> : null}
              </dd>
            </div>
          )}
          {p.unrest && (
            <div title="High dissent: industry and resources here are halved and supply is lower. A division stationed here for a week restores order.">
              <dt>Unrest</dt>
              <dd className="lossy">station a division here</dd>
            </div>
          )}
          {(p.resistance ?? 0) >= 1 && (
            <div title="Partisans in occupied land: lower the occupier's industry, resources and supply here. A garrison division wears them down; it grows faster while the old nation still fights.">
              <dt>Resistance</dt>
              <dd className={(p.resistance ?? 0) >= 40 ? "lossy" : ""}>{Math.round(p.resistance ?? 0)}%</dd>
            </div>
          )}
          {(p.bombed ?? 0) > 0 && (
            <div title="Damage from strategic bombing: lowers industry, infrastructure and supply here; repaired a few percent per day">
              <dt>Bomb damage</dt>
              <dd className="lossy">{Math.round((p.bombed ?? 0) * 100)}%</dd>
            </div>
          )}
          {Object.keys(state.interdiction?.[p.id] ?? {}).length > 0 && (
            <div title="Enemy aircraft are hitting supply and movement here (share of supply cut, by nation)">
              <dt>Interdiction</dt>
              <dd>
                {Object.entries(state.interdiction![p.id]!)
                  .map(([t, v]) => `${state.nations[t]?.name ?? t} −${Math.round(v * 100)}%`)
                  .join(", ")}
              </dd>
            </div>
          )}
          {((p.aa ?? 0) > 0 || (p.radar ?? 0) > 0) && (
            <div title="Anti-aircraft defences and radar, 0–10">
              <dt>AA · radar</dt>
              <dd>
                {p.aa ?? 0} · {p.radar ?? 0}
              </dd>
            </div>
          )}
          {(p.navalBase ?? 0) > 0 && (
            <div title="Naval base 0–10: fleets can dock, refit and be based here">
              <dt>Naval base</dt>
              <dd>
                {p.navalBase} / 10
                {(p.portWrecked ?? 0) > state.tick && ` · wrecked, opens in ${Math.ceil((p.portWrecked! - state.tick) / 24)} d`}
              </dd>
            </div>
          )}
          <div title="Victory points: weigh in war score, peace terms and capitulation (the province is worth 1 + its victory points)">
            <dt>Victory points</dt>
            <dd>{victoryPointsOf(state, p)}</dd>
          </div>
          <div title="Population gives manpower to the owner">
            <dt>Population</dt>
            <dd>
              {formatPopulation(p.population ?? 0)}
              {p.colonial && <span className="dim"> colony</span>}
            </dd>
          </div>
          {overseas && (
            <div
              title={`This area has no land route home and is supplied through its harbours: 2.5 divisions per naval base level, plus beaches, landing craft and a little from the land. Armour counts double, and allied divisions share it. Too many divisions lower supply for all of them.${overseas.ports.length ? ` Working harbours: ${overseas.ports.map((id) => state.provinces[id]!.name).join(", ")}.` : " No working harbour."}`}
            >
              <dt>Port capacity</dt>
              <dd className={overseasFactor(overseas) < 1 ? "lowsupply" : ""}>
                {Math.round(overseas.load)} of {Math.floor(overseas.capacity)} divisions
              </dd>
            </div>
          )}
          {supply !== undefined && (
            <div title="Supply that reaches divisions here">
              <dt>Supply</dt>
              <dd className={supply <= 0 ? "nosupply" : supply < 1 ? "lowsupply" : ""}>{pct(supply)}</dd>
            </div>
          )}
          {(p.coastal || p.port) && (
            <div>
              <dt>Harbour</dt>
              <dd>{p.port ? "River port" : "Coast"}</dd>
            </div>
          )}
        </dl>
        {resources.length > 0 && (
          <>
            <h4>Resources per day</h4>
            <div className="sideres">
              {resources.map((r) => (
                <span key={r} title={RESOURCE_NAMES[r]}>
                  <ResourceIcon resource={r} /> {fmtAmount(p.resources![r]!)} <span className="dim">{RESOURCE_NAMES[r]}</span>
                </span>
              ))}
            </div>
          </>
        )}
        {(p.rivers?.length ?? 0) > 0 && (
          <p className="sidenote">River towards {p.rivers!.map((r) => state.provinces[r]?.name ?? r).join(", ")} – attacks across it are weakened.</p>
        )}

        <RailwaySection state={state} you={you} provinceId={provinceId} onOrder={onOrder} />
        {p.controller === you && (
          <p className="sidenote">
            {state.economy?.[you]?.rallyPoint === provinceId ? (
              <>
                Rally point for new divisions{" "}
                <button className="small" onClick={() => onOrder({ type: "setRallyPoint", province: null })}>
                  Clear
                </button>
              </>
            ) : (
              <button className="small" title="New divisions go here by rail from the home province where they are raised" onClick={() => onOrder({ type: "setRallyPoint", province: provinceId })}>
                Make rally point for new divisions
              </button>
            )}
          </p>
        )}
        {p.owner === you && p.controller === you && <BuildSection state={state} you={you} provinceId={provinceId} onOrder={onOrder} />}

        {battle && (
          <div className="sidebattle">
            <strong>Battle</strong> {battle.attackers.length} attacking vs {battle.defenders.length} defending
            <button className="small" onClick={() => onBattle(provinceId)}>
              Battle details
            </button>
          </div>
        )}

        {owners.map((o) => (
          <div key={o}>
            <h4>
              <Flag state={state} tag={o} /> {o === you ? "Your divisions" : (state.nations[o]?.name ?? o)}
            </h4>
            <UnitChips
              state={state}
              you={you}
              units={stackSorted(
                state,
                here.filter((u) => u.owner === o),
              )}
              selected={[]}
              onDetails={onDetails}
              onToggle={o === you ? onSelectUnit : undefined}
            />
          </div>
        ))}

        {c !== you && allied(state, you, c) && <p className="sidenote allylabel">Allied with you</p>}
        {canDeclare && (
          <div className="sideactions">
            {blocker ? (
              <button disabled title={blocker}>
                Declare war…
              </button>
            ) : confirmWar ? (
              <>
                <button
                  className="danger"
                  onClick={() => {
                    onOrder({ type: "declareWar", target: c });
                    setConfirmWar(false);
                  }}
                >
                  Confirm: declare war on {state.nations[c]?.name}
                </button>
                <button onClick={() => setConfirmWar(false)}>Cancel</button>
                {warNote(state, you, c) && <span className="warnote">{warNote(state, you, c)}</span>}
              </>
            ) : (
              <button onClick={() => setConfirmWar(true)}>Declare war on {state.nations[c]?.name}…</button>
            )}
            {blocker && <span className="warnote">{blocker}</span>}
          </div>
        )}
      </div>
    </aside>
  );
}

/** Provinsbyggen: befästning, infrastruktur och industri, med pris och vad som redan står i kön. */
/**
 * Järnväg och industri i provinsen: spårvidd och spårbyte, tåg på väg hit, pågående evakuering
 * och ordern att evakuera industrin.
 */
function RailwaySection({ state, you, provinceId, onOrder }: { state: GameState; you: NationTag; provinceId: string; onOrder: (o: Order) => void }) {
  const p = state.provinces[provinceId]!;
  const [dest, setDest] = useState("");
  const gauge = p.gauge ?? "standard";
  const mismatch = gaugeMismatch(state, p, p.controller);
  const regauge = state.regauge?.[provinceId];
  const arriving = Object.values(state.railTransit ?? {}).filter((t) => t.to === provinceId);
  const evacs = (state.evacuations ?? []).filter((e) => e.from === provinceId || e.to === provinceId);
  const mine = p.owner === you && p.controller === you;
  // Evakuering bara med beredskap (planekonomi, auktoritärt styre, fast grepp; se Politics).
  const ready = evacuationReadiness(state, you);
  const amount = mine && ready.possible ? evacuable(state, provinceId) : 0;
  const targets = useMemo(() => {
    if (!mine || amount < MIN_EVACUATION) return [];
    return Object.values(state.provinces)
      .filter((q) => q.id !== provinceId && q.owner === you && q.controller === you && q.core === you)
      .map((q) => ({ q, km: distanceKm(state, p, q) }))
      .sort((a, b) => b.km - a.km)
      .slice(0, 40);
  }, [state.provinces, provinceId, you, mine, amount]);
  const gaugeName = { standard: "standard gauge", broad: "broad (Russian) gauge", iberian: "Iberian gauge" }[gauge];
  const err = dest ? evacuationBlocker(state, you, provinceId, dest) : "Choose a destination";
  if (!mismatch && !regauge && arriving.length === 0 && evacs.length === 0 && amount < MIN_EVACUATION) return null;
  return (
    <div className="railsection">
      {(mismatch || regauge) && <p className="sidenote" title="Trains run at a fifth of the speed on the wrong gauge, and supply in occupied land suffers until the tracks are converted (20 days, outward from provinces with the right gauge)">
        Railway: {gaugeName}
        {mismatch && <span className="lossy"> – wrong gauge for {state.nations[p.controller]?.name ?? p.controller}</span>}
        {regauge && ` · converting ${Math.round(regauge.progress * 100)}%`}
      </p>}
      {arriving.length > 0 && (
        <p className="sidenote">
          Arriving by rail: {arriving.length} division{arriving.length === 1 ? "" : "s"}, the first {tickLabel(state, Math.min(...arriving.map((t) => t.arriveTick)))}
        </p>
      )}
      {evacs.map((e) => (
        <p key={e.id} className="sidenote">
          {e.from === provinceId
            ? `Evacuating industry to ${state.provinces[e.to]?.name ?? e.to}: ${e.remaining > 0 ? `${r1(e.remaining)} IC still to dismantle` : "dismantled"}`
            : `Industry from ${state.provinces[e.from]?.name ?? e.from} restarting here`}
          {e.shipments.length > 0 && ` · ${r1(e.shipments.reduce((s2, x) => s2 + x.ic - x.applied, 0))} IC on the way or restarting`}
          {e.from === provinceId && e.remaining > 0 && e.owner === you && (
            <button className="small" onClick={() => onOrder({ type: "cancelEvacuation", id: e.id })}>
              Stop
            </button>
          )}
        </p>
      ))}
      {amount >= MIN_EVACUATION && targets.length > 0 && (
        <div className="evacuate" title={`Dismantle ${r1(amount)} IC over ${Math.round(DISMANTLE_DAYS / ready.speed)} days; ${Math.round(ready.loss * 100)}% is lost on the way, the rest restarts at the destination over ${Math.round(RESTART_DAYS / ready.speed)} days. Uses one place of rail capacity while dismantling. Speed and losses follow the evacuation readiness (Politics).`}>
          <select value={dest} onChange={(e) => setDest(e.target.value)}>
            <option value="">Evacuate {r1(amount)} IC to…</option>
            {targets.map(({ q, km }) => (
              <option key={q.id} value={q.id}>
                {q.name} ({r1(q.industry ?? 0.5)} IC, {Math.round(km)} km)
              </option>
            ))}
          </select>
          <button className="small" disabled={!!err} title={err ?? undefined} onClick={() => { onOrder({ type: "evacuateIndustry", province: provinceId, to: dest }); setDest(""); }}>
            Evacuate
          </button>
        </div>
      )}
    </div>
  );
}

function BuildSection({ state, you, provinceId, onOrder }: { state: GameState; you: NationTag; provinceId: string; onOrder: (o: Order) => void }) {
  const queue = state.economy?.[you]?.queue ?? [];
  const kinds: { kind: BuildingKind; label: string; help: string }[] = [
    { kind: "fort", label: "Fortify +1", help: `Fortifications +1 level (max ${MAX_FORT})` },
    { kind: "infra", label: "Infrastructure +10%", help: "Faster movement and supply" },
    { kind: "industry", label: "Industry +1 IC", help: "More industrial capacity (slow to build)" },
    { kind: "airbase", label: "Air base +1", help: "Room for one more air wing at full recovery (max 10)" },
    { kind: "aa", label: "Anti-air +1", help: "Shoots at enemy aircraft over the province (max 10)" },
    { kind: "port", label: "Naval base +1", help: "Room for fleets to dock, repair and load troops, also on a coast we have captured (max 10)" },
    { kind: "radar", label: "Radar +1", help: "Our fighters find enemy aircraft over the area more often (max 10)" },
  ];
  // Byggen ligger bakom en egen knapp och kräver två klick (önskemål: lätt hänt att man råkar
  // lägga ett bygge i kön när man bara vill se detaljer).
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<BuildingKind | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    setOpen(false);
    setArmed(null);
  }, [provinceId]);
  const queuedHere = queue.filter((q) => q.building?.province === provinceId).length;
  return (
    <>
      <button className="buildtoggle" aria-expanded={open} onClick={() => (setOpen((o) => !o), setArmed(null))}>
        {open ? "▾" : "▸"} Build in this province{queuedHere > 0 ? ` (${queuedHere} queued)` : ""}
      </button>
      {open && (
        <div className="sidebuild">
          {kinds.map(({ kind, label, help }) => {
            const queued = queue.filter((q) => q.building?.kind === kind && q.building.province === provinceId).length;
            const blocked = buildingBlocker(state, you, kind, provinceId);
            const c = itemCost(state, { type: kind, building: { kind, province: provinceId } }, you);
            const isArmed = armed === kind;
            return (
              <button
                key={kind}
                className={isArmed ? "armed" : undefined}
                disabled={!!blocked}
                title={blocked ?? `${help} · ${Math.round(c.cost)} IC-days, at least ${Math.round(c.days)} days · click twice to queue`}
                onClick={() => {
                  if (!isArmed) return setArmed(kind);
                  onOrder({ type: "queueBuilding", kind, province: provinceId });
                  setArmed(null);
                }}
              >
                <span className={`buildicon b-${kind}`} aria-hidden />
                <span className="blabel">{isArmed ? "Click again to queue" : label}</span>
                <span className="bcost">
                  {Math.round(c.cost)} IC·d{queued > 0 && <strong> · {queued} queued</strong>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function fmtAmount(v: number): string {
  return v >= 10 ? String(Math.round(v)) : v >= 1 ? String(r1(v)) : v.toFixed(2);
}

/** Divisionerna i stapelordning (provins för provins), så att listan inte hoppar runt. */
function stackSorted(state: GameState, units: Unit[]): Unit[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const locs = [...new Set(units.map((u) => u.location))].sort();
  return locs.flatMap((l) =>
    stackOrder(
      state,
      units.filter((u) => u.location === l),
    ).map((id) => byId.get(id)!),
  );
}

function formatPopulation(k: number): string {
  if (k >= 1000) return `${r1(k / 1000)} million`;
  return `${Math.round(k)}k`;
}

export function UnitChips({
  state,
  you,
  units,
  selected,
  onToggle,
  onDetails,
}: {
  state: GameState;
  you: string;
  units: Unit[];
  selected: UnitId[];
  /** additive: shift/ctrl/cmd hölls ner (lägg till eller ta bort i stället för att välja bara den). */
  onToggle?: (id: UnitId, additive: boolean) => void;
  onDetails?: (id: UnitId) => void;
}) {
  let lastArmy: string | undefined | null = null;
  return (
    <div className="chips">
      {units.map((u) => {
        // Arméns divisioner står ihop under arméns namn (de väljs alltid tillsammans).
        const army = u.owner === you || allied(state, you, u.owner) ? armyOf(state, u.id) : undefined;
        const header = army && army.id !== lastArmy ? army : undefined;
        lastArmy = army?.id;
        const t = state.unitTypes[u.type] ? statsOf(state, u) : undefined;
        const org = t ? u.org / t.maxOrg : 0;
        const brigade = u.brigade ? state.brigadeTypes?.[u.brigade] : undefined;
        const st = unitStatus(state, u);
        // Främmande divisioner: bara typen, inte namn, styrka eller organisation.
        const known = knownTo(state, you, u.owner, u.seen);
        return (
          <Fragment key={u.id}>
          {header && (
            <div className="chiparmy" style={{ borderLeftColor: state.nations[u.owner]?.color ?? "#777" }}>
              {header.name}
              {header.leader && state.leaders?.[header.leader] ? ` · ${state.leaders[header.leader]!.name}` : ""}
            </div>
          )}
          <div className={`chipwrap ${army ? "inarmy" : ""}`}>
            <button
              className={`chip ${selected.includes(u.id) ? "on" : ""}`}
              disabled={!onToggle}
              onClick={(e) => onToggle?.(u.id, e.shiftKey || e.ctrlKey || e.metaKey)}
              title={t?.name}
            >
              <SymbolIcon symbol={t?.symbol ?? "infantry"} color={state.nations[u.owner]?.color ?? "#777"} />
              <span className="chiptext">
                <span className="chipname">
                  <GenBadge state={state} you={you} owner={u.owner} type={u.type} model={u.model} />
                  {known ? u.name : (state.unitTypes[u.type]?.name ?? "Division")}
                  {known && brigade && (
                    <span className="chipbrigade" title={`${brigade.name}${brigadeModelLabel(state, u.owner, brigade.id) ? ` – ${brigadeModelLabel(state, u.owner, brigade.id)}` : ""}`}>
                      {" "}
                      +{brigade.short}
                    </span>
                  )}
                </span>
                {(u.owner === you || allied(state, you, u.owner)) && (
                  <span className="chipmodel" title="Generation of equipment">
                    {unitModelLabel(state, u)}
                    {modelOf(state, u) < nationModel(state, u.owner, u.type) && <span className="lowsupply"> · upgrading</span>}
                  </span>
                )}
                {(canCommand(state, you, u.owner) || st.activity === "attacking" || st.activity === "defending") && (
                  <span className={`chipstatus st-${st.activity}`}>
                    {st.text}
                    {canCommand(state, you, u.owner) && supplyText(state, u) && (
                      <span className={supplyAt(state, u) <= 0 ? "nosupply" : "lowsupply"}> · {supplyText(state, u)}</span>
                    )}
                  </span>
                )}
              </span>
              {known && <span className="chipstat">{Math.round(u.strength)}%</span>}
              {known && (
                <span className="duobar" title={`Strength ${Math.round(u.strength)}% · organisation ${Math.round(org * 100)}%`}>
                  <span style={{ width: `${Math.round(u.strength)}%` }} />
                  <span className="org" style={{ width: `${Math.round(org * 100)}%` }} />
                </span>
              )}
            </button>
            {onDetails && known && (
              <button className="chipinfo" onClick={() => onDetails(u.id)} title="Combat values (I)" aria-label={`Details for ${u.name}`}>
                i
              </button>
            )}
          </div>
          </Fragment>
        );
      })}
    </div>
  );
}
