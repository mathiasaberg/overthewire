/**
 * Fred och annektering.
 *
 * - Krigspoäng (−100…100) mäter hur det går i ett krig: hur stor del av motståndarens land
 *   (viktat efter provinsvärde, se provinceValue) man ockuperar, minus hur stor del av det egna
 *   landet motståndaren håller. Segerpoängen gör huvudstäder och viktiga städer avgörande.
 * - Ett fredsförslag består av krav (provinser motståndaren äger som ska bli ens egna) och
 *   eftergifter (egna provinser som lämnas över). Allt annat ockuperat land mellan parterna
 *   lämnas tillbaka. Inga krav och inga eftergifter = vitfred.
 * - AI:n godtar ett förslag om "priset" (kravens värde minus eftergifternas) inte överstiger
 *   förslagsställarens krigspoäng, och inte under krigets första 30 dagar om ingen leder stort.
 *   Krav på land man inte håller kostar dubbelt. En människa får förslaget och svarar själv.
 * - "Make puppet": motparten blir lydstat (puppets.ts); kostar PUPPET_PEACE_COST krigspoäng extra.
 * - Herrar och lydstater sluter fred tillsammans.
 * - Kräver man allt motståndaren äger blir det annektering: nationen upphör.
 *
 * Kapitulation (capitulation.ts) är annektering genom erövring: landet delas mellan
 * ockupanterna längs fronterna.
 */
import { capitulationStatus } from "./capitulation.js";
import { atWar, canEnter } from "./diplomacy.js";
import { factionOf, onNationEliminated, removeMember } from "./factions.js";
import { returnLentUnits } from "./cooperation.js";
import { railOnEliminated } from "./railway.js";
import { blocOf, makePuppet, masterOf, PUPPET_PEACE_COST, puppetBlocker } from "./puppets.js";
import type { GameState, NationTag, PeaceOffer, Province, ProvinceId } from "./state.js";
import type { SimEvent } from "./tick.js";
import { HOURS_PER_DAY } from "./time.js";

/** Så länge ett förslag gäller innan det räknas som avböjt. */
export const PEACE_OFFER_HOURS = 14 * HOURS_PER_DAY;
/** Efter ett avslag dröjer det så här länge innan samma nation kan föreslå fred igen. */
export const PEACE_COOLDOWN_HOURS = 7 * HOURS_PER_DAY;

/** Värdet av en provins utan segerpoäng: kärnland räknas fullt, kolonier till en fjärdedel. */
export const COLONY_VALUE = 0.25;
/** Segerpoäng för en huvudstad som saknar egna i datat (äldre scenarier, eller en ny huvudstad). */
export const CAPITAL_FALLBACK_VP = 2;

/** Provinsens segerpoäng (victory points). */
export function victoryPointsOf(state: GameState, p: Province): number {
  return p.victoryPoints ?? ((state.nations[p.owner]?.homeCapital ?? state.nations[p.owner]?.capital) === p.id ? CAPITAL_FALLBACK_VP : 0);
}

/**
 * En provins värde i krigspoäng, fredspris och kapitulation: 1 för kärnland (0,25 för kolonier)
 * plus segerpoängen. Huvudstäder och viktiga städer väger alltså tungt.
 */
export function provinceValue(state: GameState, p: Province): number {
  return (p.colonial ? COLONY_VALUE : 1) + victoryPointsOf(state, p);
}

/**
 * Värdeliggaren: provinsvärdet per ägare (ägt, och per kontrollant). Byggs med ett varv över
 * provinserna och gäller bara medan `withLedger` kör en funktion som inte ändrar ägarskap (eller
 * anropar `invalidateLedger` när den gör det) – händelsernas villkor och kapitulationerna, där
 * samma summor annars räknades om för varje nation och krigspar (5 % av simuleringen).
 */
