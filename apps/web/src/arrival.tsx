/**
 * Ankomst för marschorder (som i HoI2): så snart som möjligt, tillsammans med den långsammaste, eller
 * vid en vald tidpunkt (datum och timme). Divisioner som är närmare väntar med avfärden; de som inte
 * hinner går direkt och kommer fram så snart de kan.
 */
import { dateAt, type GameState } from "@otw/sim";

export type ArrivalMode = "asap" | "together" | "at";

export interface Arrival {
  mode: ArrivalMode;
  /** Vald ankomst (tick) när mode är "at". */
  at: number | null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Tick för ett datum och en timme (UTC som spelets klocka). */
export function tickOf(state: GameState, ymd: string, hour: number): number {
  const start = Date.parse(`${state.startDate}T00:00:00Z`);
  const t = Date.parse(`${ymd}T${pad(hour)}:00:00Z`);
  return Math.round((t - start) / 3_600_000);
}

/** "14 Sep 1939 06:00" för en tick. */
export function tickLabel(state: GameState, tick: number): string {
  const d = dateAt(state.startDate, tick);
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year} ${pad(d.hour)}:00`;
}

/** Förslag när man väljer "At": två dygn fram, avrundat till nästa hela sextimmarspass. */
export function defaultArrival(state: GameState): number {
  const t = state.tick + 48;
  const d = dateAt(state.startDate, t);
  return t + ((6 - (d.hour % 6)) % 6);
}

export function ArrivalPicker({
  state,
  arrival,
  several,
  onChange,
}: {
  state: GameState;
  arrival: Arrival;
  /** Flera egna divisioner valda (då går "Together"). */
  several: boolean;
  onChange: (a: Arrival) => void;
}) {
  const mode = arrival.mode === "together" && !several ? "asap" : arrival.mode;
  const at = arrival.at ?? defaultArrival(state);
  const d = dateAt(state.startDate, at);
  const ymd = `${d.year}-${pad(d.month)}-${pad(d.day)}`;
  const now = dateAt(state.startDate, state.tick);
  const minYmd = `${now.year}-${pad(now.month)}-${pad(now.day)}`;
  const passed = mode === "at" && at <= state.tick;
  const pick = (m: ArrivalMode) => onChange({ mode: m, at: m === "at" ? (arrival.at && arrival.at > state.tick ? arrival.at : defaultArrival(state)) : arrival.at });
  return (
    <div className="arrival" role="group" aria-label="Arrival">
      <span className="arrivallabel">Arrive</span>
      <div className="seg">
        <button className={mode === "asap" ? "on" : ""} onClick={() => pick("asap")} title="Each division moves at once and arrives as soon as it can">
          ASAP
        </button>
        {several && (
          <button className={mode === "together" ? "on" : ""} onClick={() => pick("together")} title="Closer divisions wait, so that all reach the target together with the slowest (as in HoI2)">
            Together
          </button>
        )}
        <button className={mode === "at" ? "on" : ""} onClick={() => pick("at")} title="Choose a date and hour: divisions wait and depart so that they arrive then">
          At time
        </button>
      </div>
      {mode === "at" && (
        <div className="arrivalat">
          <input
            type="date"
            value={ymd}
            min={minYmd}
            aria-label="Arrival date"
            onChange={(e) => e.target.value && onChange({ mode: "at", at: tickOf(state, e.target.value, d.hour) })}
          />
          <select value={d.hour} aria-label="Arrival hour" onChange={(e) => onChange({ mode: "at", at: tickOf(state, ymd, Number(e.target.value)) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {pad(h)}:00
              </option>
            ))}
          </select>
          {passed && <span className="lossy">That time has passed – orders go out at once.</span>}
        </div>
      )}
    </div>
  );
}
