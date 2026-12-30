import { useState } from "react";
import type { Effect, GameState, Order } from "@otw/sim";
import { bindText, bindValue, HOURS_PER_DAY, MODIFIER_TEXT, POLICY_INFO } from "@otw/sim";

const LAWS: Record<string, string> = {
  volunteer: "Volunteer army",
  limited: "Limited conscription",
  extensive: "Extensive conscription",
  total: "Total mobilisation",
};

/** Konsekvenserna av ett val i klartext (engelska). Flaggor och interna saker visas inte. */
export function describeEffect(state: GameState, e: Effect): string | null {
  const n = (t: string) => state.nations[t]?.name ?? t;
  const f = (id: string) => state.factions?.find((x) => x.id === id)?.name ?? id;
  if ("declare_war" in e) return `${n(e.declare_war.attacker)} declares war on ${n(e.declare_war.defender)}`;
  if ("transfer_province" in e) return `${state.provinces[e.transfer_province.province]?.name ?? e.transfer_province.province} goes to ${n(e.transfer_province.to)}`;
  if ("annex" in e) return `${n(e.annex.by)} annexes ${n(e.annex.nation)}`;
  if ("fire_event" in e) {
    const ev = state.events.find((x) => x.id === e.fire_event);
    return ev ? `Leads to: ${ev.title}` : null;
  }
  if ("allow_offensive" in e) return `${n(e.allow_offensive.nation)} goes on the offensive against ${n(e.allow_offensive.against)}`;
  if ("hold_offensive" in e) return `${n(e.hold_offensive.nation)} ${e.hold_offensive.defensive ? "stays on the defensive" : "holds back its attack"} against ${n(e.hold_offensive.against)}`;
  if ("set_mobilization" in e) return `${n(e.set_mobilization.nation)}: ${LAWS[e.set_mobilization.law] ?? e.set_mobilization.law}`;
  if ("add_synthetic_oil" in e) return `${n(e.add_synthetic_oil.nation)}: +${e.add_synthetic_oil.amount} synthetic oil per day`;
  if ("add_synthetic_rare" in e) return `${n(e.add_synthetic_rare.nation)}: +${e.add_synthetic_rare.amount} synthetic rare materials per day`;
  if ("join_faction" in e) return `${n(e.join_faction.nation)} joins the ${f(e.join_faction.faction)}`;
  if ("leave_faction" in e) return `${n(e.leave_faction.nation)} leaves its faction`;
  if ("policy" in e) {
    const a = e.policy.amount, info = POLICY_INFO[e.policy.slider];
    return `${n(e.policy.nation)}: ${Math.abs(a)} ${Math.abs(a) === 1 ? "step" : "steps"} towards ${a < 0 ? info.low : info.high}`;
  }
  if ("set_neutrality" in e) return `${n(e.set_neutrality.nation)}: neutrality set to ${e.set_neutrality.value}`;
  if ("add_neutrality" in e) {
    const a = e.add_neutrality.amount;
    return `${n(e.add_neutrality.nation)}: neutrality ${a > 0 ? "+" : ""}${a}`;
  }
  if ("casus_belli" in e) return `${n(e.casus_belli.nation)} gains a casus belli against ${n(e.casus_belli.against)}`;
  if ("non_aggression_pact" in e) return `Non-aggression pact between ${n(e.non_aggression_pact.a)} and ${n(e.non_aggression_pact.b)}`;
  if ("end_pact" in e) return `The pact between ${n(e.end_pact.a)} and ${n(e.end_pact.b)} ends`;
  if ("guarantee" in e) return `${n(e.guarantee.guarantor)} guarantees ${n(e.guarantee.target)}`;
  if ("end_guarantee" in e) return `${n(e.end_guarantee.guarantor)} no longer guarantees ${n(e.end_guarantee.target)}`;
  if ("grant_access" in e) return `${n(e.grant_access.host)} grants military access to ${n(e.grant_access.guest)}`;
  if ("revoke_access" in e) return `${n(e.revoke_access.host)} revokes military access for ${n(e.revoke_access.guest)}`;
  if ("add_dissent" in e) return `${n(e.add_dissent.nation)}: dissent ${e.add_dissent.amount > 0 ? "+" : ""}${e.add_dissent.amount}`;
  if ("relations" in e) return `Relations between ${n(e.relations.a)} and ${n(e.relations.b)} ${e.relations.amount > 0 ? "+" : ""}${e.relations.amount}`;
  if ("transfer_provinces" in e) {
    const names = e.transfer_provinces.provinces.map((p) => state.provinces[p]?.name ?? p);
    return `${names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ")} go to ${n(e.transfer_provinces.to)}`;
  }
  if ("release_nation" in e) return `${n(e.release_nation.nation)} becomes independent (${e.release_nation.provinces.length} provinces)`;
  if ("civil_war" in e) return `Civil war: ${n(e.civil_war.rebel)} rises against ${n(e.civil_war.from)} (${e.civil_war.provinces.length} provinces${e.civil_war.units !== undefined ? `, ${Math.round(e.civil_war.units * 100)}% of the troops there` : ""})`;
  if ("create_faction" in e) return `${n(e.create_faction.leader)} founds the ${e.create_faction.name}${e.create_faction.members?.length ? ` with ${e.create_faction.members.map(n).join(", ")}` : ""}`;
  if ("expeditionary" in e) return `${n(e.expeditionary.from)} sends ${e.expeditionary.divisions} ${e.expeditionary.divisions === 1 ? "division" : "divisions"} of volunteers to ${n(e.expeditionary.to)}`;
  if ("leaders_purged" in e) {
    const p = e.leaders_purged;
    const pool = p.leaders.filter((id) => state.leaders?.[id]?.nation === p.nation && !state.leaders[id]!.purged);
    const back = p.return_chance ? `; some may be released after ${Math.round((p.return_days ?? 900) / 365)} years` : "";
    if (p.count !== undefined && p.count < pool.length) return `${n(p.nation)}: about ${p.count} of ${pool.length} senior commanders will be purged – nobody knows who${back}`;
    return `${n(p.nation)}: ${pool.length} commanders purged (${pool.map((id) => state.leaders?.[id]?.name ?? id).slice(0, 4).join(", ")}${pool.length > 4 ? " …" : ""})${back}`;
  }
  if ("separate_peace" in e) return `${n(e.separate_peace.nation)} makes a separate peace with ${n(e.separate_peace.with)} and its allies${e.separate_peace.cede ? ", giving up the land they hold" : ""}, and leaves its faction`;
  if ("partition" in e) return `${n(e.partition.nation)} leaves the war and its faction, keeps its colonies, fleet and ${e.partition.keep.length} provinces at home; ${n(e.partition.by)} takes the rest`;
  if ("occupy_homeland" in e) return `${n(e.occupy_homeland.by)} occupies all of ${n(e.occupy_homeland.nation)}; the government fights on from the colonies`;
  if ("surprise" in e) return `${n(e.surprise.nation)}'s army is caught by surprise: organisation falls to ${Math.round(e.surprise.org * 100)}%, positions are unmanned and orders are slow for ${e.surprise.days} days`;
  if ("officers_lost" in e) return `${n(e.officers_lost.nation)} loses ${Math.round(e.officers_lost.share * 100)}% of its officer corps`;
  if ("switch_side" in e) return `${n(e.switch_side.nation)} changes sides`;
  if ("embargo" in e) return `${n(e.embargo.from)} stops ${e.embargo.resources ? e.embargo.resources.join(" and ") : "all"} trade with ${n(e.embargo.to)}`;
  if ("end_embargo" in e) return `${n(e.end_embargo.from)} lifts its embargo on ${n(e.end_embargo.to)}`;
  if ("lend_lease" in e) return e.lend_lease.share > 0 ? `Lend-Lease: ${Math.round(e.lend_lease.share * 100)}% of ${n(e.lend_lease.from)}'s industry goes to ${n(e.lend_lease.to)} while a trade route is open` : `Lend-Lease from ${n(e.lend_lease.from)} to ${n(e.lend_lease.to)} ends`;
  if ("transfer_ships" in e) return `${n(e.transfer_ships.from)} hands over ${e.transfer_ships.count} ${e.transfer_ships.type.replace("_", " ")} flotillas to ${n(e.transfer_ships.to)}`;
  if ("organise_evacuation" in e) return `${n(e.organise_evacuation.nation)}: an evacuation council – industry is evacuated ${Math.round((e.organise_evacuation.speed - 1) * 100)}% faster`;
  if ("research_bonus" in e) return `${n(e.research_bonus.nation)}: research in ${e.research_bonus.area.replace("_", " ")} ${e.research_bonus.amount > 0 ? "+" : ""}${Math.round(e.research_bonus.amount * 100)}%`;
  if ("share_techs" in e) return `${n(e.share_techs.from)} shares ${e.share_techs.area ? `its ${e.share_techs.area.replace("_", " ")} technology` : `${e.share_techs.techs?.length ?? 0} technologies`} with ${n(e.share_techs.to)}`;
  if ("add_resource" in e) return `${n(e.add_resource.nation)}: ${e.add_resource.amount > 0 ? "+" : ""}${e.add_resource.amount} ${e.add_resource.resource}`;
  if ("ai_focus" in e) return `${n(e.ai_focus.nation)} masses troops on the border with ${n(e.ai_focus.against)}`;
  if ("make_puppet" in e) return `${n(e.make_puppet.nation)} becomes a puppet of ${n(e.make_puppet.master)}`;
  if ("move_capital" in e) return `${n(e.move_capital.nation)} moves its capital`;
  if ("queue_units" in e) return `${n(e.queue_units.nation)} orders ${e.queue_units.count} ${e.queue_units.type} divisions (paid with industry and manpower)`;
  if ("exile" in e) return `A government in exile: ${n(e.exile.host)} takes over ${n(e.exile.nation)}'s troops on its side's soil, its fleets abroad and ${Math.round(e.exile.share * 100)}% of its manpower`;
  if ("sea_redeploy" in e) return `${n(e.sea_redeploy.nation)} ships up to ${e.sea_redeploy.divisions} divisions to the front (${e.sea_redeploy.days} days at sea)`;
  if ("modifier" in e) {
    const m = e.modifier;
    const sign = m.amount > 0 ? "+" : "";
    const pct = Math.round(m.amount * 100);
    const span = m.days >= 365 ? `${Math.round((m.days / 365) * 10) / 10} years` : `${m.days} days`;
    return `${n(m.nation)}: ${m.name} – ${MODIFIER_TEXT[m.key]} ${sign}${pct}${m.key === "consumerDemand" ? " % of IC" : " %"} for ${span}${m.fade ? ", fading" : ""}`;
  }
  return null;
}