interface Ledger {
  owned: Map<NationTag, number>;
  /** ägare → kontrollant → värde. */
  held: Map<NationTag, Map<NationTag, number>>;
}
let ledgerState: GameState | null = null;
let ledger: Ledger | null = null;
function ledgerOf(state: GameState): Ledger | null {
  if (ledgerState !== state) return null;
  if (!ledger) {
    const owned = new Map<NationTag, number>();
    const held = new Map<NationTag, Map<NationTag, number>>();
    for (const p of Object.values(state.provinces)) {
      const v = provinceValue(state, p);
      owned.set(p.owner, (owned.get(p.owner) ?? 0) + v);
      let m = held.get(p.owner);
      if (!m) held.set(p.owner, (m = new Map()));
      m.set(p.controller, (m.get(p.controller) ?? 0) + v);
    }
    ledger = { owned, held };
  }
  return ledger;
}
/** Kör `fn` med värdeliggaren påslagen för `state`. */
export function withLedger<T>(state: GameState, fn: () => T): T {
  const prevState = ledgerState, prev = ledger;
  ledgerState = state;
  ledger = null;
  try {
    return fn();
  } finally {
    ledgerState = prevState;
    ledger = prev;
  }
}
/** Kör `fn` utan liggaren (den kan ändra ägarskap); liggaren byggs om efteråt. */
export function withoutLedger<T>(fn: () => T): T {
  const prevState = ledgerState;
  ledgerState = null;
  try {
    return fn();
  } finally {
    ledgerState = prevState;
    ledger = null;
  }
}
/** Ägarskap eller kontroll har ändrats: liggaren byggs om vid nästa uppslag. */
export function invalidateLedger() {
  ledger = null;
}
/** Värdet av `owner`s land som `controller` håller (liggaren om den är påslagen). */
export function heldValue(state: GameState, owner: NationTag, controller: NationTag): number {
  const l = ledgerOf(state);
  if (l) return l.held.get(owner)?.get(controller) ?? 0;
  let v = 0;
  for (const p of Object.values(state.provinces)) if (p.owner === owner && p.controller === controller) v += provinceValue(state, p);
  return v;
}

/** Summan av provinsvärdet för allt nationen äger. */
export function ownedValue(state: GameState, tag: NationTag): number {
  const l = ledgerOf(state);
  if (l) return l.owned.get(tag) ?? 0;
  let v = 0;
  for (const p of Object.values(state.provinces)) if (p.owner === tag) v += provinceValue(state, p);
  return v;
}

/** Krigspoäng för `a` mot `b`: positivt om `a` ligger bäst till. */
export function warScore(state: GameState, a: NationTag, b: NationTag): number {
  let aHolds = 0, bHolds = 0;
  if (ledgerOf(state)) {
    aHolds = heldValue(state, b, a);
    bHolds = heldValue(state, a, b);
  } else {
    for (const p of Object.values(state.provinces)) {
      if (p.owner === b && p.controller === a) aHolds += provinceValue(state, p);
      else if (p.owner === a && p.controller === b) bHolds += provinceValue(state, p);
    }
  }
  const va = ownedValue(state, a), vb = ownedValue(state, b);
  const score = (vb ? (100 * aHolds) / vb : 0) - (va ? (100 * bHolds) / va : 0);
  return Math.round(Math.max(-100, Math.min(100, score)));
}

export interface PeaceTerms {
  from: NationTag;
  to: NationTag;
  demands: ProvinceId[];
  concessions: ProvinceId[];
  /** Bara fraktionsledaren: freden gäller alla medlemmar som är i krig med `to`. */
  forFaction?: boolean;
  /**
   * `to` är fraktionsledare: freden gäller dess medlemmar i krig med `from` också, och varje
   * eftergift går till den medlem som håller provinsen (Finland 1944 med de allierade).
   */
  toFaction?: boolean;
  /** `to` blir lydstat under `from`. */
  puppet?: boolean;
}

/** Medlemmarna i `leader`s fraktion (med ledaren) som är i krig med `enemy`. */
export function factionAtWar(state: GameState, leader: NationTag, enemy: NationTag): NationTag[] {
  const f = factionOf(state, leader);
  if (!f || f.leader !== leader) return atWar(state, leader, enemy) ? [leader] : [];
  return f.members.filter((m) => atWar(state, m, enemy)).sort();
}

/** Krigspoäng för `a` mot `b` och, med `toFaction`, mot hela `b`s fraktion i krig med `a`. */
function termsScore(state: GameState, t: PeaceTerms): number {
  if (!t.toFaction) return warScore(state, t.from, t.to);
  const side = new Set(factionAtWar(state, t.to, t.from));
  let aHolds = 0, bHolds = 0;
  for (const p of Object.values(state.provinces)) {
    if (side.has(p.owner) && p.controller === t.from) aHolds += provinceValue(state, p);
    else if (p.owner === t.from && side.has(p.controller)) bHolds += provinceValue(state, p);
  }
  const va = ownedValue(state, t.from);
  const vb = [...side].reduce((s, m) => s + ownedValue(state, m), 0);
  return Math.round(Math.max(-100, Math.min(100, (vb ? (100 * aHolds) / vb : 0) - (va ? (100 * bHolds) / va : 0))));
}

/**
 * Priset för förslaget, i krigspoäng ur förslagsställarens perspektiv.
 * Krav på land man inte håller kostar dubbelt; eftergifter av land motståndaren redan håller
 * är värda mindre än land de får "gratis".
 */
