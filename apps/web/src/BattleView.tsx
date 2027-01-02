/**
 * Stridsfönstret, upplagt som i HoI2: anfallarna till vänster och försvararna till höger. Uppifrån:
 * generalerna, övertaget som en stapel, sidornas modifierare och divisionerna. Varje divisions
 * faktorer visas när musen står på den (på pekskärm: första trycket).
 */
import { useRef, type ReactNode } from "react";
import {
  advantage,
  battleOutlook,
  battleReport,
  brigadeModelLabel,
  COMBINED_ARMS_BONUS,
  commandOf,
  coordinationBonus,
  leaderTitle,
  modelLabel,
  modelOf,
  STACK_LIMIT,
  statsOf,
  TERRAIN_DEFENSE,
  TRAIT_INFO,
  unitFactors,
  weatherAt,
  type Battle,
  type BattleFactor,
  type BattleReport,
  type GameState,
  type Leader,
  type NationTag,
  type UnitId,
} from "@otw/sim";
import { Flag } from "./Flag.js";
import { SymbolIcon } from "./map/MapCanvas.js";
import { knownTo } from "./status.js";
import { TipRow, TopTip } from "./TopTip.js";
import { leaderSummary } from "./UnitView.js";
import { symbolOf, WeatherIcon } from "./weatherSymbols.js";

