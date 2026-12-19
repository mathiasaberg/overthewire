import { GenBadge } from "./generation.js";
import { allied, unitModelLabel, canCommand, seaBattleSides, shipTypeOf, type Fleet, type GameState, type NationTag, type Ship, type ShipType } from "@otw/sim";
import { placeName } from "./FleetPanel.js";
import { shipSpriteUrl } from "./shipSprites.js";
import { Meter } from "./UnitView.js";

/*
 * Stats-sidan för en flottilj (fartyg), som divisionernas ⓘ-vy:
 * nuläge, alla värden för typen, vad den väger i flottan och vad den kostar.
 */

type ShipStat = "seaAttack" | "subAttack" | "convoyAttack" | "shoreBombard" | "airAttack" | "seaDefense" | "airDefense" | "detection" | "visibility" | "speed" | "range" | "maxOrg" | "oilUse" | "capacity";

/** Värdena i den ordning de visas, med förklaring. */
const SHIP_ROWS: { key: ShipStat; label: string; help: string; unit?: string; fire?: boolean }[] = [
  { key: "seaAttack", label: "Sea attack", help: "Firepower against surface ships", fire: true },
  { key: "subAttack", label: "Anti-submarine", help: "Firepower against submarines", fire: true },
  { key: "convoyAttack", label: "Convoy attack", help: "Damage to enemy convoys when raiding", fire: true },
  { key: "shoreBombard", label: "Shore bombardment", help: "Support to land battles in coastal provinces", fire: true },
  { key: "airAttack", label: "Anti-air", help: "Firepower against aircraft", fire: true },
  { key: "seaDefense", label: "Sea defence", help: "Reduces damage from ships and submarines" },
  { key: "airDefense", label: "Air defence", help: "Reduces damage from aircraft" },
  { key: "detection", label: "Detection", help: "Chance to find enemy ships at sea" },
  { key: "visibility", label: "Visibility", help: "How easy the ship is to find (lower is harder)" },
  { key: "speed", label: "Speed", help: "Top speed; the slowest ship sets the fleet's pace", unit: "km/h" },
  { key: "range", label: "Range", help: "How far from its base the ship can operate", unit: "km" },
  { key: "maxOrg", label: "Organisation", help: "How long the ship keeps fighting before it breaks off" },
  { key: "oilUse", label: "Oil use", help: "Oil per day when sailing (half at sea, none in port)", unit: "/day" },
  { key: "capacity", label: "Transport capacity", help: "Divisions the ship can carry", unit: "div." },
];

const r1 = (v: number) => Math.round(v * 10) / 10;

function value(t: ShipType, key: ShipStat): number {
  return (t[key] as number | undefined) ?? 0;
}

function fmt(row: (typeof SHIP_ROWS)[number], v: number): string {
  const n = row.key === "range" ? Math.round(v).toLocaleString("en") : String(r1(v));
  return row.unit ? `${n} ${row.unit}` : n;
}

/** Fartyget och flottan det tillhör, sökt via id så att vyn följer med vid delning och sammanslagning. */
export function findShip(state: GameState, shipId: string): { ship: Ship; fleet: Fleet } | undefined {
  for (const fleet of Object.values(state.fleets ?? {})) {
    const ship = fleet.ships.find((s) => s.id === shipId);
    if (ship) return { ship, fleet };
  }
  return undefined;
}