export function peaceCost(state: GameState, t: PeaceTerms): number {
  const vTo = ownedValue(state, t.to) || 1, vFrom = ownedValue(state, t.from) || 1;
  let cost = 0;
  for (const id of t.demands) {
    const p = state.provinces[id];
    if (p) cost += (100 * provinceValue(state, p) * (p.controller === t.from ? 1 : 2)) / vTo;
  }
  const side = t.toFaction ? new Set(factionAtWar(state, t.to, t.from)) : new Set([t.to]);
  for (const id of t.concessions) {
    const p = state.provinces[id];
    if (p) cost -= (100 * provinceValue(state, p) * (side.has(p.controller) ? 1 : 2)) / vFrom;
  }
  if (t.puppet) cost += PUPPET_PEACE_COST;
  return Math.round(cost);
}

/** Under så här många dagar förhandlar AI:n inte, om inte någon leder stort. */
export const PEACE_MIN_WAR_DAYS = 30;
/** Krigspoäng (för någon av parterna) som gör att AI:n förhandlar även i ett ungt krig. */
export const PEACE_DECISIVE_SCORE = 50;

/** Hur många dagar kriget pågått. */
export function warDays(state: GameState, a: NationTag, b: NationTag): number {
  const key = a < b ? `${a}-${b}` : `${b}-${a}`;
  return Math.floor((state.tick - (state.warStart?.[key] ?? 0)) / HOURS_PER_DAY);
}

export interface PeaceVerdict {
  accept: boolean;
  cost: number;
  /** Högsta pris AI:n godtar (= förslagsställarens krigspoäng). */
  limit: number;
  /** Satt när AI:n inte förhandlar alls än (kriget är för ungt). */
  tooEarly?: number;
}

/**
 * AI:ns bedömning av ett förslag: priset får inte överstiga förslagsställarens krigspoäng.
 * Den som leder kan alltså behålla det den håller (eller få vitfred); den som ligger efter
 * måste ge upp minst det motparten håller. I ett ungt krig vill ingen förhandla, om inte
 * någon av parterna leder stort.
 */
export function judgePeace(state: GameState, t: PeaceTerms): PeaceVerdict {
  const score = termsScore(state, t);
  const cost = peaceCost(state, t);
  const days = warDays(state, t.from, t.to);
  if (days < PEACE_MIN_WAR_DAYS && Math.abs(score) < PEACE_DECISIVE_SCORE) {
    return { accept: false, cost, limit: score, tooEarly: PEACE_MIN_WAR_DAYS - days };
  }
  return { accept: cost <= score, cost, limit: score };
}

/**
 * Viljan att slåss: en AI-nation avträder eget land (det fienden ockuperar) först när den är
 * nära kapitulation – högst CONCEDE_MARGIN över sin kapitulationsgräns. Kina avträdde aldrig
 * de ockuperade provinserna 1937–45, Sovjet inte heller 1941–42; Finland 1940 med armén nära
 * sammanbrott. En regering i exil eller som flyttat huvudstaden sluter ingen fred.
 */
export const CONCEDE_MARGIN = 0.15;
/** Armén står kvar när den har minst så stor andel av den starkaste fiendens divisioner. */
const ARMY_STANDS = 0.5;
export function willingToConcede(state: GameState, tag: NationTag): boolean {
  // Särskilda fredsvillkor går före: Tyskland aldrig, Sovjet när det är utslaget (också från Kujbysjev).
  if (state.nations[tag]?.peaceRule?.surrenderOnly) return false;
  const ko = knockedOutStatus(state, tag);
  if (ko) return ko.done;
  // En regering som flyttat eller gått i exil (Belgien, Nederländerna, Norge, Sovjet i Kujbysjev)
  // sluter ingen fred så länge den gamla huvudstaden är i fiendens hand.
  const home = state.nations[tag]?.homeCapital;
  if (home && state.provinces[home]?.controller !== tag) return false;
  const c = capitulationStatus(state, tag);
  if (c.share > c.threshold + CONCEDE_MARGIN) return false;
  // Så länge huvudstaden och armén står kvar fortsätter kriget (Chungking gav aldrig upp, fast
  // Japan höll hela kusten).
  if (!c.capitalLost && c.share > c.threshold) {
    let own = 0;
    const theirs = new Map<NationTag, number>();
    for (const u of Object.values(state.units)) {
      if (u.owner === tag) own++;
      else if (atWar(state, tag, u.owner)) theirs.set(u.owner, (theirs.get(u.owner) ?? 0) + 1);
    }
    if (own > 0 && own >= ARMY_STANDS * Math.max(0, ...theirs.values())) return false;
  }
  return true;
}

