import { Flag } from "./Flag.js";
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
  BELLIGERENCE,
  claimableProvinces,
  blueprintsFor,
  controlBlocker,
  giveBlueprintBlocker,
  partners,
  recallBlocker,
  requestBlueprintBlocker,
  demandBlocker,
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
  liberateBlocker,
  liberationProvinces,
  masterOf,
  neutralityOf,
  puppetsOf,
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
  if (masterOf(state, target) === you) withUs.push(`Our puppet: follows us to war, grants access and pays 20% of its resources.`);
  if (masterOf(state, you) === target) withUs.push(`We are their puppet: they decide our foreign policy.`);
  const ourClaims = claimableProvinces(state, you, target);
  const theirClaims = claimableProvinces(state, target, you);
  const pnames = (ids: string[]) => ids.slice(0, 4).map((id) => state.provinces[id]?.name ?? id).join(", ") + (ids.length > 4 ? ` and ${ids.length - 4} more` : "");
  if (ourClaims.length) withUs.push(`We claim ${ourClaims.length} of their provinces: ${pnames(ourClaims)}.`);
  if (theirClaims.length) withUs.push(`They claim ${theirClaims.length} of ours: ${pnames(theirClaims)}.`);
  if (state.casusBelli?.some(([a, b]) => a === you && b === target)) withUs.push(`We have a casus belli against them.`);
  const lentOut = Object.values(state.units).filter((u) => u.owner === target && u.lentFrom === you);
  const lentIn = Object.values(state.units).filter((u) => u.owner === you && u.lentFrom === target);
  if (lentOut.length) withUs.push(`We have lent them ${lentOut.length} division${lentOut.length === 1 ? "" : "s"} (expeditionary force).`);
  if (lentIn.length) withUs.push(`They have lent us ${lentIn.length} division${lentIn.length === 1 ? "" : "s"} (expeditionary force).`);
  if (state.militaryControl?.[target] === you) withUs.push(`We command their army, navy and air force.`);
  if (state.militaryControl?.[you] === target) withUs.push(`They command our army, navy and air force.`);
  if (state.casusBelli?.some(([a, b]) => a === target && b === you)) withUs.push(`They have a casus belli against us.`);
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
  const master = masterOf(state, target);
  if (master) theirs.push(<Line key="pm" label="Puppet of" tags={[master]} state={state} />);
  const puppets = puppetsOf(state, target);
  if (puppets.length) theirs.push(<Line key="pp" label="Puppets" tags={puppets} state={state} />);
  const pacts = (state.pacts ?? []).filter((p) => p.a === target || p.b === target).map((p) => (p.a === target ? p.b : p.a));
  if (pacts.length) theirs.push(<Line key="p" label="Pacts with" tags={pacts} state={state} />);
  const accIn = (state.access ?? []).filter(([g]) => g === target).map(([, h]) => h);
  const accOut = (state.access ?? []).filter(([, h]) => h === target).map(([g]) => g);
  if (accIn.length) theirs.push(<Line key="ai" label="Access in" tags={accIn} state={state} />);
  if (accOut.length) theirs.push(<Line key="ao" label="Grants access to" tags={accOut} state={state} />);
  if (theirs.length === 0) theirs.push(<div key="none" className="muted">No wars, alliances or agreements.</div>);

  // Handlingar.
  const actions: Action[] = [];
  const gone = state.capitulated.includes(target);
  if (gone && !self) {
    const ids = liberationProvinces(state, you, target);
    actions.push({
      name: `Liberate ${n.name}`,
      cost: 0,
      note: `Returns ${ids.length} core province${ids.length === 1 ? "" : "s"}; they become our puppet; belligerence ${BELLIGERENCE.liberate}`,
      blocker: liberateBlocker(state, you, target),
      run: () => onOrder({ type: "liberate", target }),
    });
  }
  if (!self && !gone) {
    actions.push({
      name: "Influence nation",
      cost: DIPLO_COST.influence,
      note: `Relation +${influenceGain(state, you, target)}`,
      blocker: influenceBlocker(state, you, target),
      run: () => onOrder({ type: "influence", target }),
    });
    if (partners(state, you, target)) {
      if (state.militaryControl?.[target] === you) {
        actions.push({ name: "Release military control", cost: 0, note: "The AI commands their forces again", blocker: null, run: () => onOrder({ type: "releaseControl", target }) });
      } else {
        actions.push({
          name: "Take military control",
          cost: 0,
          note: "We command their divisions, fleets and air wings; the AI still runs their production, research and diplomacy",
          blocker: controlBlocker(state, you, target),
          run: () => onOrder({ type: "takeControl", target }),
        });
      }
      if (lentOut.length) {
        actions.push({
          name: `Recall expeditionary force (${lentOut.length})`,
          cost: 0,
          note: "The divisions return to our command where they stand",
          blocker: recallBlocker(state, you, lentOut.map((u) => u.id)),
          run: () => onOrder({ type: "recallUnits", unitIds: lentOut.map((u) => u.id) }),
        });
      }
    }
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
      if (ourClaims.length && !mine?.members.includes(target)) {
        actions.push({
          name: `Demand ${ourClaims.length === 1 ? (state.provinces[ourClaims[0]!]?.name ?? "territory") : `${ourClaims.length} provinces`}`,
          cost: DIPLO_COST.demand,
          note: `Yes: the land is ours, belligerence +${BELLIGERENCE.demandAccepted}. No: casus belli`,
          blocker: demandBlocker(state, you, target) ?? diploCostBlocker(state, you, target, "demand"),
          run: () => onOrder({ type: "demandTerritory", target }),
        });
      }
      if (masterOf(state, target) === you) {
        actions.push({ name: "Release puppet", cost: 0, note: `Independent again; relation +30, belligerence ${BELLIGERENCE.releasePuppet}`, blocker: null, run: () => onOrder({ type: "releasePuppet", target }) });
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
        <Flag state={state} tag={target} size={18} /> {n.name}
        {state.humanNations.includes(target) && <span className="human" title="Human player"> ●</span>}
      </h2>
      <p className="prodnote">
        {f ? `${f.name}${f.leader === target ? " (leader)" : ""}` : lean ? `Leans towards the ${factionById(state, lean)?.name ?? lean}` : "No faction"}
        {ic !== undefined && ` · ${Math.round(ic)} IC`}
        {state.economy?.[target]?.hidden && (
          <span className="dim" title="Their production, stockpiles and research are hidden. Allies share theirs; a codebreaking lead of 2 over their encryption reveals them.">
            {" "}
            · economy unknown
          </span>
        )}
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
          <h3>Actions</h3>
          <p className="dpointsline" title={`+${diploIncome(state, you).toFixed(1)} per day (0.5 + IC/100), up to 100`}>
            You have <strong>{Math.floor(diploPointsOf(state, you))}</strong> diplomatic points
          </p>
          <ul className="nactions">
            {actions.map((a) => (
              <li key={a.name} className={a.blocker ? "blocked" : ""} title={a.blocker ?? (a.note || undefined)}>
                <button className="small" disabled={!!a.blocker} onClick={a.run}>
                  {a.name}
                </button>
                {a.cost > 0 && <span className="ncost">{a.cost} pts</span>}
              </li>
            ))}
            {!gone && <li
              className={war ? "" : warBlocker(state, you, target) ? "blocked" : ""}
              title={war ? "Offer or demand terms" : (warBlocker(state, you, target) ?? (warNote(state, you, target) || `Belligerence +20 without a casus belli; relations fall with everyone`))}
            >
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
            </li>}
          </ul>
          {partners(state, you, target) && <Blueprints state={state} you={you} target={target} onOrder={onOrder} />}
        </>
      )}
    </div>
  );
}

