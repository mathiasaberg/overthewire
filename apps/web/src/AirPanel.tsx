import { GenBadge } from "./generation.js";
import { useState } from "react";
import { canCommand, MISSIONS_BY_ROLE, AIR_COMMAND_LIMIT, AIR_RANK_NAMES, airCommandFactor, availableAirCommanders, commandWings, commanderCommand, leaderRank, leaderTitle, rankTitle, TRAIT_INFO, type AirCommand, allied, MISSION_NAMES, MAX_MISSION_DAYS, airTypeOf, baseCapacityFactor, missionBlocker, wingsAt, type AirMissionType, type GameState, type NationTag, type Order, type Wing } from "@otw/sim";
import { placeName } from "./FleetPanel.js";
import { planeSpriteUrl } from "./shipSprites.js";
import { Meter, ModelLine } from "./UnitView.js";

/*
 * Sidopanelen för valda flygflottiljer (samma plats som divisionernas och flottornas).
 * Flottiljerna på basen med styrka och organisation; en flottilj: värden, namn och ombasering.
 * Ombasering: högerklicka på en flygbas på kartan.
 */

const ROLE_NAMES: Record<string, string> = {
  fighter: "Fighter",
  heavy_fighter: "Heavy fighter",
  cas: "Dive bomber",
  tactical: "Bomber",
  strategic: "Heavy bomber",
  naval_bomber: "Naval bomber",
  transport: "Transport",
};

const r1 = (v: number) => Math.round(v * 10) / 10;

function status(state: GameState, w: Wing): string {
  if (w.mission) {
    const d = Math.max(0, Math.ceil((w.mission.endTick - state.tick) / 24));
    return `${MISSION_NAMES[w.mission.type]} over ${placeName(state, w.mission.target)} · ${d}d left`;
  }
  if (w.rebase) {
    const h = Math.max(0, w.rebase.arriveTick - state.tick);
    return `Flying to ${placeName(state, w.rebase.to)} · ${h}h`;
  }
  return `At ${placeName(state, w.base)}`;
}

export function AirPanel({
  state,
  you,
  wingIds,
  onOrder,
  onSelect,
  onClose,
  onPickTarget,
}: {
  state: GameState;
  you: NationTag;
  wingIds: string[];
  onOrder: (o: Order) => void;
  onSelect: (ids: string[]) => void;
  onClose: () => void;
  /** Välj ett mål på kartan; anropar callbacken med provinsen eller havszonen. */
  onPickTarget: (cb: (place: string) => void) => void;
}) {
  const wings = wingIds.flatMap((id) => state.wings?.[id] ?? []);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (wings.length === 0) return null;
  const single = wings.length === 1 ? wings[0]! : undefined;
  const owner = wings[0]!.owner;
  const own = canCommand(state, you, owner);
  // Främmande flygvapen (varken egna eller allierades): bara flygplanstyper och antal.
  const known = own || allied(state, you, owner) || wings.every((w) => w.seen === 3);
  const base = wings[0]!.rebase?.to ?? wings[0]!.base;
  const p = state.provinces[base];
  const here = wingsAt(state, base).filter((w) => w.owner === owner);
  const factor = baseCapacityFactor(state, base);
  return (
    <aside className="sidepanel" aria-label="Air wings">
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
                if (renaming.trim() && renaming !== single.name) onOrder({ type: "renameWing", wingId: single.id, name: renaming });
                setRenaming(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <strong onClick={() => single && own && setRenaming(single.name)} title={own && single ? "Click to rename" : undefined}>
              {single && known ? single.name : `${wings.length} air ${wings.length === 1 ? "wing" : "wings"}`}
            </strong>
          )}
          <span>
            <span className="sideflag" style={{ background: state.nations[owner]?.color ?? "#777" }} /> {state.nations[owner]?.name ?? owner} · {p?.name ?? base}
          </span>
        </div>
        <button onClick={onClose} aria-label="Close" title="Deselect (Esc)">
          ✕
        </button>
      </div>
      <div className="sidebody">
        {!known ? (
          <ForeignWings state={state} wings={here} />
        ) : (
        <>
        <dl className="sidestats">
          <div title="Each level holds one wing at full organisation recovery">
            <dt>Air base</dt>
            <dd>
              {p?.airBase ?? 0} <span className="dim">· {here.length} wing{here.length === 1 ? "" : "s"}</span>
            </dd>
          </div>
          <div title="More wings than the base level slows organisation recovery">
            <dt>Recovery</dt>
            <dd>{Math.round(factor * 100)}%</dd>
          </div>
        </dl>
        {single ? <WingDetails state={state} wing={single} /> : null}
        {own && <MissionSection state={state} wings={wings} onOrder={onOrder} onPickTarget={onPickTarget} />}
        {(own || allied(state, you, owner)) && <CommandSection state={state} wings={wings} own={own} onOrder={onOrder} onSelect={onSelect} />}
        <h4>Wings{single ? " at this base" : ""}</h4>
        <ul className="shiplist">
          {(single ? here : wings).map((w) => {
            const t = airTypeOf(state, w);
            const sel = wingIds.includes(w.id);
            return (
              <li key={w.id} className={sel && !single ? "" : undefined}>
                <span className={`shiprole air-${t?.role ?? "fighter"}`} title={t?.name}>
                  {t?.short ?? "?"}
                </span>
                <GenBadge state={state} you={you} owner={w.owner} type={w.type} model={w.model} />
                {t && <img className="shipsil planesil" src={planeSpriteUrl(t.id)} alt="" />}
                <button className="linkbtn shipname" onClick={() => onSelect([w.id])} title={status(state, w)}>
                  {w.name}
                </button>
                <span className="duobar" title={`Strength ${Math.round(w.strength)}% · organisation ${Math.round(w.org)}/${t?.maxOrg ?? "?"}`}>
                  <span style={{ width: `${Math.round(w.strength)}%` }} />
                  <span className="org" style={{ width: `${Math.round((100 * w.org) / (t?.maxOrg ?? 30))}%` }} />
                </span>
                <span className="shippct">{Math.round(w.strength)}%</span>
              </li>
            );
          })}
        </ul>
        {own && <p className="sidehint">Right-click an air base to rebase · click the counter again to cycle wings</p>}
        </>
        )}
      </div>
    </aside>
  );
}