/**
 * Krig mellan stormakter förs till slutet: den som håller på att vinna släpper inte en slagen
 * stormakt med en förhandlingsfred, om inte det egna folket är utmattat eller regeringen valt att
 * hålla dörren öppen (eventet Unconditional Surrender?). Förr räddade Sovjets separatfred 1943
 * ett Tyskland som just skulle falla.
 */
const GREAT_POWER_IC = 50;
const WAR_WEARY = 40;
export function fightsToTheEnd(state: GameState, winner: NationTag, loser: NationTag): boolean {
  // Ett utslaget Sovjet får sluta fred: resten av landet är inte värt ett fälttåg i Sibirien.
  if (knockedOutStatus(state, loser)?.done) return false;
  const ic = (t: NationTag) => Math.max(state.economy?.[t]?.icBase ?? 0, state.economy?.[t]?.ic ?? 0);
  // Den slagnes industri kan redan vara erövrad: räkna fraktionsledare som stormakter.
  const great = (t: NationTag) => ic(t) >= GREAT_POWER_IC || factionOf(state, t)?.leader === t;
  return great(winner) && great(loser) && (state.economy?.[winner]?.dissent ?? 0) < WAR_WEARY && state.eventChoices?.[`unconditional_surrender:${winner}`] !== "open_door";
}

/** Hur långt en nation med villkoret `knockedOut` är från att vara utslagen (null utan sådant villkor). */
export function knockedOutStatus(state: GameState, tag: NationTag): { missing: ProvinceId[]; lost: number; need: number; done: boolean } | null {
  const rule = state.nations[tag]?.peaceRule?.knockedOut;
  if (!rule) return null;
  const missing = rule.provinces.filter((id) => state.provinces[id]?.controller === tag);
  let total = 0, lost = 0;
  for (const p of Object.values(state.provinces)) {
    if ((p.core ?? p.owner) !== tag || p.colonial || (p.lon ?? 0) >= rule.west) continue;
    total++;
    if (p.controller !== tag) lost++;
  }
  const share = total > 0 ? lost / total : 0;
  return { missing, lost: share, need: rule.share, done: missing.length === 0 && share >= rule.share };
}

/** Är nationen så slagen att en motståndare med fredsvillkor får sluta fred med den? */
function beaten(state: GameState, tag: NationTag): boolean {
  const rule = state.nations[tag]?.peaceRule;
  if (rule?.surrenderOnly) return false;
  const ko = knockedOutStatus(state, tag);
  if (ko) return ko.done;
  const c = capitulationStatus(state, tag);
  return c.share <= c.threshold + CONCEDE_MARGIN;
}

/**
 * Varför nationernas fredsvillkor (Nation.peaceRule) hindrar freden (engelska), eller null. En nation
 * med villkor får segra och ta fred av en slagen motståndare eller en mindre, men inte lämna kriget
 * mot en stormakt eller avstå land förrän villkoret är uppfyllt.
 */
export function peaceRuleBlocker(state: GameState, t: PeaceTerms): string | null {
  const name = (x: NationTag) => state.nations[x]?.name ?? x;
  for (const [x, y, gives] of [[t.from, t.to, t.concessions.length > 0], [t.to, t.from, t.demands.length > 0 || !!t.puppet]] as const) {
    const rule = state.nations[x]?.peaceRule;
    if (!rule) continue;
    const great = (state.economy?.[y]?.icBase ?? state.economy?.[y]?.ic ?? 0) >= GREAT_POWER_IC || factionOf(state, y)?.leader === y;
    if (!gives && (!great || beaten(state, y))) continue;
    if (rule.surrenderOnly) return `There is no separate peace with ${name(x)}: the war ends only when one side has been defeated`;
    const ko = knockedOutStatus(state, x);
    if (!ko || ko.done) continue;
    const cities = rule.knockedOut!.provinces.map((id) => state.provinces[id]?.name ?? id);
    return `${name(x)} makes no separate peace until ${cities.join(", ")} and ${Math.round(ko.need * 100)}% of its European provinces are occupied (now ${Math.round(ko.lost * 100)}%)`;
  }
  return null;
}

/** Skulle AI:n godta förslaget? */
export function aiAcceptsPeace(state: GameState, t: PeaceTerms): boolean {
  // Den slagne har förlorat också om det är en bundsförvant som håller hans land: 1943 godtog
  // Storbritannien i varje provkörning Tysklands fred medan Sovjet stod i Preussen.
  if (fightsToTheEnd(state, t.to, t.from) && !willingToConcede(state, t.to) && (warScore(state, t.to, t.from) > 0 || willingToConcede(state, t.from))) return false;
  if (t.demands.some((id) => state.provinces[id]?.owner === t.to) && !willingToConcede(state, t.to)) return false;
  return judgePeace(state, t).accept;
}

