import { GenBadge } from "./generation.js";
import { shipSpriteUrl } from "./shipSprites.js";
import { canCommand,
  admiralFleet,
  admiralOf,
  ADMIRAL_RANK_NAMES,
  availableAdmirals,
  FLEET_COMMAND_LIMIT,
  fleetCommandFactor,
  leaderRank,
  leaderTitle,
  rankTitle,
  TRAIT_INFO,
  allied,
  fleetOilUse,
  fleetRange,
  fleetSpeed,
  inSeaBattle,
  atWar,
  disembarkBlocker,
  landingCraft,
  needsCraft,
  fleetCapacity,
  landingTargets,
  landingUnits,
  seaStepHours,
  type Fleet,
  type FleetMission,
  type GameState,
  type NationTag,
  type Order,
} from "@otw/sim";
import { useState } from "react";

/*
 * Sidopanelen för valda flottor (samma plats på skärmen som divisionernas).
 * En flotta: uppdrag, bas, fart, räckvidd, olja och flottiljerna (dela av markerade).
 * Flera flottor på samma plats: lista att välja ur och slå ihop.
 */

const MISSION_NAMES: Record<FleetMission, string> = {
  patrol: "Patrol",
  raid: "Raid convoys",
  escort: "Escort convoys",
  port: "Stay in port",
};

const MISSION_HELP: Record<FleetMission, string> = {
  patrol: "Seeks battle with enemy fleets it finds. Holds the sea where it is; in port it covers the waters within 900 km.",
  raid: "Sinks enemy convoys in its zone and only fights weaker fleets.",
  escort: "Protects our convoys against raiders in its zone; in port it covers the waters within 900 km.",
  port: "Avoids battle and does not hold the sea.",
};

