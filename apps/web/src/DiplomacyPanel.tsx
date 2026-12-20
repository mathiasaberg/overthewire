import { Fragment, useState } from "react";
import { RelationBar, useOpenNation } from "./NationDialog.js";
import { RESOURCE_NAMES,
  atWar,
  factionOf,
  hasAccess,
  hasGuarantee,
  pactBetween,
  HOURS_PER_DAY,
  JOIN_NEUTRALITY,
  joinBlocker,
  liberatable,
  masterOf,
  neutralityOf,
  puppetsOf,
  relationOf,
  diploPointsOf,
  diploIncome,
  WAR_NEUTRALITY,
  warBlocker,
  type DiploRequest,
  type GameState,
  type NationTag,
  type Order,
} from "@otw/sim";

/** Neutralitet som en stapel med gränserna för krig (40) och fraktion (60). */
export function NeutralityBar({ value }: { value: number }) {
  return (
    <span className="neutbar" title={`Neutrality ${Math.round(value)}: war needs ${WAR_NEUTRALITY} or lower, joining a faction ${JOIN_NEUTRALITY} or lower`}>
      <span className="neutfill" style={{ width: `${value}%` }} />
      <span className="neutmark" style={{ left: `${WAR_NEUTRALITY}%` }} />
      <span className="neutmark" style={{ left: `${JOIN_NEUTRALITY}%` }} />
    </span>
  );
}