/** Kontrollerar villkoren. Returnerar ett felmeddelande (engelska, visas för spelaren) eller null. */
/** Ett inbördeskrig (events: civil_war) avgörs på slagfältet: ingen fred, bara kapitulation. */
export function inCivilWar(state: GameState, a: NationTag, b: NationTag): boolean {
  return !!state.civilWars?.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function validatePeace(state: GameState, t: PeaceTerms): string | null {
  if (t.from === t.to) return "You cannot make peace with yourself";
  if (!state.nations[t.to] || state.capitulated.includes(t.to)) return "Unknown nation";
  if (!atWar(state, t.from, t.to)) return "You are not at war with that nation";
  if (inCivilWar(state, t.from, t.to)) return "A civil war ends only when one side is defeated";
  const seen = new Set<string>();
  for (const id of [...t.demands, ...t.concessions]) {
    if (seen.has(id)) return "A province is listed twice";
    seen.add(id);
  }
  for (const id of t.demands) if (state.provinces[id]?.owner !== t.to) return `${state.provinces[id]?.name ?? id} is not theirs to give`;
  for (const id of t.concessions) if (state.provinces[id]?.owner !== t.from) return `${state.provinces[id]?.name ?? id} is not yours to give`;
  if (t.forFaction && factionOf(state, t.from)?.leader !== t.from) return "Only a faction leader can make peace for the faction";
  if (t.toFaction && factionOf(state, t.to)?.leader !== t.to) return "Only with a faction leader can you make peace with the whole faction";
  const pb = puppetBlocker(state, t.from);
  if (pb) return pb;
  const rb = peaceRuleBlocker(state, t);
  if (rb) return rb;
  if (t.puppet) {
    if (masterOf(state, t.to)) return `${state.nations[t.to]?.name ?? t.to} is already a puppet`;
    if (!Object.values(state.provinces).some((p) => p.owner === t.to && !t.demands.includes(p.id))) return "A puppet must keep some land";
  }
  return null;
}

/** Ett nytt förslag (order från spelare). AI-mottagare svarar direkt. */
export function proposePeace(state: GameState, t: PeaceTerms, events: SimEvent[]): string | null {
  const err = validatePeace(state, t);
  if (err) return err;
  if (state.peaceOffers.some((o) => (o.from === t.from && o.to === t.to) || (o.from === t.to && o.to === t.from))) {
    return "A peace offer between you is already waiting for an answer";
  }
  const cooldown = state.peaceCooldowns[`${t.from}>${t.to}`];
  if (cooldown !== undefined && state.tick < cooldown) {
    const days = Math.ceil((cooldown - state.tick) / HOURS_PER_DAY);
    return `They refused recently. Wait ${days} more ${days === 1 ? "day" : "days"}`;
  }
  const offer: PeaceOffer = {
    id: `peace:${state.tick}:${t.from}:${t.to}`,
    from: t.from,
    to: t.to,
    demands: [...t.demands].sort(),
    concessions: [...t.concessions].sort(),
    ...(t.forFaction ? { forFaction: true } : {}),
    ...(t.toFaction ? { toFaction: true } : {}),
    ...(t.puppet ? { puppet: true } : {}),
    createdTick: state.tick,
    expiresTick: state.tick + PEACE_OFFER_HOURS,
  };
  events.push({ type: "peaceProposed", offerId: offer.id, from: t.from, to: t.to });
  if (state.humanNations.includes(t.to)) {
    state.peaceOffers.push(offer);
  } else if (aiAcceptsPeace(state, offer)) {
    signPeace(state, offer, events);
  } else {
    reject(state, offer, "declined", events);
  }
  return null;
}

/** Mottagaren svarar på ett förslag. */
export function respondPeace(state: GameState, issuer: NationTag, offerId: string, accept: boolean, events: SimEvent[]): string | null {
  const offer = state.peaceOffers.find((o) => o.id === offerId);
  if (!offer) return "That peace offer is no longer valid";
  if (offer.to !== issuer) return "That peace offer is not addressed to you";
  state.peaceOffers = state.peaceOffers.filter((o) => o.id !== offerId);
  if (!accept) {
    reject(state, offer, "declined", events);
    return null;
  }
  const err = validatePeace(state, offer);
  if (err) return "The situation has changed; the offer is no longer valid";
  signPeace(state, offer, events);
  return null;
}

function reject(state: GameState, offer: PeaceOffer, reason: "declined" | "expired", events: SimEvent[]) {
  state.peaceCooldowns[`${offer.from}>${offer.to}`] = state.tick + PEACE_COOLDOWN_HOURS;
  events.push({ type: "peaceRejected", offerId: offer.id, from: offer.from, to: offer.to, reason });
}

/** Varje timme: förslag som gått ut avböjs, ogiltiga tas bort, AI svarar om spelaren lämnat. */
export function processPeace(state: GameState, events: SimEvent[]) {
  for (const offer of [...state.peaceOffers]) {
    if (!state.peaceOffers.includes(offer)) continue;
    if (validatePeace(state, offer)) {
      state.peaceOffers = state.peaceOffers.filter((o) => o !== offer);
      continue;
    }
    if (!state.humanNations.includes(offer.to)) {
      respondPeace(state, offer.to, offer.id, aiAcceptsPeace(state, offer), events);
    } else if (state.tick >= offer.expiresTick) {
      state.peaceOffers = state.peaceOffers.filter((o) => o !== offer);
      reject(state, offer, "expired", events);
    }
  }
  for (const k of Object.keys(state.peaceCooldowns).sort()) {
    if (state.tick >= state.peaceCooldowns[k]!) delete state.peaceCooldowns[k];
  }
}

/** AI:n ser över sina krig så här ofta (timmar). */
const AI_PEACE_INTERVAL = 7 * HOURS_PER_DAY;
/** Efter ett eget förslag väntar AI:n så här länge innan den föreslår fred till samma land igen. */
const AI_PEACE_RETRY_HOURS = 30 * HOURS_PER_DAY;
/** Kriget måste ha pågått så här länge innan segraren själv föreslår fred (den som förlorar: PEACE_MIN_WAR_DAYS). */
const AI_PEACE_MIN_DAYS = 60;
/** Krigspoäng som får AI:n att föreslå fred: som vinnare (behåll det vi håller) eller förlorare. */
const AI_PEACE_WIN_SCORE = 50;
const AI_PEACE_LOSE_SCORE = -50;

/**
 * AI-nationer föreslår fred själva, en gång i veckan (plan/design-ai.md § 3 steg 6):
 *  - Den som leder med minst 50 kräver det den håller av motståndarens land. Utan historisk AI
 *    efter läget: håller den motståndarens huvudstad kräver den bara sina kärnor och anspråk och
 *    gör resten till lydstat; annars sina kärnor och anspråk om den håller några, annars allt
 *    den håller. (Med historisk AI blir det ockupation genom kapitulationen, som 1940.)
 *  - Den som ligger efter med minst 50 sluter separatfred nära kapitulation (willingToConcede):
 *    den erbjuder det fienden håller. Är fienden med i en fraktion går förslaget till ledaren och
 *    gäller hela fraktionen, och varje medlem får det den håller (Finland 1944).
 * Kriget måste ha pågått minst 60 dagar (för den som förlorar 30). En fraktionsledare sluter fred
 * för hela fraktionen. Motparten (AI) godtar om villkoren håller enligt judgePeace; en människa
 * får frågan.
 */
export function runAIPeace(state: GameState, events: SimEvent[]) {
  if (state.tick % AI_PEACE_INTERVAL !== 0 || state.wars.length === 0) return;
  const free = state.settings?.historicalAI === false;
  for (const [a, b] of [...state.wars]) {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      if (state.humanNations.includes(from) || state.capitulated.includes(from) || state.capitulated.includes(to)) continue;
      if (!atWar(state, from, to) || warDays(state, from, to) < PEACE_MIN_WAR_DAYS || inCivilWar(state, from, to)) continue;
      const key = `${from}>${to}`;
      if (state.peaceCooldowns[key] !== undefined && state.tick < state.peaceCooldowns[key]!) continue;
      if (state.peaceOffers.some((o) => (o.from === from && o.to === to) || (o.from === to && o.to === from))) continue;
      const score = warScore(state, from, to);
      let terms: PeaceTerms | null = null;
      if (score >= AI_PEACE_WIN_SCORE && fightsToTheEnd(state, from, to)) continue;
      if (score >= AI_PEACE_WIN_SCORE && warDays(state, from, to) >= AI_PEACE_MIN_DAYS) terms = winnerTerms(state, from, to, free);
      else if (willingToConcede(state, from)) terms = loserTerms(state, from, to);
      if (!terms) continue;
      // Kräver vi allt de äger blir det annektering; det låter vi kapitulationen sköta.
      if (terms.demands.length > 0 && !Object.values(state.provinces).some((p) => p.owner === to && !terms!.demands.includes(p.id))) continue;
      // Den som skulle förlora allt den äger förhandlar inte bort sig själv.
      if (terms.concessions.length > 0 && !Object.values(state.provinces).some((p) => p.owner === from && !terms!.concessions.includes(p.id))) continue;
      const f = factionOf(state, from);
      const forFaction = f?.leader === from && f.members.some((m) => m !== from && atWar(state, m, terms!.to));
      proposePeace(state, { ...terms, ...(forFaction ? { forFaction: true } : {}) }, events);
      // Vänta innan nästa förslag (även om motparten svarade ja är kriget då slut).
      for (const k of [key, `${from}>${terms.to}`]) {
        if (atWar(state, from, terms.to)) state.peaceCooldowns[k] = Math.max(state.peaceCooldowns[k] ?? 0, state.tick + AI_PEACE_RETRY_HOURS);
      }
    }
  }
}

