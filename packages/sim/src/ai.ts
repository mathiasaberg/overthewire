/**
 * Enkel AI för nationer utan mänsklig spelare.
 *
 * Körs var 6:e speltimme och ger bara order till enheter som står still (inte i strid,
 * inte på väg). Tre steg, i prioritetsordning:
 *
 *  1. Avbryt hopplösa anfall (låg organisation).
 *  2. Anfall: för varje fientlig grannprovins – samla lediga enheter runt den och anfall
 *     om anfallskraften klart överstiger försvaret. Tomma provinser tas med en enhet.
 *  3. Försvar: flytta resterande enheter till den frontprovins som är mest hotad
 *     (fientlig anfallskraft intill minus eget försvar), med avdrag för avstånd.
 *
 * Fraktionskrig: allierades frontprovinser (mot gemensamma fiender) räknas också, med lägre vikt
 * än de egna, och enheter kan anfalla från allierat land. En nation utan egen front (t.ex. Italien
 * mot Sovjet) skickar då trupper till den allierade fronten.
 *
 * Försörjning: avskurna enheter försöker först bryta sig ut mot närmaste försörjda provins,
 * och tomma provinser tas bara när den egna försörjningen är god (annars konsoliderar AI:n).
 *
 * Allt är deterministiskt: sorterad iteration och ingen slump.
 */
import { masterOf, puppetsOf } from "./puppets.js";
import { militaryAI } from "./cooperation.js";
import { freeTransports, isAirborne } from "./paradrop.js";
import { crossesRiver, power, RIVER_ATTACK_FACTOR } from "./combat.js";
import { atWar, hasAccess, isHostile } from "./diplomacy.js";
import { allied, factionOf, neutralityOf, pactBetween } from "./factions.js";
import { relationOf } from "./relations.js";
import { departTick } from "./officers.js";
import { statsOf } from "./research.js";
import { distanceKm, findPath } from "./pathfinding.js";
import { supplyAt, supplyAttackFactor } from "./supply.js";
import { overseasArea } from "./overseas.js";
import { orderRail, railCapacity, railUsed, railWaiting } from "./railway.js";
import { seaOpUnits } from "./amphibai.js";
import { fleetCapacity } from "./landing.js";
import { BASE_IC, evacuable, evacuateIndustry, evacuationReadiness, incomingIC } from "./evacuation.js";
import { MAX_PROVINCE_IC } from "./production.js";
import type { SimEvent } from "./tick.js";
import type { GameState, NationTag, ProvinceId, Unit } from "./state.js";
import { TERRAIN_DEFENSE } from "./combat.js";

/** Hur ofta AI:n tänker (speltimmar). */
export const AI_INTERVAL = 6;
/** Anfallskraft som krävs i förhållande till försvaret. */
const ATTACK_RATIO = 1.15;
/** Under denna andel av max-organisation anfaller enheten inte. */
const READY_ORG = 0.6;
/** Under denna andel avbryts ett pågående anfall. */
const GIVE_UP_ORG = 0.25;
/** AI anfaller bara från provinser med minst så här god försörjning. */
const ATTACK_MIN_SUPPLY = 0.4;
/**
 * En utvilad armé anfaller också med tunn försörjning (den strider sämre, men att stå still för alltid
 * är värre): Röda armén stod annars stilla 1944–46 med full organisation och 35 procents försörjning.
 */
const RESTED_ORG = 0.9;
const RESTED_MIN_SUPPLY = 0.2;
/** Tomma fiendeprovinser tas bara från provinser med minst så här god försörjning (förr 0,85, sedan 0,6:
 * då stannade framryckningen i ockuperat land och vid fel spårvidd). */
const EMPTY_MIN_SUPPLY = 0.5;
/** Under denna försörjning drar AI:n tillbaka lediga enheter mot bättre försörjning. */
const PULL_BACK_SUPPLY = 0.25;
/** Hur mycket trupper hos neutrala grannar vid gränsen väger jämfört med fiendens. */
const NEUTRAL_THREAT = 0.5;
/** Andel av bevakningen mot en granne man har icke-angreppspakt med. */
const PACT_THREAT = 0.25;
/** Kustförsvar: fienden måste kunna skeppa minst så många divisioner; hamnar inom så långt (km);
 *  högst så många kustprovinser; garnisonerna motsvarar denna andel av hans lastförmåga (högst MAX). */
const COAST_MIN_LIFT = 4;
const COAST_REACH_KM = 1500;
const COAST_WATCH = 8;
const COAST_SHARE = 1;
const COAST_MAX_LIFT = 40;
/** Grannar med minst så goda relationer bevakas med denna andel av hotet. */
const FRIENDLY_RELATION = 50;
const FRIENDLY_THREAT = 0.25;
/** En granne med högre neutralitet än så kan inte gå i krig på länge (gränsen är 40): bevakas lätt.
 * Förr stod sjuttio brittiska divisioner i Sahara mot det neutrala Vichyfrankrike 1945. */
const SAFE_NEUTRALITY = 60;
const SAFE_NEUTRAL_THREAT = 0.25;
/** Nationer i fred planerar markförband så här ofta (timmar). */
const PEACE_INTERVAL = 24;
/** Pakten väger allt mindre när grannens andel förband vid gränsen går från FROM till FROM + RANGE. */
const PACT_MASS_FROM = 0.15;
const PACT_MASS_RANGE = 0.25;
/** Uppmarsch (aiFocus): grannen man förbereder ett anfall mot väger mer än en fiende. */
const FOCUS_THREAT = 1.5;
/** Andel av hotet mot en frontprovins som måste stå kvar som försvar när andra enheter anfaller. */
const GARRISON_SHARE = 0.5;
/**
 * Högst så många divisioner per provins i uppmarsch och försvar (stridens stapling: åtta slåss
 * fullt ut, combat.ts). Förr stod 88 tyska divisioner i en provins och 36 sovjetiska i en annan,
 * och en enda inringning tog hela armén.
 */
