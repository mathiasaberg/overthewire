/**
 * Enkel handel med råvaror.
 *
 * - Ett handelsavtal är en mängd av en råvara per dag från en exportör till en importör.
 *   Importören betalar med industrivaror: ett pris i IC per dag, som exportören får.
 * - En leverans kräver en handelsväg: över havet (en sjöväg genom havszoner som fienden inte
 *   behärskar, se seacontrol.ts) eller över land (genom provinser som ingen av parternas
 *   fiender kontrollerar). Fientliga rädare längs sjövägen sänker en del av lasten.
 * - Kontraband: lasten till eller från en krigförande stoppas till sjöss där dess fienders
 *   flottor är starkare än den egna sidans (seacontrol.ts: contrabandClosed). Landvägen är fri.
 * - Skyddsmakter: länder vars olja ägs av brittiska eller amerikanska bolag (Nation.oilPatron)
 *   säljer den inte till skyddsmaktens fiender, om inte relationen är mycket god.
 * - Avtalet bryts om parterna hamnar i krig med varandra eller handelsvägen försvinner.
 * - AI-nationer säljer det de har över och köper det de saknar, en gång i veckan.
 *   En spelare föreslår köp eller försäljning till en AI-nation, som svarar direkt. Det en
 *   AI-nation inte får av andra AI-nationer frågar den en spelare om (askHumans).
 * - Mellan spelare: förslaget (med valfritt pris, 0 = gåva) går som en diplomatisk förfrågan
 *   (kind "trade") som den andra spelaren svarar på inom 14 dagar (factions.ts).
 * - Byteshandel (som de historiska clearingavtalen: svensk malm mot tyskt kol, sovjetisk olja
 *   mot tyska maskiner): importören betalar med en annan råvara i stället för IC. Betalningen
 *   skickas samma väg och kan sänkas av rädare. En AI-nation godtar ett byte om det den får är
 *   värt minst lika mycket efter marknadspris, om den behöver det och har det den ger över.
 * - Marknaden: vad AI-nationerna kan sälja och vill köpa är offentligt (marketOf), även när
 *   deras ekonomi i övrigt är dold.
 */
import { atWar } from "./diplomacy.js";
import { relationOf } from "./relations.js";
import { allied, factionOf, requestPlayerTrade } from "./factions.js";
import { seaDistanceKm } from "./naval.js";
import { routeLoss, seaRoute } from "./seacontrol.js";
import { INDUSTRY_USE, RESOURCES, RESOURCE_NAMES } from "./resources.js";
import { techFactor } from "./research.js";
import type { GameState, NationTag, Resource, Trade } from "./state.js";
import type { SimEvent } from "./tick.js";

/** Har `from` stoppat handeln med `to` för råvaran (events: embargo)? */
export function embargoed(state: GameState, from: NationTag, to: NationTag, r: Resource): boolean {
  return !!state.embargoes?.some((e) => e.from === from && e.to === to && (!e.resources || e.resources.includes(r)));
}

/** Längsta landväg mellan huvudstäderna (km) för nationer som inte gränsar till varandra: ingen fraktar kol med tåg till Jemen. */
export const OVERLAND_MAX_KM = 4000;
/** AI:n köper hellre nära: säljarens överskott räknas halverat på detta avstånd (km). */
const NEAR_KM = 2000;

/** Avståndet mellan huvudstäderna (0 om någon saknas). */
function capitalKm(state: GameState, a: NationTag, b: NationTag): number {
  const pa = state.provinces[state.nations[a]?.capital ?? ""], pb = state.provinces[state.nations[b]?.capital ?? ""];
  return pa && pb ? seaDistanceKm(state, pa, pb) : 0;
}

/** Relation från och med vilken ett land säljer olja trots att skyddsmakten säger nej. */
export const OIL_PATRON_RELATION = 100;

