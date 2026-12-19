/**
 * Diplomatifönstret per land (plan/design-diplomati-2.md § 4) och svarsrutan (§ 3).
 *
 * Fönstret öppnas när man klickar på ett lands namn (NationLink). Överst landet, relationen med oss
 * och våra diplomatiska poäng; sedan avtal med oss, landets förbindelser med andra och alla
 * diplomatiska handlingar med kostnad – de som inte går är gråa med skälet utskrivet.
 */
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  allianceBlocker,
  atWar,
  belligerenceOf,
  diploCostBlocker,
  diploIncome,
  diploPointsOf,
  DIPLO_COST,
  factionById,
  factionOf,
  guaranteeBlocker,
  hasAccess,
  hasAccessGrant,
  hasGuarantee,
  HOURS_PER_DAY,
  influenceBlocker,
  influenceGain,
  joinBlocker,
  neutralityOf,
  pactBetween,
  relationLabel,
  relationOf,
  warBlocker,
  type DiploRequest,
  type GameState,
  type NationTag,
  type Order,
} from "@otw/sim";
import { NeutralityBar, warNote } from "./DiplomacyPanel.js";
import { useEscape } from "./escape.js";

/** Öppnar landsfönstret var som helst i gränssnittet. */
const NationCtx = createContext<(tag: NationTag) => void>(() => {});
export const NationProvider = NationCtx.Provider;
export function useOpenNation() {
  return useContext(NationCtx);
}

/** Ett landsnamn som öppnar landsfönstret. */
export function NationLink({ state, tag, children }: { state: GameState; tag: NationTag; children?: ReactNode }) {
  const open = useOpenNation();
  return (
    <button
      className="nationlink"
      onClick={(e) => {
        e.stopPropagation();
        open(tag);
      }}
      title={`Diplomacy with ${state.nations[tag]?.name ?? tag}`}
    >
      {children ?? state.nations[tag]?.name ?? tag}
    </button>
  );
}

/** Relationen som stapel −200 … +200 med mitten markerad. */
export function RelationBar({ value }: { value: number }) {
  const pct = ((value + 200) / 400) * 100;
  const left = Math.min(50, pct), width = Math.abs(pct - 50);
  return (
    <span className="relbar" title={`Relation ${Math.round(value)} (−200 … +200): ${relationLabel(value)}`}>
      <span className={`relfill ${value >= 0 ? "pos" : "neg"}`} style={{ left: `${left}%`, width: `${width}%` }} />
      <span className="relmid" />
    </span>
  );
}

const sign = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

