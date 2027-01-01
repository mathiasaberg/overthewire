import { tickLabel } from "./arrival.js";
import { useState } from "react";
import { CommanderLine } from "./AirPanel.js";
import { DivisionTable, FleetTable, TallyTable, WingTable } from "./ForcesTables.js";
import { railCapacity, railUsed,
  admiralFleet,
  AIR_COMMAND_LIMIT,
  commandWings,
  commanderCommand,
  FLEET_COMMAND_LIMIT,
  PROMOTE_XP,
  promoteBlocker,
  RELIEVE_DAYS,
  xpToNextSkill,
  availableLeaders,
  COMMAND_LIMIT,
  leaderRank,
  leaderTitle,
  leaderUnavailableReason,
  rankTitle,
  commandFactor,
  leaderArmy,
  leaderAvailable,
  liveUnits,
  RANK_NAMES,
  SKILL_BONUS,
  TRAIT_INFO,
  type Army,
  type GameState,
  type Leader,
  type NationTag,
  type Order,
  type UnitId,
} from "@otw/sim";

/*
 * Fönstret Forces (O): en flik per vapengren med dess arméer, flygkommandon eller flottor och
 * befälhavarna (i tjänst, lediga och ej tillgängliga), alla divisioner och räkningen av förband. Divisioner läggs i arméer här (från
 * det som är valt på kartan) eller med Army-väljaren i sidopanelen.
 */
type ForcesTab = "army" | "divisions" | "air" | "navy" | "totals";


function Stars({ n }: { n: number }) {
  return (
    <span className="stars" title={`Skill ${n} of 5`}>
      {"★".repeat(n)}
      <span className="dim">{"★".repeat(5 - n)}</span>
    </span>
  );
}

function traitsText(l: Leader) {
  return l.traits.map((t) => TRAIT_INFO[t].name).join(", ");
}