/** Hindrar skyddsmakten bakom landets oljebolag försäljningen till köparen? Returnerar skyddsmakten. */
export function oilPatronBlocks(state: GameState, seller: NationTag, buyer: NationTag, r: Resource): NationTag | null {
  if (r !== "oil") return null;
  const patron = state.nations[seller]?.oilPatron;
  if (!patron || patron === buyer || !state.nations[patron] || state.capitulated.includes(patron)) return null;
  // Landet styr över sin egen olja om det självt är i krig med skyddsmakten, allierat med köparen eller spelas av någon.
  if (atWar(state, seller, patron) || allied(state, seller, buyer) || state.humanNations.includes(seller)) return null;
  if (!atWar(state, patron, buyer) && !embargoed(state, patron, buyer, r)) return null;
  return relationOf(state, seller, buyer) >= OIL_PATRON_RELATION ? null : patron;
}

/**
 * Ett land säljer inte olja till en nation vars fraktion det är i krig med (förr sålde Sovjet tjugo
 * laster om dagen till Japan över Mandsjuriet mitt under kriget mot Tyskland). Returnerar fienden.
 */
export function enemyFactionBlocks(state: GameState, seller: NationTag, buyer: NationTag, r: Resource): NationTag | null {
  if (r !== "oil" || state.humanNations.includes(seller)) return null;
  return factionOf(state, buyer)?.members.find((m) => m !== buyer && atWar(state, seller, m)) ?? null;
}

/** Varför exportören inte kan leverera råvaran till importören (engelska), eller null. */
export function deliveryBlocker(state: GameState, exporter: NationTag, importer: NationTag, r: Resource): string | null {
  const name = (t: NationTag) => state.nations[t]?.name ?? t;
  if (embargoed(state, exporter, importer, r)) return `${name(exporter)} has placed an embargo on ${name(importer)}`;
  const patron = oilPatronBlocks(state, exporter, importer, r);
  if (patron) return `The oil of ${name(exporter)} is in the hands of companies loyal to ${name(patron)}: they sell to ${name(importer)} only with very good relations (${OIL_PATRON_RELATION})`;
  const foe = enemyFactionBlocks(state, exporter, importer, r);
  if (foe) return `${name(exporter)} sells no oil to an ally of its enemy ${name(foe)}`;
  if (tradeRoute(state, exporter, importer)) return null;
  if (!atWar(state, exporter, importer) && seaRoute(state, exporter, importer, false)) return "Contraband: enemy warships stop all shipping on the way";
  return "There is no trade route (war or blockade)";
}

/** Pris i IC per enhet och dag. */
export const TRADE_PRICE: Record<Resource, number> = { coal: 0.05, ore: 0.08, oil: 0.3, rare: 0.4, food: 0.1 };
/** AI-exportörer behåller så här många dagars förbrukning i lager innan de säljer. */
const EXPORT_RESERVE_DAYS = 60;
/** AI-importörer köper när lagret räcker kortare än så här... */
const IMPORT_BELOW_DAYS = 120;
/** ...och säger upp köp när lagret räcker längre än så här. */
const CANCEL_ABOVE_DAYS = 365;
/** Minsta avtal (enheter per dag). */
export const MIN_TRADE = 0.5;
/** Hur ofta AI:n ser över sin handel (timmar). */
const AI_TRADE_INTERVAL = 24 * 7;

/** Nationens egen förbrukning av en råvara per dag (industri, eller olja till förband). */
export function ownNeed(state: GameState, tag: NationTag, r: Resource): number {
  const econ = state.economy?.[tag];
  if (!econ) return 0;
  if (r === "oil") return econ.oilNeed ?? 0;
  if (r === "food") return econ.foodNeed ?? 0;
  return (econ.icBase ?? econ.ic ?? 0) * INDUSTRY_USE[r] * techFactor(state, tag, "resourceUse");
}