const MAX_STACK = 10;
/** Uttänjd front: under så många divisioner per frontprovins; orter med minst så många segerpoäng tas ändå. */
const STRETCHED = 1.5;
const STRETCHED_MIN_VP = 3;
/** Livlinor (hamnar som försörjer en armé i ockuperat land): högst en per så många divisioner, och vikt. */
const LIFELINE_UNITS = 4;
const LIFELINE_WEIGHT = 1.4;
/** Hur mycket en allierads hotade frontprovins väger jämfört med en egen. */
const ALLY_FRONT_WEIGHT = 0.5;
/** Kraftsamling: så mycket mer än kvoten AI:n vill ha samlat vid ett anfallsmål. */
const STAGING_MARGIN = 1.3;
/** Kraftsamling: hur mycket ett anfallsmåls behov väger mot ett hotat försvar. */
const OFFENSE_WEIGHT = 0.8;
/** Kraftsamling: ett anfallsmål per så här många frontprovinser (minst ett, högst MAX_AXES). */
const FRONT_PER_AXIS = 8;
const MAX_AXES = 4;
/** Uppmarsch (ai_focus): högst så många uppmarschområden, ett per så många gränsprovinser. */
const FOCUS_AXES = 6;
const FOCUS_FRONT_PER_AXIS = 2;
/** Uppmarsch (ai_focus): andel av arméns anfallskraft som samlas vid gränsen. */
const FOCUS_SHARE = 0.7;
/** Värdet av ett anfallsmål per fiendedivision som hamnar i en ficka om målet tas. */
const POCKET_VALUE = 1.5;
/** Järnvägen: förflyttningar på minst så här många steg går med tåg om det finns plats. */
const RAIL_MIN_HOPS = 6;
/** Evakuering: provinser med fienden högst så här många steg bort räknas som hotade. */
const EVAC_THREAT_HOPS = 2;
/** Evakuering: målet ska ligga minst så här många steg från fronten. */
const EVAC_SAFE_HOPS = 6;
/** Evakuering: minsta IC som AI:n tycker är värt att flytta. */
const EVAC_MIN_IC = 2;
/** Järnvägen: så här många divisioner per plats får stå i kö. */
const RAIL_QUEUE_FACTOR = 1.5;
/** Järnvägen: avståndet till ett mål med tåg räknas som så här många steg plus en femtedel. */
const RAIL_HOPS_BASE = 2;
/** Värdet av att komma närmare fiendens huvudstad (högst, för mål vid huvudstaden). */
const CAPITAL_PULL = 6;
/** Brohuvud: ett fiendeområde utan huvudstad med högst så här många provinser. */
const BEACHHEAD_PROVINCES = 60;
/** Brohuvud: slås tillbaka om fienden där är högst så här stor andel av vår armé, annars vanlig front. */
const BEACHHEAD_MAX = 0.35;
/** Brohuvud: högst så här stor andel av armén samlas mot det. */
const BEACHHEAD_SHARE = 0.3;
const BEACHHEAD_MIN_ARMY = 20;
/** Inringad: divisioner med minst så stor andel av organisationen deltar i utbrytningen. */
const BREAKOUT_ORG = 0.15;
/** Utbrytning: anfallskraft som räcker i förhållande till försvaret (alternativet är att gå under). */
const BREAKOUT_RATIO = 0.5;
/** Utbrytning: värdet av varje steg genom fiendeland jämfört med fiendens försvarskraft där. */
const BREAKOUT_DEF_WEIGHT = 0.05;
/** Halsen: minst så många divisioner bakom en frontprovins för att den ska vaktas extra. */
const NECK_MIN = 6;
/** Halsen: en vaktdivision per så många divisioner som skulle skäras av, högst NECK_MAX. */
const NECK_PER_GUARD = 5;
const NECK_MAX = 8;
/** Säcken utryms när fienden vid halsen är så mycket starkare än vakten och minst så många divisioner hotas. */
const SACK_ODDS = 1.2;
const SACK_MIN = 10;
/** Halsen: par av provinser prövas bara för arméer av den här storleken. */
const NECK_PAIRS_ARMY = 60;
/** Värdet av en hamn när armén är större än hamnarna försörjer. */
const PORT_VALUE = 12;

export function runAI(state: GameState, events: SimEvent[] = []) {
  if (state.tick % AI_INTERVAL !== 0) return;
  let shared: Shared | null = null;
  for (const tag of Object.keys(state.nations).sort()) {
    if (!militaryAI(state, tag)) continue;
    // Nationer i fred planerar också (uppmarsch och bevakning, t.ex. Röda armén före juni 1941),
    // men bara en gång per dygn. Förr stod de helt stilla: nya förband blev kvar där de byggdes.
    if (!state.wars.some(([a, b]) => a === tag || b === tag) && state.tick % PEACE_INTERVAL !== 0) continue;
    shared ??= prepare(state);
    planNation(state, tag, shared, events);
  }
}

/** Uppgifter som är gemensamma för alla nationer i en AI-körning. */
interface Shared {
  /** Provinser per kontrollant, i id-ordning. */
  byController: Map<NationTag, ProvinceId[]>;
  /** Enheter per provins, i id-ordning. */
  unitsAt: Map<ProvinceId, Unit[]>;
  /** Enheter per ägare, i id-ordning. */
  unitsOf: Map<NationTag, Unit[]>;
  /** Enheter som deltar i en strid. */
  fighting: Set<string>;
}

function prepare(state: GameState): Shared {
  const byController = new Map<NationTag, ProvinceId[]>();
  for (const pid of Object.keys(state.provinces).sort()) {
    const c = state.provinces[pid]!.controller;
    const list = byController.get(c);
    if (list) list.push(pid);
    else byController.set(c, [pid]);
  }
  const unitsAt = new Map<ProvinceId, Unit[]>();
  const unitsOf = new Map<NationTag, Unit[]>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    const a = unitsAt.get(u.location);
    if (a) a.push(u);
    else unitsAt.set(u.location, [u]);
    const o = unitsOf.get(u.owner);
    if (o) o.push(u);
    else unitsOf.set(u.owner, [u]);
  }
  const fighting = new Set<string>();
  for (const b of Object.values(state.battles)) for (const id of [...b.attackers, ...b.defenders]) fighting.add(id);
  // Divisioner som väntar på eller lastar på tåg (nya divisioner på väg till fronten) får inga order.
  for (const u of Object.values(state.units)) if (u.rail) fighting.add(u.id);
  // Divisioner i en sjöoperation (amphibai.ts) styrs av den.
  for (const id of seaOpUnits(state)) fighting.add(id);
  return { byController, unitsAt, unitsOf, fighting };
}

/** Räcker försörjningen för ett anfall? Utvilade divisioner nöjer sig med mindre. */
function suppliedToAttack(state: GameState, u: Unit) {
  const s = supplyAt(state, u);
  return s >= ATTACK_MIN_SUPPLY || (s >= RESTED_MIN_SUPPLY && orgRatio(state, u) >= RESTED_ORG);
}

function orgRatio(state: GameState, u: Unit) {
  return u.org / (state.unitTypes[u.type] ? statsOf(state, u).maxOrg : 1);
}

/**
 * Evakuering (steg 2): en gång per dag flyttar en nation med beredskap industrin ur hotade
 * provinser (fienden högst två steg bort) till den egna kärnprovins som ligger längst från fronten
 * och har plats. Högst en evakuering per tre platser på järnvägen åt gången.
 */
function evacuateThreatened(state: GameState, tag: NationTag, events: SimEvent[]) {
  if (!evacuationReadiness(state, tag).possible) return;
  const active = (state.evacuations ?? []).filter((e) => e.owner === tag && e.remaining > 0).length;
  let room = Math.max(1, Math.floor(railCapacity(state, tag) / 3)) - active;
  if (room <= 0) return;
  const own = Object.keys(state.provinces).filter((id) => { const p = state.provinces[id]!; return p.owner === tag && p.controller === tag; }).sort();
  // Avstånd i steg från fronten genom eget land.
  const depth = new Map<ProvinceId, number>();
  const queue: ProvinceId[] = [];
  for (const id of own) {
    if (state.provinces[id]!.neighbors.some((n) => state.provinces[n] && isHostile(state, tag, state.provinces[n]!))) {
      depth.set(id, 0);
      queue.push(id);
    }
  }
  if (queue.length === 0) return;
  for (let i = 0; i < queue.length; i++) {
    for (const n of state.provinces[queue[i]!]!.neighbors) {
      const p = state.provinces[n];
      if (!p || depth.has(n) || p.owner !== tag || p.controller !== tag) continue;
      depth.set(n, depth.get(queue[i]!)! + 1);
      queue.push(n);
    }
  }
  const sources = own
    .filter((id) => (depth.get(id) ?? 99) <= EVAC_THREAT_HOPS && evacuable(state, id) >= EVAC_MIN_IC)
    .sort((a, b) => evacuable(state, b) - evacuable(state, a) || a.localeCompare(b));
  const loss = evacuationReadiness(state, tag).loss;
  const targets = own
    .filter((id) => (depth.get(id) ?? 0) >= EVAC_SAFE_HOPS && (state.provinces[id]!.core ?? tag) === tag)
    .sort((a, b) => (depth.get(b) ?? 0) - (depth.get(a) ?? 0) || a.localeCompare(b));
  for (const from of sources) {
    if (room <= 0) break;
    const amount = evacuable(state, from);
    for (const to of targets.slice(0, 12)) {
      const free = MAX_PROVINCE_IC - (state.provinces[to]!.industry ?? BASE_IC) - incomingIC(state, to);
      if (free < amount * (1 - loss)) continue;
      if (evacuateIndustry(state, tag, from, to, events) === null) {
        room--;
        break;
      }
    }
  }
}