/** Ritningar: ge en teknik vi har, eller be om en de har. */
function Blueprints({ state, you, target, onOrder }: { state: GameState; you: NationTag; target: NationTag; onOrder: (o: Order) => void }) {
  const [give, setGive] = useState("");
  const [ask, setAsk] = useState("");
  const giveList = blueprintsFor(state, you, target);
  const askList = blueprintsFor(state, target, you);
  const giveErr = give ? giveBlueprintBlocker(state, you, target, give) : "Choose a technology";
  const askErr = ask ? (requestBlueprintBlocker(state, you, target, ask) ?? diploCostBlocker(state, you, target, "blueprint")) : "Choose a technology";
  const row = (label: string, list: { id: string; name: string }[], value: string, set: (v: string) => void, err: string | null, run: () => void, title: string) => (
    <li className={list.length === 0 ? "blocked" : ""} title={list.length === 0 ? "Nothing they could use right now" : title}>
      <select value={value} onChange={(e) => set(e.target.value)} disabled={list.length === 0}>
        <option value="">{list.length === 0 ? "None available" : `${label} (${list.length})…`}</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button
        className="small"
        disabled={!!err}
        title={err ?? undefined}
        onClick={() => {
          run();
          set("");
        }}
      >
        {label}
      </button>
      <span className="ncost">{DIPLO_COST.blueprint} pts</span>
    </li>
  );
  return (
    <>
      <h3>Blueprints</h3>
      <ul className="nactions blueprints">
        {row("Give", giveList, give, setGive, giveErr, () => onOrder({ type: "giveBlueprint", target, tech: give }), `They get the technology at once`)}
        {row("Ask for", askList, ask, setAsk, askErr, () => onOrder({ type: "requestBlueprint", target, tech: ask }), `If they agree we get the technology at once`)}
      </ul>
    </>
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
  demand: "territorial demand",
  blueprint: "blueprint request",
  trade: "trade offer",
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
  demand: ["gives in to our demands", "rejects our demands"],
  blueprint: ["shares the blueprint", "keeps the blueprint to itself"],
  trade: ["accepts our trade offer", "declines our trade offer"],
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
        {r.kind === "blueprint" && result.accepted && r.tech && <p>We now have {state.technologies?.[r.tech]?.name ?? r.tech}.</p>}
        {r.kind === "demand" && (
          <p>
            {result.accepted
              ? `${r.provinces?.length ?? 0} province${r.provinces?.length === 1 ? "" : "s"} handed over: ${(r.provinces ?? []).map((id) => state.provinces[id]?.name ?? id).join(", ")}. Belligerence +${BELLIGERENCE.demandAccepted}.`
              : `We now have a casus belli against ${name(r.to)}: we may declare war regardless of neutrality.`}
          </p>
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