/** Daglig balans för en råvara: produktion + import − export − egen förbrukning. */
export function resourceBalance(state: GameState, tag: NationTag, r: Resource): number {
  const econ = state.economy?.[tag];
  let b =
    (econ?.resProduced?.[r] ?? 0) +
    (r === "oil" ? (econ?.synthProduced ?? 0) : r === "rare" ? (econ?.synthRareProduced ?? 0) : 0) -
    ownNeed(state, tag, r);
  for (const t of state.trades ?? []) {
    if (t.resource === r) {
      if (t.importer === tag) b += t.amount;
      if (t.exporter === tag) b -= t.amount;
    }
    // Byteshandel: betalningen går åt andra hållet.
    if (t.payResource === r && t.payAmount) {
      if (t.importer === tag) b -= t.payAmount;
      if (t.exporter === tag) b += t.payAmount;
    }
  }
  return b;
}

/**
 * Hur mycket av råvaran nationen kan sälja per dag utan att tära på sitt eget behov.
 * Den som själv importerar råvaran säljer den inte vidare.
 */
export function exportable(state: GameState, tag: NationTag, r: Resource): number {
  const stock = state.economy?.[tag]?.stock?.[r] ?? 0;
  const need = ownNeed(state, tag, r);
  if (stock < need * EXPORT_RESERVE_DAYS) return 0;
  if (state.trades?.some((t) => t.importer === tag && t.resource === r)) return 0;
  return Math.max(0, resourceBalance(state, tag, r));
}

/** Land-sammanhängande områden (grannar och sund), cachade per provinsmängd. */
const landComponents = new WeakMap<GameState["provinces"], Map<string, number>>();

function componentOf(state: GameState): Map<string, number> {
  let comp = landComponents.get(state.provinces);
  if (comp) return comp;
  comp = new Map();
  let n = 0;
  for (const id of Object.keys(state.provinces).sort()) {
    if (comp.has(id)) continue;
    const stack = [id];
    comp.set(id, n);
    while (stack.length) {
      const cur = stack.pop()!;
      for (const nb of state.provinces[cur]!.neighbors) {
        if (!comp.has(nb) && state.provinces[nb]) {
          comp.set(nb, n);
          stack.push(nb);
        }
      }
    }
    n++;
  }
  landComponents.set(state.provinces, comp);
  return comp;
}

/** Förberäknat per anrop: varje nations provinser, kust och landområden. */
interface RouteContext {
  provincesOf: Map<NationTag, string[]>;
  coastal: Set<NationTag>;
  comps: Map<NationTag, Set<number>>;
}

function routeContext(state: GameState): RouteContext {
  const comp = componentOf(state);
  const provincesOf = new Map<NationTag, string[]>();
  const coastal = new Set<NationTag>();
  const comps = new Map<NationTag, Set<number>>();
  for (const id of Object.keys(state.provinces).sort()) {
    const p = state.provinces[id]!;
    (provincesOf.get(p.controller) ?? provincesOf.set(p.controller, []).get(p.controller)!).push(id);
    if (p.coastal) coastal.add(p.controller);
    (comps.get(p.controller) ?? comps.set(p.controller, new Set()).get(p.controller)!).add(comp.get(id)!);
  }
  return { provincesOf, coastal, comps };
}

/**
 * Finns en handelsväg mellan två nationer? Över havet om ingen av dem är blockerad, annars
 * över land genom provinser som ingen av parternas fiender kontrollerar.
 */
export function tradeRoute(state: GameState, a: NationTag, b: NationTag, ctx: RouteContext = routeContext(state)): "sea" | "land" | null {
  if (atWar(state, a, b)) return null;
  // Sjöväg: båda har kust och det finns en väg genom havszoner som fienden inte behärskar.
  if (ctx.coastal.has(a) && ctx.coastal.has(b) && seaRoute(state, a, b)) return "sea";
  // Snabbt nej: inget gemensamt landområde alls.
  const ca = ctx.comps.get(a), cb = ctx.comps.get(b);
  if (!ca || !cb || ![...ca].some((c) => cb.has(c))) return null;
  // Landväg: BFS från a:s provinser genom provinser vars kontrollant inte är i krig med a eller b.
  const okCache = new Map<NationTag, boolean>();
  const ok = (c: NationTag) => {
    let v = okCache.get(c);
    if (v === undefined) okCache.set(c, (v = c === a || c === b || (!atWar(state, a, c) && !atWar(state, b, c))));
    return v;
  };
  const queue = [...(ctx.provincesOf.get(a) ?? [])];
  // Långt bort: bara den som gränsar direkt till landet.
  const last = capitalKm(state, a, b) > OVERLAND_MAX_KM ? queue.length : Infinity;
  const seen = new Set<string>(queue);
  for (let i = 0; i < queue.length && i < last; i++) {
    const p = state.provinces[queue[i]!]!;
    if (p.controller === b) return "land";
    for (const nb of p.neighbors) {
      const q = state.provinces[nb];
      if (q?.controller === b) return "land";
      if (!q || seen.has(nb) || !ok(q.controller)) continue;
      seen.add(nb);
      queue.push(nb);
    }
  }
  return null;
}