function planNation(state: GameState, tag: NationTag, shared: Shared, events: SimEvent[] = []) {
  const units = shared.unitsOf.get(tag) ?? [];
  if (state.tick % 24 === 0) evacuateThreatened(state, tag, events);
  if (units.length === 0) return;
  const unitsAt = shared.unitsAt;
  const enemyUnitsAt = (pid: ProvinceId) => (unitsAt.get(pid) ?? []).filter((u) => atWar(state, tag, u.owner));

  // 1. Avbryt hopplösa anfall och marscher in i fiendeland utan försörjning.
  for (const u of units) {
    const target = u.path[0];
    const intoHostile = target !== undefined && isHostile(state, tag, state.provinces[target]!);
    if (
      (target && enemyUnitsAt(target).length > 0 && orgRatio(state, u) < GIVE_UP_ORG) ||
      // (utom inringade: för dem är anfallet vägen ut)
      (intoHostile && supplyAt(state, u) < RESTED_MIN_SUPPLY * 0.75 && (state.supply?.[tag]?.[u.location] ?? 0) > 0)
    ) {
      u.path = [];
      u.progress = 0;
    }
  }

  // Fallskärmsjägare på en flygbas med transportplan hålls i reserv för hopp (se paradrop.ts).
  const paraReserve = (u: Unit) => !!u.airdrop || (isAirborne(state, u) && !!state.provinces[u.location]?.airBase && freeTransports(state, u).length > 0);
  const idle = new Set(units.filter((u) => u.path.length === 0 && !shared.fighting.has(u.id) && !paraReserve(u)).map((u) => u.id));

  // 1a. Inringade arméer bryter sig ut i samlad styrka, kortaste vägen mot egna linjer, medan de har
  // organisation kvar. Arméerna utanför anfaller samma väg (relief). Förr stod de stilla och gick
  // under: våren 1943 försvann 86 tyska divisioner på två veckor.
  const relief = breakOut();

  // 1b. Avskurna eller dåligt försörjda enheter: bryt ut/dra tillbaka mot närmaste provins med god försörjning.
  const mySupply = state.supply?.[tag] ?? {};
  let supplied: ProvinceId[] | null = null;
  for (const u of units) {
    const s = supplyAt(state, u);
    if (!idle.has(u.id) || s >= PULL_BACK_SUPPLY) continue;
    let best: ProvinceId | null = null;
    let bestDist = Infinity;
    supplied ??= Object.keys(mySupply).sort();
    for (const pid of supplied) {
      if ((mySupply[pid] ?? 0) < Math.max(0.7, s + 0.2)) continue;
      const d = distanceKm(state, state.provinces[u.location]!, state.provinces[pid]!);
      if (d < bestDist) {
        bestDist = d;
        best = pid;
      }
    }
    if (best) order(state, u, best, idle);
  }

  // Frontprovinser: egna provinser med fientliga grannar.
  const own = shared.byController.get(tag) ?? [];
  const borders = (pid: ProvinceId) => state.provinces[pid]!.neighbors.some((n) => isHostile(state, tag, state.provinces[n]!));
  const front = own.filter(borders);
  // Allierades frontprovinser mot våra fiender (bara allierade vi har passage hos, dvs. inte i krig med).
  // Lydstater och herren räknas som allierade (t.ex. Japan vid Manchukuos front mot Kina).
  const allies = [
    ...new Set([
      ...(state.factions ?? []).flatMap((f) => (f.members.includes(tag) ? f.members : [])),
      ...puppetsOf(state, tag),
      ...(masterOf(state, tag) ? [masterOf(state, tag)!] : []),
    ]),
  ]
    .filter((m) => m !== tag && !state.capitulated.includes(m) && hasAccess(state, tag, m))
    .sort();
  const allyFront = allies.flatMap((m) => (shared.byController.get(m) ?? []).filter(borders)).sort();
  const isAllyFront = new Set(allyFront);
  const friendly = (owner: NationTag) => owner === tag || allied(state, owner, tag);

  // Hot mot varje frontprovins = fientlig anfallskraft i grannprovinserna.
  const threat = new Map<ProvinceId, number>();
  for (const pid of [...front, ...allyFront]) {
    let t = 0;
    for (const n of state.provinces[pid]!.neighbors) for (const e of enemyUnitsAt(n)) t += power(state, e, "attack");
    threat.set(pid, t);
  }
  // Bevakning: trupper hos neutrala grannar vid gränsen räknas som ett svagare hot, så att AI:n
  // inte blottar gränsen mot en möjlig fiende (t.ex. västgränsen under fälttåget i Polen).
  const watch: ProvinceId[] = [];
  const focus = new Set((state.aiFocus ?? []).filter((f) => f.nation === tag && !atWar(state, tag, f.against)).map((f) => f.against));
  // En pakt skyddar inte mot en granne som samlar sin armé vid gränsen: andelen av grannens
  // förband som står intill egen mark avgör hur mycket pakten väger (Tyskland 1940: ett tiotal
  // divisioner i öster, pakten håller; juni 1941: nästan hela armén, Röda armén stod i väster).
  const ownSet = new Set(own);
  const massCache = new Map<NationTag, number>();
  const pactWeight = (other: NationTag) => {
    let w = massCache.get(other);
    if (w !== undefined) return w;
    const theirs = shared.unitsOf.get(other) ?? [];
    const atBorder = theirs.filter((u) => state.provinces[u.location]?.neighbors.some((n) => ownSet.has(n))).length;
    const share = theirs.length > 0 ? atBorder / theirs.length : 0;
    w = PACT_THREAT + (1 - PACT_THREAT) * Math.min(1, Math.max(0, (share - PACT_MASS_FROM) / PACT_MASS_RANGE));
    massCache.set(other, w);
    return w;
  };
  // En granne som lutar åt vår fraktion (Spanien åt axeln) är vänligt sinnad även när relationerna
  // är dåliga (aggressionen sänker dem mot alla).
  const ourFaction = factionOf(state, tag)?.id;
  const leansToUs = (other: NationTag) => !!ourFaction && state.lean?.[other] === ourFaction;
  for (const pid of own) {
    let t = 0;
    for (const n of state.provinces[pid]!.neighbors) {
      for (const e of unitsAt.get(n) ?? []) {
        if (e.owner === tag || atWar(state, tag, e.owner)) continue;
        // Allierade bevakas inte alls (Tyskland mot Ungern och Slovakien, Italien mot Tyskland).
        if (!focus.has(e.owner) && allied(state, tag, e.owner)) continue;
        // En granne med icke-angreppspakt bevakas mindre, så länge den inte masserar trupper vid
        // gränsen; uppmarsch (ai_focus) väger alltid fullt. En vänligt sinnad granne (goda
        // relationer, Spanien för Tyskland) också mindre.
        const w = focus.has(e.owner)
          ? FOCUS_THREAT / NEUTRAL_THREAT
          : pactBetween(state, tag, e.owner)
            ? pactWeight(e.owner)
            : relationOf(state, tag, e.owner) >= FRIENDLY_RELATION || leansToUs(e.owner)
              ? FRIENDLY_THREAT
              : neutralityOf(state, e.owner) > SAFE_NEUTRALITY
                ? SAFE_NEUTRAL_THREAT
                : 1;
        t += power(state, e, "attack") * w;
      }
    }
    if (t <= 0) continue;
    if (!threat.has(pid)) watch.push(pid);
    threat.set(pid, (threat.get(pid) ?? 0) + t * NEUTRAL_THREAT);
  }
  // Kustförsvar: har fienden transporter står garnisoner i de värdefullaste kustprovinserna inom
  // räckhåll för hans hamnar, i proportion till hur många divisioner han kan skeppa (Atlantvallen).
  // Förr stod ingen tysk division vid Frankrikes kust.
  const enemiesNow = [...new Set(state.wars.flatMap(([a, b]) => (a === tag ? [b] : b === tag ? [a] : [])))];
  if (enemiesNow.length > 0 && units.length > 0) {
    let lift = 0;
    for (const f of Object.values(state.fleets ?? {})) if (enemiesNow.includes(f.owner)) lift += fleetCapacity(state, f);
    if (lift >= COAST_MIN_LIFT) {
      const ports = Object.values(state.provinces).filter((p) => p.navalBase && enemiesNow.includes(p.controller));
      const avgPower = units.reduce((s, u) => s + power(state, u, "defense"), 0) / units.length;
      const cands = own
        .filter((pid) => {
          const p = state.provinces[pid]!;
          return p.coastal && !threat.has(pid) && ports.some((q) => distanceKm(state, p, q) <= COAST_REACH_KM);
        })
        .map((pid) => {
          const p = state.provinces[pid]!;
          return { pid, value: 1 + (p.victoryPoints ?? 0) / 5 + (p.navalBase ? 1 : 0) + (p.industry ?? 0) / 2 };
        })
        .sort((a, b) => b.value - a.value || a.pid.localeCompare(b.pid))
        .slice(0, COAST_WATCH);
      const sum = cands.reduce((s, c) => s + c.value, 0);
      const need = avgPower * Math.min(lift, COAST_MAX_LIFT) * COAST_SHARE;
      for (const c of cands) {
        threat.set(c.pid, (need * c.value) / sum);
        watch.push(c.pid);
      }
    }
  }
  // Livlinor: hamnar och flodhamnar i ockuperat land som för in försörjningen till en armé (Japan
  // längs Yangtze). Faller de blir hela armén avskuren, så en hamn med fienden inom två steg får
  // minst en division, och en som redan är hotad väger tyngre. Förr stod de tomma medan armén gick
  // vidare inåt landet, och 25 japanska divisioner gick under när Kina tog tillbaka dem.
  if (enemiesNow.length > 0) {
    const mean = units.reduce((s, u) => s + power(state, u, "defense"), 0) / units.length;
    const hostileAt = (pid: ProvinceId) => isHostile(state, tag, state.provinces[pid]!);
    const lifelines = own
      .filter((pid) => {
        const p = state.provinces[pid]!;
        return p.owner !== tag && (p.port || p.coastal) && (mySupply[pid] ?? 0) > 0 && p.neighbors.some((n) => hostileAt(n) || state.provinces[n]!.neighbors.some(hostileAt));
      })
      // Marinbaser och stora städer först (Shanghai och Tsingtao före fiskelägena).
      .map((pid) => ({ pid, v: (state.provinces[pid]!.navalBase ?? 0) + (state.provinces[pid]!.victoryPoints ?? 0) }))
      .sort((a, b) => b.v - a.v || a.pid.localeCompare(b.pid))
      .map((x) => x.pid)
      .slice(0, Math.floor(units.length / LIFELINE_UNITS));
    for (const pid of lifelines) {
      if (!threat.has(pid)) watch.push(pid);
      threat.set(pid, Math.max(mean, (threat.get(pid) ?? 0) * LIFELINE_WEIGHT));
    }
  }
  guardNecks();
  const guarded = [...front, ...watch, ...allyFront].sort();

  // 2. Anfall.
  const targets = new Set<ProvinceId>();
  // Historisk återhållsamhet: inga anfall mot fiender i aiHold.
  const held = new Map(
    state.settings.historicalAI ? (state.aiHold ?? []).filter((h) => h.nation === tag).map((h) => [h.against, h] as const) : [],
  );
  for (const pid of [...front, ...allyFront]) {
    for (const n of state.provinces[pid]!.neighbors) {
      const np = state.provinces[n]!;
      if (!isHostile(state, tag, np)) continue;
      const hold = held.get(np.controller);
      // Defensiv återhållsamhet: bara eget eller allierat land tas tillbaka.
      if (hold && !(hold.defensive && np.owner !== np.controller && friendly(np.owner))) continue;
      targets.add(n);
    }
  }
  // Uttänjd front: har nationen färre än STRETCHED divisioner per frontprovins, och fienden minst lika
  // många, tas bara mål som inte gör fronten längre (eller eget land och viktiga orter). Japan tänjde
  // annars ut sig i Kina med en division per provins tills fronten brast vintern 1939–40.
  const foesTotal = enemiesNow.reduce((n, e) => n + (shared.unitsOf.get(e)?.length ?? 0), 0);
  if (front.length > 0 && units.length < front.length * STRETCHED && foesTotal >= units.length) {
    for (const t of targets) {
      const p = state.provinces[t]!;
      if (p.owner === tag || friendly(p.owner) || (p.victoryPoints ?? 0) >= STRETCHED_MIN_VP) continue;
      const hostileNeighbour = (pid: ProvinceId, except: ProvinceId) => state.provinces[pid]!.neighbors.some((n) => n !== except && isHostile(state, tag, state.provinces[n]!));
      const relieved = p.neighbors.filter((n) => state.provinces[n]!.controller === tag && !hostileNeighbour(n, t)).length;
      if ((hostileNeighbour(t, t) ? 1 : 0) > relieved) targets.delete(t);
    }
  }
  /** Hotet mot en egen provins utom det som kommer från grannprovinsen `except`. */
  const threatFromAt = (pid: ProvinceId) => enemyUnitsAt(pid).reduce((s, e) => s + power(state, e, "attack"), 0);
  const threatBesides = (pid: ProvinceId, except: ProvinceId) => Math.max(0, (threat.get(pid) ?? 0) - threatFromAt(except));
  const defenseOf = (pid: ProvinceId) =>
    enemyUnitsAt(pid).reduce((s, e) => s + power(state, e, "defense"), 0) * TERRAIN_DEFENSE[state.provinces[pid]!.terrain];
  // Inringning: fiendeförband i grannprovinser till målet som efter ett intagande har högst en
  // väg kvar till sin egen sida (de hamnar i en ficka). Räknas i antal divisioner.
  const pocketCache = new Map<ProvinceId, number>();
  const pocketOf = (target: ProvinceId) => {
    let v = pocketCache.get(target);
    if (v !== undefined) return v;
    v = 0;
    for (const n of state.provinces[target]!.neighbors) {
      const np = state.provinces[n];
      if (!np || !isHostile(state, tag, np)) continue;
      const stack = enemyUnitsAt(n).length;
      if (stack === 0) continue;
      const exits = np.neighbors.filter((m) => m !== target && state.provinces[m] && isHostile(state, tag, state.provinces[m]!)).length;
      if (exits <= 1) v += stack * (exits === 0 ? 2 : 1);
    }
    pocketCache.set(target, v);
    return v;
  };
  // Prioritet: egna ockuperade provinser först, sedan de som ringar in fiender, sedan svagast försvarade.
  // Nycklarna räknas en gång per mål (förr i jämförelsen, alltså många gånger per mål).
  const key = new Map([...targets].map((t) => [t, { own: state.provinces[t]!.owner === tag ? 0 : 1, pocket: pocketOf(t), def: defenseOf(t) }]));
  const orderedTargets = [...targets].sort((a, b) => {
    const ka = key.get(a)!, kb = key.get(b)!;
    return Number(relief.has(b)) - Number(relief.has(a)) || ka.own - kb.own || kb.pocket - ka.pocket || ka.def - kb.def || a.localeCompare(b);
  });

  // Försvar som står kvar i varje egen provins (minskar när enheter ges anfallsorder).
  const garrison = new Map<ProvinceId, number>();
  for (const u of units) {
    if (u.path.length === 0) garrison.set(u.location, (garrison.get(u.location) ?? 0) + power(state, u, "defense"));
  }
  for (const target of orderedTargets) {
    const def = defenseOf(target);
    // Lediga, stridsdugliga enheter i grannprovinserna, starkast först.
    const candidates = state.provinces[target]!.neighbors
      .filter((n) => {
        const c = state.provinces[n]?.controller;
        return c === tag || (!!c && isAllyFront.has(n));
      })
      .flatMap((n) => unitsAt.get(n) ?? [])
      .filter((u) => u.owner === tag && idle.has(u.id) && orgRatio(state, u) >= READY_ORG && suppliedToAttack(state, u))
      .sort((a, b) => power(state, b, "attack") - power(state, a, "attack") || a.id.localeCompare(b.id));
    const atkOf = (u: Unit) => power(state, u, "attack") * supplyAttackFactor(state, u) * (crossesRiver(state, u.location, target) ? RIVER_ATTACK_FACTOR : 1);
    if (candidates.length === 0) continue;

    if (def === 0) {
      // Tom provins: skicka den snabbaste enheten från en provins som inte lämnas tom under hot.
      const pick = [...candidates]
        .sort((a, b) => statsOf(state, b).speed - statsOf(state, a).speed || a.id.localeCompare(b.id))
        .find((u) => {
          // Rusa inte längre in om försörjningen redan är tunn.
          if (supplyAt(state, u) < EMPTY_MIN_SUPPLY && !(orgRatio(state, u) >= RESTED_ORG && suppliedToAttack(state, u))) return false;
          const others = (unitsAt.get(u.location) ?? []).filter((o) => o.owner === tag && o.id !== u.id);
          return others.length > 0 || threatBesides(u.location, target) === 0;
        });
      if (pick) order(state, pick, target, idle);
      continue;
    }

    const chosen: Unit[] = [];
    const leaving = new Map<ProvinceId, number>();
    let atk = 0;
    for (const u of candidates) {
      if (atk >= def * ATTACK_RATIO) break;
      // Lämna kvar en garnison: provinsen ska behålla en del av sitt försvar mot hotet. Hotet från
      // målet självt räknas inte – det binds av anfallet (annars står glesa fronter still).
      const t = threatBesides(u.location, target);
      if (t > 0) {
        const left = (garrison.get(u.location) ?? 0) - (leaving.get(u.location) ?? 0) - power(state, u, "defense");
        if (left < t * GARRISON_SHARE) continue;
      }
      chosen.push(u);
      leaving.set(u.location, (leaving.get(u.location) ?? 0) + power(state, u, "defense"));
      atk += atkOf(u);
    }
    if (atk >= def * ATTACK_RATIO) {
      for (const u of chosen) {
        order(state, u, target, idle);
        garrison.set(u.location, (garrison.get(u.location) ?? 0) - power(state, u, "defense"));
      }
    }
  }

  // 2b. Kraftsamling: välj några anfallsmål längs fronten (värde mot försvar) och dra lediga
  // reserver till uppmarschprovinsen intill, så att nästa runda har kraft nog för anfallet.
  const offense = new Map<ProvinceId, number>();
  const ownFrontSet = new Set([...front, ...allyFront]);
  const axes = Math.min(MAX_AXES, Math.max(1, Math.round(front.length / FRONT_PER_AXIS)));
  const staged = new Map<ProvinceId, number>(); // anfallskraft som redan står eller är på väg
  for (const u of units) {
    const dest = u.path.length > 0 ? u.path[u.path.length - 1]! : u.location;
    if (ownFrontSet.has(dest)) staged.set(dest, (staged.get(dest) ?? 0) + power(state, u, "attack"));
  }
  const underAttack = new Set(units.map((u) => u.path[0]).filter((x): x is ProvinceId => !!x));
  // Står armén på andra sidan havet med för få hamnar, är nästa hamn viktigast (Cherbourg, Antwerpen).
  const cramped = new Map<ProvinceId, boolean>();
  const crampedAt = (t: ProvinceId) => {
    const from = state.provinces[t]!.neighbors.find((n) => ownFrontSet.has(n));
    if (!from) return false;
    let v = cramped.get(from);
    if (v === undefined) {
      const a = overseasArea(state, tag, from);
      cramped.set(from, (v = !!a && a.load > a.capacity * 0.7));
    }
    return v;
  };
  const candidatesAxis = [...targets]
    .filter((t) => !underAttack.has(t))
    .map((t) => {
      const p = state.provinces[t]!;
      // Vägen mot fiendens huvudstad drar (Moskva 1941): upp till CAPITAL_PULL inom 2 000 km.
      const cap = state.nations[p.controller]?.capital ? state.provinces[state.nations[p.controller]!.capital!] : undefined;
      const pull = cap ? CAPITAL_PULL * Math.max(0, 1 - distanceKm(state, p, cap) / 2000) : 0;
      const value = 1 + (p.victoryPoints ?? 0) + (p.owner === tag || friendly(p.owner) ? 3 : 0) + (p.industry ?? 0) * 0.3 + POCKET_VALUE * pocketOf(t) + pull;
      const port = (p.navalBase && crampedAt(t) ? PORT_VALUE : 0) + (relief.get(t) ?? 0);
      return { t, score: (value + port) / (1 + defenseOf(t)), def: defenseOf(t) };
    })
    .filter((x) => x.def > 0)
    .sort((a, b) => b.score - a.score || a.t.localeCompare(b.t))
    .slice(0, axes);
  for (const { t, def } of candidatesAxis) {
    // Uppmarsch i den egna grannprovins som redan har mest kraft.
    const stage = state.provinces[t]!.neighbors
      .filter((n) => ownFrontSet.has(n))
      .sort((a, b) => (staged.get(b) ?? 0) - (staged.get(a) ?? 0) || a.localeCompare(b))[0];
    if (!stage) continue;
    // Med tunn försörjning krävs en större samling.
    const thin = Math.min(1, 0.1 + 0.9 * (mySupply[stage] ?? 1)) / (0.5 + 0.5 * (mySupply[stage] ?? 1));
    const need = (def * ATTACK_RATIO * STAGING_MARGIN) / thin - (staged.get(stage) ?? 0);
    if (need > 0) offense.set(stage, Math.max(offense.get(stage) ?? 0, need));
  }

  // 2c. Uppmarsch inför ett planerat anfall (ai_focus): armén samlas längs gränsen mot den
  // framtida fienden, inte bara så mycket som dess trupper vid gränsen motiverar (då stod 1941
  // bara ett 30-tal tyska divisioner vid gränsen och 120 kvar i Tyskland). Upp till FOCUS_AXES
  // uppmarschområden efter vägen mot fiendens huvudstad; tillsammans ska de ta FOCUS_SHARE av
  // arméns anfallskraft, eller mer om fienden står starkt vid gränsen.
  for (const enemy of [...focus].sort()) {
    const border = own.filter((pid) => state.provinces[pid]!.neighbors.some((n) => state.provinces[n]?.controller === enemy));
    if (border.length === 0) continue;
    const cap = state.nations[enemy]?.capital ? state.provinces[state.nations[enemy]!.capital!] : undefined;
    // Så många områden att armén får plats (MAX_STACK), minst en per FOCUS_FRONT_PER_AXIS provinser.
    const room = Math.ceil((units.length * FOCUS_SHARE) / MAX_STACK);
    const nAxes = Math.min(border.length, Math.max(room, Math.min(FOCUS_AXES, Math.max(1, Math.round(border.length / FOCUS_FRONT_PER_AXIS)))));
    // Jämnt fördelade längs gränsen (armégrupperna 1941): gränsen delas i nAxes lika delar efter
    // läge längs gränsens huvudriktning, och i varje del väljs provinsen närmast fiendens huvudstad.
    const lat = border.map((pid) => state.provinces[pid]!.lat ?? 0);
    const lon = border.map((pid) => state.provinces[pid]!.lon ?? 0);
    const byLat = Math.max(...lat) - Math.min(...lat) >= (Math.max(...lon) - Math.min(...lon)) * 0.6;
    const along = [...border].sort((a, b) => {
      const pa = state.provinces[a]!, pb = state.provinces[b]!;
      return (byLat ? (pa.lat ?? 0) - (pb.lat ?? 0) : (pa.lon ?? 0) - (pb.lon ?? 0)) || a.localeCompare(b);
    });
    const dCap = (pid: ProvinceId) => (cap ? distanceKm(state, state.provinces[pid]!, cap) : 0);
    const chosen: ProvinceId[] = [];
    for (let i = 0; i < nAxes; i++) {
      const part = along.slice(Math.floor((i * along.length) / nAxes), Math.floor(((i + 1) * along.length) / nAxes));
      const pick = part.sort((a, b) => dCap(a) - dCap(b) || a.localeCompare(b))[0];
      if (pick) chosen.push(pick);
    }
    const ownAttack = units.reduce((sum, u) => sum + power(state, u, "attack"), 0);
    for (const stage of chosen) {
      let near = 0;
      for (const n of state.provinces[stage]!.neighbors) for (const e of unitsAt.get(n) ?? []) if (e.owner === enemy) near += power(state, e, "defense");
      const need = Math.max(near * ATTACK_RATIO * STAGING_MARGIN, (ownAttack * FOCUS_SHARE) / chosen.length) - (staged.get(stage) ?? 0);
      if (need > 0) offense.set(stage, Math.max(offense.get(stage) ?? 0, need));
    }
  }

  // 2d. Brohuvuden: en fiende som gått iland slås tillbaka medan han är svag. Reserver, och om det
  // behövs divisioner från lugnare frontavsnitt, samlas runt hela brohuvudet (förr fick det stå i ett
  // halvår, eftersom östfronten alltid hade ett större behov).
  if (units.length >= BEACHHEAD_MIN_ARMY) counterBeachheads();

  // 3. Försvar: fördela kvarvarande enheter till de mest hotade frontprovinserna (och till
  // uppmarschen för de valda anfallsmålen).
  /** Se 1a. Returnerar fiendeprovinserna längs utbrytningsvägarna med antalet inringade divisioner. */
  function breakOut(): Map<ProvinceId, number> {
    const out = new Map<ProvinceId, number>();
    const levels = state.supply?.[tag] ?? {};
    const cut = units.filter((u) => (levels[u.location] ?? 0) <= 0 && state.provinces[u.location]?.controller === tag && !u.landing);
    if (cut.length === 0) return out;
    const defAt = (pid: ProvinceId) => enemyUnitsAt(pid).reduce((s, e) => s + power(state, e, "defense"), 0) * TERRAIN_DEFENSE[state.provinces[pid]!.terrain];
    // Väg från försörjt eget land genom fiendeland in till fickorna (Dijkstra; stegen är få).
    const cost = new Map<ProvinceId, number>();
    const next = new Map<ProvinceId, ProvinceId>();
    const open: { id: ProvinceId; c: number }[] = [];
    for (const id of shared.byController.get(tag) ?? []) {
      if (!((levels[id] ?? 0) > 0)) continue;
      cost.set(id, 0);
      if (state.provinces[id]!.neighbors.some((n) => isHostile(state, tag, state.provinces[n]!))) open.push({ id, c: 0 });
    }
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i]!.c < open[bi]!.c || (open[i]!.c === open[bi]!.c && open[i]!.id < open[bi]!.id)) bi = i;
      const { id, c } = open.splice(bi, 1)[0]!;
      if (c > (cost.get(id) ?? Infinity) || c > 8) continue;
      for (const n of state.provinces[id]!.neighbors) {
        const np = state.provinces[n]!;
        const mine = np.controller === tag;
        if (!mine && !isHostile(state, tag, np)) continue;
        const nc = c + (mine ? 0.3 : 1 + defAt(n) * BREAKOUT_DEF_WEIGHT);
        if (nc < (cost.get(n) ?? Infinity)) {
          cost.set(n, nc);
          next.set(n, id);
          open.push({ id: n, c: nc });
        }
      }
    }
    // Fickorna: sammanhängande egna provinser utan försörjning.
    const seen = new Set<ProvinceId>();
    for (const u of cut) {
      if (seen.has(u.location)) continue;
      const pocket = [u.location];
      seen.add(u.location);
      for (let i = 0; i < pocket.length; i++) for (const n of state.provinces[pocket[i]!]!.neighbors) {
        if (!seen.has(n) && state.provinces[n]!.controller === tag && !((levels[n] ?? 0) > 0)) { seen.add(n); pocket.push(n); }
      }
      const inside = new Set(pocket);
      // Utgången: den fickprovins som har billigaste vägen ut genom en fiendeprovins intill.
      const exit = pocket
        .filter((id) => next.has(id) && !inside.has(next.get(id)!))
        .sort((a, b) => cost.get(a)! - cost.get(b)! || a.localeCompare(b))[0];
      if (!exit) continue;
      const target = next.get(exit)!;
      const force = cut.filter((x) => inside.has(x.location));
      for (let id: ProvinceId | undefined = target; id && !((levels[id] ?? 0) > 0); id = next.get(id)) if (isHostile(state, tag, state.provinces[id]!)) out.set(id, (out.get(id) ?? 0) + force.length);
      const able = force.filter((x) => idle.has(x.id) && orgRatio(state, x) >= BREAKOUT_ORG);
      if (!isHostile(state, tag, state.provinces[target]!)) {
        for (const x of able) order(state, x, target, idle);
        continue;
      }
      const near = state.provinces[target]!.neighbors;
      const atkers = able.filter((x) => near.includes(x.location));
      const atk = atkers.reduce((s, x) => s + power(state, x, "attack"), 0);
      if (atkers.length > 0 && atk >= defAt(target) * BREAKOUT_RATIO) for (const x of atkers) order(state, x, target, idle);
      else for (const x of atkers) idle.delete(x.id); // väntar på de andra
      for (const x of able) if (idle.has(x.id) && !near.includes(x.location)) order(state, x, exit, idle);
    }
    return out;
  }

  /**
   * Halsen: frontprovinser som en armé längre fram är beroende av. Faller en sådan (ensam eller
   * tillsammans med en granne) skärs armén av, så den vaktas efter hur många divisioner som står
   * bakom, också när fienden intill är svag.
   */
  function guardNecks() {
    if (front.length === 0 || units.length < BEACHHEAD_MIN_ARMY) return;
    const mean = units.reduce((s, u) => s + power(state, u, "defense"), 0) / units.length;
    const passable = new Set([...own, ...allies.flatMap((m) => shared.byController.get(m) ?? [])]);
    const inNet = (id: ProvinceId) => passable.has(id) && (state.provinces[id]!.controller !== tag || (mySupply[id] ?? 0) > 0);
    // Källan: provinserna med bäst försörjning långt från fronten.
    const capital = state.nations[tag]?.capital;
    if (!capital || state.provinces[capital]?.controller !== tag) return;
    const at = new Map<ProvinceId, number>();
    const guard = new Map<ProvinceId, number>();
    for (const u of units) {
      at.set(u.location, (at.get(u.location) ?? 0) + 1);
      guard.set(u.location, (guard.get(u.location) ?? 0) + power(state, u, "defense"));
    }
    // Hotet som det är, innan halsarna räknas upp nedan.
    const foe = new Map(threat);
    const reached = (a?: ProvinceId, b?: ProvinceId) => {
      const seen = new Set([capital]);
      const queue = [capital];
      let n = 0;
      for (let i = 0; i < queue.length; i++) {
        n += at.get(queue[i]!) ?? 0;
        for (const m of state.provinces[queue[i]!]!.neighbors) if (m !== a && m !== b && !seen.has(m) && inNet(m)) { seen.add(m); queue.push(m); }
      }
      last = seen;
      return n;
    };
    let last = new Set<ProvinceId>();
    /** Den farligaste halsen: provinserna som fortfarande nås om den faller, och hur illa det står till. */
    let sack: { p: ProvinceId; safe: Set<ProvinceId>; behind: number; odds: number } | null = null;
    const weigh = (p: ProvinceId, q: ProvinceId | undefined, behind: number) => {
      if (behind < SACK_MIN) return;
      const odds = (foe.get(p) ?? 0) / Math.max(1, guard.get(p) ?? 0);
      if (odds >= SACK_ODDS && (!sack || behind * odds > sack.behind * sack.odds)) sack = { p, safe: last, behind, odds };
    };
    const all = reached();
    for (const p of front) {
      if (p === capital || !inNet(p)) continue;
      let behind = all - reached(p) - (at.get(p) ?? 0);
      weigh(p, undefined, behind);
      if (behind < NECK_MIN && units.length >= NECK_PAIRS_ARMY) {
        // En granne bakom, som fienden når i nästa steg.
        for (const q of state.provinces[p]!.neighbors) {
          if (q === capital || !inNet(q)) continue;
          const both = all - reached(p, q) - (at.get(p) ?? 0) - (at.get(q) ?? 0);
          // Ett par räknas bara när fienden redan står intill båda.
          if ((foe.get(q) ?? 0) > 0) weigh(p, q, both);
          behind = Math.max(behind, both / 2);
        }
      }
      if (behind < NECK_MIN) continue;
      threat.set(p, Math.max((threat.get(p) ?? 0) * LIFELINE_WEIGHT, mean * Math.min(NECK_MAX, behind / NECK_PER_GUARD)));
    }
    if (sack) evacuate(sack);
  }

  /**
   * Drar armén ur en säck innan den sluts (som tyskarna ur Rzjev 1943, och inte ur Stalingrad): de som
   * står bakom halsen marscherar till den och vidare. De som strider stannar och täcker.
   */
  function evacuate(s: { p: ProvinceId; safe: Set<ProvinceId> }) {
    const mine = (id: ProvinceId) => state.provinces[id]?.controller === tag;
    // Närmaste trygga provins från varje plats i säcken, genom eget land.
    const to = new Map<ProvinceId, ProvinceId>();
    const queue = [...s.safe].filter((id) => mine(id)).sort();
    for (const id of queue) to.set(id, id);
    for (let i = 0; i < queue.length; i++) for (const n of state.provinces[queue[i]!]!.neighbors) if (!to.has(n) && mine(n)) { to.set(n, to.get(queue[i]!)!); queue.push(n); }
    for (const id of [...idle].sort()) {
      const u = state.units[id]!;
      if (s.safe.has(u.location) || u.location === s.p) continue;
      const goal = to.get(u.location);
      if (goal && goal !== u.location) order(state, u, goal, idle);
    }
  }

  function counterBeachheads() {
    const seen = new Set<ProvinceId>();
    const hostile = (id: ProvinceId) => !!state.provinces[id] && isHostile(state, tag, state.provinces[id]!);
    const capitals = new Set(enemiesNow.map((t) => state.nations[t]?.capital).filter((c) => c && hostile(c)));
    for (const start of [...targets].sort()) {
      if (seen.has(start)) continue;
      const area = [start];
      seen.add(start);
      let whole = true;
      for (let i = 0; i < area.length; i++) {
        if (capitals.has(area[i]!) || area.length > BEACHHEAD_PROVINCES) whole = false;
        for (const n of state.provinces[area[i]!]!.neighbors) if (!seen.has(n) && hostile(n)) { seen.add(n); area.push(n); }
      }
      if (!whole) continue;
      const foesIn = area.flatMap(enemyUnitsAt);
      if (foesIn.length === 0 || foesIn.length > units.length * BEACHHEAD_MAX) continue;
      const rim = [...ownFrontSet].filter((id) => state.provinces[id]!.neighbors.some((n) => area.includes(n))).sort();
      if (rim.length === 0) continue;
      const def = area.reduce((s, id) => s + defenseOf(id), 0);
      // Kraften som står runt brohuvudet eller är på väg dit (också på tåg).
      const at = new Map<ProvinceId, number>();
      const there = new Set<string>();
      let force = 0;
      const arriving = Object.values(state.railTransit ?? {}).filter((x) => x.unit.owner === tag).map((x) => ({ u: x.unit, to: x.to }));
      for (const { u, to } of [...units.map((x) => ({ u: x, to: x.rail?.to ?? x.path[x.path.length - 1] ?? x.location })), ...arriving]) {
        if (!rim.includes(to) || there.has(u.id)) continue;
        there.add(u.id);
        at.set(to, (at.get(to) ?? 0) + 1);
        force += power(state, u, "attack");
      }
      const need = def * ATTACK_RATIO * STAGING_MARGIN;
      // De som samlats stannar tills brohuvudet är borta.
      for (const id of rim) offense.set(id, Math.max(offense.get(id) ?? 0, need / rim.length));
      let missing = need - force;
      let quota = Math.min(Math.floor(units.length * BEACHHEAD_SHARE), rim.length * MAX_STACK) - there.size;
      if (missing <= 0 || quota <= 0) continue;
      const hops = hopDistances(state, tag, rim[0]!);
      const left = new Map<ProvinceId, number>();
      const strain = (id: ProvinceId) => (threat.get(id) ?? 0) / Math.max(0.1, garrison.get(id) ?? 0);
      // Lediga reserver först, sedan från de frontavsnitt där vi är starkast; pansar före infanteri.
      const pool = [...idle]
        .map((id) => state.units[id]!)
        .filter((u) => !there.has(u.id) && hops.has(u.location) && orgRatio(state, u) >= READY_ORG)
        .map((u) => ({ u, s: strain(u.location), d: hops.get(u.location)! }))
        .sort((a, b) => Math.min(2, a.s) * 10 + a.d * 0.2 - (Math.min(2, b.s) * 10 + b.d * 0.2) || power(state, b.u, "attack") - power(state, a.u, "attack") || a.u.id.localeCompare(b.u.id));
      let slots = railCapacity(state, tag) * RAIL_QUEUE_FACTOR - railUsed(state, tag, shared.unitsOf.get(tag)) - railWaiting(state, tag, shared.unitsOf.get(tag));
      for (const { u } of pool) {
        if (missing <= 0 || quota <= 0) break;
        // Högst hälften av divisionerna i en hotad provins lämnar den.
        const here = (unitsAt.get(u.location) ?? []).filter((o) => o.owner === tag).length;
        if (strain(u.location) > 0 && (left.get(u.location) ?? 0) + 1 > here / 2) continue;
        const to = [...rim].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0) || a.localeCompare(b))[0]!;
        if (to === u.location) continue;
        const rail = hops.get(u.location)! >= RAIL_MIN_HOPS && slots > 0 && orderRail(state, tag, u.id, to) === null;
        if (rail) { slots--; idle.delete(u.id); }
        else if (!order(state, u, to, idle)) continue;
        left.set(u.location, (left.get(u.location) ?? 0) + 1);
        at.set(to, (at.get(to) ?? 0) + 1);
        garrison.set(u.location, (garrison.get(u.location) ?? 0) - power(state, u, "defense"));
        missing -= power(state, u, "attack");
        quota--;
      }
    }
  }
  if (guarded.length === 0 && offense.size === 0) return;
  const goals = [...new Set([...guarded, ...offense.keys()])].sort();
  // I krig drar reserverna mot fronten, inte mot gränser till neutrala.
  const drift = new Set(front.length || allyFront.length ? [...front, ...allyFront] : enemiesNow.length ? [] : guarded);
  const defense = new Map<ProvinceId, number>();
  for (const u of units) {
    const dest = u.path.length > 0 ? u.path[u.path.length - 1]! : u.location;
    if (threat.has(dest) && !isHostile(state, tag, state.provinces[dest]!)) {
      defense.set(dest, (defense.get(dest) ?? 0) + power(state, u, "defense"));
    }
  }
  // Allierades egna förband försvarar också sina frontprovinser.
  for (const pid of allyFront) {
    for (const u of unitsAt.get(pid) ?? []) {
      if (u.owner !== tag && friendly(u.owner)) defense.set(pid, (defense.get(pid) ?? 0) + power(state, u, "defense"));
    }
  }
  // Antal divisioner som står i eller är på väg till varje provins (även med tåg).
  const stack = new Map<ProvinceId, number>();
  for (const u of units) {
    const dest = u.rail?.to ?? (u.path.length > 0 ? u.path[u.path.length - 1]! : u.location);
    stack.set(dest, (stack.get(dest) ?? 0) + 1);
  }
  for (const t of Object.values(state.railTransit ?? {})) if (t.unit.owner === tag) stack.set(t.to, (stack.get(t.to) ?? 0) + 1);
  // Avstånd i steg genom eget och allierat land, per startprovins (enheter i samma provins delar).
  const distCache = new Map<ProvinceId, Map<ProvinceId, number>>();
  // Järnvägen (steg 2): långa förflyttningar går med tåg när det finns plats; avståndet räknas då
  // som om reserven vore nära (RAIL_HOPS_BASE + en femtedel av stegen).
  let railSlots = railCapacity(state, tag) * RAIL_QUEUE_FACTOR - railUsed(state, tag, shared.unitsOf.get(tag)) - railWaiting(state, tag, shared.unitsOf.get(tag));
  const effDist = (d: number) => (d >= RAIL_MIN_HOPS && railSlots > 0 ? RAIL_HOPS_BASE + d * 0.2 : d);
  for (const id of [...idle].sort()) {
    const u = state.units[id]!;
    // Står enheten redan i en frontprovins som behöver den, stannar den.
    const hereNeed = (threat.get(u.location) ?? 0) - (defense.get(u.location) ?? 0) + power(state, u, "defense");
    const crowded = (stack.get(u.location) ?? 0) > MAX_STACK;
    if (!crowded && threat.has(u.location) && hereNeed > 0) continue;
    // Står den i en uppmarsch som behöver den, stannar den också.
    if (!crowded && (offense.get(u.location) ?? 0) > 0) {
      offense.set(u.location, Math.max(0, offense.get(u.location)! - power(state, u, "attack")));
      continue;
    }

    let dist = distCache.get(u.location);
    if (!dist) distCache.set(u.location, (dist = hopDistances(state, tag, u.location)));
    let best: ProvinceId | null = null;
    let bestScore = 0;
    for (const pid of goals) {
      const d = dist.get(pid);
      if (d === undefined || pid === u.location || (stack.get(pid) ?? 0) >= MAX_STACK) continue;
      const defNeed = ((threat.get(pid) ?? 0) - (defense.get(pid) ?? 0)) * (isAllyFront.has(pid) ? ALLY_FRONT_WEIGHT : 1);
      const need = Math.max(defNeed, (offense.get(pid) ?? 0) * OFFENSE_WEIGHT);
      // Utan hot alls: dra ändå mot fronten (svagt), så att reserver inte blir kvar i baklandet.
      const score = (need > 0 ? need : threat.size > 0 && !threat.has(u.location) && drift.has(pid) ? 0.1 : 0) / (1 + effDist(d));
      if (score > bestScore) {
        bestScore = score;
        best = pid;
      }
    }
    const far = best !== null && (dist.get(best) ?? 0) >= RAIL_MIN_HOPS && railSlots > 0;
    const byRail = far && orderRail(state, tag, u.id, best!) === null;
    if (byRail) {
      railSlots--;
      idle.delete(u.id);
    }
    if (best && (byRail || order(state, u, best, idle))) {
      defense.set(best, (defense.get(best) ?? 0) + power(state, u, "defense"));
      stack.set(best, (stack.get(best) ?? 0) + 1);
      stack.set(u.location, (stack.get(u.location) ?? 1) - 1);
      if (offense.has(best)) offense.set(best, Math.max(0, offense.get(best)! - power(state, u, "attack")));
      if (threat.has(u.location)) defense.set(u.location, (defense.get(u.location) ?? 0) - power(state, u, "defense"));
    }
  }
}

