import type { Fleet, GameState, NationTag, Ship, ShipType } from "@otw/sim";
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
  const t = found ? state.shipTypes?.[found.ship.type] : undefined;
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
  const own = fleet.owner === you;
  const nation = state.nations[fleet.owner];
  const share = (key: ShipStat) => {
    // Flottans samlade värde räknas med styrka, som i strid.
    const total = fleet.ships.reduce((n, s) => n + ((state.shipTypes?.[s.type]?.[key] as number | undefined) ?? 0) * (s.strength / 100), 0);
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
        {ship.name}
      </h2>
      <p className="prodnote">
        {t.name} · {nation?.name} · {fleet.name} · {placeName(state, fleet.location)}
      </p>

      <div className="unitnow">
        <Meter label="Strength" value={ship.strength / 100} text={`${Math.round(ship.strength)}%`} />
        <Meter label="Organisation" value={ship.org / t.maxOrg} text={`${Math.round(ship.org)} / ${t.maxOrg}`} />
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