/** Föreslå ett avtal. Returnerar ett felmeddelande (engelska) eller null. */
export function proposeTrade(
  state: GameState,
  from: NationTag,
  partner: NationTag,
  resource: Resource,
  amount: number,
  buy: boolean,
  events: SimEvent[],
  pay?: { resource: Resource; amount: number },
): string | null {
  if (!RESOURCES.includes(resource)) return "Unknown resource";
  if (partner === from || !state.nations[partner]) return "Unknown trade partner";
  if (pay && (!RESOURCES.includes(pay.resource) || pay.resource === resource || !(pay.amount >= MIN_TRADE))) return "Invalid barter";
  if (state.capitulated.includes(partner)) return "That nation has capitulated";
  if (!(amount >= MIN_TRADE)) return `The smallest trade is ${MIN_TRADE} per day`;
  if (state.humanNations.includes(partner)) return "Propose trades with other players through diplomacy";
  const exporter = buy ? partner : from, importer = buy ? from : partner;
  const blocked = deliveryBlocker(state, exporter, importer, resource);
  if (blocked) return blocked;
  const name = state.nations[partner]!.name;
  if (buy) {
    const spare = exportable(state, partner, resource);
    if (spare < amount - 1e-6) {
      return spare >= MIN_TRADE
        ? `${name} can sell at most ${Math.floor(spare * 10) / 10} ${RESOURCE_NAMES[resource].toLowerCase()} per day`
        : `${name} has no ${RESOURCE_NAMES[resource].toLowerCase()} to spare`;
    }
  } else {
    // AI:n köper bara det den saknar.
    const want = -resourceBalance(state, partner, resource);
    const days = (state.economy?.[partner]?.stock?.[resource] ?? 0) / Math.max(1e-6, ownNeed(state, partner, resource));
    if (want < amount - 1e-6 && days > IMPORT_BELOW_DAYS) return `${name} does not need ${RESOURCE_NAMES[resource].toLowerCase()}`;
    if (amount > Math.max(want, 0) + ownNeed(state, partner, resource) * 0.5) {
      return `${name} would buy at most ${Math.floor(Math.max(want, MIN_TRADE) * 10) / 10} per day`;
    }
  }
  if (pay) {
    // Byteshandel: AI:n måste få minst lika mycket värde och behöva det (köper vi) eller ha det över (säljer vi).
    const ours = amount * TRADE_PRICE[resource], theirs = pay.amount * TRADE_PRICE[pay.resource];
    const what = RESOURCE_NAMES[pay.resource].toLowerCase();
    if (buy) {
      if (theirs < ours * 0.999) return `${name} wants goods worth at least ${Math.round(ours * 100) / 100} IC a day for that`;
      const want = -resourceBalance(state, partner, pay.resource);
      const days = (state.economy?.[partner]?.stock?.[pay.resource] ?? 0) / Math.max(1e-6, ownNeed(state, partner, pay.resource));
      if (want < MIN_TRADE && days > IMPORT_BELOW_DAYS) return `${name} does not need ${what}`;
    } else {
      if (theirs > ours * 1.001) return `${name} will give at most ${Math.round((ours / TRADE_PRICE[pay.resource]) * 10) / 10} ${what} a day for that`;
      if (exportable(state, partner, pay.resource) < pay.amount - 1e-6) return `${name} has not that much ${what} to spare`;
    }
  }
  addTrade(state, exporter, importer, resource, amount, events, undefined, pay);
  return null;
}

