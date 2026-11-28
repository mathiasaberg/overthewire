import type { GameState, Order } from "@otw/sim";
import { HOURS_PER_DAY } from "@otw/sim";

/** Visar spelarens äldsta väntande event, med val och hur länge till AI:n väljer. */
export function EventDialog({ state, you, onOrder }: { state: GameState; you: string; onOrder: (o: Order) => void }) {
  const pending = state.pendingEvents.find((p) => p.nation === you);
  if (!pending) return null;
  const def = state.events.find((d) => d.id === pending.eventId);
  if (!def) return null;
  const days = Math.max(0, Math.ceil((pending.deadlineTick - state.tick) / HOURS_PER_DAY));
  const more = state.pendingEvents.filter((p) => p.nation === you).length - 1;
  return (
    <div className="eventdialog" role="dialog" aria-label={def.title}>
      <h2>{def.title}</h2>
      <p>{def.description}</p>
      <div className="eventoptions">
        {def.options.map((o) => (
          <button key={o.id} onClick={() => onOrder({ type: "eventChoice", key: pending.key, option: o.id })}>
            {o.text}
          </button>
        ))}
      </div>
      <p className="eventfoot">
        If you do not choose, your advisers will decide in {days} {days === 1 ? "day" : "days"}.
        {more > 0 && ` ${more} more event${more > 1 ? "s" : ""} waiting.`}
      </p>
    </div>
  );
}