/**
 * Ger en order. AI:n rör sig bara genom eget land; anfall är alltid ett steg in i en grannprovins.
 * (Långa marscher genom fiendeland leder annars rakt in i inringningar.)
 */
function order(state: GameState, u: Unit, target: ProvinceId, idle: Set<string>): boolean {
  const here = state.provinces[u.location]!;
  const path = here.neighbors.includes(target) ? [target] : findPath(state, u, target, { friendlyOnly: true });
  if (!path || path.length === 0) return false;
  const depart = departTick(state, u);
  if (depart !== undefined) u.waitUntil = depart;
  else delete u.waitUntil;
  u.path = path;
  u.progress = 0;
  idle.delete(u.id);
  return true;
}

/** Antal steg till varje egen provins (BFS genom eget land). */
function hopDistances(state: GameState, tag: NationTag, from: ProvinceId): Map<ProvinceId, number> {
  const dist = new Map<ProvinceId, number>([[from, 0]]);
  const queue = [from];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    for (const n of state.provinces[cur]!.neighbors) {
      const c = state.provinces[n]?.controller;
      if (dist.has(n) || !c || (c !== tag && !hasAccess(state, tag, c))) continue;
      dist.set(n, dist.get(cur)! + 1);
      queue.push(n);
    }
  }
  return dist;
}