export function addTrade(
  state: GameState,
  exporter: NationTag,
  importer: NationTag,
  resource: Resource,
  amount: number,
  events: SimEvent[],
  price?: number,
  pay?: { resource: Resource; amount: number },
) {
  state.trades ??= [];
  state.nextTrade ??= 1;
  const t: Trade = {
    id: `t${state.nextTrade++}`,
    exporter,
    importer,
    resource,
    amount: Math.round(amount * 10) / 10,
    price: pay ? 0 : Math.round((price ?? amount * TRADE_PRICE[resource]) * 100) / 100,
    ...(pay ? { payResource: pay.resource, payAmount: Math.round(pay.amount * 10) / 10 } : {}),
    since: state.tick,
  };
  state.trades.push(t);
  events.push({ type: "tradeSigned", trade: t });
}

/** Säg upp ett avtal (någon av parterna). */
export function cancelTrade(state: GameState, tag: NationTag, id: string, events: SimEvent[]): string | null {
  const t = state.trades?.find((x) => x.id === id);
  if (!t || (t.exporter !== tag && t.importer !== tag)) return "That trade no longer exists";
  state.trades = state.trades!.filter((x) => x !== t);
  events.push({ type: "tradeEnded", trade: t, reason: "cancelled" });
  return null;
}

/**
 * Dagliga leveranser, före råvaruberäkningen. Bryter avtal utan handelsväg. Returnerar
 * IC-förändringen per nation (betalningar).
 */
export function runTrade(state: GameState, events: SimEvent[]): Map<NationTag, number> {
  const icDelta = new Map<NationTag, number>();
  runLendLease(state, icDelta);
  if (!state.trades?.length) return icDelta;
  const routes = new Map<string, "sea" | "land" | null>();
  const ctx = routeContext(state);
  for (const t of [...state.trades]) {
    const key = `${t.exporter}>${t.importer}`;
    if (!routes.has(key)) {
      routes.set(
        key,
        state.capitulated.includes(t.exporter) || state.capitulated.includes(t.importer) ? null : tradeRoute(state, t.exporter, t.importer, ctx),
      );
    }
    if (!routes.get(key) || embargoed(state, t.exporter, t.importer, t.resource) || oilPatronBlocks(state, t.exporter, t.importer, t.resource) || enemyFactionBlocks(state, t.exporter, t.importer, t.resource)) {
      state.trades = state.trades.filter((x) => x !== t);
      events.push({ type: "tradeEnded", trade: t, reason: atWar(state, t.exporter, t.importer) ? "war" : routes.get(key) ? "embargo" : "route" });
      continue;
    }
    const from = state.economy?.[t.exporter]?.stock;
    const to = state.economy?.[t.importer];
    if (!from || !to) continue;
    const shipped = Math.min(t.amount, from[t.resource] ?? 0);
    from[t.resource] = (from[t.resource] ?? 0) - shipped;
    // Sjöväg: fientliga rädare längs vägen sänker en andel av lasten.
    const route = routes.get(key)!;
    t.route = route;
    const lost = route === "sea" ? routeLoss(state, seaRoute(state, t.exporter, t.importer) ?? [], t.importer) : 0;
    t.lost = lost > 0 ? Math.round(lost * 1000) / 1000 : undefined;
    const delivered = shipped * (1 - lost);
    to.stock ??= {};
    to.stock[t.resource] = (to.stock[t.resource] ?? 0) + delivered;
    t.delivered = Math.round(delivered * 100) / 100;
    const pay = t.amount > 0 ? (t.price * delivered) / t.amount : 0;
    icDelta.set(t.importer, (icDelta.get(t.importer) ?? 0) - pay);
    icDelta.set(t.exporter, (icDelta.get(t.exporter) ?? 0) + pay);
    // Byteshandel: importören skickar sin betalning i proportion till det som kom fram.
    if (t.payResource && t.payAmount) {
      const due = t.amount > 0 ? (t.payAmount * delivered) / t.amount : 0;
      const sent = Math.min(due, to.stock[t.payResource] ?? 0);
      to.stock[t.payResource] = (to.stock[t.payResource] ?? 0) - sent;
      const back = route === "sea" ? routeLoss(state, seaRoute(state, t.importer, t.exporter) ?? [], t.exporter) : 0;
      from[t.payResource] = (from[t.payResource] ?? 0) + sent * (1 - back);
    }
  }
  return icDelta;
}