/** Fraktioner, neutralitet, krigsorsaker och diplomatiska handlingar. */
export function DiplomacyPanel({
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
  const [filter, setFilter] = useState("");
  const [confirmWar, setConfirmWar] = useState<NationTag | null>(null);
  const openNation = useOpenNation();
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  const mine = factionOf(state, you);
  const leader = mine?.leader === you;
  const neutrality = neutralityOf(state, you);
  const factions = state.factions ?? [];
  const cbs = (state.casusBelli ?? []).filter(([a]) => a === you);
  const enemiesOf = state.wars
    .filter(([a, b]) => a === you || b === you)
    .map(([a, b]) => (a === you ? b : a))
    .sort((a, b) => name(a).localeCompare(name(b)));
  const waiting = (state.diploRequests ?? []).filter((r) => r.from === you);
  const days = (tick: number) => Math.max(1, Math.ceil((tick - state.tick) / HOURS_PER_DAY));
  const pacts = (state.pacts ?? []).filter((p) => p.a === you || p.b === you);
  const given = (state.guarantees ?? []).filter(([g]) => g === you).map(([, t]) => t);
  const received = (state.guarantees ?? []).filter(([, t]) => t === you).map(([g]) => g);
  const accessIn = (state.access ?? []).filter(([g]) => g === you).map(([, h]) => h);
  const accessOut = (state.access ?? []).filter(([, h]) => h === you).map(([g]) => g);
  const myPuppets = puppetsOf(state, you);
  const myMaster = masterOf(state, you);
  const freeable = liberatable(state, you);
  const agreements = pacts.length + given.length + received.length + accessIn.length + accessOut.length + myPuppets.length + (myMaster ? 1 : 0) + freeable.length;

  const q = filter.trim().toLowerCase();
  const nations = Object.keys(state.nations)
    .filter((t) => t !== you && !state.capitulated.includes(t))
    .filter((t) => !q || name(t).toLowerCase().includes(q) || t.toLowerCase() === q)
    .sort((a, b) => {
      // Spelbara och fraktionsmedlemmar först, sedan alfabetiskt.
      const rank = (t: NationTag) => (state.nations[t]?.playable ? 0 : factionOf(state, t) ? 1 : 2);
      return rank(a) - rank(b) || name(a).localeCompare(name(b));
    });

  return (
    <div className="prodpanel mainpanel diplopanel" role="dialog" aria-label="Diplomacy">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Diplomacy</h2>
      <div className="panelbody">

      <div className="diplome">
        <div>
          <span className="dlabel">Neutrality</span> <NeutralityBar value={neutrality} /> <strong>{Math.round(neutrality)}</strong>
        </div>
        <p className="prodnote">
          {neutrality <= WAR_NEUTRALITY
            ? "You may declare war on anyone."
            : `You may only declare war with a casus belli until neutrality falls to ${WAR_NEUTRALITY}.`}{" "}
          Neutrality falls as other nations go to war and are annexed, and through events.
        </p>
        {state.diploPoints && (
          <>
            <p className="dpointsline" title={`+${diploIncome(state, you).toFixed(1)} per day (0.5 + IC/100), up to 100`}>
              You have <strong>{Math.floor(diploPointsOf(state, you))}</strong> diplomatic points
            </p>
            <p className="prodnote">Click a nation for relations and diplomatic actions.</p>
          </>
        )}
        {enemiesOf.length > 0 && (
          <div className="atwar">
            <span className="dlabel">At war with</span>{" "}
            {enemiesOf.map((t) => (
              <button key={t} className="warchip" onClick={() => openNation(t)} title={`${name(t)}: peace terms and diplomacy`}>
                <span className="sideflag" style={{ background: state.nations[t]?.color }} /> {name(t)}
              </button>
            ))}
          </div>
        )}
        {cbs.length > 0 && (
          <p className="prodnote">
            <strong>Casus belli</strong> against {cbs.map(([, b]) => name(b)).join(", ")}.
          </p>
        )}
        <div>
          <span className="dlabel">Faction</span>{" "}
          {mine ? (
            <>
              <span className="fchip" style={{ background: mine.color }} /> <strong>{mine.name}</strong>
              {leader ? " (leader)" : ` – led by ${name(mine.leader)}`}{" "}
              {!leader && (
                <button
                  className="small"
                  disabled={state.wars.some(([a, b]) => a === you || b === you)}
                  title={state.wars.some(([a, b]) => a === you || b === you) ? "You can only leave while at peace" : ""}
                  onClick={() => onOrder({ type: "leaveFaction" })}
                >
                  Leave
                </button>
              )}
            </>
          ) : (
            "None"
          )}
        </div>
      </div>

      {agreements > 0 && (
        <>
          <h3>Agreements</h3>
          <ul className="agreements">
            {myMaster && (
              <li>
                We are a puppet of{" "}
                <button className="nationlink" onClick={() => openNation(myMaster)}>
                  {name(myMaster)}
                </button>
                : they decide our foreign policy
              </li>
            )}
            {myPuppets.map((p) => (
              <li key={`pp${p}`}>
                Our puppet{" "}
                <button className="nationlink" onClick={() => openNation(p)}>
                  {name(p)}
                </button>{" "}
                – follows us to war and pays 20% of its resources
              </li>
            ))}
            {freeable.map((t) => (
              <li key={`lib${t}`}>
                We hold core land of the fallen{" "}
                <button className="nationlink" onClick={() => openNation(t)}>
                  {name(t)}
                </button>{" "}
                – it can be liberated
              </li>
            ))}
            {pacts.map((p) => {
              const other = p.a === you ? p.b : p.a;
              return (
                <li key={`p${other}`}>
                  Non-aggression pact with <strong>{name(other)}</strong>
                  {p.endsTick !== undefined ? ` – ends in ${days(p.endsTick)} days` : ""}
                </li>
              );
            })}
            {given.map((t) => (
              <li key={`g${t}`}>
                We guarantee <strong>{name(t)}</strong>
              </li>
            ))}
            {received.map((g) => (
              <li key={`r${g}`}>
                <strong>{name(g)}</strong> guarantees our independence
              </li>
            ))}
            {accessIn.map((h) => (
              <li key={`ai${h}`}>
                Military access in <strong>{name(h)}</strong>
              </li>
            ))}
            {accessOut.map((g) => (
              <li key={`ao${g}`}>
                <strong>{name(g)}</strong> has military access in our land{" "}
                <button className="small" onClick={() => onOrder({ type: "revokeAccess", guest: g })}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Factions</h3>
      <div className="factions">
        {factions.map((f) => {
          const blocker = joinBlocker(state, you, f.id);
          const asked = waiting.some((r) => r.kind === "join" && r.faction === f.id);
          return (
            <div key={f.id} className="faction">
              <div className="fhead">
                <span className="fchip" style={{ background: f.color }} /> <strong>{f.name}</strong>
                {f !== mine && (
                  <button
                    className="small"
                    disabled={!!blocker || asked}
                    title={blocker ?? ""}
                    onClick={() => onOrder({ type: "joinFaction", faction: f.id })}
                  >
                    {asked ? "Asked to join" : "Ask to join"}
                  </button>
                )}
              </div>
              <div className="fmembers">
                {[...f.members].sort((a, b) => Number(b === f.leader) - Number(a === f.leader) || name(a).localeCompare(name(b))).map((m) => (
                  <span key={m} className={m === f.leader ? "leader" : ""}>
                    {name(m)}
                    {m === f.leader ? " ★" : ""}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <h3>Nations</h3>
      <input className="dfilter" placeholder="Filter nations…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <table className="restable diplotable">
        <thead>
          <tr>
            <th>Nation</th>
            <th>Faction</th>
            <th>Relation</th>
            <th>Neutrality</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {nations.map((t) => {
            const f = factionOf(state, t);
            const war = atWar(state, you, t);
            const blocker = warBlocker(state, you, t);
            const inviteBlock = leader && mine && !f ? joinBlocker(state, t, mine.id) : null;
            const invited = waiting.some((r) => r.kind === "invite" && r.to === t);
            const pact = pactBetween(state, you, t);
            const marks = [
              pact && "pact",
              hasGuarantee(state, you, t) && "guaranteed",
              hasGuarantee(state, t, you) && "guarantor",
              hasAccess(state, you, t) && !f?.members.includes(you) && "access",
            ].filter(Boolean) as string[];
            return (
              <Fragment key={t}>
                <tr className={war ? "atwar" : ""}>
                  <td>
                    <button className="dname" onClick={() => openNation(t)} title="Open diplomacy with this nation">
                      <span className="fchip" style={{ background: state.nations[t]?.color }} /> {name(t)}
                      {state.humanNations.includes(t) && <span className="human" title="Human player"> ●</span>}
                      {marks.length > 0 && <span className="dmarks"> · {marks.join(", ")}</span>}
                    </button>
                  </td>
                  <td>{f ? f.name : <span className="muted">–</span>}</td>
                  <td className="drel">
                    <RelationBar value={relationOf(state, you, t)} /> {Math.round(relationOf(state, you, t))}
                  </td>
                  <td>{Math.round(neutralityOf(state, t))}</td>
                  <td className="dactions">
                    {war ? (
                      <span className="warlabel">At war</span>
                    ) : f && f === mine ? (
                      <span className="muted">Ally</span>
                    ) : (
                      <>
                        {leader && mine && !f && (
                          <button
                            className="small"
                            disabled={!!inviteBlock || invited}
                            title={inviteBlock ?? ""}
                            onClick={() => onOrder({ type: "inviteFaction", target: t })}
                          >
                            {invited ? "Invited" : "Invite"}
                          </button>
                        )}
                        {confirmWar === t ? (
                          <button
                            className="small danger"
                            onClick={() => {
                              onOrder({ type: "declareWar", target: t });
                              setConfirmWar(null);
                            }}
                          >
                            Confirm war
                          </button>
                        ) : (
                          <button className="small" disabled={!!blocker} title={blocker ?? warNote(state, you, t)} onClick={() => setConfirmWar(t)}>
                            War…
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

/** Vilka som dras in om `you` förklarar krig mot `target`. */
export function warNote(state: GameState, you: NationTag, target: NationTag): string {
  const f = factionOf(state, target);
  const theirs = f ? f.members.filter((m) => m !== target && !state.capitulated.includes(m)) : [];
  const mine = factionOf(state, you);
  const parts: string[] = [];
  if (theirs.length > 0) parts.push(`${f!.name} members (${theirs.map((m) => state.nations[m]?.name ?? m).join(", ")}) will be called to defend ${state.nations[target]?.name}.`);
  const guarantors = (state.guarantees ?? []).filter(([g, t]) => t === target && g !== you).map(([g]) => state.nations[g]?.name ?? g);
  if (guarantors.length > 0) parts.push(`${guarantors.join(" and ")} guarantee${guarantors.length === 1 ? "s" : ""} their independence and will be called to war.`);
  if (mine && mine.leader === you && mine.members.length > 1) parts.push(`Your faction members will be asked to join.`);
  return parts.join(" ");
}

/** En förfrågan till spelaren: kallelse till krig, ansökan eller inbjudan. */
export function IncomingDiplo({ state, you, onOrder }: { state: GameState; you: NationTag; onOrder: (o: Order) => void }) {
  const req: DiploRequest | undefined = (state.diploRequests ?? []).find((r) => r.to === you);
  if (!req) return null;
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  const faction = state.factions?.find((f) => f.id === req.faction);
  const days = Math.max(0, Math.ceil((req.expiresTick - state.tick) / HOURS_PER_DAY));
  let title: string;
  let body: string;
  let yes: string;
  let no: string;
  if (req.kind === "call" && req.guarantee) {
    title = `${name(req.from)} is under attack`;
    body = `${name(req.enemy!)} has declared war on ${name(req.from)}, whose independence we have guaranteed.`;
    yes = `Honour the guarantee: war on ${name(req.enemy!)}`;
    no = "Stay out";
  } else if (req.kind === "access") {
    title = `${name(req.from)} asks for military access`;
    body = `${name(req.from)} wants its troops to pass through and draw supply in our land. We can revoke access later; their troops then go home.`;
    yes = "Grant access";
    no = "Refuse";
  } else if (req.kind === "pact") {
    title = `${name(req.from)} proposes a pact`;
    body = `${name(req.from)} proposes a non-aggression pact. Neither side can declare war while it lasts; cancelling it takes 30 days.`;
    yes = "Sign the pact";
    no = "Decline";
  } else if (req.kind === "call") {
    title = req.defensive ? `${name(req.from)} is under attack` : `${name(req.from)} calls us to war`;
    body = req.defensive
      ? `${name(req.enemy!)} has declared war on ${name(req.from)}. As members of the ${faction?.name ?? "faction"}, we are called to their defence.`
      : `${name(req.from)} has declared war on ${name(req.enemy!)} and asks the ${faction?.name ?? "faction"} to join.`;
    yes = `Declare war on ${name(req.enemy!)}`;
    no = "Stay out";
  } else if (req.kind === "trade" && req.trade) {
    const t = req.trade;
    const what = `${t.amount} ${RESOURCE_NAMES[t.resource].toLowerCase()} per day`;
    title = `${name(req.from)} proposes a trade`;
    const payment = t.payResource && t.payAmount ? `${t.payAmount} ${RESOURCE_NAMES[t.payResource].toLowerCase()} per day` : `${t.price} IC per day${t.price === 0 ? " (nothing)" : ""}`;
    body = t.buy
      ? `${name(req.from)} wants to buy ${what} from us and pay ${payment}.`
      : `${name(req.from)} offers to sell us ${what} for ${payment}.`;
    yes = "Accept";
    no = "Decline";
  } else if (req.kind === "blueprint") {
    const tech = req.tech ? (state.technologies?.[req.tech]?.name ?? req.tech) : "a technology";
    title = `${name(req.from)} asks for a blueprint`;
    body = `${name(req.from)} asks us to share ${tech}. They would get the technology at once.`;
    yes = "Share it";
    no = "Refuse";
  } else if (req.kind === "demand") {
    const ids = req.provinces ?? [];
    title = `${name(req.from)} demands territory`;
    body = `${name(req.from)} demands ${ids.map((id) => state.provinces[id]?.name ?? id).join(", ")}. If we refuse, they gain a casus belli against us.`;
    yes = "Give in";
    no = "Refuse";
  } else if (req.kind === "alliance") {
    title = `${name(req.from)} offers an alliance`;
    body = `${name(req.from)} proposes a new alliance with itself as leader. Members share military access and supply, and are called to each other's defence.`;
    yes = "Form the alliance";
    no = "Decline";
  } else if (req.kind === "join") {
    title = `${name(req.from)} asks to join`;
    body = `${name(req.from)} wants to join the ${faction?.name}. Members share military access and supply, and are called to each other's defence.`;
    yes = "Welcome them";
    no = "Refuse";
  } else {
    title = `Invitation from ${name(req.from)}`;
    body = `${name(req.from)} invites us to join the ${faction?.name}. Members share military access and supply, and are called to each other's defence.`;
    yes = `Join the ${faction?.name}`;
    no = "Decline";
  }
  return (
    <div className="eventdialog peacedialog" role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <p>{body}</p>
      <div className="eventoptions">
        <button onClick={() => onOrder({ type: "respondDiplo", requestId: req.id, accept: true })}>{yes}</button>
        <button onClick={() => onOrder({ type: "respondDiplo", requestId: req.id, accept: false })}>{no}</button>
      </div>
      <p className="eventfoot">
        If we do not answer within {days} {days === 1 ? "day" : "days"}, the answer is no.
      </p>
    </div>
  );
}