/** Segrarens villkor (se runAIPeace). */
function winnerTerms(state: GameState, from: NationTag, to: NationTag, free: boolean): PeaceTerms | null {
  const held = Object.keys(state.provinces).filter((id) => state.provinces[id]!.owner === to && state.provinces[id]!.controller === from).sort();
  if (held.length === 0) return null;
  if (!free) return { from, to, demands: held, concessions: [] };
  const claims = held.filter((id) => state.provinces[id]!.core === from || !!state.provinces[id]!.claims?.includes(from));
  const cap = state.nations[to]?.homeCapital ?? state.nations[to]?.capital;
  const capitalHeld = !!cap && state.provinces[cap]?.controller === from;
  if (capitalHeld && !masterOf(state, to) && !puppetBlocker(state, from)) return { from, to, demands: claims, concessions: [], puppet: true };
  return { from, to, demands: claims.length ? claims : held, concessions: [] };
}

/** Separatfred för den som förlorar (se runAIPeace). */
function loserTerms(state: GameState, from: NationTag, to: NationTag): PeaceTerms | null {
  const f = factionOf(state, to);
  // Fienden är med i en fraktion vars ledare också är i krig med oss: förslaget går till ledaren.
  const leader = f && f.leader !== to && atWar(state, f.leader, from) ? f.leader : to;
  const viaLeader = !!f && f.leader === leader && factionAtWar(state, leader, from).length > 1;
  const side = new Set(viaLeader ? factionAtWar(state, leader, from) : [to]);
  const t: PeaceTerms = {
    from,
    to: leader,
    demands: [],
    concessions: Object.keys(state.provinces).filter((id) => state.provinces[id]!.owner === from && side.has(state.provinces[id]!.controller)).sort(),
    ...(viaLeader ? { toFaction: true } : {}),
  };
  if (termsScore(state, t) > AI_PEACE_LOSE_SCORE) return null;
  if (state.peaceOffers.some((o) => (o.from === from && o.to === leader) || (o.from === leader && o.to === from))) return null;
  const k = `${from}>${leader}`;
  if (state.peaceCooldowns[k] !== undefined && state.tick < state.peaceCooldowns[k]!) return null;
  return t;
}