function ArmyRow({
  state,
  you,
  army,
  selection,
  leaders,
  onOrder,
  onSelect,
}: {
  state: GameState;
  you: NationTag;
  army: Army;
  selection: UnitId[];
  leaders: Leader[];
  onOrder: (o: Order) => void;
  onSelect: (ids: UnitId[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(army.name);
  const units = liveUnits(state, army);
  const leader = army.leader ? state.leaders?.[army.leader] : undefined;
  const factor = commandFactor(state, army);
  const ownSel = selection.filter((id) => state.units[id]?.owner === you && !army.units.includes(id));
  const commit = () => {
    setEditing(false);
    if (name.trim() && name.trim() !== army.name) onOrder({ type: "renameArmy", armyId: army.id, name });
    else setName(army.name);
  };
  return (
    <li className="armyrow">
      <div className="armyhead">
        {editing ? (
          <input
            className="armyname"
            value={name}
            autoFocus
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") (setName(army.name), setEditing(false));
            }}
          />
        ) : (
          <button className="armytitle" onClick={() => setEditing(true)} title="Rename">
            {army.name} <span className="dim">✎</span>
          </button>
        )}
        <span className="armysize" title={leader ? `${leaderTitle(state, leader)} leads up to ${COMMAND_LIMIT[leaderRank(state, leader)]} divisions at full effect` : undefined}>
          {units.length} div{leader && ` / ${COMMAND_LIMIT[leaderRank(state, leader)]}`}
        </span>
      </div>
      <div className="armyleader">
        <select
          value={army.leader ?? ""}
          onChange={(e) => onOrder({ type: "setArmyLeader", armyId: army.id, leaderId: e.target.value || null })}
          aria-label={`General for ${army.name}`}
        >
          <option value="">No general</option>
          {leaders.map((l) => {
            const busy = leaderArmy(state, l.id);
            return (
              <option key={l.id} value={l.id}>
                {l.name} – {rankTitle(state, l)}, {"★".repeat(l.skill)}
                {busy && busy.id !== army.id ? ` (leads ${busy.name})` : ""}
              </option>
            );
          })}
        </select>
        {leader && (
          <span className={`armybonus ${factor < 1 ? "warn" : ""}`} title={factor < 1 ? "Too many divisions: the bonus is spread thin" : "Fire and protection for the army's divisions"}>
            +{Math.round(SKILL_BONUS * leader.skill * factor * 100)}%{factor < 1 && ` (${Math.round(factor * 100)}% effect)`}
          </span>
        )}
      </div>
      {leader && leader.traits.length > 0 && <div className="armytraits">{leader.traits.map((t) => TRAIT_INFO[t].name).join(" · ")}</div>}
      <div className="armyactions">
        <button className="small" onClick={() => onSelect(units.map((u) => u.id))} disabled={units.length === 0}>
          Select on map
        </button>
        <button className="small" onClick={() => onOrder({ type: "addToArmy", armyId: army.id, unitIds: ownSel })} disabled={ownSel.length === 0}>
          Add selected{ownSel.length > 0 && ` (${ownSel.length})`}
        </button>
        <button className="small" onClick={() => onOrder({ type: "disbandArmy", armyId: army.id })}>
          Disband
        </button>
      </div>
    </li>
  );
}

export function ArmiesPanel({
  state,
  you,
  selection,
  reveal,
  onOrder,
  onSelect,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  selection: UnitId[];
  /** Krigsdimman är av (utvecklarläget): alla nationers siffror går att visa. */
  reveal: boolean;
  onOrder: (o: Order) => void;
  onSelect: (ids: UnitId[]) => void;
  onClose: () => void;
}) {
  const armies = Object.values(state.armies ?? {})
    .filter((a) => a.owner === you)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const leaders = availableLeaders(state, you);
  const inArmy = new Set(armies.flatMap((a) => a.units));
  const loose = Object.values(state.units).filter((u) => u.owner === you && !inArmy.has(u.id));
  // Ensamma divisioner med egen chef visas för sig: de kan vara hundra.
  const alone = armies.filter((a) => a.units.length === 1);
  const bigger = armies.filter((a) => a.units.length !== 1);
  const vacant = loose.length + armies.filter((a) => !a.leader && a.units.length > 0).length;
  const ownSel = selection.filter((id) => state.units[id]?.owner === you);
  const [tab, setTab] = useState<ForcesTab>("army");
  const newArmy = () => {
    const used = new Set(armies.map((a) => a.name));
    let n = armies.length + 1;
    while (used.has(`Army ${n}`)) n++;
    onOrder({ type: "createArmy", name: `Army ${n}`, unitIds: ownSel });
  };

  return (
    <div className="prodpanel mainpanel armiespanel" role="dialog" aria-label="Forces">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Forces</h2>
      <div className="forcestabs" role="tablist">
        {(
          [
            ["army", "Army"],
            ["divisions", "Divisions"],
            ["air", "Air"],
            ["navy", "Navy"],
            ["totals", "Totals"],
          ] as [ForcesTab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className={`panelbody${tab === "totals" ? "" : " onecol"}`}>
      {tab === "divisions" && <DivisionTable state={state} you={you} onSelect={onSelect} />}
      {tab === "air" && (
        <>
          <div className="branchcols">
            <section>
              <AirCommands state={state} you={you} onOrder={onOrder} />
            </section>
            <section>
              <CommanderTable state={state} you={you} service="air" title="Air commanders" onOrder={onOrder} />
            </section>
          </div>
          <h3>Wings</h3>
          <WingTable state={state} you={you} />
        </>
      )}
      {tab === "navy" && (
        <>
          <h3>Fleets</h3>
          <FleetTable state={state} you={you} onOrder={onOrder} />
          <CommanderTable state={state} you={you} service="navy" title="Admirals" onOrder={onOrder} />
        </>
      )}
      {tab === "totals" && <TallyTable state={state} you={you} reveal={reveal} />}
      {tab === "army" && (
      <div className="branchcols">
      <section>
      <h3>Armies</h3>
      <p className="prodnote">
        A general gives his army +{Math.round(SKILL_BONUS * 100)}% fire and protection per skill level, plus his traits. Division commanders lead a single division, corps
        commanders {COMMAND_LIMIT[1]} divisions at full effect, army commanders {COMMAND_LIMIT[2]} and army group commanders {COMMAND_LIMIT[3]}; beyond that the
        bonus is spread thin.
      </p>
      <div className="armytop">
        <button className="primary" onClick={newArmy} disabled={ownSel.length === 0} title="Select divisions on the map first">
          New army from selection{ownSel.length > 0 && ` (${ownSel.length})`}
        </button>
        {loose.length > 0 && (
          <button onClick={() => onSelect(loose.map((u) => u.id))} title="Select the divisions that are not in an army and have no commander">
            {loose.length} without commander
          </button>
        )}
      </div>
      <div className="armytop staffrow">
        <button
          onClick={() => onOrder({ type: "assignCommanders" })}
          disabled={vacant === 0}
          title="Free divisions in the same province form a corps or army; a single division gets its own commander. Armies that already have a general are left alone. New commanders are commissioned if you run out"
        >
          Appoint commanders{vacant > 0 && ` (${vacant})`}
        </button>
        <label className="staffauto" title="The staff does the same every day, also for new divisions">
          <input type="checkbox" checked={!!state.nations[you]?.autoCommand} onChange={(e) => onOrder({ type: "assignCommanders", auto: e.target.checked })} /> Keep doing this every day
        </label>
      </div>

      {armies.length === 0 ? (
        <p className="prodnote">No armies yet. Select divisions on the map and create one here, or pick "+ New army" in the side panel.</p>
      ) : (
        <ul className="armylist">
          {bigger.map((a) => (
            <ArmyRow key={a.id} state={state} you={you} army={a} selection={selection} leaders={leaders} onOrder={onOrder} onSelect={onSelect} />
          ))}
        </ul>
      )}
      {alone.length > 0 && (
        <details className="lonedivisions">
          <summary>
            Single divisions with their own commander ({alone.length})
          </summary>
          <ul className="armylist">
            {alone.map((a) => (
              <ArmyRow key={a.id} state={state} you={you} army={a} selection={selection} leaders={leaders} onOrder={onOrder} onSelect={onSelect} />
            ))}
          </ul>
        </details>
      )}

      <RailList state={state} you={you} />
      </section>
      <section>
      <CommanderTable state={state} you={you} service="army" title="Generals" onOrder={onOrder} />
      </section>
      </div>
      )}
      </div>
    </div>
  );
}

/** Flygkommandona: namn, befälhavare, antal flottiljer och upplösning. Flottiljerna läggs till från flygpanelen. */
function AirCommands({ state, you, onOrder }: { state: GameState; you: NationTag; onOrder: (o: Order) => void }) {
  const cmds = Object.values(state.airCommands ?? {})
    .filter((c) => c.owner === you)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const loose = Object.values(state.wings ?? {}).filter((w) => w.owner === you && !w.command).length;
  return (
    <>
      <h3>Air commands</h3>
      <p className="prodnote">
        An air commander gives his wings +5% in air combat and on missions per skill level, plus his traits. He leads {AIR_COMMAND_LIMIT[1]}, {AIR_COMMAND_LIMIT[2]} or{" "}
        {AIR_COMMAND_LIMIT[3]} wings at full effect depending on rank. Put wings in a command from the air panel (select wings on the map).
        {loose > 0 && ` ${loose} ${loose === 1 ? "wing is" : "wings are"} not in a command.`}
      </p>
      {cmds.length > 0 && (
        <ul className="armylist">
          {cmds.map((c) => (
            <li key={c.id} className="armyrow">
              <CommanderLine state={state} cmd={c} own onOrder={onOrder} />
              <div className="armyactions">
                {renaming?.id === c.id ? (
                  <input
                    className="armyname"
                    autoFocus
                    value={renaming.name}
                    maxLength={40}
                    onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                    onBlur={() => {
                      if (renaming.name.trim() && renaming.name !== c.name) onOrder({ type: "renameAirCommand", commandId: c.id, name: renaming.name });
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <button className="small" onClick={() => setRenaming({ id: c.id, name: c.name })}>
                    Rename
                  </button>
                )}
                <button className="small" onClick={() => onOrder({ type: "disbandAirCommand", commandId: c.id })} title={`${commandWings(state, c).length} wings stay where they are, without a command`}>
                  Disband
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Generaler, amiraler eller flygbefälhavare: grad, skicklighet, erfarenhet, vad de leder, Promote och Relieve. */
function CommanderTable({ state, you, service, title, onOrder }: { state: GameState; you: NationTag; service: "army" | "navy" | "air"; title: string; onOrder: (o: Order) => void }) {
  const all = Object.values(state.leaders ?? {})
    .filter((l) => l.nation === you && (l.service ?? "army") === service)
    .sort((a, b) => Number(leaderAvailable(state, b)) - Number(leaderAvailable(state, a)) || leaderRank(state, b) - leaderRank(state, a) || b.skill - a.skill || a.name.localeCompare(b.name));
  const junior = service === "army" ? all.filter((l) => leaderRank(state, l) === 0) : [];
  const senior = junior.length ? all.filter((l) => leaderRank(state, l) > 0) : all;
  if (all.length === 0) return <><h3>{title}</h3><p className="prodnote">Your nation has no named {service === "navy" ? "admirals" : service === "air" ? "air commanders" : "generals"}.</p></>;
  const limit = service === "navy" ? FLEET_COMMAND_LIMIT : service === "air" ? AIR_COMMAND_LIMIT : COMMAND_LIMIT;
  const what = service === "navy" ? "ships" : service === "air" ? "wings" : "divisions";
  const leadsOf = (l: Leader) => (service === "navy" ? admiralFleet(state, l.id)?.name : service === "air" ? commanderCommand(state, l.id)?.name : leaderArmy(state, l.id)?.name);
  /** I tjänst, lediga och de som inte går att använda nu, var för sig. */
  const groups = (list: Leader[]) =>
    (
      [
        ["Available", list.filter((l) => leaderAvailable(state, l) && !leadsOf(l))],
        ["In command", list.filter((l) => leaderAvailable(state, l) && leadsOf(l))],
        ["Not available", list.filter((l) => !leaderAvailable(state, l))],
      ] as [string, Leader[]][]
    ).filter(([, x]) => x.length > 0);
  const table = (list: Leader[]) => (
      <table className="restable generals">
        <thead>
          <tr>
            <th>{service === "navy" ? "Admiral" : service === "air" ? "Commander" : "General"}</th>
            <th>Rank</th>
            <th>Skill</th>
            <th>{service === "navy" ? "Fleet" : service === "air" ? "Command" : "Army"}</th>
            <th />
          </tr>
        </thead>
        {groups(list).map(([label, part]) => (
        <tbody key={label}>
          <tr className="grouprow">
            <th colSpan={5}>
              {label} ({part.length})
            </th>
          </tr>
          {part.map((l) => {
            const ready = leaderAvailable(state, l);
            const leads = leadsOf(l);
            const next = xpToNextSkill(l);
            const free = Math.floor((l.xp ?? 0) - (l.xpSpent ?? 0));
            const promo = promoteBlocker(state, l);
            return (
              <tr key={l.id} className={ready ? "" : "dimrow"}>
                <td title={l.traits.length ? l.traits.map((t) => `${TRAIT_INFO[t].name}: ${TRAIT_INFO[t].text}`).join("\n") : undefined}>
                  {l.name}
                  {l.outOfFavour && <span className="warn" title="Kept in command against the leadership's wishes: the next setback brings a dismissal"> ⚠</span>}
                  {l.traits.length > 0 && <div className="gtraits">{traitsText(l)}</div>}
                </td>
                <td title={`Leads up to ${limit[leaderRank(state, l)]} ${what} at full effect`}>{rankTitle(state, l)}</td>
                <td title={`Experience ${Math.floor(l.xp ?? 0)}${next !== null ? ` – ${Math.ceil(next)} more for the next skill level` : ""}; ${free} unspent towards promotion (${PROMOTE_XP} needed)`}>
                  <Stars n={l.skill} />
                  {(l.xp ?? 0) >= 1 && <div className="gtraits">xp {Math.floor(l.xp ?? 0)}</div>}
                </td>
                <td>{leads ?? (ready ? "–" : leaderUnavailableReason(state, l))}</td>
                <td className="gactions">
                  {ready && (
                    <>
                      <button className="small" disabled={!!promo} title={promo ?? "One rank up (costs experience)"} onClick={() => onOrder({ type: "promoteLeader", leaderId: l.id })}>
                        Promote
                      </button>
                      <button className="small" title={`Unavailable for ${RELIEVE_DAYS} days${l.skill >= 5 ? "; dissent +1 for relieving a popular commander" : ""}`} onClick={() => onOrder({ type: "relieveLeader", leaderId: l.id })}>
                        Relieve
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        ))}
      </table>
  );
  return (
    <>
      <h3>{title}</h3>
      {table(senior)}
      {junior.length > 0 && (
        <details className="lonedivisions">
          <summary>Division commanders ({junior.length})</summary>
          {table(junior)}
        </details>
      )}
    </>
  );
}

/** Divisioner på järnvägen (strategisk omgruppering), med mål och framkomst. */
function RailList({ state, you }: { state: GameState; you: NationTag }) {
  const moving = Object.values(state.railTransit ?? {})
    .filter((t) => t.unit.owner === you)
    .sort((a, b) => a.arriveTick - b.arriveTick || a.unit.id.localeCompare(b.unit.id));
  const waiting = Object.values(state.units).filter((u) => u.owner === you && u.rail);
  if (moving.length === 0 && waiting.length === 0) return null;
  const pname = (id: string) => state.provinces[id]?.name ?? id;
  return (
    <>
      <h3>
        On the railways{" "}
        <span className="dim">
          ({railUsed(state, you)} / {railCapacity(state, you)} trains in use)
        </span>
      </h3>
      <ul className="raillist">
        {moving.map((t) => (
          <li key={t.unit.id}>
            {t.unit.name}: {pname(t.from)} → {pname(t.to)}, arrives {tickLabel(state, t.arriveTick)}
          </li>
        ))}
        {waiting.map((u) => (
          <li key={u.id}>
            {u.name}: {u.rail!.departTick === undefined ? `waiting for a train to ${pname(u.rail!.to)}` : `loading in ${pname(u.location)} for ${pname(u.rail!.to)}`}
          </li>
        ))}
      </ul>
    </>
  );
}
