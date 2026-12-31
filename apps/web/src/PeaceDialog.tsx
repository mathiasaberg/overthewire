import { useMemo, useState } from "react";
import {
  atWar,
  capitulationStatus,
  provinceValue,
  victoryPointsOf,
  factionOf,
  HOURS_PER_DAY,
  judgePeace,
  peaceRuleBlocker,
  masterOf,
  PUPPET_PEACE_COST,
  warScore,
  type GameState,
  type NationTag,
  type Order,
  type Province,
  type ProvinceId,
} from "@otw/sim";

/** Krigspoäng som en stapel från −100 till 100. */
function ScoreBar({ score }: { score: number }) {
  const left = score >= 0 ? 50 : 50 + score / 2;
  return (
    <div className="scorebar" title={`War score ${score > 0 ? "+" : ""}${score}`}>
      <div className={`fill ${score >= 0 ? "pos" : "neg"}`} style={{ left: `${left}%`, width: `${Math.abs(score) / 2}%` }} />
      <div className="mid" />
    </div>
  );
}

/** Hur mycket av sitt land (efter värde) en nation håller, och var kapitulationen går. */
function Strength({ state, tag, label }: { state: GameState; tag: NationTag; label: string }) {
  const st = capitulationStatus(state, tag);
  const pct = Math.round(st.share * 100);
  const limit = Math.round(st.threshold * 100);
  return (
    <div
      className={`strength ${st.share < st.threshold + 0.1 ? "danger" : ""}`}
      title={
        st.capitalLost
          ? `Capital lost: surrenders below ${limit} % of its land by value`
          : `Surrenders below ${Math.round(st.threshold * 100)} % of its land by value${state.nations[tag]?.peaceRule?.knockedOut ? "" : ", or below 35 % once the capital falls"}`
      }
    >
      <span>
        {label}: {pct} % of own land held{st.capitalLost && " · capital lost"}
      </span>
      <span className="sbar">
        <span style={{ width: `${pct}%` }} />
        <span className="slimit" style={{ left: `${limit}%` }} />
      </span>
    </div>
  );
}

