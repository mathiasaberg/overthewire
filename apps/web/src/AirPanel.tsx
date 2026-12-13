import { useState } from "react";
import { airTypeOf, baseCapacityFactor, wingsAt, type GameState, type NationTag, type Order, type Wing } from "@otw/sim";
import { placeName } from "./FleetPanel.js";
import { planeSpriteUrl } from "./shipSprites.js";
import { Meter } from "./UnitView.js";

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
}: {
  state: GameState;
  you: NationTag;
  wingIds: string[];
  onOrder: (o: Order) => void;
  onSelect: (ids: string[]) => void;
  onClose: () => void;
}) {
  const wings = wingIds.flatMap((id) => state.wings?.[id] ?? []);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (wings.length === 0) return null;
  const single = wings.length === 1 ? wings[0]! : undefined;
  const owner = wings[0]!.owner;
  const own = owner === you;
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
              {single ? single.name : `${wings.length} air wings`}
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
        <dl className="sidestats">
          <div title="Each level holds one wing at full organisation recovery">
            <dt>Air base</dt>
            <dd>
              level {p?.airBase ?? 0} · {here.length} wing{here.length === 1 ? "" : "s"}
            </dd>
          </div>
          <div title="More wings than the base level slows organisation recovery">
            <dt>Recovery</dt>
            <dd>{Math.round(factor * 100)}%</dd>
          </div>
        </dl>
        {single ? <WingDetails state={state} wing={single} /> : null}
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
      </div>
    </aside>
  );
}

function WingDetails({ state, wing }: { state: GameState; wing: Wing }) {
  const t = airTypeOf(state, wing);
  if (!t) return null;
  const rows: [string, string, string][] = [
    ["Air attack", String(t.airAttack), "Against other aircraft"],
    ["Soft / hard attack", `${t.softAttack} / ${t.hardAttack}`, "Against infantry and armour"],
    ["Naval attack", String(t.navalAttack), "Against ships"],
    ["Strategic attack", String(t.strategicAttack), "Against industry and infrastructure"],
    ["Air / ground defence", `${t.airDefense} / ${t.surfaceDefense}`, "Against fighters and anti-aircraft fire"],
    ["Speed", `${t.speed} km/h`, "Flight time when rebasing and reaching targets"],
    ["Range", `${t.range.toLocaleString("en")} km`, "How far from its base the wing can fly"],
    ["Oil", `${r1(t.oilUse)}/day`, "Per day of missions"],
  ];
  return (
    <>
      <p className="sidenote">
        {ROLE_NAMES[t.role] ?? t.role} · {status(state, wing)}
      </p>
      <div className="unitnow" style={{ gridTemplateColumns: "1fr" }}>
        <Meter label="Strength" value={wing.strength / 100} text={`${Math.round(wing.strength)}%`} />
        <Meter label="Organisation" value={wing.org / t.maxOrg} text={`${Math.round(wing.org)} / ${t.maxOrg}`} />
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
      <p className="sidenote">Missions (air superiority, interception, bombing …) come with the next air step.</p>
    </>
  );
}
