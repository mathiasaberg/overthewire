import { Flag } from "./Flag.js";
import { GenBadge } from "./generation.js";
import { symbolOf, WeatherIcon } from "./weatherSymbols.js";
import { allied, modelLabel, genericModelLabel, brigadeModelLabel, canCommand,
  weatherAt,
  modelName,
  modelOf,
  nationModel,
  battleReport,
  buildBlocker,
  condition,
  EXPERIENCE_MAX_BONUS,
  ENTRENCH_MAX_BONUS,
  fireAt,
  itemCost,
  oilEffect,
  statsOf,
  supplyAt,
  TERRAIN_DEFENSE,
  unitTypeOf,
  type GameState,
  type NationTag,
  type Order,
  type Unit,
  type UnitId,
  type UnitType,
  armyOf,
  commandOf,
  COMMAND_LIMIT,
  leaderRank,
  leaderTitle,
  rankTitle,
  leaderFire,
  liveUnits,
  RANK_NAMES,
  SKILL_BONUS,
  TRAIT_INFO,
  type Leader,
} from "@otw/sim";
import { SymbolIcon } from "./map/MapCanvas.js";
import { unitStatus } from "./status.js";

const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (v: number) => `${Math.round(v * 100)}%`;

type StatKey = "softAttack" | "hardAttack" | "defense" | "toughness" | "softness" | "maxOrg" | "morale" | "speed" | "supplyUse" | "oilUse";

/** Stridsvärdena i den ordning de visas, med förklaring. */
export const STAT_ROWS: { key: StatKey; label: string; help: string; format?: (v: number) => string }[] = [
  { key: "softAttack", label: "Soft attack", help: "Firepower against soft targets (infantry, cavalry)" },
  { key: "hardAttack", label: "Hard attack", help: "Firepower against hard targets (armour)" },
  { key: "defense", label: "Defence", help: "Reduces losses when defending" },
  { key: "toughness", label: "Toughness", help: "Reduces losses when attacking" },
  { key: "softness", label: "Softness", help: "Share of the division that is a soft target", format: pct },
  { key: "maxOrg", label: "Organisation", help: "How long the division holds together in battle" },
  { key: "morale", label: "Morale", help: "How fast organisation recovers", format: (v) => `×${r1(v)}` },
  { key: "speed", label: "Speed", help: "km/h on plains with full infrastructure" },
  { key: "supplyUse", label: "Supply use", help: "Supplies per day at full strength (double in battle). Half of what does not reach the front is used up on the way" },
  { key: "oilUse", label: "Fuel use", help: "Fuel per day at full strength (double moving or in battle)" },
];

function fmt(row: (typeof STAT_ROWS)[number], v: number | undefined) {
  const x = v ?? 0;
  return row.format ? row.format(x) : String(r1(x));
}

