import { useState } from "react";
import { airTypeOf, shipTypeOf, statsOf, type GameState, type NationTag, type UnitId } from "@otw/sim";

/*
 * Sammanställningar i fönstret Forces: alla divisioner, alla flygflottiljer och alla flottor, med
 * läge, styrka, organisation och uppdrag. Tabellerna sorteras med ett klick på en rubrik; en rad
 * med divisioner väljer divisionen på kartan.
 */

type Col<T> = { key: string; label: string; value: (x: T) => string | number; title?: string; left?: boolean };

function SortTable<T>({ rows, cols, onRow, rowKey, initial }: { rows: T[]; cols: Col<T>[]; onRow?: (x: T) => void; rowKey: (x: T) => string; initial: string }) {
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: initial, desc: false });
  const col = cols.find((c) => c.key === sort.key) ?? cols[0]!;
  const sorted = [...rows].sort((a, b) => {
    const x = col.value(a), y = col.value(b);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return sort.desc ? -c : c;
  });
  return (
    <table className="restable forcestable">
      <thead>
        <tr>
          {cols.map((c) => (
            <th
              key={c.key}
              title={c.title ?? "Sort"}
              className={c.left ? "left" : undefined}
              onClick={() => setSort((s) => ({ key: c.key, desc: s.key === c.key ? !s.desc : false }))}
            >
              {c.label}
              {sort.key === c.key ? (sort.desc ? " ▾" : " ▴") : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((x) => (
          <tr key={rowKey(x)} onClick={onRow ? () => onRow(x) : undefined} className={onRow ? "clickrow" : undefined}>
            {cols.map((c) => (
              <td key={c.key} className={c.left ? "left" : undefined}>
                {c.value(x)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const pct = (x: number) => Math.round(x);

/** Alla egna divisioner. */
export function DivisionTable({ state, you, onSelect }: { state: GameState; you: NationTag; onSelect: (ids: UnitId[]) => void }) {
  const armyOf = new Map<string, string>();
  for (const a of Object.values(state.armies ?? {})) if (a.owner === you) for (const id of a.units) armyOf.set(id, a.name);
  const fighting = new Set(Object.values(state.battles).flatMap((b) => [...b.attackers, ...b.defenders]));
  const units = Object.values(state.units).filter((u) => u.owner === you);
  const status = (u: (typeof units)[number]) => (fighting.has(u.id) ? "In battle" : u.rail ? "Rail" : u.path.length > 0 ? `→ ${state.provinces[u.path.at(-1)!]?.name ?? ""}` : "");
  const byType = new Map<string, number>();
  for (const u of units) byType.set(u.type, (byType.get(u.type) ?? 0) + 1);
  return (
    <>
      <p className="prodnote">
        {units.length} divisions:{" "}
        {[...byType.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([t, n]) => `${n} ${state.unitTypes[t]?.name ?? t}`)
          .join(", ")}
        . Click a row to select the division on the map.
      </p>
      <SortTable
        rows={units}
        rowKey={(u) => u.id}
        initial="name"
        onRow={(u) => onSelect([u.id])}
        cols={[
          { key: "name", label: "Division", left: true, value: (u) => u.name },
          { key: "type", label: "Type", left: true, value: (u) => state.unitTypes[u.type]?.name ?? u.type },
          { key: "where", label: "Province", left: true, value: (u) => state.provinces[u.location]?.name ?? u.location },
          { key: "army", label: "Army", left: true, value: (u) => armyOf.get(u.id) ?? "" },
          { key: "str", label: "Str", value: (u) => pct(u.strength), title: "Strength %" },
          { key: "org", label: "Org", value: (u) => pct((u.org / statsOf(state, u).maxOrg) * 100), title: "Organisation %" },
          { key: "exp", label: "Exp", value: (u) => pct(u.experience ?? 0), title: "Experience (0–100)" },
          { key: "status", label: "Status", left: true, value: status },
        ]}
      />
    </>
  );
}

const MISSION_NAMES: Record<string, string> = {
  air_superiority: "Air superiority",
  intercept: "Intercept",
  escort: "Escort",
  ground_support: "Ground support",
  interdiction: "Interdiction",
  strategic_bombing: "Strategic bombing",
  naval_strike: "Naval strike",
  airdrop: "Airdrop",
};

/** Alla egna flygflottiljer. */
export function WingTable({ state, you }: { state: GameState; you: NationTag }) {
  const wings = Object.values(state.wings ?? {}).filter((w) => w.owner === you);
  const place = (id: string) => state.provinces[id]?.name ?? state.seaZones?.[id]?.name ?? id;
  const byBase = new Map<string, number>();
  for (const w of wings) byBase.set(w.base, (byBase.get(w.base) ?? 0) + 1);
  return (
    <>
      <p className="prodnote">
        {wings.length} wings at {byBase.size} bases. Wings on a mission fly from their base to the target and back for every sortie.
      </p>
      <SortTable
        rows={wings}
        rowKey={(w) => w.id}
        initial="name"
        cols={[
          { key: "name", label: "Wing", left: true, value: (w) => w.name },
          { key: "type", label: "Type", left: true, value: (w) => airTypeOf(state, w)?.name ?? w.type },
          { key: "base", label: "Base", left: true, value: (w) => (w.rebase ? `${place(w.base)} → ${place(w.rebase.to)}` : place(w.base)) },
          { key: "mission", label: "Mission", left: true, value: (w) => (w.mission ? `${MISSION_NAMES[w.mission.type] ?? w.mission.type}: ${place(w.mission.target)}` : "") },
          { key: "cmd", label: "Command", left: true, value: (w) => (w.command ? state.airCommands?.[w.command]?.name ?? "" : "") },
          { key: "str", label: "Str", value: (w) => pct(w.strength) },
          { key: "org", label: "Org", value: (w) => pct((w.org / (airTypeOf(state, w)?.maxOrg ?? 30)) * 100) },
          { key: "exp", label: "Exp", value: (w) => pct(w.experience ?? 0) },
        ]}
      />
    </>
  );
}

const FLEET_MISSIONS: Record<string, string> = { port: "In port", patrol: "Patrol", raid: "Convoy raiding", escort: "Convoy escort", strike: "Strike" };

/** Alla egna flottor. */
export function FleetTable({ state, you }: { state: GameState; you: NationTag }) {
  const fleets = Object.values(state.fleets ?? {}).filter((f) => f.owner === you);
  const place = (id: string) => state.provinces[id]?.name ?? state.seaZones?.[id]?.name ?? id;
  const ships = fleets.flatMap((f) => f.ships.filter((s) => s.strength > 0));
  const byType = new Map<string, number>();
  for (const s of ships) {
    const n = shipTypeOf(state, s)?.name ?? s.type;
    byType.set(n, (byType.get(n) ?? 0) + 1);
  }
  const mix = (f: (typeof fleets)[number]) => {
    const m = new Map<string, number>();
    for (const s of f.ships) if (s.strength > 0) m.set(s.type, (m.get(s.type) ?? 0) + 1);
    return [...m.entries()].map(([t, n]) => `${n} ${state.shipTypes?.[t]?.name ?? t}`).join(", ");
  };
  const avg = (f: (typeof fleets)[number], g: (s: (typeof ships)[number]) => number) => {
    const live = f.ships.filter((s) => s.strength > 0);
    return live.length ? live.reduce((a, s) => a + g(s), 0) / live.length : 0;
  };
  return (
    <>
      <p className="prodnote">
        {fleets.length} fleets with {ships.length} ships:{" "}
        {[...byType.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([t, n]) => `${n} ${t}`)
          .join(", ")}
        .
      </p>
      <SortTable
        rows={fleets}
        rowKey={(f) => f.id}
        initial="name"
        cols={[
          { key: "name", label: "Fleet", left: true, value: (f) => f.name },
          { key: "where", label: "Location", left: true, value: (f) => (f.path.length ? `${place(f.location)} → ${place(f.path.at(-1)!)}` : place(f.location)) },
          { key: "mission", label: "Mission", left: true, value: (f) => (f.retreating ? "Retreating" : FLEET_MISSIONS[f.mission] ?? f.mission) },
          { key: "ships", label: "Ships", left: true, value: mix },
          { key: "cargo", label: "Troops", value: (f) => f.cargo?.length ?? 0, title: "Divisions aboard" },
          { key: "admiral", label: "Admiral", left: true, value: (f) => (f.admiral ? state.leaders?.[f.admiral]?.name ?? "" : "") },
          { key: "str", label: "Str", value: (f) => pct(avg(f, (s) => s.strength)) },
          { key: "org", label: "Org", value: (f) => pct(avg(f, (s) => (s.org / (shipTypeOf(state, s)?.maxOrg ?? 30)) * 100)) },
        ]}
      />
    </>
  );
}
