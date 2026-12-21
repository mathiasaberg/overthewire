import { useMemo, useState } from "react";
import {
  techNationalName,
  daysLeft,
  describeEffect,
  exclusiveChoice,
  exclusiveRoot,
  RESEARCH_SLOT_IC,
  researchCost,
  researchOutlook,
  researchBlocker,
  researchSlots,
  TECH_AREA_NAMES,
  TECH_AREAS,
  UPGRADE_COST_AIR,
  UPGRADE_COST_LAND,
  type GameState,
  type NationTag,
  type Order,
  type TechArea,
  type Technology,
} from "@otw/sim";

/** Tidslinjens mått (px): kolumn per år, rad per gren (fler banor när flera tekniker har samma år). */
const COL_W = 118;
const LANE_H = 42;
const BOX_W = 108;
const BOX_H = 34;
const LABEL_W = 150;

type Status = "done" | "active" | "queued" | "available" | "locked" | "ruled";

interface Layout {
  years: number[];
  rows: { line: string; top: number; height: number; school?: Technology }[];
  pos: Map<string, { x: number; y: number }>;
  width: number;
  height: number;
}

/** Placerar en kategoris tekniker: år som kolumner, grenar som rader. */
function layoutArea(state: GameState, techs: Technology[]): Layout {
  // Åren 1936– som sammanhängande kolumner; tidigare år (t.ex. 1918) får en egen kolumn utan glapp.
  const maxYear = Math.max(...techs.map((t) => t.year), 1945);
  const years = [...new Set(techs.map((t) => t.year).filter((y) => y < 1936))].sort((a, b) => a - b);
  for (let y = 1936; y <= maxYear; y++) years.push(y);
  const col = (y: number) => years.indexOf(y);
  // Grenarnas ordning: efter första teknikens år och sedan namn.
  const lines = new Map<string, Technology[]>();
  for (const t of techs) {
    const l = t.line ?? "Other";
    lines.set(l, [...(lines.get(l) ?? []), t]);
  }
  const order = [...lines.entries()].sort((a, b) => {
    const ya = Math.min(...a[1].map((t) => t.year)), yb = Math.min(...b[1].map((t) => t.year));
    // "Common" (gemensamma doktriner) först.
    if (a[0] === "Common") return -1;
    if (b[0] === "Common") return 1;
    return ya - yb || a[0].localeCompare(b[0]);
  });
  const pos = new Map<string, { x: number; y: number }>();
  const rows: Layout["rows"] = [];
  let top = 0;
  for (const [line, list] of order) {
    // Inom samma år: tekniker vars krav finns i samma gren läggs efter kraven (roten överst).
    const inLine = new Set(list.map((t) => t.id));
    const depth = (t: Technology, seen = new Set<string>()): number => {
      if (seen.has(t.id)) return 0;
      seen.add(t.id);
      let d = 0;
      for (const q of t.requires) {
        const p = state.technologies?.[q];
        if (p && inLine.has(q)) d = Math.max(d, 1 + depth(p, seen));
      }
      return d;
    };
    list.sort((a, b) => a.year - b.year || depth(a) - depth(b) || a.name.localeCompare(b.name));
    // Banor: samma år i samma gren läggs under varandra.
    const lanes: number[][] = [];
    for (const t of list) {
      let lane = lanes.findIndex((ys) => !ys.includes(t.year));
      if (lane < 0) lane = lanes.push([]) - 1;
      lanes[lane]!.push(t.year);
      pos.set(t.id, { x: LABEL_W + col(t.year) * COL_W + (COL_W - BOX_W) / 2, y: top + lane * LANE_H + (LANE_H - BOX_H) / 2 });
    }
    const height = Math.max(1, lanes.length) * LANE_H;
    const school = list.find((t) => t.exclusive);
    rows.push({ line, top, height, school });
    top += height + 6;
  }
  void state;
  return { years, rows, pos, width: LABEL_W + years.length * COL_W, height: top };
}

