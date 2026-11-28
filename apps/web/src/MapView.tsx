import { useMemo, useState } from "react";
import type { GameState, Order, UnitId } from "@otw/sim";

interface Props {
  state: GameState;
  you: string;
  onOrder: (order: Order) => void;
}

/**
 * Tillfällig kartvy (SVG) för Fas 0 – visar provinsgrafen som noder.
 * Ersätts av WebGL-renderaren med provins-bitmap (PixiJS) när kartpipelinen finns.
 *
 * Interaktion (touch-först): tryck på egen enhet = välj, tryck på provins = flytta dit.
 */
export function MapView({ state, you, onOrder }: Props) {
  const [selected, setSelected] = useState<UnitId | null>(null);
  const provinces = Object.values(state.provinces);

  const edges = useMemo(() => {
    const seen = new Set<string>();
    const out: [string, string][] = [];
    for (const p of provinces) {
      for (const n of p.neighbors) {
        const key = [p.id, n].sort().join("|");
        if (!seen.has(key)) {
          seen.add(key);
          out.push([p.id, n]);
        }
      }
    }
    return out;
  }, [state.provinces]); // grannskap ändras inte under spelet

  const unitsByProvince = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const u of Object.values(state.units)) {
      m.set(u.location, [...(m.get(u.location) ?? []), u.id]);
    }
    return m;
  }, [state.units]);

  const selectedUnit = selected ? state.units[selected] : undefined;

  return (
    <svg className="map" viewBox="300 60 540 440" onClick={() => setSelected(null)}>
      {edges.map(([a, b]) => {
        const pa = state.provinces[a]!;
        const pb = state.provinces[b]!;
        return <line key={`${a}-${b}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} className="edge" />;
      })}

      {selectedUnit && selectedUnit.path.length > 0 && (
        <polyline
          className="route"
          points={[selectedUnit.location, ...selectedUnit.path]
            .map((id) => `${state.provinces[id]!.x},${state.provinces[id]!.y}`)
            .join(" ")}
        />
      )}

      {provinces.map((p) => (
        <g
          key={p.id}
          className="province"
          onClick={(e) => {
            e.stopPropagation();
            if (selected) onOrder({ type: "move", unitId: selected, target: p.id });
          }}
        >
          <circle cx={p.x} cy={p.y} r={26} fill={state.nations[p.controller]?.color ?? "#888"} />
          <text x={p.x} y={p.y + 40} className="label">
            {p.name}
          </text>
        </g>
      ))}

      {provinces.flatMap((p) =>
        (unitsByProvince.get(p.id) ?? []).map((uid, i, arr) => {
          const u = state.units[uid]!;
          const own = u.owner === you;
          const x = p.x - (arr.length - 1) * 11 + i * 22;
          return (
            <g
              key={uid}
              className={`unit ${own ? "own" : ""} ${selected === uid ? "selected" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                if (own) setSelected(uid === selected ? null : uid);
                else if (selected) onOrder({ type: "move", unitId: selected, target: p.id });
              }}
            >
              {/* Stor osynlig träffyta för fingrar */}
              <rect x={x - 14} y={p.y - 16} width={28} height={32} fill="transparent" />
              <rect x={x - 10} y={p.y - 8} width={20} height={16} rx={2} fill={state.nations[u.owner]?.color} />
              <text x={x} y={p.y + 4} className="strength">
                {Math.round(u.strength / 10)}
              </text>
            </g>
          );
        }),
      )}

      {selectedUnit && (
        <text x={310} y={80} className="hint">
          {selectedUnit.name} vald – tryck på en provins för att flytta
        </text>
      )}
    </svg>
  );
}