/** Verkställer freden: land byter ägare, resten lämnas tillbaka, kriget upphör. */
export function signPeace(state: GameState, t: PeaceTerms, events: SimEvent[], withFaction = false) {
  // Fred för hela fraktionen: övriga medlemmar i krig med motparten får vitfred först.
  if (t.forFaction) {
    const f = factionOf(state, t.from);
    if (f && f.leader === t.from) {
      for (const m of [...f.members].sort()) {
        if (m !== t.from && atWar(state, m, t.to)) signPeace(state, { from: m, to: t.to, demands: [], concessions: [] }, events, true);
      }
    }
  }
  // Fred med en fraktionsledare: medlemmarna i krig med oss får sin del (det de håller) och fred.
  if (t.toFaction && factionOf(state, t.to)?.leader === t.to) {
    for (const m of factionAtWar(state, t.to, t.from)) {
      if (m === t.to) continue;
      const theirs = t.concessions.filter((id) => state.provinces[id]?.controller === m);
      signPeace(state, { from: t.from, to: m, demands: [], concessions: theirs }, events, true);
    }
    t = { ...t, concessions: t.concessions.filter((id) => state.provinces[id]?.owner === t.from) };
  }
  const transfer = (id: ProvinceId, to: NationTag) => {
    const p = state.provinces[id];
    if (!p) return;
    p.owner = p.controller = to;
  };
  // Ägarbytena syns i kartan; loggen får en sammanfattning (peaceSigned).
  for (const id of t.demands) transfer(id, t.from);
  for (const id of t.concessions) transfer(id, t.to);
  // Övrigt ockuperat land mellan parterna återgår till ägaren.
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if ((p.owner === t.from && p.controller === t.to) || (p.owner === t.to && p.controller === t.from)) p.controller = p.owner;
  }
  const [a, b] = t.from < t.to ? [t.from, t.to] : [t.to, t.from];
  state.wars = state.wars.filter(([x, y]) => !(x === a && y === b));
  delete state.warStart[`${a}-${b}`];
  state.peaceOffers = state.peaceOffers.filter((o) => !((o.from === a && o.to === b) || (o.from === b && o.to === a)));
  events.push({ type: "peaceSigned", from: t.from, to: t.to, gained: t.demands.length, lost: t.concessions.length });

  // Herren sluter fred också för sina lydstater (vitfred för övriga par mellan blocken), men en
  // lydstats fred drar aldrig med sig herren: när Filippinerna föll 1943 lämnade USA annars kriget.
  const side = (tag: NationTag) => (masterOf(state, tag) ? [tag] : blocOf(state, tag));
  for (const x of side(t.from)) {
    for (const y of side(t.to)) {
      if (atWar(state, x, y)) signPeace(state, { from: x, to: y, demands: [], concessions: [] }, events, true);
    }
  }

  // Separatfred: en medlem (inte ledaren) som sluter fred medan andra medlemmar fortsätter kriget
  // lämnar fraktionen.
  for (const [x, y] of withFaction ? [] : ([[t.from, t.to], [t.to, t.from]] as const)) {
    const f = factionOf(state, x);
    if (f && f.leader !== x && f.members.some((m) => m !== x && atWar(state, m, y))) removeMember(state, x, events, "separatePeace");
  }

  for (const tag of [t.from, t.to]) {
    const other = tag === t.from ? t.to : t.from;
    if (!Object.values(state.provinces).some((p) => p.owner === tag)) eliminateNation(state, tag, other, events);
  }
  if (t.puppet && !state.capitulated.includes(t.to)) makePuppet(state, t.to, t.from, events);
  afterTerritoryChange(state);
}