/** Det man ser av ett främmande flygvapen på en bas: flygplanstyper och antal. */
function ForeignWings({ state, wings }: { state: GameState; wings: Wing[] }) {
  const types = new Map<string, number>();
  for (const w of wings) types.set(w.type, (types.get(w.type) ?? 0) + 1);
  return (
    <>
      <h4>Sighted</h4>
      <ul className="foreignships">
        {[...types].map(([t, n]) => {
          const at = state.airTypes?.[t];
          return (
            <li key={t}>
              <span className={`shiprole air-${at?.role ?? "fighter"}`}>{at?.short ?? "?"}</span>
              <img className="shipsil planesil" src={planeSpriteUrl(t)} alt="" /> {n} × {at?.name ?? t}
            </li>
          );
        })}
      </ul>
      <p className="sidehint">Names, strength and values of foreign air wings are not known.</p>
    </>
  );
}

function WingDetails({ state, wing }: { state: GameState; wing: Wing }) {
  const t = airTypeOf(state, wing);
  if (!t) return null;
  const rows: [string, string, string][] = [
    ["Air attack", `${r1(t.airAttack)}`, "Against other aircraft"],
    ["Soft / hard attack", `${r1(t.softAttack)} / ${r1(t.hardAttack)}`, "Against infantry and armour"],
    ["Naval attack", `${r1(t.navalAttack)}`, "Against ships"],
    ["Strategic attack", `${r1(t.strategicAttack)}`, "Against industry and infrastructure"],
    ["Air / ground defence", `${r1(t.airDefense)} / ${r1(t.surfaceDefense)}`, "Against fighters and anti-aircraft fire"],
    ["Speed", `${Math.round(t.speed)} km/h`, "Flight time when rebasing and reaching targets"],
    ["Range", `${Math.round(t.range).toLocaleString("en")} km`, "How far from its base the wing can fly"],
    ["Oil", `${r1(t.oilUse)}/day`, "Per day of missions"],
  ];
  return (
    <>
      <p className="sidenote">
        {ROLE_NAMES[t.role] ?? t.role} · {status(state, wing)}
      </p>
      <ModelLine state={state} owner={wing.owner} x={wing} />
      <div className="unitnow" style={{ gridTemplateColumns: "1fr" }}>
        <Meter label="Strength" value={wing.strength / 100} text={`${Math.round(wing.strength)}%`} />
        <Meter label="Organisation" value={wing.org / t.maxOrg} text={`${Math.round(wing.org)} / ${Math.round(t.maxOrg)}`} />
      </div>
      <table className="restable stattable wingstats">
        <tbody>
          {rows.map(([k, v, help]) => (
            <tr key={k} title={help}>
              <td>{k}</td>
              <td>
                <strong>{v}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const MISSION_HELP: Record<AirMissionType, string> = {
  air_superiority: "Fights enemy aircraft over the target and its neighbouring provinces, and protects our missions there.",
  intercept: "Attacks enemy bombers and their escorts over the target area; radar helps find them.",
  escort: "Flies with our bombers over the target and takes on enemy fighters first.",
  ground_support: "Adds fire to our battle in the province; with no battle, attacks the enemy divisions there directly.",
  interdiction: "Cuts enemy supply in the province (half as much in its neighbours) and wears down units there.",
  strategic_bombing: "Damages industry, infrastructure and supply in an enemy province; repaired slowly.",
  airbase_strike: "Damages an enemy air base (fewer wings recover there) and the wings on the ground.",
  naval_strike: "Attacks enemy ships in the sea zone or in port; ships can be sunk.",
};

/** Uppdrag: typ, dagar och mål (välj på kartan) för de valda flottiljerna; pågående uppdrag och återkallning. */
function MissionSection({ state, wings, onOrder, onPickTarget }: { state: GameState; wings: Wing[]; onOrder: (o: Order) => void; onPickTarget: (cb: (place: string) => void) => void }) {
  const common = wings.reduce<AirMissionType[] | null>((acc, w) => {
    const t = airTypeOf(state, w);
    const list = t ? MISSIONS_BY_ROLE[t.role] : [];
    return acc === null ? [...list] : acc.filter((m) => list.includes(m));
  }, null) ?? [];
  const [type, setType] = useState<AirMissionType | "">("");
  const [days, setDays] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const pick = common.includes(type as AirMissionType) ? (type as AirMissionType) : common[0];
  const flying = wings.filter((w) => w.mission);
  return (
    <>
      <h4>Mission</h4>
      {flying.length > 0 && (
        <div className="sideactions">
          <span className="sidenote" style={{ flex: 1 }}>
            {flying.length === 1 ? status(state, flying[0]!) : `${flying.length} wings on missions`}
          </span>
          <button className="small" onClick={() => flying.forEach((w) => onOrder({ type: "recallWing", wingId: w.id }))}>
            Recall
          </button>
        </div>
      )}
      {common.length === 0 ? (
        <p className="sidenote">{wings.length > 1 ? "These wings have no mission in common." : "This wing type flies no missions yet."}</p>
      ) : (
        <>
          <div className="sideactions">
            <select value={pick} onChange={(e) => setType(e.target.value as AirMissionType)} aria-label="Mission type" title={pick ? MISSION_HELP[pick] : undefined}>
              {common.map((m) => (
                <option key={m} value={m}>
                  {MISSION_NAMES[m]}
                </option>
              ))}
            </select>
            <label className="daysinput" title={`1–${MAX_MISSION_DAYS} days`}>
              <input type="number" min={1} max={MAX_MISSION_DAYS} value={days} onChange={(e) => setDays(Math.max(1, Math.min(MAX_MISSION_DAYS, Number(e.target.value) || 1)))} /> days
            </label>
            <button
              className="small primary"
              onClick={() => {
                setError(null);
                onPickTarget((place) => {
                  const err = wings.map((w) => missionBlocker(state, w, pick!, place, days)).find(Boolean);
                  if (err) return setError(err);
                  for (const w of wings) onOrder({ type: "airMission", wingId: w.id, mission: pick!, target: place, days });
                });
              }}
            >
              Choose target…
            </button>
          </div>
          {pick && <p className="sidenote missionhelp">{MISSION_HELP[pick]}</p>}
          {error && <p className="sidenote seabattlenote">{error}</p>}
        </>
      )}
    </>
  );
}

/** Luftstrider över en plats: de senaste rapporterna med sidor, flottiljer, förluster och luftvärn. */
export function AirCombatView({ state, you, place, onClose }: { state: GameState; you: NationTag; place: string; onClose: () => void }) {
  const reports = (state.airLog ?? []).filter((r) => r.place === place).slice().reverse();
  const when = (tick: number) => {
    const h = state.tick - tick;
    return h <= 0 ? "now" : h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
  };
  return (
    <div className="prodpanel battleview" role="dialog" aria-label={`Air operations over ${placeName(state, place)}`}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Air operations over {placeName(state, place)}</h2>
      <p className="prodnote">
        Every {4} hours each wing on a mission flies a sortie. Where enemy wings meet there is a fight (more likely with radar); fighters take on
        escorts and fighters first, then bombers. Anti-aircraft fire hits enemy aircraft over defended provinces and ships. Bombers attacked by
        fighters, or flying into anti-aircraft fire, hit less.
      </p>
      {reports.length === 0 && <p className="prodnote">No recent air activity here.</p>}
      {reports.map((r, i) => (
        <div key={i} className="aircombat">
          <h3>
            {when(r.tick)}
            {r.aa ? <span className="icsub"> · anti-aircraft fire {r.aa} strength</span> : null}
          </h3>
          {r.strikes && r.strikes.length > 0 && (
            <ul className="airstrikes">
              {r.strikes.map((x, j) => (
                <li key={j}>
                  <span className="sideflag" style={{ background: state.nations[x.tag]?.color ?? "#777" }} /> <strong>{x.wing}</strong>: {x.text}
                </li>
              ))}
            </ul>
          )}
          <div className="bsides">
            {r.sides.map((side) => (
              <div key={side.tag} className="bside">
                <h4>
                  <span className="sideflag" style={{ background: state.nations[side.tag]?.color ?? "#777" }} /> {state.nations[side.tag]?.name ?? side.tag}
                  {side.tag === you ? " (you)" : ""}
                </h4>
                <ul className="shiplist">
                  {side.wings.map((w) => {
                    const t = state.airTypes?.[w.type];
                    return (
                      <li key={w.id}>
                        <span className={`shiprole air-${t?.role ?? "fighter"}`}>{t?.short ?? "?"}</span>
                        <span className="shipname">{w.name}</span>
                        <span className={`shippct${w.shotDown ? " lossy" : ""}`} title="Strength lost in this sortie">
                          {w.shotDown ? "shot down" : w.loss > 0 ? `−${w.loss}%` : "–"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Flygkommandot för de valda flottiljerna: befälhavare, bonus, och val av kommando. */
function CommandSection({ state, wings, own, onOrder, onSelect }: { state: GameState; wings: Wing[]; own: boolean; onOrder: (o: Order) => void; onSelect: (ids: string[]) => void }) {
  const ids = wings.map((w) => w.id);
  const cmdIds = [...new Set(wings.map((w) => w.command ?? ""))];
  const cmd: AirCommand | undefined = cmdIds.length === 1 && cmdIds[0] ? state.airCommands?.[cmdIds[0]] : undefined;
  const owner = wings[0]!.owner;
  const commands = Object.values(state.airCommands ?? {})
    .filter((c) => c.owner === owner)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return (
    <>
      <h4>Air command</h4>
      {cmd && <CommanderLine state={state} cmd={cmd} own={own} onOrder={onOrder} />}
      {own && (
        <div className="sideactions">
          <label className="armypicker" style={{ padding: 0 }}>
            <span>Command</span>
            <select
              value={cmdIds.length === 1 ? cmdIds[0] : "_mixed"}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "_new") onOrder({ type: "createAirCommand", wingIds: ids });
                else if (v !== "_mixed") onOrder({ type: "setWingCommand", wingIds: ids, commandId: v || null });
              }}
            >
              {cmdIds.length > 1 && <option value="_mixed">Several commands</option>}
              <option value="">No command</option>
              {commands.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({commandWings(state, c).length})
                </option>
              ))}
              <option value="_new">+ New air command</option>
            </select>
          </label>
          {cmd && (
            <button className="small" onClick={() => onSelect(commandWings(state, cmd).map((w) => w.id))} title="Select every wing in this command">
              Select command
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** Kommandots befälhavare med bonus och (för egna kommandon) val bland tillgängliga befälhavare. */
export function CommanderLine({ state, cmd, own, onOrder }: { state: GameState; cmd: AirCommand; own: boolean; onOrder: (o: Order) => void }) {
  const l = cmd.leader ? state.leaders?.[cmd.leader] : undefined;
  const n = commandWings(state, cmd).length;
  const k = airCommandFactor(state, cmd);
  const choices = own ? availableAirCommanders(state, cmd.owner) : [];
  return (
    <div className="admiralline">
      {l ? (
        <p className="sidenote" title={`${AIR_RANK_NAMES[leaderRank(state, l)]}: leads up to ${AIR_COMMAND_LIMIT[leaderRank(state, l)]} wings at full effect${l.traits.length ? `\n${l.traits.map((t) => `${TRAIT_INFO[t].name}: ${TRAIT_INFO[t].text}`).join("\n")}` : ""}`}>
          <strong>{cmd.name}</strong> · {leaderTitle(state, l)} · skill {l.skill}
          {l.traits.length > 0 && ` · ${l.traits.map((t) => TRAIT_INFO[t].name.toLowerCase()).join(", ")}`} · air combat and missions +{Math.round(5 * l.skill * k)}%
          {k < 1 && <span className="warn"> – {n} wings is over his limit of {AIR_COMMAND_LIMIT[leaderRank(state, l)]}</span>}
        </p>
      ) : (
        <p className="sidenote">
          <strong>{cmd.name}</strong> · {n} {n === 1 ? "wing" : "wings"} · no commander.
        </p>
      )}
      {own && (
        <label className="armypicker" style={{ padding: 0 }}>
          <span>Commander</span>
          <select value={l?.id ?? ""} onChange={(e) => onOrder({ type: "setAirCommander", commandId: cmd.id, leaderId: e.target.value || null })}>
            <option value="">No commander</option>
            {choices.map((c) => {
              const busy = commanderCommand(state, c.id);
              return (
                <option key={c.id} value={c.id}>
                  {c.name} – {rankTitle(state, c)}, {"★".repeat(c.skill)}
                  {busy && busy.id !== cmd.id ? ` (leads ${busy.name})` : ""}
                </option>
              );
            })}
          </select>
        </label>
      )}
    </div>
  );
}