export function ShipView({ state, you, shipId, onClose }: { state: GameState; you: NationTag; shipId: string; onClose: () => void }) {
  const found = findShip(state, shipId);
  // Med ägarens tekniker och fartygets modell (generation).
  const t = found ? shipTypeOf(state, { ...found.ship, owner: found.fleet.owner }) : undefined;
  if (!found || !t) {
    return (
      <div className="prodpanel unitview" role="dialog" aria-label="Ship">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <p className="prodnote">The ship no longer exists.</p>
      </div>
    );
  }
  const { ship, fleet } = found;
  const own = canCommand(state, you, fleet.owner);
  const nation = state.nations[fleet.owner];
  const share = (key: ShipStat) => {
    // Flottans samlade värde räknas med styrka, som i strid.
    const total = fleet.ships.reduce((n, s) => n + ((shipTypeOf(state, { ...s, owner: fleet.owner })?.[key] as number | undefined) ?? 0) * (s.strength / 100), 0);
    return { total, mine: value(t, key) * (ship.strength / 100) };
  };
  const fire = SHIP_ROWS.filter((r) => r.fire && value(t, r.key) > 0);
  const readiness = (ship.strength / 100) * (0.4 + (0.6 * ship.org) / t.maxOrg);

  return (
    <div className="prodpanel unitview shipview" role="dialog" aria-label={ship.name}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2 className="unithead">
        <span className="shipviewsil" style={{ borderColor: nation?.color ?? "#777" }}>
          <img src={shipSpriteUrl(t.id)} alt="" />
        </span>
        <GenBadge state={state} you={you} owner={fleet.owner} type={ship.type} model={ship.model} />
        {ship.name}
      </h2>
      <p className="prodnote">
        {t.name} · {nation?.name} · {fleet.name} · {placeName(state, fleet.location)}
        {(own || allied(state, you, fleet.owner)) && ` · ${unitModelLabel(state, { owner: fleet.owner, type: ship.type, model: ship.model })}`}
      </p>

      <div className="unitnow">
        <Meter label="Strength" value={ship.strength / 100} text={`${Math.round(ship.strength)}%`} />
        <Meter label="Organisation" value={ship.org / t.maxOrg} text={`${Math.round(ship.org)} / ${Math.round(t.maxOrg)}`} />
        <Meter label="Experience" value={(ship.experience ?? 0) / 100} text={`${Math.round(ship.experience ?? 0)}`} />
      </div>

      <h3>Values</h3>
      <table className="restable stattable">
        <thead>
          <tr>
            <th />
            <th title={`${t.name}, before damage`}>Full</th>
            <th title="Scaled by the ship's current strength">Now</th>
          </tr>
        </thead>
        <tbody>
          {SHIP_ROWS.filter((row) => row.key !== "capacity" || (t.capacity ?? 0) > 0).map((row) => {
            const v = value(t, row.key);
            const scaled = row.fire || row.key === "seaDefense" || row.key === "airDefense";
            return (
              <tr key={row.key} title={row.help}>
                <td>{row.label}</td>
                <td>{fmt(row, v)}</td>
                <td>
                  <strong>{scaled ? fmt(row, (v * ship.strength) / 100) : fmt(row, v)}</strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>In the fleet</h3>
      {fleet.ships.length > 1 && fire.length > 0 ? (
        <table className="restable stattable">
          <thead>
            <tr>
              <th />
              <th>This ship</th>
              <th>{fleet.name}</th>
              <th>Share</th>
            </tr>
          </thead>
          <tbody>
            {fire.map((row) => {
              const s = share(row.key);
              return (
                <tr key={row.key} title={row.help}>
                  <td>{row.label}</td>
                  <td>{r1(s.mine)}</td>
                  <td>{r1(s.total)}</td>
                  <td>
                    <strong>{s.total > 0 ? `${Math.round((100 * s.mine) / s.total)}%` : "–"}</strong>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="prodnote">{fleet.ships.length > 1 ? "The ship has no firepower of its own." : `Sails alone as ${fleet.name}.`}</p>
      )}
      <p className="prodnote">
        Combat readiness {Math.round(readiness * 100)}%: strength {Math.round(ship.strength)}% × organisation {Math.round((0.4 + (0.6 * ship.org) / t.maxOrg) * 100)}%.
        {own && ` Base ${placeName(state, fleet.base)}.`} Sea battles, repair in port and admirals come with the next naval steps.
      </p>

      <h3>Building</h3>
      <p className="prodnote">
        {Math.round(t.cost).toLocaleString("en")} IC-days · {t.manpower}k men · at least {t.buildDays} days
        {t.requires && ` · requires ${state.technologies?.[t.requires]?.name ?? t.requires}`}.
      </p>
    </div>
  );
}

/** Sjöslagsvyn: båda sidornas flottor och flottiljer, senaste timmens eld och sänkta fartyg. */
export function SeaBattleView({ state, you, zone, onClose, onShip }: { state: GameState; you: NationTag; zone: string; onClose: () => void; onShip: (shipId: string) => void }) {
  const b = state.seaBattles?.[zone];
  const where = placeName(state, zone);
  if (!b) {
    return (
      <div className="prodpanel battleview" role="dialog" aria-label="Sea battle">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>Sea battle in {where}</h2>
        <p className="prodnote">The battle is over.</p>
      </div>
    );
  }
  const sides = seaBattleSides(state, b);
  const hours = Math.max(0, state.tick - b.startedTick);
  const side = (key: "attackers" | "defenders", title: string) => {
    const fleets = sides[key];
    const owners = [...new Set(fleets.map((f) => f.owner))];
    return (
      <div className="bside">
        <h3>
          {title}: {(owners.length ? owners : [key === "attackers" ? b.attacker : b.defender]).map((o) => state.nations[o]?.name ?? o).join(", ")}
        </h3>
        <div className="bmods">
          <span title="Their combined fire last hour">
            Fire <strong>{r1(b.fire[key])}</strong>
          </span>
          <span title="Ships sunk on this side so far">Lost {b.sunk[key].length}</span>
        </div>
        {fleets.map((f) => (
          <div key={f.id} className="bfleet">
            <h4>
              {f.name}
              <span className="bfleetorg" title="Below 15% organisation the fleet breaks off">
                org {Math.round(fleetOrgPct(state, f))}%
              </span>
            </h4>
            <ul className="shiplist">
              {f.ships.map((s) => {
                const t = state.shipTypes?.[s.type];
                return (
                  <li key={s.id}>
                    <span className={`shiprole r-${t?.role ?? "screen"}`} title={t?.name}>
                      {t?.short ?? "?"}
                    </span>
                    {t && <img className="shipsil" src={shipSpriteUrl(t.id)} alt="" />}
                    <span className="shipname">{s.name}</span>
                    <span className="shipbar" title={`Strength ${Math.round(s.strength)}% · organisation ${Math.round(s.org)}/${t?.maxOrg ?? "?"}`}>
                      <span style={{ width: `${Math.round(s.strength)}%` }} />
                      <span className="org" style={{ width: `${Math.round((100 * s.org) / (t?.maxOrg ?? 30))}%` }} />
                    </span>
                    <span className="shippct">{Math.round(s.strength)}%</span>
                    <button className="shipinfo" onClick={() => onShip(s.id)} title="All values" aria-label={`Details for ${s.name}`}>
                      i
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {b.sunk[key].length > 0 && <p className="prodnote">Sunk: {b.sunk[key].join(", ")}</p>}
      </div>
    );
  };
  const mineFirst = sides.defenders.some((f) => f.owner === you);
  return (
    <div className="prodpanel battleview seabattleview" role="dialog" aria-label={`Sea battle in ${where}`}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Sea battle in {where}</h2>
      <p className="prodnote">
        {hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d ${hours % 24} h`} of fighting. Each ship fires every hour at an enemy picked by visibility (big ships are hit
        more often); damage is divided by the target's sea defence. A fleet breaks off below 15% organisation; a ship at 0% strength sinks.
      </p>
      <div className="bsides">
        {mineFirst ? side("defenders", "Defending") : side("attackers", "Attacking")}
        {mineFirst ? side("attackers", "Attacking") : side("defenders", "Defending")}
      </div>
    </div>
  );
}

function fleetOrgPct(state: GameState, f: Fleet): number {
  let o = 0, m = 0;
  for (const s of f.ships) {
    o += s.org;
    m += state.shipTypes?.[s.type]?.maxOrg ?? 30;
  }
  return m > 0 ? (100 * o) / m : 0;
}
