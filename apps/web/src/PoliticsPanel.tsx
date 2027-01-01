import {
  activeModifiers,
  provinceIc,
  isAnnexed,
  OCCUPATION_MIN_DAYS,
  OCCUPATION_ORDER,
  OCCUPATION_POLICIES,
  occupationBlocker,
  occupationOf,
  EVAC_MIN,
  evacuationReadiness,
  dateAt,
  modifierAmount,
  MODIFIER_TEXT,
  consumerDemand,
  diploCostFactor,
  governmentFromSliders,
  GOVERNMENT_NAMES,
  HOURS_PER_DAY,
  policyBlocker,
  policyFactor,
  POLICY_INFO,
  POLICY_MAX,
  POLICY_MIN,
  POLICY_SLIDERS,
  policyLossFactor,
  policyOrgFactor,
  WAR_NEUTRALITY,
  warNeutralityFor,
  type GameState,
  type Government,
  type NationTag,
  type Order,
} from "@otw/sim";

/** Kort beskrivning av statsskicken (engelska). */
const GOVERNMENT_TEXT: Record<Government, string> = {
  social_democrat: "A democracy of the labour movement: welfare, unions and a mixed economy.",
  left_liberal: "A democracy of the radical centre-left: civil liberties and reform.",
  social_liberal: "A democracy balancing free enterprise with social reform.",
  market_liberal: "A democracy of free trade and limited government.",
  social_conservative: "A democracy of tradition, church and empire.",
  paternal_autocrat: "Rule by a strongman, a monarch or the army, without a mass ideology.",
  fascist: "A one-party state of nation, order and corporatism.",
  national_socialist: "A totalitarian racial state bent on conquest.",
  leninist: "A revolutionary one-party state of the workers' councils.",
  stalinist: "A totalitarian one-party state with a planned economy and purges.",
};

const pct = (f: number) => `${f >= 1 ? "+" : "−"}${Math.abs(Math.round((f - 1) * 100))}%`;