const r1 = (v: number) => Math.round(v * 10) / 10;
/** ×0,82 → "−18%". */
const change = (v: number) => `${v >= 1 ? "+" : "−"}${Math.abs(Math.round((v - 1) * 100))}%`;
const toneOf = (v: number) => (v > 1.004 ? "pos" : v < 0.996 ? "neg" : undefined);
const duration = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h` : h >= 24 * 30 ? "over a month" : `${Math.round(h / 24)} days`);
type SideKey = "attackers" | "defenders";

/** Sidans generaler, den med flest divisioner i striden först. */
function commanders(state: GameState, b: Battle, ids: UnitId[]): { leader: Leader; count: number }[] {
  const by = new Map<string, { leader: Leader; count: number }>();
  for (const id of ids) {
    const u = state.units[id];
    const sent = b.commanders?.[id];
    const leader = sent ? state.leaders?.[sent.leader] : u ? commandOf(state, u)?.leader : undefined;
    if (!leader) continue;
    const e = by.get(leader.id) ?? { leader, count: 0 };
    e.count++;
    by.set(leader.id, e);
  }
  return [...by.values()].sort((a, c) => c.count - a.count || c.leader.skill - a.leader.skill);
}

export function BattleView({ state: live, you, province, onClose, onUnit }: { state: GameState; you: NationTag; province: string; onClose: () => void; onUnit: (id: UnitId) => void }) {
  // När striden är över ligger sista läget kvar, med utgången överst.
  const last = useRef<{ province: string; state: GameState } | null>(null);
  const on = live.battles[province];
  if (on) last.current = { province, state: live };
  const over = !on;
  const state = on ? live : last.current?.province === province ? last.current.state : null;
  const b = state?.battles[province];
  const p = live.provinces[province];
  const close = (
    <button className="closex" onClick={onClose} aria-label="Close">
      ×
    </button>
  );
  if (!state || !b || !p) {
    return (
      <div className="prodpanel battleview" role="dialog" aria-label="Battle">
        {close}
        <h2>Battle{p ? ` of ${p.name}` : ""}</h2>
        <p className="prodnote">The battle is over.</p>
      </div>
    );
  }
  const r = battleReport(state, b);
  const outlook = b.outlook ?? battleOutlook(state, b, r);
  const share = advantage(outlook);
  const ownersOf = (k: SideKey) => {
    const n = new Map<NationTag, number>();
    for (const x of r[k].units) {
      const o = state.units[x.id]?.owner;
      if (o) n.set(o, (n.get(o) ?? 0) + 1);
    }
    return [...n].sort((a, c) => c[1] - a[1]).map(([t]) => t);
  };
  const sides: Record<SideKey, NationTag[]> = { attackers: ownersOf("attackers"), defenders: ownersOf("defenders") };
  const color = (k: SideKey) => state.nations[sides[k][0] ?? ""]?.color ?? "#777";
  // Provinsen byter ägare först när segraren har marscherat in, så titta också på om försvararna är kvar.
  const outcome = !over
    ? null
    : sides.attackers.includes(p.controller)
      ? `${nationList(state, sides.attackers)} took the province`
      : b.defenders.some((id) => live.units[id]?.location === province)
        ? `${nationList(state, sides.defenders)} held`
        : "the defenders have withdrawn";
  const hours = Math.max(0, state.tick - b.startedTick);
  const wx = weatherAt(state, province);
  const lead = Math.round(Math.max(share, 1 - share) * 100);

  return (
    <div className="prodpanel battleview" role="dialog" aria-label={`Battle of ${p.name}`}>
      {close}
      <h2>Battle of {p.name}</h2>
      <p className="battlesub">
        {wx && <WeatherIcon symbol={symbolOf(wx)} size={13} />} {p.terrain} · {duration(hours)} of fighting
      </p>
      {outcome && (
        <p className="battleover" role="status">
          The battle is over: {outcome}. Below is the last hour of fighting.
        </p>
      )}
      <div className="battlecols">
        {(["attackers", "defenders"] as const).map((k) => (
          <SideHead key={k} state={state} b={b} side={k} owners={sides[k]} you={you} />
        ))}
      </div>
      <div className="edge" role="img" aria-label={lead <= 52 ? "The battle is even" : `${share > 0.5 ? "Attackers" : "Defenders"} have the advantage, ${lead} percent`}>
        <div className="edgebar">
          <span style={{ width: `${share * 100}%`, background: color("attackers") }} />
          <span style={{ width: `${(1 - share) * 100}%`, background: color("defenders") }} />
          <i />
        </div>
        <div className="edgetext">
          <span title="At the present rate, until their organisation is gone">can hold {duration(outlook.attackers)}</span>
          <strong>{lead <= 52 ? "Even" : `${share > 0.5 ? "Attackers" : "Defenders"} ahead ${lead} : ${100 - lead}`}</strong>
          <span title="At the present rate, until their organisation is gone">can hold {duration(outlook.defenders)}</span>
        </div>
      </div>
      <div className="battlecols battlemods">
        {(["attackers", "defenders"] as const).map((k) => (
          <SideMods key={k} state={state} r={r} side={k} owner={sides[k][0]} />
        ))}
      </div>
      <div className="battlecols">
        {(["attackers", "defenders"] as const).map((k) => (
          <ul key={k} className="battleunits" aria-label={k === "attackers" ? "Attacking divisions" : "Defending divisions"}>
            {[...r[k].units]
              .sort((a, c) => c.fire - a.fire)
              .map((x) => (
                <UnitRow key={x.id} state={state} b={b} r={r} x={x} side={k} you={you} onUnit={onUnit} />
              ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

const nationList = (state: GameState, tags: NationTag[]) => tags.map((t) => state.nations[t]?.name ?? t).join(", ");

function SideHead({ state, b, side, owners, you }: { state: GameState; b: Battle; side: SideKey; owners: NationTag[]; you: NationTag }) {
  const ids = b[side];
  const list = commanders(state, b, ids);
  const main = list[0];
  return (
    <div className={`bside ${side}`}>
      <div className="bnation">
        {owners.slice(0, 3).map((o) => (
          <Flag key={o} state={state} tag={o} size={18} />
        ))}{" "}
        <span>
          <strong>{nationList(state, owners)}</strong>
          <small>
            {side === "attackers" ? "Attacking" : "Defending"} · {ids.length} division{ids.length === 1 ? "" : "s"}
          </small>
        </span>
      </div>
      {main ? (
        <div className="bgeneral" title={leaderSummary(state, main.leader)}>
          <strong>{leaderTitle(state, main.leader)}</strong>
          <span className="stars" aria-label={`Skill ${main.leader.skill} of 5`}>
            {"★".repeat(main.leader.skill)}
            <i>{"★".repeat(Math.max(0, 5 - main.leader.skill))}</i>
          </span>
          <small>{main.leader.traits.map((t) => TRAIT_INFO[t].name).join(", ") || "No special traits"}</small>
          {list.length > 1 && <small>Also {list.slice(1, 4).map((g) => g.leader.name).join(", ")}{list.length > 4 ? ` and ${list.length - 4} more` : ""}</small>}
        </div>
      ) : (
        <div className="bgeneral none">{owners.includes(you) || b.commanders ? "No commander" : "Commander unknown"}</div>
      )}
    </div>
  );
}

/** Det som gäller hela sidan, som brickor i rad. */
function SideMods({ state, r, side, owner }: { state: GameState; r: BattleReport; side: SideKey; owner: NationTag | undefined }) {
  const s = r[side];
  const attacking = side === "attackers";
  const chips: { label: string; value: string; tone: "pos" | "neg"; help: string }[] = [];
  const factor = (label: string, v: number, help: string) => Math.abs(v - 1) >= 0.005 && chips.push({ label, value: change(v), tone: v > 1 ? "pos" : "neg", help });
  if (s.combinedArms) factor("Combined arms", 1 + coordinationBonus(state, owner, COMBINED_ARMS_BONUS), "Armour and infantry fight together: more fire");
  factor("Stacking", s.stacking, `Only the first ${STACK_LIMIT} divisions have room to fight at full effect`);
  factor("Surprise", s.surprise, "We read the enemy's signals: more fire");
  if (s.air > 0) chips.push({ label: "Air support", value: `+${r1(s.air)}`, tone: "pos", help: "Ground attacks by friendly aircraft, added to the fire" });
  if (s.bombard > 0) chips.push({ label: "Naval guns", value: `+${r1(s.bombard)}`, tone: "pos", help: "Shore bombardment by our ships, added to the fire" });
  if (attacking) factor("Weather and light", s.weather, "Rain, storm, snow, mud and darkness weaken the attackers' fire");
  else {
    factor("Terrain", TERRAIN_DEFENSE[r.terrain], `${r.terrain}: the attackers take heavier losses`);
    factor(`Fortifications ${r.fort}`, r.fortFactor, "The defenders are better protected, and the attackers lose more");
  }
  return (
    <div className={`bmods ${side}`}>
      {chips.length === 0 && <span className="dim">No modifiers</span>}
      {chips.map((c) => (
        <TopTip key={c.label} className={`bchip ${c.tone}`} label={`${c.label} ${c.value}`} tip={<><h4>{c.label}: {c.value}</h4><p>{c.help}</p></>}>
          {c.label} <b>{c.value}</b>
        </TopTip>
      ))}
    </div>
  );
}

function UnitRow({ state, b, r, x, side, you, onUnit }: { state: GameState; b: Battle; r: BattleReport; x: BattleReport["attackers"]["units"][number]; side: SideKey; you: NationTag; onUnit: (id: UnitId) => void }) {
  const u = state.units[x.id];
  if (!u) return null;
  const attacking = side === "attackers";
  const t = statsOf(state, u);
  const f = unitFactors(state, b, r, u, attacking);
  const known = b.commanders?.[u.id];
  const unseen = u.seen === 2 && !u.name;
  const org = Math.min(1, u.org / t.maxOrg);
  const product = (base: number, l: BattleFactor[]) => l.reduce((n, a) => n * a.value, base);
  const rows = (l: BattleFactor[]): ReactNode => l.filter((a) => toneOf(a.value)).map((a) => <TipRow key={a.label} label={a.label} value={change(a.value)} tone={toneOf(a.value)} />);
  const name = u.name || state.unitTypes[u.type]?.name || u.type;
  const leader = known ? state.leaders?.[known.leader] : commandOf(state, u)?.leader;
  return (
    <li>
      <TopTip
        className="bunit"
        label={`${name}: strength ${Math.round(u.strength)}%, organisation ${Math.round(org * 100)}%`}
        onClick={knownTo(state, you, u.owner, u.seen) ? () => onUnit(u.id) : undefined}
        tip={
          unseen ? (
            <p>We can see that they are there, but not in what condition.</p>
          ) : (
            <>
              <h4>{name}</h4>
              <p>
                {modelLabel(state, u.type, modelOf(state, u), u.owner)}
                {u.brigade ? ` with ${brigadeModelLabel(state, u.brigade, u.owner)}` : ""}
                {leader ? ` · ${leader.name}` : ""}
              </p>
              <TipRow label="Strength" value={`${Math.round(u.strength)}%`} />
              <TipRow label="Organisation" value={`${Math.round(u.org)} of ${Math.round(t.maxOrg)}`} />
              <TipRow label="Losing per hour" value={`${r1(x.damage)} organisation`} tone="neg" />
              <h4>Fire: {r1(product(f.baseFire, f.fire))}</h4>
              <TipRow label="Against this enemy" value={r1(f.baseFire)} />
              {rows(f.fire)}
              <h4>
                {attacking ? "Toughness" : "Defence"}: {r1(product(f.baseProtection, f.protection))}
              </h4>
              <TipRow label="Equipment and doctrine" value={r1(f.baseProtection)} />
              {rows(f.protection)}
              {u.seen === 2 && <p>Enemy figures are estimates from the front.</p>}
            </>
          )
        }
      >
        <SymbolIcon symbol={t.symbol} color={state.nations[u.owner]?.color ?? "#777"} />
        <span className="bname">{name}</span>
        {unseen ? (
          <span className="bbars dim">?</span>
        ) : (
          <span className="bbars">
            <i className="str">
              <i style={{ width: `${u.strength}%` }} />
            </i>
            <i className="org">
              <i style={{ width: `${org * 100}%` }} />
            </i>
          </span>
        )}
      </TopTip>
    </li>
  );
}