/**
 * Annektering (t.ex. via event): nationen upphör och allt den äger går till `by`.
 * Land som nationen ockuperade av andra lämnas tillbaka till ägarna.
 */
export function annexNation(state: GameState, tag: NationTag, by: NationTag, events: SimEvent[]) {
  if (tag === by || !state.nations[tag] || !state.nations[by] || state.capitulated.includes(tag)) return;
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    if (p.owner === tag) {
      p.owner = p.controller = by;
    } else if (p.controller === tag) {
      p.controller = p.owner;
    }
  }
  eliminateNation(state, tag, by, events);
  afterTerritoryChange(state);
}

/** Nationen är ute ur spelet: enheter upplöses, krig, events och förslag försvinner. */
export function eliminateNation(state: GameState, tag: NationTag, by: NationTag | null, events: SimEvent[], silent = false) {
  if (state.capitulated.includes(tag)) return;
  // Utlånade divisioner går hem till långivaren i stället för att försvinna.
  returnLentUnits(state, tag);
  railOnEliminated(state, tag);
  for (const id of Object.keys(state.units).sort()) {
    if (state.units[id]!.owner === tag) delete state.units[id];
  }
  state.wars = state.wars.filter(([a, b]) => a !== tag && b !== tag);
  state.pendingEvents = state.pendingEvents.filter((p) => p.nation !== tag);
  state.peaceOffers = state.peaceOffers.filter((o) => o.from !== tag && o.to !== tag);
  state.capitulated.push(tag);
  onNationEliminated(state, tag, by);
  if (!silent) events.push({ type: "nationAnnexed", nation: tag, by });
}

/**
 * Städar efter att land bytt ägare eller krig upphört:
 * - enheter i land de inte längre får vara i flyttas hem (närmaste egna provins),
 * - nationer vars huvudstad gått förlorad får en ny (närmaste egna provins).
 */
export function afterTerritoryChange(state: GameState) {
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    const loc = state.provinces[u.location];
    if (!loc || canEnter(state, u.owner, loc)) continue; // eget, fientligt eller med passage
    const home = nearest(state, u.location, (p) => p.controller === u.owner);
    if (!home) {
      delete state.units[id];
      continue;
    }
    u.location = home;
    u.path = [];
    u.progress = 0;
  }
  for (const tag of Object.keys(state.nations).sort()) {
    const n = state.nations[tag]!;
    if (!n.capital || state.capitulated.includes(tag)) continue;
    if (state.provinces[n.capital]?.owner === tag) continue;
    const next = nearest(state, n.capital, (p) => p.owner === tag && p.controller === tag) ?? nearest(state, n.capital, (p) => p.owner === tag);
    if (next) n.capital = next;
  }
}

/** Närmaste provins (i steg) som uppfyller villkoret. Sorterad BFS för determinism. */
function nearest(state: GameState, start: ProvinceId, ok: (p: Province) => boolean): ProvinceId | null {
  const seen = new Set([start]);
  let frontier = [start];
  while (frontier.length) {
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      const p = state.provinces[id];
      if (!p) continue;
      if (ok(p)) return id;
      for (const n of [...p.neighbors].sort()) {
        if (!seen.has(n)) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next.sort();
  }
  return null;
}