/** Inrikespolitik: statsskick och reglage (policy.ts). */
export function PoliticsPanel({ state, you, onOrder, onClose }: { state: GameState; you: NationTag; onOrder: (o: Order) => void; onClose: () => void }) {
  const p = state.policies?.[you];
  if (!p) {
    return (
      <div className="prodpanel mainpanel" role="dialog" aria-label="Politics">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>Politics</h2>
        <p className="prodnote">This nation has no domestic policy.</p>
      </div>
    );
  }
  const gov = governmentFromSliders(p.democratic, p.political_left);
  const wait = p.next !== undefined && p.next > state.tick ? Math.ceil((p.next - state.tick) / HOURS_PER_DAY) : 0;
  const effects: [string, string][] = [
    ["Consumer demand", `${Math.round(consumerDemand(state, you) * 1000) / 10}% of industry`],
    ["Neutrality for war", `${warNeutralityFor(state, you, WAR_NEUTRALITY)} or lower`],
    ["Production cost", pct(policyFactor(state, you, "buildCost"))],
    ["Industry", pct(policyFactor(state, you, "industry"))],
    ["Research speed", pct(policyFactor(state, you, "research"))],
    ["Recruits", pct(policyFactor(state, you, "manpower"))],
    ["Organisation recovery", pct(policyOrgFactor(state, you))],
    ["Dissent from losses", pct(policyLossFactor(state, you))],
    ["Diplomacy cost", pct(diploCostFactor(state, you))],
  ];
  // Beredskap att evakuera industri (evacuation.ts): planekonomi, auktoritärt styre, grepp.
  const ev = evacuationReadiness(state, you);
  const evText = ev.possible
    ? `${Math.round(ev.score * 100)}% – possible, ${Math.round(ev.speed * 100)}% speed, ${Math.round(ev.loss * 100)}% lost on the way`
    : `${Math.round(ev.score * 100)}% – not possible (${Math.round(EVAC_MIN * 100)}% needed)`;
  const evTitle = `Moving factories needs central planning (${Math.round(ev.planning * 100)}%), authoritarian rule (${Math.round(ev.authority * 100)}%) and a firm grip on society (${Math.round(ev.grip * 100)}%, falls with dissent)${ev.organisation > 1 ? `; an evacuation council speeds it up ×${ev.organisation}` : ""}.`;
  return (
    <div className="prodpanel mainpanel politicspanel" role="dialog" aria-label="Politics">
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Politics</h2>
      <div className="panelbody">
        <div className="govline">
          <strong>{GOVERNMENT_NAMES[gov]}</strong>
          <span className="icsub">{GOVERNMENT_TEXT[gov]}</span>
        </div>
        <p className={`prodnote${wait ? "" : " gainy"}`}>
          {wait
            ? `The next change of policy is possible in ${wait} ${wait === 1 ? "day" : "days"}.`
            : "You may move one slider one step now; after that the next change waits 180 days."}
        </p>
        <div className="policylist">
          {POLICY_SLIDERS.map((s) => {
            const info = POLICY_INFO[s];
            const v = p[s];
            const down = policyBlocker(state, you, s, -1);
            const up = policyBlocker(state, you, s, 1);
            return (
              <div key={s} className="policyrow">
                <div className="policyname">{info.name}</div>
                <div className="policyctl">
                  <button className="small" disabled={!!down} title={down ?? `Towards ${info.low}: ${info.lowText}`} onClick={() => onOrder({ type: "setPolicy", slider: s, dir: -1 })}>
                    ◀
                  </button>
                  <span className="policyend" title={info.lowText}>
                    {info.low}
                  </span>
                  <span className="policytrack" aria-label={`${info.name}: ${v}`}>
                    {Array.from({ length: POLICY_MAX - POLICY_MIN + 1 }, (_, i) => POLICY_MIN + i).map((x) => (
                      <i key={x} className={`${x === v ? "on" : ""}${x === 0 ? " mid" : ""}`} />
                    ))}
                  </span>
                  <span className="policyend" title={info.highText}>
                    {info.high}
                  </span>
                  <button className="small" disabled={!!up} title={up ?? `Towards ${info.high}: ${info.highText}`} onClick={() => onOrder({ type: "setPolicy", slider: s, dir: 1 })}>
                    ▶
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {(() => {
          const lands = Object.values(state.provinces).filter((p) => p.controller === you && (p.owner !== you || isAnnexed(p)));
          const now = occupationOf(state, you);
          const avg = lands.length ? lands.reduce((s, p) => s + (p.resistance ?? 0), 0) / lands.length : 0;
          const info = OCCUPATION_POLICIES[now];
          const per = (x: number) => `${Math.round(x * 100)}%`;
          return (
            <>
              <h3>Occupied territory</h3>
              <div className="lawpick three" role="radiogroup" aria-label="Occupation policy">
                {OCCUPATION_ORDER.map((o) => {
                  const block = o === now ? null : occupationBlocker(state, you, o);
                  const i = OCCUPATION_POLICIES[o];
                  return (
                    <button key={o} role="radio" aria-checked={o === now} className={o === now ? "on" : ""} disabled={!!block} title={block ?? `${i.text}. Industry: ${per(i.occupied)} in occupied and ${per(i.annexed)} in annexed land`} onClick={() => o !== now && onOrder({ type: "setOccupation", policy: o })}>
                      {i.name}
                    </button>
                  );
                })}
              </div>
              <p className="prodnote">
                {info.text}. We use {per(info.occupied)} of the industry in occupied and {per(info.annexed)} in annexed land.{" "}
                {lands.length > 0
                  ? `We hold ${lands.length} foreign provinces; resistance averages ${Math.round(avg)}%, and a division in a province keeps it down. Together they give ${Math.round(lands.reduce((s, p) => s + provinceIc(state, p), 0))} IC.`
                  : "We hold no foreign land at the moment."}{" "}
                The policy can be changed every {OCCUPATION_MIN_DAYS} days.
              </p>
            </>
          );
        })()}
        <h3>Effects of the present policy</h3>
        <dl className="sidestats policyeffects">
          {effects.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
          <div title={evTitle}>
            <dt>Evacuating industry</dt>
            <dd>{evText}</dd>
          </div>
        </dl>
        {activeModifiers(state, you).length > 0 && (
          <>
            <h3>Lasting effects of events</h3>
            <dl className="sidestats policyeffects">
              {activeModifiers(state, you).map((m, i) => {
                const now = modifierAmount(state, m);
                const d = dateAt(state.startDate, m.until);
                return (
                  <div key={i} title={`${m.name}${m.fade ? " (fading)" : ""}, until ${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`}>
                    <dt>{m.name}</dt>
                    <dd>
                      {MODIFIER_TEXT[m.key]} {now > 0 ? "+" : ""}
                      {Math.round(now * 1000) / 10}
                      {m.key === "consumerDemand" ? "% of IC" : "%"}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </>
        )}
        <p className="prodnote">
          The first two sliders decide the form of government. Like-minded governments drift towards friendship, hostile
          ideologies apart. Isolationism of +4 or more keeps the nation out of factions and alliances; events can still
          move it. AI nations keep their policy unless events change it.
        </p>
      </div>
    </div>
  );
}