/** Visar spelarens äldsta väntande event, med val, deras följder (vid hovring) och hur länge till AI:n väljer. */
export function EventDialog({ state, you, onOrder }: { state: GameState; you: string; onOrder: (o: Order) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const pending = state.pendingEvents.find((p) => p.nation === you);
  if (!pending) return null;
  const def = state.events.find((d) => d.id === pending.eventId);
  if (!def) return null;
  const days = Math.max(0, Math.ceil((pending.deadlineTick - state.tick) / HOURS_PER_DAY));
  const more = state.pendingEvents.filter((p) => p.nation === you).length - 1;
  // AI-alternativen (sidbyten, separatfred) visas inte för spelare; platshållarna fylls i.
  const options = def.options.filter((o) => !o.ai_only);
  const shown = options.find((o) => o.id === hover);
  const effects = shown ? shown.effects.map((e) => describeEffect(state, bindValue(e, pending.bind))).filter((x): x is string => !!x) : [];
  const title = bindText(state, def.title, pending.bind);
  return (
    <div className="eventdialog" role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <p>{bindText(state, def.description, pending.bind)}</p>
      <div className="eventoptions" onMouseLeave={() => setHover(null)}>
        {options.map((o) => {
          return (
            <button
              key={o.id}
              onMouseEnter={() => setHover(o.id)}
              onFocus={() => setHover(o.id)}
              onClick={() => onOrder({ type: "eventChoice", key: pending.key, option: o.id })}
            >
              {bindText(state, o.text, pending.bind)}
            </button>
          );
        })}
      </div>
      <div className="eventeffects" aria-live="polite">
        {shown ? (
          effects.length > 0 ? (
            <ul>
              {effects.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          ) : (
            <span>No direct effects.</span>
          )
        ) : (
          <span>Point at a choice to see what it leads to.</span>
        )}
      </div>
      <p className="eventfoot">
        If you do not choose, your advisers will decide in {days} {days === 1 ? "day" : "days"}.
        {more > 0 && ` ${more} more event${more > 1 ? "s" : ""} waiting.`}
      </p>
    </div>
  );
}
