import { useState } from "react";
import { CRISIS_OPTION_EFFECT, CRISIS_OPTION_TEXT, HOURS_PER_DAY, leaderTitle, type GameState, type Order } from "@otw/sim";

/**
 * Frågor om befälhavare (command.ts): historiska avsättningar och kriser med val. Visas som
 * eventdialogen, efter eventen; följderna står vid hovring och rådgivarna väljer efter 14 dagar.
 */
export function CrisisDialog({ state, you, onOrder }: { state: GameState; you: string; onOrder: (o: Order) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const mine = (state.commandCrises ?? []).filter((c) => c.nation === you);
  const c = mine[0];
  if (!c) return null;
  const l = state.leaders?.[c.leader];
  const days = Math.max(0, Math.ceil((c.deadlineTick - state.tick) / HOURS_PER_DAY));
  const shown = c.options.find((o) => o === hover);
  return (
    <div className="eventdialog" role="dialog" aria-label={c.title}>
      <h2>{c.title}</h2>
      {l && <p className="crisisleader">{leaderTitle(state, l)} · skill {l.skill}</p>}
      <p>{c.text}</p>
      <div className="eventoptions" onMouseLeave={() => setHover(null)}>
        {c.options.map((o) => (
          <button key={o} onMouseEnter={() => setHover(o)} onFocus={() => setHover(o)} onClick={() => onOrder({ type: "resolveCrisis", id: c.id, option: o })}>
            {CRISIS_OPTION_TEXT[o]}
          </button>
        ))}
      </div>
      <div className="eventeffects" aria-live="polite">
        {shown ? <span>{CRISIS_OPTION_EFFECT[shown]}</span> : <span>Point at a choice to see what it leads to.</span>}
      </div>
      <p className="eventfoot">
        If you do not choose, your advisers will decide in {days} {days === 1 ? "day" : "days"}.
        {mine.length > 1 && ` ${mine.length - 1} more waiting.`}
      </p>
    </div>
  );
}