/**
 * Lån och arrende: givaren lämnar en andel av sin IC (gårdagens) till mottagaren varje dag, om en
 * handelsväg finns. Över havet sänker rädare en del, som för handeln.
 */
function runLendLease(state: GameState, icDelta: Map<NationTag, number>) {
  for (const ll of state.lendLease ?? []) {
    if (state.capitulated.includes(ll.from) || state.capitulated.includes(ll.to)) { ll.delivered = 0; continue; }
    const route = tradeRoute(state, ll.from, ll.to);
    if (!route) { ll.delivered = 0; continue; }
    const sent = (state.economy?.[ll.from]?.ic ?? 0) * ll.share;
    const lost = route === "sea" ? routeLoss(state, seaRoute(state, ll.from, ll.to) ?? [], ll.to) : 0;
    const got = sent * (1 - lost);
    icDelta.set(ll.from, (icDelta.get(ll.from) ?? 0) - sent);
    icDelta.set(ll.to, (icDelta.get(ll.to) ?? 0) + got);
    ll.delivered = Math.round(got * 10) / 10;
  }
}

/** AI-nationernas handel: köp det som saknas, säg upp det som inte behövs. */
export function runAITrade(state: GameState, events: SimEvent[]) {
  if (state.tick % AI_TRADE_INTERVAL !== 0 || !state.economy) return;
  const tags = Object.keys(state.nations)
    .filter((t) => !state.capitulated.includes(t) && state.economy?.[t])
    .sort();
  const ctx = routeContext(state);
  // Per råvara köper den med kortast lager först, så att ingen stormakt tar allt bara för att
  // den kommer först i alfabetet.
  const daysOf = (tag: NationTag, r: Resource) => {
    const need = ownNeed(state, tag, r);
    return need > 0 ? (state.economy[tag]!.stock?.[r] ?? 0) / need : Infinity;
  };
  for (const r of RESOURCES) {
    const buyers = tags
      .filter((t) => !state.humanNations.includes(t) && ownNeed(state, t, r) > 0)
      .map((t) => ({ t, d: daysOf(t, r) }))
      .sort((a, b) => a.d - b.d || (a.t < b.t ? -1 : 1));
    for (const { t: tag } of buyers) {
      const need = ownNeed(state, tag, r);
      const days = daysOf(tag, r);
      // Säg upp onödiga köp.
      if (days > CANCEL_ABOVE_DAYS) {
        for (const t of (state.trades ?? []).filter((x) => x.importer === tag && x.resource === r)) {
          state.trades = state.trades!.filter((x) => x !== t);
          events.push({ type: "tradeEnded", trade: t, reason: "cancelled" });
        }
        continue;
      }
      // Säg upp köp som inte längre behövs (egen produktion räcker och lagret är gott).
      if (days >= IMPORT_BELOW_DAYS) {
        let balance = resourceBalance(state, tag, r);
        const imports = (state.trades ?? []).filter((x) => x.importer === tag && x.resource === r).sort((a, b) => a.amount - b.amount || (a.id < b.id ? -1 : 1));
        for (const t of imports) {
          if (balance - t.amount < 0) break;
          balance -= t.amount;
          state.trades = state.trades!.filter((x) => x !== t);
          events.push({ type: "tradeEnded", trade: t, reason: "cancelled" });
        }
      }
      let missing = -resourceBalance(state, tag, r);
      if (days < IMPORT_BELOW_DAYS) missing += need * 0.1; // bygg upp lagret lite
      if (missing < MIN_TRADE) continue;
      // Köp av den som har mest över och ligger nära (och en handelsväg).
      const sellers = tags
        .filter((s) => s !== tag && !state.humanNations.includes(s))
        .map((s) => ({ s, spare: exportable(state, s, r) }))
        .filter((x) => x.spare >= MIN_TRADE)
        .map((x) => ({ ...x, pull: x.spare / (1 + capitalKm(state, x.s, tag) / NEAR_KM) }))
        .sort((x, y) => y.pull - x.pull || (x.s < y.s ? -1 : 1));
      for (const { s, spare } of sellers) {
        if (missing < MIN_TRADE) break;
        if (embargoed(state, s, tag, r) || oilPatronBlocks(state, s, tag, r) || enemyFactionBlocks(state, s, tag, r) || !tradeRoute(state, s, tag, ctx)) continue;
        const amount = Math.min(missing, spare);
        addTrade(state, s, tag, r, amount, events);
        missing -= amount;
      }
      if (missing >= MIN_TRADE) missing -= shareWithAllies(state, tag, r, missing, daysOf, ctx, events);
      if (missing >= MIN_TRADE) askHumans(state, tag, r, missing, ctx, events);
    }
  }
}