/** Forskning: platser och kö till vänster, teknikträdet per kategori som tidslinje till höger. */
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
  const [picked, setPicked] = useState<string | null>(null);
  const r = state.research?.[you];
  const techs = state.technologies ?? {};
  const slots = researchSlots(state, you);
  const inArea = useMemo(() => Object.values(techs).filter((t) => t.area === area), [techs, area]);
  const layout = useMemo(() => layoutArea(state, inArea), [state, inArea]);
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
  const outlook = researchOutlook(state, you);
  const eta = (id: string) => {
    const d = daysLeft(state, you, id);
    return Number.isFinite(d) && funding >= 0.05 ? Math.ceil(d / funding) : null;
  };
  const name = (id: string) => techs[id]?.name ?? id;
  const strengths = (Object.entries(r.bonus ?? {}) as [TechArea, number][]).filter(([, v]) => v > 0);
  const status = (t: Technology): Status => {
    if (r.done.includes(t.id)) return "done";
    if (r.active.includes(t.id)) return "active";
    if (r.queue.includes(t.id)) return "queued";
    if (exclusiveChoice(state, you, t)) return "ruled";
    return researchBlocker(state, you, t.id) ? "locked" : "available";
  };
  const sel = picked ? techs[picked] : undefined;

  return (
    <div className="prodpanel mainpanel researchpanel" role="dialog" aria-label="Research">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Research</h2>
      <div className="researchgrid">
        <aside className="researchside">
          <div className="icline">
            <strong>
              {r.active.length} / {slots} slots
            </strong>
            <span className="icsub">
              {researchCost(Math.max(1, r.active.length))} IC per day
              {(r.icSpent ?? 0) > 0 && ` · ${r.icSpent} IC yesterday`}
              {funding < 0.999 && ` · only ${Math.round(funding * 100)}% funded`}
            </span>
          </div>
          {slots === 0 && <p className="prodnote warn">Research needs at least 10 IC.</p>}
          <p className="prodnote">
            One slot per 30 IC (up to 5). Each extra slot costs more: {Array.from({ length: Math.max(1, slots) }, (_, i) => RESEARCH_SLOT_IC * (i + 1)).join(" + ")} IC per
            day. Technologies take longer before their year and less time after it.
            {strengths.length > 0 && <> National strengths: {strengths.map(([a, v]) => `${TECH_AREA_NAMES[a]} +${Math.round(v * 100)}%`).join(", ")}.</>}
          </p>
          {outlook.remaining > 0 && (
            <p className="prodnote outlook">
              With all slots busy you can finish about <strong>{outlook.possible}</strong> of the <strong>{outlook.remaining}</strong> technologies up to
              1945. Choose what matters.
            </p>
          )}
          <h3>Researching</h3>
          {r.active.length === 0 ? (
            <p className="prodnote">{slots > 0 ? "Nothing – pick a technology in the tree." : "Nothing."}</p>
          ) : (
            <ul className="prodqueue">
              {r.active.map((id) => (
                <li key={id}>
                  <button className="linkbtn techname" onClick={() => (setPicked(id), setArea(techs[id]?.area ?? area))}>
                    {name(id)}
                  </button>
                  <span className="techbar" title={`${Math.round((r.progress[id] ?? 0) * 100)}%`}>
                    <span style={{ width: `${(r.progress[id] ?? 0) * 100}%` }} />
                  </span>
                  <span className="icsub">{eta(id) !== null ? `~${eta(id)} d` : ""}</span>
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
                    <button className="linkbtn techname" onClick={() => (setPicked(id), setArea(techs[id]?.area ?? area))}>
                      {name(id)}
                    </button>
                    <button className="small" onClick={() => onOrder({ type: "prioritizeResearch", tech: id })} title="Research this next">
                      Next
                    </button>
                    <button className="small" onClick={() => onOrder({ type: "unqueueResearch", tech: id })} aria-label={`Remove ${name(id)}`}>
                      ×
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
          {sel && <TechDetails state={state} you={you} tech={sel} status={status(sel)} eta={eta(sel.id)} slots={slots} onOrder={onOrder} onPick={setPicked} />}
        </aside>
        <section className="researchmain">
          <div className="techtabs" role="tablist">
            {TECH_AREAS.map((a) => {
              const total = Object.values(techs).filter((t) => t.area === a);
              if (total.length === 0) return null;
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
          <div className="techtree" role="tabpanel">
            <div className="techcanvas" style={{ width: layout.width, height: layout.height + 26 }}>
              {/* Årsaxeln. */}
              <div className="techyears" style={{ width: layout.width }}>
                <span className="techcorner" style={{ width: LABEL_W - 8 }} />
                {layout.years.map((y, i) => (
                  <span key={y} style={{ left: LABEL_W + i * COL_W, width: COL_W }}>
                    {y}
                  </span>
                ))}
              </div>
              <div className="techbody" style={{ top: 26 }}>
                {/* Fryst kolumn bakom radernas namn (täcker även glappen mellan raderna). */}
                <div className="techgutter" style={{ width: LABEL_W - 8, height: layout.height }} />
                {/* Grenarna (rader) med namn; skolor markeras. */}
                {layout.rows.map((row) => {
                  const chosen = row.school ? r.done.includes(row.school.id) || r.active.includes(row.school.id) || r.queue.includes(row.school.id) : false;
                  const ruled = row.school ? !!exclusiveChoice(state, you, row.school) : false;
                  return (
                    <div key={row.line} className={`techrow${ruled ? " ruled" : ""}${chosen ? " chosen" : ""}`} style={{ top: row.top, height: row.height, width: layout.width }}>
                      <span className="techline" style={{ width: LABEL_W - 8 }}>
                        {row.line}
                        {row.school && <em className="schooltag">{chosen ? "Chosen path" : ruled ? "Path not taken" : "Choose one"}</em>}
                      </span>
                    </div>
                  );
                })}
                {/* Pilar från krav till teknik (inom kategorin). */}
                <svg className="techarrows" width={layout.width} height={layout.height}>
                  {inArea.flatMap((t) =>
                    t.requires.flatMap((q) => {
                      const a = layout.pos.get(q), b = layout.pos.get(t.id);
                      if (!a || !b) return [];
                      const x1 = a.x + BOX_W, y1 = a.y + BOX_H / 2, x2 = b.x, y2 = b.y + BOX_H / 2;
                      const mx = (x1 + x2) / 2;
                      const done = r.done.includes(q);
                      return [<path key={`${q}>${t.id}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 4},${y2}`} className={done ? "done" : ""} markerEnd="url(#techarrow)" />];
                    }),
                  )}
                  <defs>
                    <marker id="techarrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                      <path d="M0,0 L6,3 L0,6 z" />
                    </marker>
                  </defs>
                </svg>
                {inArea.map((t) => {
                  const p = layout.pos.get(t.id)!;
                  const st = status(t);
                  const prog = r.progress[t.id] ?? 0;
                  return (
                    <button
                      key={t.id}
                      className={`technode ${st}${picked === t.id ? " picked" : ""}${t.model ? " model" : ""}`}
                      style={{ left: p.x, top: p.y, width: BOX_W, height: BOX_H }}
                      onClick={() => setPicked(t.id)}
                      onDoubleClick={() => st === "available" && slots > 0 && onOrder({ type: "queueResearch", tech: t.id })}
                      title={`${t.name} (${t.year})${techNationalName(state, t.id, you) ? ` – ${techNationalName(state, t.id, you)}` : ""}${t.description ? ` – ${t.description}` : ""}`}
                    >
                      <span className="tnname">{t.name}</span>
                      {(st === "active" || (st === "queued" && prog > 0)) && (
                        <span className="tnbar">
                          <span style={{ width: `${prog * 100}%` }} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="prodnote techlegend">
            <span className="technode done" /> researched <span className="technode active" /> researching <span className="technode queued" /> queued{" "}
            <span className="technode available" /> available <span className="technode locked" /> needs earlier technology <span className="technode ruled" /> path not taken ·
            bold frame = new unit generation · double-click to queue
          </p>
        </section>
      </div>
    </div>
  );
}

/** Detaljer för den valda tekniken: beskrivning, effekter, krav, modell och doktrinval. */
function TechDetails({
  state,
  you,
  tech,
  status,
  eta,
  slots,
  onOrder,
  onPick,
}: {
  state: GameState;
  you: NationTag;
  tech: Technology;
  status: Status;
  eta: number | null;
  slots: number;
  onOrder: (o: Order) => void;
  onPick: (id: string) => void;
}) {
  const techs = state.technologies ?? {};
  const blocker = status === "locked" || status === "ruled" ? researchBlocker(state, you, tech.id) : null;
  const root = exclusiveRoot(state, tech);
  // Valgrupp: de andra skolornas rötter som utesluts om man väljer den här.
  const rivals = root?.exclusive ? Object.values(techs).filter((t) => t.exclusive === root.exclusive && t.id !== root.id) : [];
  const types = new Set<string>();
  if (tech.model)
    for (const e of tech.effects) {
      if ("units" in e && e.units !== "all") e.units.forEach((u) => types.add(state.unitTypes[u]?.name ?? u));
      if ("ships" in e) e.ships.forEach((u) => types.add(state.shipTypes?.[u]?.name ?? u));
      if ("air" in e) e.air.forEach((u) => types.add(state.airTypes?.[u]?.name ?? u));
    }
  const isShip = tech.effects.some((e) => "ships" in e);
  const isAir = tech.effects.some((e) => "air" in e);
  const r = state.research?.[you];
  return (
    <div className="techdetails">
      <h3>
        {tech.name} {!tech.name.includes(String(tech.year)) && <span className="techyear">{tech.year}</span>}
      </h3>
      {techNationalName(state, tech.id, you) && <div className="technational">{techNationalName(state, tech.id, you)}</div>}
      <div className="icsub">
        {TECH_AREA_NAMES[tech.area]}
        {tech.line ? ` · ${tech.line}` : ""} ·{" "}
        {status === "done"
          ? "Researched"
          : status === "active"
            ? `Researching · ${Math.round((r?.progress[tech.id] ?? 0) * 100)}%`
            : status === "queued"
              ? "Queued"
              : status === "ruled"
                ? "Path not taken"
                : eta !== null
                  ? `~${eta} days`
                  : ""}
      </div>
      {tech.description && <p className="techdesc">{tech.description}</p>}
      <ul className="techfxlist">
        {tech.effects.map((e, i) => (
          <li key={i}>{describeEffect(state, e)}</li>
        ))}
      </ul>
      {tech.model && (
        <p className="prodnote">
          New generation for {[...types].join(", ")}. New units get it at once;{" "}
          {isShip
            ? "ships keep the model they were built with."
            : `existing ${isAir ? "air wings" : "divisions"} upgrade gradually, about ${Math.round((isAir ? UPGRADE_COST_AIR : UPGRADE_COST_LAND) * 100)}% of their cost each (up to a fifth of your IC goes to upgrades).`}
        </p>
      )}
      {rivals.length > 0 && status !== "done" && status !== "ruled" && !(r?.done.includes(root!.id) || (r?.progress[root!.id] ?? 0) > 0) && (
        <p className="prodnote warn">Choosing this path rules out {rivals.map((t) => t.line ?? t.name).join(", ")} for good.</p>
      )}
      {tech.requires.length > 0 && (
        <div className="techreqs">
          Requires:{" "}
          {tech.requires.map((q, i) => (
            <span key={q}>
              {i > 0 && ", "}
              <button className={`linkbtn${r?.done.includes(q) ? " done" : ""}`} onClick={() => onPick(q)}>
                {techs[q]?.name ?? q}
              </button>
            </span>
          ))}
        </div>
      )}
      {blocker && <div className="techreq">{blocker}</div>}
      <div className="sideactions">
        {status === "available" && (
          <>
            <button className="small primary" disabled={slots === 0} onClick={() => onOrder({ type: "queueResearch", tech: tech.id })}>
              Research
            </button>
            <button
              className="small"
              disabled={slots === 0}
              onClick={() => {
                onOrder({ type: "queueResearch", tech: tech.id });
                onOrder({ type: "prioritizeResearch", tech: tech.id });
              }}
            >
              Research next
            </button>
          </>
        )}
        {status === "queued" && (
          <button className="small" onClick={() => onOrder({ type: "prioritizeResearch", tech: tech.id })}>
            Research next
          </button>
        )}
        {(status === "queued" || status === "active") && (
          <button className="small" onClick={() => onOrder({ type: "unqueueResearch", tech: tech.id })} title="Progress is kept">
            {status === "active" ? "Stop" : "Remove"}
          </button>
        )}
      </div>
    </div>
  );
}