function ProvinceList({
  state,
  provinces,
  chosen,
  toggle,
  tagOf,
}: {
  state: GameState;
  provinces: Province[];
  chosen: Set<ProvinceId>;
  toggle: (id: ProvinceId) => void;
  tagOf: (p: Province) => string | null;
}) {
  if (provinces.length === 0) return <p className="peaceempty">None</p>;
  return (
    <ul className="peacelist">
      {provinces.map((p) => {
        const tag = tagOf(p);
        return (
          <li key={p.id}>
            <label>
              <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="pname">{p.name}</span>
              {state.nations[p.owner]?.capital === p.id && (
                <span className="pval" title="Capital">
                  ★
                </span>
              )}
              {victoryPointsOf(state, p) > 0 && (
                <span className="pval" title={`${victoryPointsOf(state, p)} victory points – worth ${provinceValue(state, p)}`}>
                  {victoryPointsOf(state, p)} VP
                </span>
              )}
              {tag && <span className="ptag">{tag}</span>}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** Förhandla fred med en nation man är i krig med: krav, eftergifter, krigspoäng och bedömning. */
export function PeaceDialog({
  state,
  you,
  target,
  onOrder,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  target: NationTag;
  onOrder: (o: Order) => void;
  onClose: () => void;
}) {
  const them = state.nations[target]?.name ?? target;
  const score = warScore(state, you, target);
  const sortHeld = (holder: NationTag) => (a: Province, b: Province) =>
    Number(b.controller === holder) - Number(a.controller === holder) ||
    provinceValue(state, b) - provinceValue(state, a) ||
    a.name.localeCompare(b.name);
  const theirs = useMemo(
    () => Object.values(state.provinces).filter((p) => p.owner === target).sort(sortHeld(you)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.provinces, target, you],
  );
  const ours = useMemo(
    () => Object.values(state.provinces).filter((p) => p.owner === you).sort(sortHeld(target)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.provinces, target, you],
  );
  const heldByUs = theirs.filter((p) => p.controller === you).map((p) => p.id);
  const heldByThem = ours.filter((p) => p.controller === target).map((p) => p.id);

  const [demands, setDemands] = useState<Set<ProvinceId>>(() => new Set(heldByUs));
  const [concessions, setConcessions] = useState<Set<ProvinceId>>(() => new Set());
  const toggle = (set: Set<ProvinceId>, setter: (s: Set<ProvinceId>) => void) => (id: ProvinceId) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setter(next);
  };

  const [puppet, setPuppet] = useState(false);
  const canPuppet = !masterOf(state, target) && !masterOf(state, you);
  const terms = { from: you, to: target, demands: [...demands], concessions: [...concessions], ...(puppet && canPuppet ? { puppet: true } : {}) };
  const { cost, limit, accept: accepts, tooEarly } = judgePeace(state, terms);
  const human = state.humanNations.includes(target);
  const ruleErr = peaceRuleBlocker(state, terms);
  const annex = theirs.length > 0 && theirs.every((p) => demands.has(p.id));
  const puppetErr = puppet && annex ? "A puppet must keep some land" : null;
  const pending = state.peaceOffers.find((o) => (o.from === you && o.to === target) || (o.from === target && o.to === you));
  const cooldown = state.peaceCooldowns[`${you}>${target}`];
  const waitDays = cooldown !== undefined && cooldown > state.tick ? Math.ceil((cooldown - state.tick) / HOURS_PER_DAY) : 0;

  // Fraktionsledaren kan sluta fred för alla medlemmar i krig med motparten; en annan medlem
  // som sluter separatfred lämnar fraktionen.
  const faction = factionOf(state, you);
  const comrades = faction ? faction.members.filter((m) => m !== you && atWar(state, m, target)) : [];
  const [forFaction, setForFaction] = useState(false);
  const isLeader = faction?.leader === you && comrades.length > 0;
  const separate = !!faction && faction.leader !== you && comrades.length > 0;

  const propose = () => {
    onOrder({
      type: "proposePeace",
      target,
      demands: terms.demands,
      concessions: terms.concessions,
      ...(isLeader && forFaction ? { forFaction: true } : {}),
      ...(terms.puppet ? { puppet: true } : {}),
    });
    onClose();
  };

  const kind = annex ? "Annexation" : terms.puppet ? "Puppet state" : demands.size === 0 && concessions.size === 0 ? "White peace" : "Peace with terms";

  return (
    <div className="eventdialog peacedialog" role="dialog" aria-label={`Peace with ${them}`}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Peace with {them}</h2>
      <div className="peacescore">
        <span>War score</span>
        <ScoreBar score={score} />
        <strong className={score >= 0 ? "good" : "bad"}>
          {score > 0 ? "+" : ""}
          {score}
        </strong>
      </div>

      <div className="peacestrength">
        <Strength state={state} tag={you} label="We" />
        <Strength state={state} tag={target} label={them} />
      </div>

      <div className="peacepresets">
        <button onClick={() => (setDemands(new Set()), setConcessions(new Set()))}>White peace</button>
        <button onClick={() => (setDemands(new Set(heldByUs)), setConcessions(new Set()))} disabled={heldByUs.length === 0}>
          Keep what we hold
        </button>
        <button onClick={() => (setDemands(new Set(theirs.map((p) => p.id))), setConcessions(new Set()))}>Annex</button>
        <button onClick={() => (setDemands(new Set()), setConcessions(new Set(heldByThem)))} disabled={heldByThem.length === 0}>
          Cede what they hold
        </button>
      </div>

      <div className="peacecols">
        <section>
          <h3>
            We demand <span className="count">{demands.size}</span>
          </h3>
          <ProvinceList
            state={state}
            provinces={theirs}
            chosen={demands}
            toggle={toggle(demands, setDemands)}
            tagOf={(p) => (p.controller === you ? "held by us" : null)}
          />
        </section>
        <section>
          <h3>
            We give up <span className="count">{concessions.size}</span>
          </h3>
          <ProvinceList
            state={state}
            provinces={ours}
            chosen={concessions}
            toggle={toggle(concessions, setConcessions)}
            tagOf={(p) => (p.controller === target ? `held by ${them}` : null)}
          />
        </section>
      </div>

      <div className="peacesummary">
        <div>
          <strong>{kind}.</strong>{" "}
          {annex
            ? `${them} will cease to exist.`
            : "All other occupied land between us is returned to its owner, and troops on foreign soil go home."}
        </div>
        <div className="peacecost">
          Cost of these terms: <strong>{cost}</strong>
          {!human && !tooEarly && <> · they accept up to {limit}</>}
        </div>
        <div className={`verdict ${ruleErr ? "bad" : human ? "" : accepts ? "good" : "bad"}`}>
          {ruleErr
            ? `${ruleErr}.`
            : human
            ? `${them} is played by a person and will decide (within 14 days).`
            : tooEarly
              ? `${them} will not negotiate yet – the war is too young (${tooEarly} more ${tooEarly === 1 ? "day" : "days"}, unless one side gains a decisive lead).`
              : accepts
                ? `${them} is likely to accept.`
                : `${them} will refuse. Demand less or offer more.`}
        </div>
      </div>

      {canPuppet && (
        <label className="peacefaction" title={`Costs ${PUPPET_PEACE_COST} war score`}>
          <input type="checkbox" checked={puppet} onChange={(e) => setPuppet(e.target.checked)} />
          Make {them} our puppet (+{PUPPET_PEACE_COST}): it keeps the rest of its land, follows us to war, grants access and pays us 20% of its resources
          {puppetErr && <span className="bad"> – {puppetErr}</span>}
        </label>
      )}
      {isLeader && (
        <label className="peacefaction">
          <input type="checkbox" checked={forFaction} onChange={(e) => setForFaction(e.target.checked)} />
          Peace for the whole {faction!.name}: {comrades.map((m) => state.nations[m]?.name ?? m).join(", ")} also make white peace with {them}
        </label>
      )}
      {separate && (
        <p className="prodnote warn">
          A separate peace while {comrades.map((m) => state.nations[m]?.name ?? m).join(", ")} fight on means leaving the {faction!.name}.
        </p>
      )}

      <div className="peaceactions">
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={propose} disabled={!!pending || waitDays > 0 || !!puppetErr || !!ruleErr}>
          {pending ? "Offer pending…" : waitDays > 0 ? `Refused – wait ${waitDays} d` : "Propose peace"}
        </button>
      </div>
      <p className="eventfoot">Provinces are worth 1 (colonies ¼) plus their victory points. Land held by the demanding side costs half as much as land it has not taken.</p>
    </div>
  );
}

/** Ett inkommande fredsförslag till spelaren. */
export function IncomingPeace({ state, you, onOrder }: { state: GameState; you: NationTag; onOrder: (o: Order) => void }) {
  const offer = state.peaceOffers.find((o) => o.to === you);
  if (!offer) return null;
  const them = state.nations[offer.from]?.name ?? offer.from;
  const names = (ids: ProvinceId[]) => ids.map((id) => state.provinces[id]?.name ?? id);
  const score = warScore(state, you, offer.from);
  const days = Math.max(0, Math.ceil((offer.expiresTick - state.tick) / HOURS_PER_DAY));
  const annex = offer.demands.length > 0 && Object.values(state.provinces).every((p) => p.owner !== you || offer.demands.includes(p.id));
  return (
    <div className="eventdialog peacedialog" role="dialog" aria-label={`Peace offer from ${them}`}>
      <h2>{them} offers peace</h2>
      <div className="peacescore">
        <span>War score</span>
        <ScoreBar score={score} />
        <strong className={score >= 0 ? "good" : "bad"}>
          {score > 0 ? "+" : ""}
          {score}
        </strong>
      </div>
      {annex ? (
        <p>
          <strong>{them} demands our annexation.</strong> If we accept, our nation ceases to exist.
        </p>
      ) : (
        <>
          {offer.demands.length === 0 && offer.concessions.length === 0 && <p>A white peace: no land changes hands.</p>}
          {offer.demands.length > 0 && (
            <p>
              <strong>We give up:</strong> {names(offer.demands).join(", ")}
            </p>
          )}
          {offer.concessions.length > 0 && (
            <p>
              <strong>We receive:</strong> {names(offer.concessions).join(", ")}
            </p>
          )}
          {offer.puppet && (
            <p>
              <strong>We become a puppet of {them}:</strong> they decide our foreign policy, we follow them to war and pay 20% of our resources.
            </p>
          )}
          <p>All other occupied land between us is returned to its owner.</p>
        </>
      )}
      <div className="eventoptions">
        <button onClick={() => onOrder({ type: "respondPeace", offerId: offer.id, accept: true })}>Accept</button>
        <button onClick={() => onOrder({ type: "respondPeace", offerId: offer.id, accept: false })}>Decline – fight on</button>
      </div>
      <p className="eventfoot">
        If we do not answer within {days} {days === 1 ? "day" : "days"}, the offer is declined.
      </p>
    </div>
  );
}