/** Trupper ombord och lossning/landstigning. */
function Cargo({ state, you, fleet, onOrder }: { state: GameState; you: NationTag; fleet: Fleet; onOrder: (o: Order) => void }) {
  const own = canCommand(state, you, fleet.owner);
  const cargo = fleet.cargo ?? [];
  const cap = fleetCapacity(state, fleet);
  const targets = landingTargets(state, fleet);
  const [target, setTarget] = useState<string>("");
  const landing = landingUnits(state, fleet);
  const label = (pid: string) => {
    const p = state.provinces[pid]!;
    const c = p.controller;
    if (!atWar(state, you, c)) return c === you ? p.name : `${p.name} (${state.nations[c]?.name ?? c})`;
    const defended = Object.values(state.units).some((u) => u.location === pid && atWar(state, you, u.owner));
    return `${p.name} – enemy${defended ? ", defended" : ", undefended"}`;
  };
  const pick = targets.includes(target) ? target : (targets[0] ?? "");
  const craft = pick && own && needsCraft(state, fleet, pick) ? landingCraft(state, you) : null;
  const blocked = pick ? disembarkBlocker(state, fleet, pick) : "No coast to land on";
  return (
    <>
      <h4>
        Troops aboard ({cargo.length}/{cap})
      </h4>
      {cargo.length === 0 ? (
        <p className="sidenote">
          {landing.length > 0
            ? `${landing.length} division${landing.length > 1 ? "s" : ""} landing at ${placeName(state, landing[0]!.path[0] ?? fleet.location)}`
            : own
              ? state.seaZones?.[fleet.location]
                ? "Take troops aboard in a port: select the divisions there and press Embark (one division per transport)."
                : "Select divisions in this port and press Embark (one division per transport)."
              : "No troops aboard."}
        </p>
      ) : (
        <>
          <ul className="cargolist">
            {cargo.map((u) => (
              <li key={u.id}>
                {u.name} <span className="icsub">{Math.round(u.strength)}%</span>
              </li>
            ))}
          </ul>
          {craft && (
            <p className="sidenote" title="Without a usable port the troops go ashore in landing craft. Better amphibious techniques give more of them. Each division ties them up for a week.">
              Landing craft: {craft.free} of {craft.total} free{cargo.length > craft.free ? ` – ${craft.free} of ${cargo.length} divisions can land now` : ""}
            </p>
          )}
          {own && (
            <div className="sideactions">
              <select value={pick} onChange={(e) => setTarget(e.target.value)} aria-label="Where to land">
                {targets.map((pid) => (
                  <option key={pid} value={pid}>
                    {label(pid)}
                  </option>
                ))}
              </select>
              <button
                className="small"
                disabled={!!blocked}
                title={blocked ?? "Land the troops. Against a defended coast they attack from the sea at a heavy penalty, supported by our ships' guns."}
                onClick={() => onOrder({ type: "disembark", fleetId: fleet.id, province: pick })}
              >
                {state.seaZones?.[fleet.location] ? "Land" : "Unload"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function placeName(state: GameState, id: string): string {
  return state.seaZones?.[id]?.name ?? state.provinces[id]?.name ?? id;
}

function hoursLeft(state: GameState, f: Fleet): number {
  let h = 0, at = f.location;
  for (const [i, n] of f.path.entries()) {
    h += seaStepHours(state, f, at, n) - (i === 0 ? f.progress : 0);
    at = n;
  }
  return h;
}

const ROLE_WORDS: Record<string, [string, string]> = {
  capital: ["capital ship", "capital ships"],
  carrier: ["carrier", "carriers"],
  cruiser: ["cruiser", "cruisers"],
  screen: ["destroyer flotilla", "destroyer flotillas"],
  submarine: ["submarine flotilla", "submarine flotillas"],
  transport: ["transport flotilla", "transport flotillas"],
};

/** Det man ser av en främmande flotta: var den är och vilka slags fartyg (ungefär). */
function ForeignFleet({ state, fleet, onSeaBattle }: { state: GameState; fleet: Fleet; onSeaBattle: (zone: string) => void }) {
  const roles = new Map<string, number>();
  for (const sh of fleet.ships) {
    const r = state.shipTypes?.[sh.type]?.role ?? "screen";
    roles.set(r, (roles.get(r) ?? 0) + 1);
  }
  const order = ["capital", "carrier", "cruiser", "screen", "submarine", "transport"];
  return (
    <>
      {inSeaBattle(state, fleet) ? (
        <p className="sidenote seabattlenote">
          In battle in {placeName(state, fleet.location)} ·{" "}
          <button className="linkbtn" onClick={() => onSeaBattle(fleet.location)}>
            view battle
          </button>
        </p>
      ) : (
        <p className="sidenote">{fleet.path.length ? "Under way" : state.seaZones?.[fleet.location] ? "At sea" : "In port"}</p>
      )}
      <h4>Sighted</h4>
      <ul className="foreignships">
        {order
          .filter((r) => roles.get(r))
          .map((r) => (
            <li key={r}>
              <span className={`shiprole r-${r}`}>{state.shipTypes && Object.values(state.shipTypes).find((t) => t.role === r)?.short}</span> {roles.get(r)}{" "}
              {ROLE_WORDS[r]![roles.get(r)! === 1 ? 0 : 1]}
            </li>
          ))}
      </ul>
      <p className="sidehint">Names, strength and values of foreign ships are not known.</p>
    </>
  );
}

function FleetDetails({ state, you, fleet, onOrder, onShipDetails, onSeaBattle }: { state: GameState; you: NationTag; fleet: Fleet; onOrder: (o: Order) => void; onShipDetails: (shipId: string) => void; onSeaBattle: (zone: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const own = canCommand(state, you, fleet.owner);
  const others = Object.values(state.fleets ?? {}).filter((f) => canCommand(state, you, f.owner) && f.id !== fleet.id && f.location === fleet.location);
  const dest = fleet.path.length ? fleet.path[fleet.path.length - 1]! : null;
  const h = dest ? hoursLeft(state, fleet) : 0;
  // Främmande flottor (varken egna eller allierades): bara ungefär vad som syns – fartygsslag och
  // antal, inte namn, styrka eller värden. Underrättelser kan ge mer senare.
  if (!own && !allied(state, you, fleet.owner) && fleet.seen !== 3) return <ForeignFleet state={state} fleet={fleet} onSeaBattle={onSeaBattle} />;
  return (
    <>
      <dl className="sidestats">
        <div>
          <dt>Base</dt>
          <dd>{placeName(state, fleet.base)}</dd>
        </div>
        <div title="The slowest ship sets the pace">
          <dt>Speed</dt>
          <dd>{Math.round(fleetSpeed(state, fleet))} km/h</dd>
        </div>
        <div title="How far from its base the fleet can operate (shortest-ranged ship)">
          <dt>Range</dt>
          <dd>{Math.round(fleetRange(state, fleet)).toLocaleString("en")} km</dd>
        </div>
        <div title="Oil per day: full when sailing, half at sea, none in port">
          <dt>Oil</dt>
          <dd>{Math.round(fleetOilUse(state, fleet) * 10) / 10}/day</dd>
        </div>
      </dl>
      {inSeaBattle(state, fleet) ? (
        <p className="sidenote seabattlenote">
          In battle in {placeName(state, fleet.location)} ·{" "}
          <button className="linkbtn" onClick={() => onSeaBattle(fleet.location)}>
            view battle
          </button>
        </p>
      ) : fleet.retreating ? (
        <p className="sidenote seabattlenote">Breaking off: returning to {placeName(state, dest ?? fleet.base)}{dest ? ` · ${h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`}` : ""}</p>
      ) : (
      <p className="sidenote">
        {dest ? `Sailing to ${placeName(state, dest)} · ${h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`}` : state.seaZones?.[fleet.location] ? "At sea" : "In port"}
      </p>
      )}
      {own && (
        <div className="sideactions">
          <label className="armypicker" style={{ padding: 0 }}>
            <span>Mission</span>
            <select value={fleet.mission} title={MISSION_HELP[fleet.mission]} onChange={(e) => onOrder({ type: "setFleetMission", fleetId: fleet.id, mission: e.target.value as FleetMission })}>
              {(Object.keys(MISSION_NAMES) as FleetMission[]).map((m) => (
                <option key={m} value={m}>
                  {MISSION_NAMES[m]}
                </option>
              ))}
            </select>
          </label>
          {fleet.location !== fleet.base && (
            <button className="small" onClick={() => onOrder({ type: "moveFleet", fleetId: fleet.id, to: fleet.base })}>
              Return to base
            </button>
          )}
          {fleet.path.length > 0 && (
            <button className="small" onClick={() => onOrder({ type: "haltFleet", fleetId: fleet.id })}>
              Halt
            </button>
          )}
        </div>
      )}
      {own && <p className="sidenote missionhelp">{MISSION_HELP[fleet.mission]}</p>}
      <AdmiralLine state={state} fleet={fleet} own={own} onOrder={onOrder} />
      {fleetCapacity(state, fleet) > 0 && <Cargo state={state} you={you} fleet={fleet} onOrder={onOrder} />}
      <h4>
        Ships ({fleet.ships.length}){own && fleet.ships.length > 1 && " · tick ships to detach"}
      </h4>
      <ul className="shiplist">
        {fleet.ships.map((s) => {
          const t = state.shipTypes?.[s.type];
          return (
            <li key={s.id}>
              {own && fleet.ships.length > 1 && (
                <input
                  type="checkbox"
                  checked={picked.includes(s.id)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))}
                  aria-label={`Detach ${s.name}`}
                />
              )}
              <span className={`shiprole r-${t?.role ?? "screen"}`} title={t?.name}>
                {t?.short ?? "?"}
              </span>
              <GenBadge state={state} you={you} owner={fleet.owner} type={s.type} model={s.model} />
              {t && <img className="shipsil" src={shipSpriteUrl(t.id)} alt="" />}
              <span className="shipname" title={t?.name}>
                {s.name}
              </span>
              <span className="shipbar" title={`Strength ${Math.round(s.strength)}% · organisation ${Math.round(s.org)}/${t?.maxOrg ?? "?"}`}>
                <span style={{ width: `${Math.round(s.strength)}%` }} />
                <span className="org" style={{ width: `${Math.round((100 * s.org) / (t?.maxOrg ?? 30))}%` }} />
              </span>
              <span className="shippct">{Math.round(s.strength)}%</span>
              <button className="shipinfo" onClick={() => onShipDetails(s.id)} title="All values (I)" aria-label={`Details for ${s.name}`}>
                i
              </button>
            </li>
          );
        })}
      </ul>
      {own && picked.length > 0 && picked.length < fleet.ships.length && (
        <div className="sideactions">
          <button
            className="small"
            onClick={() => {
              onOrder({ type: "splitFleet", fleetId: fleet.id, shipIds: picked });
              setPicked([]);
            }}
          >
            Detach {picked.length} as new fleet
          </button>
        </div>
      )}
      {own && others.length > 0 && (
        <>
          <h4>Other fleets here</h4>
          <div className="sideactions">
            {others.map((o) => (
              <button key={o.id} className="small" onClick={() => onOrder({ type: "mergeFleets", fleetId: o.id, intoId: fleet.id })}>
                Merge in {o.name}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function FleetPanel({
  state,
  you,
  fleetIds,
  onOrder,
  onSelect,
  onClose,
  onShipDetails,
  onSeaBattle,
}: {
  state: GameState;
  you: NationTag;
  fleetIds: string[];
  onShipDetails: (shipId: string) => void;
  onSeaBattle: (zone: string) => void;
  onOrder: (o: Order) => void;
  onSelect: (ids: string[]) => void;
  onClose: () => void;
}) {
  const fleets = fleetIds.flatMap((id) => state.fleets?.[id] ?? []);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (fleets.length === 0) return null;
  const single = fleets.length === 1 ? fleets[0]! : undefined;
  const owner = fleets[0]!.owner;
  const own = canCommand(state, you, owner);
  return (
    <aside className="sidepanel" aria-label="Fleets">
      <div className="sidehead">
        <div className="sidetitle">
          {single && own && renaming !== null ? (
            <input
              className="armyname"
              autoFocus
              value={renaming}
              maxLength={40}
              onChange={(e) => setRenaming(e.target.value)}
              onBlur={() => {
                if (renaming.trim() && renaming !== single.name) onOrder({ type: "renameFleet", fleetId: single.id, name: renaming });
                setRenaming(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <strong onClick={() => single && own && setRenaming(single.name)} title={own && single ? "Click to rename" : undefined}>
              {single ? single.name : `${fleets.length} fleets`}
            </strong>
          )}
          <span>
            <span className="sideflag" style={{ background: state.nations[owner]?.color ?? "#777" }} /> {state.nations[owner]?.name ?? owner} ·{" "}
            {placeName(state, fleets[0]!.location)}
          </span>
        </div>
        <button onClick={onClose} aria-label="Close" title="Deselect (Esc)">
          ✕
        </button>
      </div>
      <div className="sidebody">
        {fleets.length > 1 && (
          <>
            <ul className="fleetlist">
              {fleets.map((f) => (
                <li key={f.id}>
                  <button className="chip" onClick={() => onSelect([f.id])}>
                    <span className="chiptext">
                      <span className="chipname">{f.name}</span>
                      <span className="chipstatus">
                        {f.ships.length} ships{f.path.length > 0 && ` · to ${placeName(state, f.path[f.path.length - 1]!)}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {own && (
              <div className="sideactions">
                <button
                  className="small"
                  onClick={() => {
                    for (const f of fleets.slice(1)) onOrder({ type: "mergeFleets", fleetId: f.id, intoId: fleets[0]!.id });
                    onSelect([fleets[0]!.id]);
                  }}
                >
                  Merge all into {fleets[0]!.name}
                </button>
              </div>
            )}
          </>
        )}
        {single && <FleetDetails state={state} you={you} fleet={single} onOrder={onOrder} onShipDetails={onShipDetails} onSeaBattle={onSeaBattle} />}
        {own && (
          <p className="sidehint">Right-click a sea zone or a friendly naval base to sail there · click the counter again to cycle fleets</p>
        )}
      </div>
    </aside>
  );
}

/** Flottans amiral: vem, bonus och (för egna flottor) ett val bland tillgängliga amiraler. */
function AdmiralLine({ state, fleet, own, onOrder }: { state: GameState; fleet: Fleet; own: boolean; onOrder: (o: Order) => void }) {
  const a = admiralOf(state, fleet);
  const factor = fleetCommandFactor(state, fleet);
  const choices = own ? availableAdmirals(state, fleet.owner) : [];
  if (!own && !a) return null;
  return (
    <div className="admiralline">
      {a ? (
        <p className="sidenote" title={`${ADMIRAL_RANK_NAMES[leaderRank(state, a)]}: leads up to ${FLEET_COMMAND_LIMIT[leaderRank(state, a)]} ships at full effect${a.traits.length ? `\n${a.traits.map((t) => `${TRAIT_INFO[t].name}: ${TRAIT_INFO[t].text}`).join("\n")}` : ""}`}>
          <strong>{leaderTitle(state, a)}</strong> · skill {a.skill}
          {a.traits.length > 0 && ` · ${a.traits.map((t) => TRAIT_INFO[t].name.toLowerCase()).join(", ")}`} · fire and protection +{Math.round(5 * a.skill * factor)}%
          {factor < 1 && <span className="warn"> – {fleet.ships.length} ships is over his limit of {FLEET_COMMAND_LIMIT[leaderRank(state, a)]}</span>}
        </p>
      ) : (
        <p className="sidenote">No admiral.</p>
      )}
      {own && (
        <label className="armypicker" style={{ padding: 0 }}>
          <span>Admiral</span>
          <select value={a?.id ?? ""} onChange={(e) => onOrder({ type: "setFleetAdmiral", fleetId: fleet.id, leaderId: e.target.value || null })}>
            <option value="">No admiral</option>
            {choices.map((l) => {
              const busy = admiralFleet(state, l.id);
              return (
                <option key={l.id} value={l.id}>
                  {l.name} – {rankTitle(state, l)}, {"★".repeat(l.skill)}
                  {busy && busy.id !== fleet.id ? ` (leads ${busy.name})` : ""}
                </option>
              );
            })}
          </select>
        </label>
      )}
    </div>
  );
}
