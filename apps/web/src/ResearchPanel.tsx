import { useState } from "react";
import {
  daysLeft,
  describeEffect,
  RESEARCH_SLOT_IC,
  researchBlocker,
  researchSlots,
  TECH_AREA_NAMES,
  TECH_AREAS,
  type GameState,
  type NationTag,
  type Order,
  type TechArea,
  type Technology,
} from "@otw/sim";

/** Forskning: platser, pågående och väntande tekniker, och teknikträdet per område. */
export function ResearchPanel({
  state,
  you,
  onOrder,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  onOrder: (o: Order) => void;
  onClose: () => void;
}) {
  const [area, setArea] = useState<TechArea>("infantry");
  const r = state.research?.[you];
  const techs = state.technologies ?? {};
  const slots = researchSlots(state, you);
  if (!r) {
    return (
      <div className="prodpanel" role="dialog" aria-label="Research">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>Research</h2>
        <p className="prodnote">There is no research in this scenario.</p>
      </div>
    );
  }
  const funding = r.funding ?? 1;
  const eta = (id: string) => {
    const d = daysLeft(state, you, id);
    return Number.isFinite(d) && funding >= 0.05 ? Math.ceil(d / funding) : null;
  };
  const name = (id: string) => techs[id]?.name ?? id;
  const strengths = (Object.entries(r.bonus ?? {}) as [TechArea, number][]).filter(([, v]) => v > 0);
  const list = Object.values(techs)
    .filter((t) => t.area === area)
    .sort((a, b) => a.year - b.year || a.name.localeCompare(b.name));

  const status = (t: Technology) => {
    if (r.done.includes(t.id)) return "done";
    if (r.active.includes(t.id)) return "active";
    if (r.queue.includes(t.id)) return "queued";
    return researchBlocker(state, you, t.id) ? "locked" : "available";
  };

  return (
    <div className="prodpanel mainpanel researchpanel" role="dialog" aria-label="Research">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Research</h2>
      <div className="panelbody">
      <div className="icline">
        <strong>
          {r.active.length} / {slots} slots
        </strong>
        <span className="icsub">
          {RESEARCH_SLOT_IC} IC per active slot per day
          {(r.icSpent ?? 0) > 0 && ` · ${r.icSpent} IC yesterday`}
          {funding < 0.999 && ` · only ${Math.round(funding * 100)}% funded`}
        </span>
      </div>
      {slots === 0 && <p className="prodnote warn">Research needs at least 10 IC.</p>}
      <p className="prodnote">
        One slot per 30 IC (up to 5). Technologies take longer before their historical year and less time after it.
        {strengths.length > 0 && (
          <>
            {" "}
            National strengths: {strengths.map(([a, v]) => `${TECH_AREA_NAMES[a]} +${Math.round(v * 100)}%`).join(", ")}.
          </>
        )}
      </p>

      <h3>Researching</h3>
      {r.active.length === 0 ? (
        <p className="prodnote">{slots > 0 ? "Nothing – choose technologies below." : "Nothing."}</p>
      ) : (
        <ul className="prodqueue">
          {r.active.map((id) => (
            <li key={id}>
              <span className="techname">{name(id)}</span>
              <span className="techbar" title={`${Math.round((r.progress[id] ?? 0) * 100)}%`}>
                <span style={{ width: `${(r.progress[id] ?? 0) * 100}%` }} />
              </span>
              <span className="icsub">{eta(id) !== null ? `~${eta(id)} d` : ""}</span>
              <button className="small" onClick={() => onOrder({ type: "unqueueResearch", tech: id })} title="Progress is kept">
                Stop
              </button>
            </li>
          ))}
        </ul>
      )}
      {r.queue.length > 0 && (
        <>
          <h3>Queue</h3>
          <ol className="prodqueue techqueue">
            {r.queue.map((id) => (
              <li key={id}>
                <span className="techname">{name(id)}</span>
                {(r.progress[id] ?? 0) > 0 && <span className="icsub">{Math.round((r.progress[id] ?? 0) * 100)}% done</span>}
                <button className="small" onClick={() => onOrder({ type: "prioritizeResearch", tech: id })} title="Research this next">
                  Next
                </button>
                <button className="small" onClick={() => onOrder({ type: "unqueueResearch", tech: id })}>
                  Remove
                </button>
              </li>
            ))}
          </ol>
        </>
      )}

      <div className="techtabs" role="tablist">
        {TECH_AREAS.map((a) => {
          const total = Object.values(techs).filter((t) => t.area === a);
          const done = total.filter((t) => r.done.includes(t.id)).length;
          return (
            <button key={a} role="tab" aria-selected={a === area} className={a === area ? "active" : ""} onClick={() => setArea(a)}>
              {TECH_AREA_NAMES[a]}{" "}
              <span className="icsub">
                {done}/{total.length}
              </span>
            </button>
          );
        })}
      </div>
      <ul className="techlist">
        {list.map((t) => {
          const st = status(t);
          const blocker = st === "locked" ? researchBlocker(state, you, t.id) : null;
          const days = st === "done" ? null : eta(t.id);
          return (
            <li key={t.id} className={`tech ${st}`}>
              <div className="techhead">
                <strong>{t.name}</strong> <span className="techyear">{t.year}</span>
                <span className="techstate">
                  {st === "done"
                    ? "Researched"
                    : st === "active"
                      ? `Researching · ${Math.round((r.progress[t.id] ?? 0) * 100)}%`
                      : st === "queued"
                        ? "Queued"
                        : days !== null
                          ? `~${days} days`
                          : ""}
                </span>
                {st === "available" && (
                  <button className="small" disabled={slots === 0} onClick={() => onOrder({ type: "queueResearch", tech: t.id })}>
                    Research
                  </button>
                )}
              </div>
              <div className="techfx">{t.effects.map((e) => describeEffect(state, e)).join(" · ")}</div>
              {blocker && <div className="techreq">{blocker}</div>}
            </li>
          );
        })}
      </ul>
      </div>
    </div>
  );
}