/** Under så här många dagars lager får en nation ta över en del av en bättre försörjd allierads köp. */
const SHARE_BELOW_DAYS = 90;
/** Den allierade behåller så stor del av köpet. */
const SHARE_KEEP = 0.3;
/**
 * Delning inom fraktionen: den som snart står utan tar över en del av en AI-allierads köp, om dennes
 * lager räcker minst dubbelt så länge (Italien köpte 1941 all Rumäniens olja medan Tyskland stod
 * utan). Returnerar det nya köpets mängd.
 */
function shareWithAllies(state: GameState, tag: NationTag, r: Resource, missing: number, daysOf: (t: NationTag, r: Resource) => number, ctx: ReturnType<typeof routeContext>, events: SimEvent[]): number {
  const days = daysOf(tag, r);
  if (days >= SHARE_BELOW_DAYS) return 0;
  let got = 0;
  for (const t of [...(state.trades ?? [])].filter((x) => x.resource === r && !x.payResource && x.importer !== tag && x.exporter !== tag).sort((a, b) => b.amount - a.amount || (a.id < b.id ? -1 : 1))) {
    if (missing - got < MIN_TRADE) break;
    if (state.humanNations.includes(t.importer) || state.humanNations.includes(t.exporter) || !allied(state, tag, t.importer) || daysOf(t.importer, r) < 2 * Math.max(days, 15)) continue;
    if (deliveryBlocker(state, t.exporter, tag, r) || !tradeRoute(state, t.exporter, tag, ctx)) continue;
    const amount = Math.min(missing - got, t.amount * (1 - SHARE_KEEP));
    if (amount < MIN_TRADE) continue;
    t.price = Math.round(t.price * (1 - amount / t.amount) * 100) / 100;
    t.amount = Math.round((t.amount - amount) * 10) / 10;
    addTrade(state, t.exporter, tag, r, amount, events);
    got += amount;
  }
  return got;
}

/** En AI-nation frågar samma spelare om samma råvara högst så här ofta. */
const ASK_HUMAN_HOURS = 90 * 24;
/** En förfrågan är liten om den är värd mindre än så här (IC per dag)... */
export const SMALL_TRADE_IC = 1;
/** ...eller kommer från en nation med mindre industri än så här (IC) som varken är allierad eller vän. */
export const SMALL_NATION_IC = 20;
const FRIEND_RELATION = 30;

/** Är köpet så litet att spelaren inte ska behöva svara på det? Allierades förfrågningar visas alltid. */
export function isSmallTrade(state: GameState, buyer: NationTag, seller: NationTag, price: number): boolean {
  if (allied(state, buyer, seller)) return false;
  if (price < SMALL_TRADE_IC) return true;
  return (state.economy?.[buyer]?.icBase ?? state.economy?.[buyer]?.ic ?? 0) < SMALL_NATION_IC && relationOf(state, buyer, seller) < FRIEND_RELATION;
}