/** En divisions alla värden: grund, tekniker, brigad, totalt och nuläge. */
export function UnitView({
  state,
  you,
  unitId,
  onOrder,
  onClose,
}: {
  state: GameState;
  you: NationTag;
  unitId: UnitId;
  onOrder: (o: Order) => void;
  onClose: () => void;
}) {
  const u = state.units[unitId];
  if (!u) {
    return (
      <div className="prodpanel unitview" role="dialog" aria-label="Division">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <p className="prodnote">The division no longer exists.</p>
      </div>
    );
  }
  const own = canCommand(state, you, u.owner);
  const base = state.unitTypes[u.type]!;
  const tech = unitTypeOf(state, u.owner, u.type);
  const total = statsOf(state, u);
  const brigade = u.brigade ? state.brigadeTypes?.[u.brigade] : undefined;
  const supply = supplyAt(state, u);
  const quality = state.nations[u.owner]?.quality ?? 1;
  const cond = condition(state, u);
  const pending = state.economy?.[you]?.queue.find((q) => q.attachTo === u.id);
  const options = u.owner === you && !u.brigade && !pending ? (base.brigades ?? []).filter((b) => state.brigadeTypes?.[b]) : [];

  return (
    <div className="prodpanel unitview" role="dialog" aria-label={u.name}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2 className="unithead">
        <SymbolIcon symbol={base.symbol} color={state.nations[u.owner]?.color ?? "#777"} />
        <GenBadge state={state} you={you} owner={u.owner} type={u.type} model={u.model} />
        {u.name}
      </h2>
      <p className="prodnote">
        {base.name} · {state.nations[u.owner]?.name} · {state.provinces[u.location]?.name}
        {own && ` · ${unitStatus(state, u).text}`}
        {u.lentFrom && ` · expeditionary force from ${state.nations[u.lentFrom]?.name ?? u.lentFrom}`}
      </p>
      <ModelLine state={state} owner={u.owner} x={u} you={you} />

      <div className="unitnow">
        <Meter label="Strength" value={u.strength / 100} text={`${Math.round(u.strength)}%`} />
        <Meter label="Organisation" value={u.org / total.maxOrg} text={`${Math.round(u.org)} / ${Math.round(total.maxOrg)}`} />
        <Meter label="Experience" value={(u.experience ?? 0) / 100} text={`${Math.round(u.experience ?? 0)}`} />
        <Meter label="Entrenchment" value={u.entrench ?? 0} text={pct(u.entrench ?? 0)} />
        {own && <Meter label="Supply" value={supply} text={pct(supply)} />}
        {own && (total.oilUse ?? 0) > 0 && <Meter label="Fuel" value={oilEffect(state, u, 0)} text={pct(oilEffect(state, u, 0))} />}
      </div>

      <h3>Combat values</h3>
      <table className="restable stattable">
        <thead>
          <tr>
            <th />
            <th title="Unit type, before technology">Base</th>
            <th title="From researched technology">Tech</th>
            <th title={brigade ? brigade.name : "No brigade"}>Brigade</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {STAT_ROWS.map((row) => {
            const b = (base[row.key] as number | undefined) ?? 0;
            const t = ((tech[row.key] as number | undefined) ?? 0) - b;
            const br = ((total[row.key] as number | undefined) ?? 0) - ((tech[row.key] as number | undefined) ?? 0);
            const delta = (d: number) => (Math.abs(d) < 0.005 ? "" : row.key === "softness" ? `${d > 0 ? "+" : ""}${Math.round(d * 100)}` : `${d > 0 ? "+" : ""}${r1(d)}`);
            return (
              <tr key={row.key} title={row.help}>
                <td>{row.label}</td>
                <td>{fmt(row, b)}</td>
                <td className="delta">{delta(t)}</td>
                <td className="delta">{delta(br)}</td>
                <td>
                  <strong>{fmt(row, total[row.key] as number | undefined)}</strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>Fighting power now</h3>
      <p className="prodnote">
        Against infantry <strong>{r1(fireAt(state, u, 1))}</strong> · against armour <strong>{r1(fireAt(state, u, 0.2))}</strong> ·
        defending ×{r1(1 + ENTRENCH_MAX_BONUS * (u.entrench ?? 0))} from entrenchment.
        <br />
        Combat readiness {pct(cond)}: strength {pct(u.strength / 100)} × organisation {pct(0.4 + 0.6 * (u.org / total.maxOrg))}
        {own && ` × supply ${pct(0.5 + 0.5 * supply)}`}
        {quality !== 1 && ` × troop quality ${pct(quality)}`}
        {(u.experience ?? 0) > 0 && ` × experience ${pct(1 + (EXPERIENCE_MAX_BONUS * (u.experience ?? 0)) / 100)}`}
        {commandOf(state, u) && ` × general ${pct(leaderFire(state, u, false, "plains"))} (more when attacking or in his terrain)`}.
      </p>

      <h3>Command</h3>
      <CommandLine state={state} unit={u} />

      <h3>Brigade</h3>
      {brigade ? (
        <p className="prodnote">
          <strong>{brigade.name}</strong>
          {brigadeModelLabel(state, u.owner, brigade.id) && <> ({brigadeModelLabel(state, u.owner, brigade.id)})</>} – {brigadeEffects(brigade)}
        </p>
      ) : pending ? (
        <p className="prodnote">{state.brigadeTypes?.[pending.type]?.name ?? pending.type} is being built for this division.</p>
      ) : options.length === 0 ? (
        <p className="prodnote">No brigade{base.brigades?.length ? "" : " (this type cannot take one)"}.</p>
      ) : (
        <ul className="prodtypes">
          {options.map((id) => {
            const b = state.brigadeTypes![id]!;
            const blocked = buildBlocker(state, you, u.type, id);
            const c = itemCost(state, { type: id, attachTo: u.id }, you);
            return (
              <li key={id}>
                <span className="qname" title={brigadeEffects(b)}>
                  {b.name}
                </span>
                <span className="tcost">
                  {Math.round(c.cost)} IC·d · {c.manpower}k men
                </span>
                <button disabled={!!blocked} title={blocked ?? brigadeEffects(b)} onClick={() => onOrder({ type: "queueBrigade", brigade: id, unitId: u.id })}>
                  Build
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="meter">
      <span className="mlabel">{label}</span>
      <span className="mbar">
        <span style={{ width: `${v * 100}%`, background: v > 0.6 ? "#7fc46a" : v > 0.3 ? "#e0c04a" : "#d0573f" }} />
      </span>
      <span className="mtext">{text}</span>
    </div>
  );
}

/** Generalerna som leder divisionerna i listan, med antal. */
function generalsOf(state: GameState, ids: string[]) {
  const by = new Map<string, { leader: Leader; count: number }>();
  for (const id of ids) {
    const u = state.units[id];
    const c = u ? commandOf(state, u) : null;
    if (!c) continue;
    const e = by.get(c.leader.id) ?? { leader: c.leader, count: 0 };
    e.count++;
    by.set(c.leader.id, e);
  }
  return [...by.values()];
}

/** "Army commander, skill 4: Offensive doctrine, Panzer leader" */
export function leaderSummary(state: GameState, l: Leader): string {
  const traits = l.traits.map((t) => TRAIT_INFO[t].name).join(", ");
  const r = leaderRank(state, l);
  return `${rankTitle(state, l)} (${RANK_NAMES[r].toLowerCase()}), skill ${l.skill}${traits ? `: ${traits}` : ""} – leads up to ${COMMAND_LIMIT[r]} divisions at full effect`;
}

/** Arméns och generalens rad i enhetsvyn och sidopanelen. */
export function CommandLine({ state, unit }: { state: GameState; unit: Unit }) {
  const army = armyOf(state, unit.id);
  if (!army || army.owner !== unit.owner) return <p className="prodnote">Not part of an army.</p>;
  const c = commandOf(state, unit);
  return (
    <p className="prodnote">
      <strong>{army.name}</strong>
      {c ? (
        <>
          {" "}
          under <span title={leaderSummary(state, c.leader)}>{leaderTitle(state, c.leader)}</span> (skill {c.leader.skill}
          {c.leader.traits.length > 0 && `, ${c.leader.traits.map((t) => TRAIT_INFO[t].name.toLowerCase()).join(", ")}`}) · fire and protection +
          {Math.round(SKILL_BONUS * c.leader.skill * c.factor * 100)}%
          {c.factor < 1 && <span className="warn"> – {liveUnits(state, army).length} divisions is over his limit of {COMMAND_LIMIT[leaderRank(state, c.leader)]}</span>}
        </>
      ) : (
        " · no general"
      )}
    </p>
  );
}

export function brigadeEffects(b: NonNullable<GameState["brigadeTypes"]>[string]): string {
  const parts: string[] = [];
  if (b.softAttack) parts.push(`soft attack +${b.softAttack}`);
  if (b.hardAttack) parts.push(`hard attack +${b.hardAttack}`);
  if (b.defense) parts.push(`defence +${b.defense}`);
  if (b.toughness) parts.push(`toughness +${b.toughness}`);
  if (b.speedFactor && b.speedFactor !== 1) parts.push(`speed ×${b.speedFactor}`);
  if (b.entrenchFactor && b.entrenchFactor !== 1) parts.push(`entrenches ${b.entrenchFactor}× as fast`);
  if (b.riverFactor !== undefined && b.riverFactor !== 1) parts.push(`river penalty ×${b.riverFactor}`);
  return parts.join(", ");
}

/** En pågående strid: sidorna, deras eld, modifierare och förluster per timme. */
export function BattleView({
  state,
  you,
  province,
  onClose,
  onUnit,
}: {
  state: GameState;
  you: NationTag;
  province: string;
  onClose: () => void;
  onUnit: (id: UnitId) => void;
}) {
  const b = state.battles[province];
  const p = state.provinces[province];
  if (!b || !p) {
    return (
      <div className="prodpanel battleview" role="dialog" aria-label="Battle">
        <button className="closex" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>Battle</h2>
        <p className="prodnote">The battle is over.</p>
      </div>
    );
  }
  const r = battleReport(state, b);
  const hours = Math.max(0, state.tick - b.startedTick);
  const side = (title: string, s: typeof r.attackers, attacking: boolean) => {
    const owners = [...new Set(s.units.map((x) => state.units[x.id]?.owner).filter(Boolean))] as string[];
    return (
      <div className="bside">
        <h3>
          {title}:{" "}
          {owners.map((o, i) => (
            <span key={o}>
              {i > 0 && ", "}
              <Flag state={state} tag={o} /> {state.nations[o]?.name ?? o}
            </span>
          ))}
        </h3>
        <div className="bmods">
          <span title="Their fire after all modifiers">
            Fire <strong>{r1(s.fire)}</strong>
          </span>
          {s.stacking < 1 && <span title="More than 8 divisions: each extra counts a quarter less than the one before">stacking ×{r1(s.stacking * 100) / 100}</span>}
          {s.combinedArms && <span title="Armour and infantry together">combined arms +10%</span>}
          <span title="Share of soft targets (decides soft vs hard attack against them)">softness {pct(s.softness)}</span>
          {attacking && s.units.some((x) => x.crossesRiver) && <span>river crossing</span>}
          {attacking && s.units.some((x) => state.units[x.id]?.landing) && (
            <span title="Attacking from the sea: half fire (mountain divisions 65 %)">landing from the sea</span>
          )}
          {s.bombard > 0 && <span title="Shore bombardment from our ships in the sea zone">naval guns +{r1(s.bombard)}</span>}
          {(s.air ?? 0) > 0 && <span title="Ground support from friendly air wings over the province">air support +{r1(s.air)}</span>}
          {(s.surprise ?? 1) > 1.001 && (
            <span title="Codebreaking advantage over the enemy: we read their signals">surprise +{Math.round(((s.surprise ?? 1) - 1) * 100)}%</span>
          )}
          {attacking && s.supply < 0.995 && (
            <span title="An attack needs ammunition and fuel at the front: poor supply weakens the attacker more than the defender">attack supply ×{s.supply.toFixed(2)}</span>
          )}
          {attacking && (s.weather ?? 1) < 0.999 && (
            <span className="lossy" title="Weather and ground weaken the attack (rain, storm, snow, mud)">
              {(() => {
                const wx = weatherAt(state, province);
                return wx ? <WeatherIcon symbol={symbolOf(wx)} size={13} /> : null;
              })()}{" "}
              weather and light ×{(s.weather ?? 1).toFixed(2)}
            </span>
          )}
          {!attacking && r.fort > 0 && (
            <span title={`Fortifications level ${r.fort}: defenders' protection ×${r.fortFactor.toFixed(2)}, attackers lose more`}>
              fortifications {r.fort} (×{r.fortFactor.toFixed(2)})
            </span>
          )}
          {generalsOf(state, s.units.map((x) => x.id)).map((g) => (
            <span key={g.leader.id} className="bgeneral" title={leaderSummary(state, g.leader)}>
              ★ {g.leader.name} ({g.count} div)
            </span>
          ))}
        </div>
        <table className="restable btable">
          <thead>
            <tr>
              <th>Division</th>
              <th title="Strength">Str</th>
              <th title="Organisation">Org</th>
              <th title="Fire against the other side">Fire</th>
              <th title={attacking ? "Toughness" : "Defence × entrenchment"}>{attacking ? "Tough" : "Def"}</th>
              <th title="Expected organisation loss per hour">Loss/h</th>
            </tr>
          </thead>
          <tbody>
            {s.units.map((x) => {
              const u = state.units[x.id];
              if (!u) return null;
              const t = statsOf(state, u);
              return (
                <tr key={x.id}>
                  <td>
                    <button className="dname" onClick={() => onUnit(u.id)} title="Show division">
                      <SymbolIcon symbol={t.symbol} color={state.nations[u.owner]?.color ?? "#777"} /> {u.name}
                    </button>
                  </td>
                  <td>{Math.round(u.strength)}%</td>
                  <td>
                    {Math.round(u.org)}/{Math.round(t.maxOrg)}
                  </td>
                  <td>{r1(x.fire)}</td>
                  <td>{r1(x.protection)}</td>
                  <td>{r1(x.damage)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };
  const mine = r.attackers.units.some((x) => state.units[x.id]?.owner === you)
    ? "attacking"
    : r.defenders.units.some((x) => state.units[x.id]?.owner === you)
      ? "defending"
      : null;
  return (
    <div className="prodpanel battleview" role="dialog" aria-label={`Battle of ${p.name}`}>
      <button className="closex" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>Battle of {p.name}</h2>
      <p className="prodnote">
        {hours} hours · terrain {p.terrain} (attackers take ×{TERRAIN_DEFENSE[p.terrain]} losses)
        {mine && ` · we are ${mine}`}. Losses fall mostly on organisation; strength takes a fifth. Each hour varies ±20%.
      </p>
      {side("Attackers", r.attackers, true)}
      {side("Defenders", r.defenders, false)}
    </div>
  );
}

/** Tabell över alla divisions- och brigadtyper med nationens tekniker. */
export function TypeComparison({ state, you }: { state: GameState; you: NationTag }) {
  const types = Object.values(state.unitTypes).sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0));
  const color = state.nations[you]?.color ?? "#777";
  const cols: { key: keyof UnitType; label: string; format?: (v: number) => string }[] = [
    { key: "softAttack", label: "Soft" },
    { key: "hardAttack", label: "Hard" },
    { key: "defense", label: "Def" },
    { key: "toughness", label: "Tough" },
    { key: "softness", label: "Soft%", format: (v) => String(Math.round(v * 100)) },
    { key: "maxOrg", label: "Org" },
    { key: "speed", label: "Speed" },
    { key: "supplyUse", label: "Supply" },
    { key: "oilUse", label: "Fuel" },
  ];
  return (
    <div className="typecompare">
      <table className="restable comparetable">
        <thead>
          <tr>
            <th>Division</th>
            {cols.map((c) => (
              <th key={c.key}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {types.map((t) => {
            const v = unitTypeOf(state, you, t.id);
            const blocked = buildBlocker(state, you, t.id);
            return (
              <tr key={t.id} className={blocked ? "locked" : ""} title={blocked ?? t.name}>
                <td>
                  <SymbolIcon symbol={t.symbol} color={color} /> {t.name.replace(/ Division$/, "")}
                </td>
                {cols.map((c) => (
                  <td key={c.key}>{c.format ? c.format((v[c.key] as number) ?? 0) : r1((v[c.key] as number) ?? 0)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {state.brigadeTypes && (
        <table className="restable comparetable">
          <thead>
            <tr>
              <th>Brigade</th>
              <th>Effect</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(state.brigadeTypes).map((b) => {
              const req = b.requires && !(state.research?.[you]?.done ?? []).includes(b.requires) ? state.technologies?.[b.requires]?.name : null;
              return (
                <tr key={b.id} className={req ? "locked" : ""} title={req ? `Requires ${req}` : b.name}>
                  <td>{b.name.replace(/ Brigade$/, "")}</td>
                  <td className="leftcell">{brigadeEffects(b)}</td>
                  <td>{b.cost}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="prodnote">Values include our researched technology. Greyed-out types need technology first.</p>
    </div>
  );
}

export type { Unit };

/** Modellen (generationen) och en pågående uppgradering, för divisioner och flygflottiljer. */
export function ModelLine({ state, owner, x, you }: { state: GameState; owner: NationTag; x: { type: string; model?: number; upgrade?: number }; you?: NationTag }) {
  // Versionen visas för egna och allierades enheter (främmande är underrättelser).
  if (you && owner !== you && !allied(state, you, owner)) return null;
  const level = modelOf(state, { owner, type: x.type, model: x.model });
  const latest = nationModel(state, owner, x.type);
  const name = modelLabel(state, x.type, level, owner);
  const generic = genericModelLabel(state, x.type, level);
  return (
    <div className="ucsub modelline" title={`${name !== generic ? `${generic}. ` : ""}Generation of equipment. New generations come from research; older units are upgraded gradually with IC.`}>
      {name}
      {level < latest && (
        <>
          {" "}
          · <span className="lowsupply">upgrading to {modelName(state, x.type, latest, owner)}</span>
          {(x.upgrade ?? 0) > 0 && ` (${Math.round((x.upgrade ?? 0) * 100)}%)`}
        </>
      )}
    </div>
  );
}