export function NationDialog({
  state,
  you,
  target,
  onOrder,
  onPeace,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  target: NationTag;
  onOrder: (o: Order) => void;
  onPeace: (tag: NationTag) => void;
  onClose: () => void;
}) {
  useEscape(true, onClose);
  const [confirmWar, setConfirmWar] = useState(false);
  const n = state.nations[target];
  if (!n) return null;
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  const self = target === you;
  const rel = relationOf(state, you, target);
  const f = factionOf(state, target);
  const mine = factionOf(state, you);
  const lean = state.lean?.[target];
  const war = atWar(state, you, target);
  const pact = pactBetween(state, you, target);
  const days = (tick: number) => Math.max(1, Math.ceil((tick - state.tick) / HOURS_PER_DAY));
  const pendingTo = (state.diploRequests ?? []).filter((r) => r.from === you && r.to === target);
  const pendingFrom = (state.diploRequests ?? []).filter((r) => r.to === you && r.from === target);
  const cooldown = state.diploCooldown?.[`${you}|${target}`];
  const ic = state.economy?.[target]?.ic;

  // Avtal med oss.
  const withUs: string[] = [];
  if (war) withUs.push(`At war with us.`);
  if (mine && f === mine) withUs.push(`Fellow member of the ${mine.name}: military access and shared supply.`);
  if (pact) withUs.push(pact.endsTick === undefined ? "Non-aggression pact." : `Non-aggression pact, cancelled: ends in ${days(pact.endsTick)} days.`);
  if (hasAccessGrant(state, you, target)) withUs.push(`We have military access in ${n.name}.`);
  if (hasAccessGrant(state, target, you)) withUs.push(`${n.name} has military access in our land.`);
  if (hasGuarantee(state, you, target)) withUs.push(`We guarantee their independence.`);
  if (hasGuarantee(state, target, you)) withUs.push(`They guarantee our independence.`);
  for (const t of state.trades ?? []) {
    if ((t.importer === you && t.exporter === target) || (t.exporter === you && t.importer === target)) {
      withUs.push(`Trade: ${t.exporter === you ? "we sell" : "we buy"} ${t.amount} ${t.resource} per day for ${t.price} IC.`);
    }
  }
  for (const r of pendingTo) withUs.push(`Waiting for their answer: ${REQUEST_NAMES[r.kind]}.`);
  for (const r of pendingFrom) withUs.push(`They await our answer: ${REQUEST_NAMES[r.kind]}.`);
  if (cooldown !== undefined && cooldown > state.tick) withUs.push(`We can contact them again in ${days(cooldown)} days.`);

  // Landets förbindelser.
  const theirs: ReactNode[] = [];
  const enemies = state.wars.filter(([a, b]) => a === target || b === target).map(([a, b]) => (a === target ? b : a));
  if (enemies.length) theirs.push(<Line key="w" label="At war with" tags={enemies} state={state} />);
  if (f) {
    theirs.push(
      <div key="f" className="nline">
        <span className="nlabel">Faction</span>
        <span>
          <span className="fchip" style={{ background: f.color }} /> {f.name}
          {f.leader === target ? " (leader)" : ""}: {f.members.filter((m) => m !== target).map((m, i) => (
            <span key={m}>
              {i > 0 && ", "}
              <NationLink state={state} tag={m} />
            </span>
          ))}
        </span>
      </div>,
    );
  }
  const gGiven = (state.guarantees ?? []).filter(([g]) => g === target).map(([, t]) => t);
  const gGot = (state.guarantees ?? []).filter(([, t]) => t === target).map(([g]) => g);
  if (gGiven.length) theirs.push(<Line key="gg" label="Guarantees" tags={gGiven} state={state} />);
  if (gGot.length) theirs.push(<Line key="gr" label="Guaranteed by" tags={gGot} state={state} />);
  const pacts = (state.pacts ?? []).filter((p) => p.a === target || p.b === target).map((p) => (p.a === target ? p.b : p.a));
  if (pacts.length) theirs.push(<Line key="p" label="Pacts with" tags={pacts} state={state} />);
  const accIn = (state.access ?? []).filter(([g]) => g === target).map(([, h]) => h);
  const accOut = (state.access ?? []).filter(([, h]) => h === target).map(([g]) => g);
  if (accIn.length) theirs.push(<Line key="ai" label="Access in" tags={accIn} state={state} />);
  if (accOut.length) theirs.push(<Line key="ao" label="Grants access to" tags={accOut} state={state} />);
  if (theirs.length === 0) theirs.push(<div key="none" className="muted">No wars, alliances or agreements.</div>);

  // Handlingar.
  const actions: Action[] = [];
  if (!self) {
    actions.push({
      name: "Influence nation",
      cost: DIPLO_COST.influence,
      note: `Relation +${influenceGain(state, you, target)}; no answer needed`,
      blocker: influenceBlocker(state, you, target),
      run: () => onOrder({ type: "influence", target }),
    });
    if (mine && mine.leader === you && !f) {
      actions.push({
        name: `Invite to the ${mine.name}`,
        cost: DIPLO_COST.invite,
        note: "Members share access and supply and defend each other",
        blocker: joinBlocker(state, target, mine.id) ?? asked(pendingTo, "invite") ?? diploCostBlocker(state, you, target, "invite"),
        run: () => onOrder({ type: "inviteFaction", target }),
      });
    }
    if (f && !mine) {
      actions.push({
        name: `Ask to join the ${f.name}`,
        cost: DIPLO_COST.join,
        note: `${name(f.leader)} decides`,
        blocker: joinBlocker(state, you, f.id) ?? diploCostBlocker(state, you, f.leader, "join"),
        run: () => onOrder({ type: "joinFaction", faction: f.id }),
      });
    }
    if (!f && !mine) {
      actions.push({
        name: "Offer alliance",
        cost: DIPLO_COST.alliance,
        note: "Forms a new alliance with us as leader",
        blocker: allianceBlocker(state, you, target) ?? asked(pendingTo, "alliance") ?? diploCostBlocker(state, you, target, "alliance"),
        run: () => onOrder({ type: "offerAlliance", target }),
      });
    }
    if (!war && !(mine && f === mine)) {
      if (!hasAccess(state, you, target)) {
        actions.push({
          name: "Request military access",
          cost: DIPLO_COST.access,
          note: "Our troops may enter and draw supply through their land",
          blocker: asked(pendingTo, "access") ?? diploCostBlocker(state, you, target, "access"),
          run: () => onOrder({ type: "requestAccess", target }),
        });
      }
      if (hasAccessGrant(state, target, you)) {
        actions.push({ name: "Revoke their military access", cost: 0, note: "Their troops go home", blocker: null, run: () => onOrder({ type: "revokeAccess", guest: target }) });
      }
      if (!pact) {
        actions.push({
          name: "Propose non-aggression pact",
          cost: DIPLO_COST.pact,
          note: "Neither side can declare war while it lasts",
          blocker: asked(pendingTo, "pact") ?? diploCostBlocker(state, you, target, "pact"),
          run: () => onOrder({ type: "proposePact", target }),
        });
      } else if (pact.endsTick === undefined) {
        actions.push({ name: "Cancel pact", cost: 0, note: "Ends after 30 days; belligerence +5, relation −40", blocker: null, run: () => onOrder({ type: "cancelPact", target }) });
      }
      if (hasGuarantee(state, you, target)) {
        actions.push({ name: "Withdraw guarantee", cost: 0, note: "", blocker: null, run: () => onOrder({ type: "revokeGuarantee", target }) });
      } else {
        actions.push({
          name: "Guarantee independence",
          cost: DIPLO_COST.guarantee,
          note: "We are called to war if they are attacked; relation +30",
          blocker: guaranteeBlocker(state, you, target) ?? diploCostBlocker(state, you, target, "guarantee"),
          run: () => onOrder({ type: "guarantee", target }),
        });
      }
    }
  }

  return (
    <div className="prodpanel nationdialog" role="dialog" aria-label={`Diplomacy with ${n.name}`}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>
        <span className="fchip big" style={{ background: n.color }} /> {n.name}
        {state.humanNations.includes(target) && <span className="human" title="Human player"> ●</span>}
      </h2>
      <p className="prodnote">
        {f ? `${f.name}${f.leader === target ? " (leader)" : ""}` : lean ? `Leans towards the ${factionById(state, lean)?.name ?? lean}` : "No faction"}
        {ic !== undefined && ` · ${Math.round(ic)} IC`}
      </p>
      <div className="nstats">
        {!self && (
          <div className="nstat">
            <span className="dlabel">Relation with us</span>
            <RelationBar value={rel} />
            <strong>
              {sign(rel)} {relationLabel(rel)}
            </strong>
          </div>
        )}
        <div className="nstat">
          <span className="dlabel">Neutrality</span>
          <NeutralityBar value={neutralityOf(state, target)} />
          <strong>{Math.round(neutralityOf(state, target))}</strong>
        </div>
        <div className="nstat" title="Rises with wars of aggression, annexations and demands; pulls everyone's relations down. Falls slowly with good behaviour.">
          <span className="dlabel">Belligerence</span>
          <span className="neutbar">
            <span className="neutfill bell" style={{ width: `${belligerenceOf(state, target)}%` }} />
          </span>
          <strong>{Math.round(belligerenceOf(state, target))}</strong>
        </div>
      </div>

      {!self && (
        <>
          <h3>With us</h3>
          {withUs.length ? (
            <ul className="nlist">
              {withUs.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">No agreements.</p>
          )}
        </>
      )}

      <h3>Relations with others</h3>
      <div className="nrels">{theirs}</div>

      {!self && (
        <>
          <h3>
            Actions{" "}
            <span className="dpoints" title={`+${diploIncome(state, you).toFixed(1)} per day (0.5 + IC/100), up to 100`}>
              {Math.floor(diploPointsOf(state, you))} diplomatic points
            </span>
          </h3>
          <ul className="nactions">
            {actions.map((a) => (
              <li key={a.name} className={a.blocker ? "blocked" : ""}>
                <button className="small" disabled={!!a.blocker} onClick={a.run}>
                  {a.name}
                </button>
                {a.cost > 0 && <span className="ncost">{a.cost} pts</span>}
                <span className="nnote">{a.blocker ?? a.note}</span>
              </li>
            ))}
            <li className={war ? "" : warBlocker(state, you, target) ? "blocked" : ""}>
              {war ? (
                <button className="small" onClick={() => onPeace(target)}>
                  Negotiate peace
                </button>
              ) : confirmWar ? (
                <button
                  className="small danger"
                  onClick={() => {
                    onOrder({ type: "declareWar", target });
                    setConfirmWar(false);
                  }}
                >
                  Confirm: declare war
                </button>
              ) : (
                <button className="small" disabled={!!warBlocker(state, you, target)} onClick={() => setConfirmWar(true)}>
                  Declare war…
                </button>
              )}
              <span className="ncost" />
              <span className="nnote">
                {war ? "Offer or demand terms" : (warBlocker(state, you, target) ?? (warNote(state, you, target) || `Belligerence +20 without a casus belli; relations fall with everyone`))}
              </span>
            </li>
          </ul>
        </>
      )}
    </div>
  );
}

interface Action {
  name: string;
  cost: number;
  note: string;
  blocker: string | null;
  run: () => void;
}

const REQUEST_NAMES: Record<DiploRequest["kind"], string> = {
  call: "call to war",
  join: "request to join",
  invite: "invitation",
  access: "military access",
  pact: "non-aggression pact",
  alliance: "alliance",
};

function asked(pending: DiploRequest[], kind: DiploRequest["kind"]): string | null {
  return pending.some((r) => r.kind === kind) ? "Already sent; waiting for their answer" : null;
}

function Line({ label, tags, state }: { label: string; tags: NationTag[]; state: GameState }) {
  return (
    <div className="nline">
      <span className="nlabel">{label}</span>
      <span>
        {[...tags].sort().map((t, i) => (
          <span key={t}>
            {i > 0 && ", "}
            <NationLink state={state} tag={t} />
          </span>
        ))}
      </span>
    </div>
  );
}

// --- Svarsrutan -------------------------------------------------------------------------------

/** Ett diplomatiskt besked till spelaren: svar på ett förslag, påverkan eller ett skickat förslag. */
export type DiploResult =
  | {
      id: number;
      kind: "answer";
      request: DiploRequest;
      accepted: boolean;
      reasons?: { text: string; value: number }[];
      relationChange?: number;
      relation?: number;
    }
  | { id: number; kind: "influenced"; to: NationTag; change: number; relation: number }
  | { id: number; kind: "sent"; request: DiploRequest };

const TITLES: Record<DiploRequest["kind"], [string, string]> = {
  call: ["answers our call to war", "refuses our call to war"],
  join: ["welcomes us into the faction", "refuses to let us join"],
  invite: ["accepts our invitation", "declines our invitation"],
  access: ["grants us military access", "refuses us military access"],
  pact: ["signs the non-aggression pact", "declines the non-aggression pact"],
  alliance: ["accepts our alliance", "declines our alliance"],
};

export function DiploResultDialog({ state, result, onClose }: { state: GameState; result: DiploResult; onClose: () => void }) {
  useEscape(true, onClose);
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  let title: string;
  let body: ReactNode = null;
  if (result.kind === "influenced") {
    title = `Our diplomats in ${name(result.to)}`;
    body = (
      <p>
        Relation {sign(result.change)}, now <strong>{sign(result.relation)}</strong> ({relationLabel(result.relation)}).
      </p>
    );
  } else if (result.kind === "sent") {
    title = `Proposal sent to ${name(result.request.to)}`;
    body = <p>{name(result.request.to)} is played by a human and has 14 days to answer ({REQUEST_NAMES[result.request.kind]}).</p>;
  } else {
    const r = result.request;
    const who = r.kind === "join" ? name(r.to) : name(r.to);
    title = `${who} ${TITLES[r.kind][result.accepted ? 0 : 1]}`;
    const reasons = [...(result.reasons ?? [])].filter((x) => Math.abs(x.value) < 999 || true).sort((a, b) => b.value - a.value);
    const total = reasons.reduce((s, x) => s + (Math.abs(x.value) >= 999 ? 0 : x.value), 0);
    body = (
      <>
        {reasons.length > 0 && (
          <table className="reasons">
            <tbody>
              {reasons.map((x) => (
                <tr key={x.text} className={x.value > 0 ? "plus" : "minus"}>
                  <td>{x.text}</td>
                  <td>{Math.abs(x.value) >= 999 ? "✕" : sign(x.value)}</td>
                </tr>
              ))}
              {!reasons.some((x) => Math.abs(x.value) >= 999) && (
                <tr className="total">
                  <td>Total (yes above 0)</td>
                  <td>{sign(total)}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        {result.relationChange !== undefined && (
          <p className="prodnote">
            Relation {sign(result.relationChange)}, now {sign(result.relation ?? 0)} ({relationLabel(result.relation ?? 0)}).
          </p>
        )}
      </>
    );
  }
  const good = result.kind !== "answer" || result.accepted;
  return (
    <div className={`eventdialog diploresult ${good ? "good" : "bad"}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      {body}
      <div className="eventoptions">
        <button onClick={onClose}>OK</button>
      </div>
    </div>
  );
}