/**
 * Handel med spelare (design-ai.md § 3 steg 5): det AI-nationerna inte får av varandra köper de av
 * en spelare som har råvaran över, till marknadspris. Spelaren svarar inom 14 dagar (factions.ts);
 * AI:n frågar samma spelare om samma råvara högst en gång i kvartalet. Små köp (isSmallTrade)
 * sköter spelarens handelsministerium efter Nation.smallTrades: avböj (standard), godta eller fråga.
 */
function askHumans(state: GameState, tag: NationTag, r: Resource, missing: number, ctx: ReturnType<typeof routeContext>, events: SimEvent[]) {
  const humans = state.humanNations
    .filter((h) => h !== tag && !state.capitulated.includes(h))
    .map((h) => ({ h, spare: exportable(state, h, r) }))
    .filter((x) => x.spare >= MIN_TRADE)
    .sort((a, b) => b.spare - a.spare || (a.h < b.h ? -1 : 1));
  for (const { h, spare } of humans) {
    const key = `${tag}|${h}|trade:${r}`;
    if ((state.diploCooldown?.[key] ?? 0) > state.tick) continue;
    if (state.diploRequests?.some((q) => q.kind === "trade" && q.from === tag && q.to === h)) continue;
    if (embargoed(state, h, tag, r) || !tradeRoute(state, h, tag, ctx)) continue;
    const amount = Math.round(Math.min(missing, spare) * 10) / 10;
    if (amount < MIN_TRADE) continue;
    const price = Math.round(TRADE_PRICE[r] * amount * 100) / 100;
    if (isSmallTrade(state, tag, h, price)) {
      const mode = state.nations[h]?.smallTrades ?? "decline";
      if (mode === "decline") continue;
      if (mode === "accept") {
        if (oilPatronBlocks(state, h, tag, r)) continue;
        addTrade(state, h, tag, r, amount, events, price);
        return;
      }
    }
    if (requestPlayerTrade(state, tag, h, r, amount, true, price, events) === null) {
      (state.diploCooldown ??= {})[key] = state.tick + ASK_HUMAN_HOURS;
      return;
    }
  }
}

/** Det offentliga utbudet: vad varje AI-nation kan sälja och vill köpa per dag (minst MIN_TRADE). */
export function marketOf(state: GameState): NonNullable<GameState["market"]> {
  const out: NonNullable<GameState["market"]> = {};
  for (const tag of Object.keys(state.nations).sort()) {
    if (state.capitulated.includes(tag) || state.humanNations.includes(tag)) continue;
    const row: Partial<Record<Resource, { sell: number; want: number }>> = {};
    for (const r of RESOURCES) {
      const sell = Math.round(exportable(state, tag, r) * 10) / 10;
      const want = Math.round(Math.max(0, -resourceBalance(state, tag, r)) * 10) / 10;
      if (sell >= MIN_TRADE || want >= MIN_TRADE) row[r] = { sell, want };
    }
    if (Object.keys(row).length) out[tag] = row;
  }
  return out;
}

/** Varför ett handelsförslag mellan spelare inte går (engelska), eller null. */
export function playerTradeBlocker(state: GameState, from: NationTag, partner: NationTag, resource: Resource, amount: number, buy: boolean, price: number, pay?: { resource: Resource; amount: number }): string | null {
  if (pay && (!RESOURCES.includes(pay.resource) || pay.resource === resource || !(pay.amount >= MIN_TRADE))) return "Invalid barter";
  if (!RESOURCES.includes(resource)) return "Unknown resource";
  if (partner === from || !state.nations[partner] || state.capitulated.includes(partner)) return "Unknown trade partner";
  if (!state.humanNations.includes(partner)) return "That nation is not played by anyone";
  if (!(amount >= MIN_TRADE)) return `The smallest trade is ${MIN_TRADE} per day`;
  if (!(price >= 0) || price > 1000) return "Invalid price";
  const exporter = buy ? partner : from, importer = buy ? from : partner;
  return deliveryBlocker(state, exporter, importer, resource);
}
