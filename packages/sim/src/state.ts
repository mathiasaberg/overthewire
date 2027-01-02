import type { HistoryPoint } from "./history.js";
import type { RegionWeather } from "./weather.js";
/**
 * Kärntyper för spelets tillstånd.
 *
 * Regler för all kod i @otw/sim:
 *  - Ingen I/O, inga timers, ingen Date.now(), ingen Math.random().
 *  - All slump går via den seedade RNG:n i state (se rng.ts).
 *  - Samma state + samma ordrar ⇒ exakt samma resultat (determinism).
 *  - Iterera alltid i sorterad ordning över objekt-nycklar.
 */

export type ProvinceId = string;
export type NationTag = string;
export type UnitId = string;
export type UnitTypeId = string;

export type Terrain = "plains" | "forest" | "hills" | "mountain" | "marsh" | "urban" | "desert" | "jungle";

export interface Province {
  id: ProvinceId;
  name: string;
  owner: NationTag;
  controller: NationTag;
  terrain: Terrain;
  /** Infrastruktur 0–1. */
  infra: number;
  neighbors: ProvinceId[];
  /** Har kust (används för försörjning över havet). */
  coastal?: boolean;
  /** Flodhamn: tar emot sjöförsörjning som en kustprovins. */
  port?: boolean;
  /** Grannar på andra sidan en stor flod (anfall över floden försvagas). */
  rivers?: ProvinceId[];
  /** Industrikapacitet (IC) för ägaren. */
  industry?: number;
  /** Segerpoäng (victory points): huvudstäder och viktiga städer. Visas i provinspanelen. */
  victoryPoints?: number;
  /** Befästningar 0–10 (se combat.ts och BUILDINGS i production.ts). */
  fort?: number;
  /** Marinbas 0–10 (flottor kan ligga och repareras här; se naval.ts). */
  navalBase?: number;
  /** Marinbasen är sprängd och går inte att använda förrän denna tick (landing.ts: wreckPort). */
  portWrecked?: number;
  /** Flygbas, nivå 1–10: rymmer så många flygflottiljer fullt. */
  airBase?: number;
  /** Luftvärn 0–10: skjuter på fientliga plan över provinsen. */
  aa?: number;
  /** Radar 0–10: egen jakt hittar fienden oftare i området. */
  radar?: number;
  /** Bombskada 0–0,9 av strategisk bombning: sänker provinsens IC, infrastruktur och försörjning. Repareras dagligen. */
  bombed?: number;
  /** Oroligheter (högt missnöje hos ägaren): lägre IC, råvaror och försörjning tills en division stått där en vecka. */
  unrest?: boolean;
  unrestGarrison?: number;
  /** Partisaner 0–100 i ockuperat land: sänker ockupantens IC, råvaror och försörjning. */
  resistance?: number;
  /** Skada på flygbasen 0–0,9 av flygbasanfall: sänker basens nivå (kapacitet). Repareras dagligen. */
  airBaseHit?: number;
  /** Var flottor i hamnen ritas: havspunkt vid kusten och riktning ut mot havet (x, y, dx, dy). */
  harbor?: [number, number, number, number];
  /** Angränsande havszoner (kustprovinser). */
  seaZones?: ProvinceId[];
  /** Råvaruproduktion per dag (se resources.ts). */
  resources?: Partial<Record<Resource, number>>;
  /** Befolkning i tusental (ger arbetskraft till ägaren). */
  population?: number;
  /** Koloni: befolkningen räknas med en liten andel för rekrytering. */
  colonial?: boolean;
  /** Bara i spelarens vy: tick då byggena i en främmande provins senast sågs (0 = förkrigsuppgifter, saknas = aktuellt). */
  seenTick?: number;
  /** Spårvidd på provinsens järnväg (saknas = standard). Byts av den som håller provinsen (railway.ts). */
  gauge?: Gauge;
  /** Kärnprovins för denna nation (ägaren vid scenariots start, inte kolonier). Den kan kräva och befria den. */
  core?: NationTag;
  /** Nationer med anspråk på provinsen (scenariot), t.ex. Ungern på norra Transsylvanien. */
  claims?: NationTag[];
  /** Kartposition (provinsens mittpunkt) i kartpixlar. */
  x: number;
  y: number;
  /** Geografisk position (världskartan); används för avstånd på jordklotet. */
  lon?: number;
  lat?: number;
}

export interface Nation {
  /** Spelaren låter staben sätta befälhavare varje dag (leaders.ts: assignCommanders). */
  autoCommand?: boolean;
  /** Vad som händer med små köpförfrågningar från AI-nationer (trade.ts); standard "decline". */
  smallTrades?: "ask" | "accept" | "decline";
  /**
   * Stormakten bakom landets oljebolag (Anglo-Iranian, Iraq Petroleum, Standard Oil): landet säljer
   * inte olja till en nation som skyddsmakten är i krig med eller har oljeembargo mot, om inte
   * relationen är mycket god (trade.ts: oilPatronBlocks).
   */
  oilPatron?: NationTag;
  /** Särskilda villkor för att nationen ska kunna lämna kriget genom förhandling (peace.ts: peaceRuleBlocker). */
  peaceRule?: PeaceRule;
  tag: NationTag;
  name: string;
  /** Den egentliga huvudstaden medan regeringen sitter någon annanstans (events: move_capital). */
  homeCapital?: ProvinceId;
  /** Färg som hex, t.ex. "#6b6b6b". */
  color: string;
  /** Visas som spelbar i lobbyn. */
  playable?: boolean;
  /** Huvudstad. Faller den (och tillräckligt mycket mer) kapitulerar nationen. */
  capital?: ProvinceId;
  /**
   * Truppernas kvalitet (ledning, eldkraft, utbildning) som faktor på stridskraften, standard 1.
   * T.ex. Kina 1939: lätt beväpnade divisioner utan artilleri. Ersätts senare av forskning.
   */
  quality?: number;
  /**
   * Outnyttjad kapacitet: andel som IC kan växa med när ekonomin ställs om till krig (dissent.ts).
   * IC × (1 + andel × krigsekonomi). USA 1939 efter depressionen: BNP +72 % till 1944.
   */
  idleCapacity?: number;
  /** Spårvidd på nationens järnvägar (railway.ts); standard om den saknas. */
  gauge?: Gauge;
  /** Faktor på hur fort industri monteras ned och startas om vid evakuering (evacuation.ts), standard 1. */
  evacuationSpeed?: number;
  /** Statsskick i grova drag (konsumtionskrav, motstånd mot ockupation); standard auktoritärt. Ersätts av reglagen i steg 3. */
  government?: "democracy" | "authoritarian";
  /**
   * Vilande nation som uppstår genom ett event (t.ex. nationalisterna i Spanien 1936): text om när.
   * Den äger inget, kan inte kapitulera och kan väljas i lobbyn i väntan på eventet.
   */
  dormant?: string;
}

/**
 * När en stormakt kan lämna kriget genom förhandling. Gäller spelare och AI lika.
 * - `surrenderOnly`: aldrig; den slåss tills den kapitulerar och annekteras (Tyskland).
 * - `knockedOut`: först när alla orterna är ockuperade och minst andelen `share` av kärnprovinserna
 *   väster om longituden `west` är förlorad (Sovjet).
 */
export interface PeaceRule {
  surrenderOnly?: boolean;
  knockedOut?: { provinces: ProvinceId[]; share: number; west: number };
}

/** Spårvidd: standard (1 435 mm), bred (rysk, 1 524 mm) eller iberisk (1 668 mm). */
export type Gauge = "standard" | "broad" | "iberian";

/**
 * AI:n för `nation` anfaller inte provinser som `against` kontrollerar, t.ex. "låtsaskriget" i väst
 * 1939–40 eller Kinas defensiva strategi. Hävs med event (allow_offensive), och – om den inte är
 * `firm` – automatiskt när `against` erövrar en provins som `nation` äger. `defensive`: AI:n får
 * ta tillbaka eget och allierat land men anfaller inte land som `against` äger, och hävs bara av event
 * (de allierade i väst 1940).
 */
export interface AIHold {
  nation: NationTag;
  against: NationTag;
  firm?: boolean;
  defensive?: boolean;
}

/** Symbol som klienten ritar på countern (NATO-liknande). */
export type UnitSymbol =
  | "infantry"
  | "armor"
  | "motorized"
  | "cavalry"
  | "mountain"
  | "militia"
  | "garrison"
  | "mechanized"
  | "light_armor"
  | "heavy_armor"
  | "paratrooper";

/**
 * Divisionstyp. Stridsvärden som i HoI2 (se combat.ts):
 *  - mjuk/hård attack: eld mot mjuka respektive hårda mål,
 *  - försvar: minskar skadan när enheten försvarar sig; tålighet: när den anfaller,
 *  - mjukhet: andel mjukt mål (0–1),
 *  - moral: faktor på organisationens återhämtning.
 */
export interface UnitType {
  id: UnitTypeId;
  name: string;
  symbol: UnitSymbol;
  /** Marschfart i km/h på slätt med full infrastruktur. */
  speed: number;
  softAttack: number;
  hardAttack: number;
  defense: number;
  toughness: number;
  softness: number;
  /** Maximal organisation. Når en enhet 0 måste den retirera. */
  maxOrg: number;
  morale: number;
  /** Teknik som krävs för att bygga typen. */
  requires?: string;
  /** Fallskärmstrupp: kan släppas från transportplan (se paradrop.ts). */
  airborne?: boolean;
  /** Brigader som får sitta på typen. */
  brigades?: BrigadeTypeId[];
  /** Produktionskostnad i IC-dagar. */
  cost?: number;
  /** Kortaste byggtid i dagar (begränsar hur mycket IC en beställning tar emot per dag). */
  buildDays?: number;
  /** Arbetskraft för en ny division, i tusental man. */
  manpower?: number;
  /** Förnödenheter per dag vid full styrka (dubbelt i strid). */
  supplyUse?: number;
  /** Olja per dag vid full styrka (dubbelt i strid eller på marsch). */
  oilUse?: number;
}

export type BrigadeTypeId = string;

/** Brigad som sitter på en division och lägger till sina värden (se combat.ts). */
export interface BrigadeType {
  id: BrigadeTypeId;
  name: string;
  /** Kort beteckning på countern (t.ex. "A" för artilleri). */
  short: string;
  softAttack?: number;
  hardAttack?: number;
  defense?: number;
  toughness?: number;
  /** Faktor på divisionens fart. */
  speedFactor?: number;
  /** Faktor på nedgrävningens hastighet. */
  entrenchFactor?: number;
  /** Faktor på flodstraffet (0,5 = halverat). */
  riverFactor?: number;
  requires?: string;
  cost: number;
  buildDays: number;
  manpower: number;
  supplyUse: number;
  oilUse?: number;
}

export interface Unit {
  id: UnitId;
  owner: NationTag;
  name: string;
  type: UnitTypeId;
  /** Modellnivå (generation, se research.ts); saknas = nationens nuvarande. */
  model?: number;
  /** Uppgradering till nationens senaste modell, 0–1. */
  upgrade?: number;
  location: ProvinceId;
  /** Styrka 0–100 (manskap och materiel). 0 = förintad. */
  strength: number;
  /** Organisation 0–maxOrg (stridsvilja och ordning). */
  org: number;
  /** Återstående väg (exklusive nuvarande provins). */
  path: ProvinceId[];
  /** Timmar ackumulerade mot nästa provins i path. */
  progress: number;
  /** Tick då enheten senast retirerade (för att visa status i klienten). */
  retreatedAt?: number;
  /** Nedgrävning 0–1 (byggs upp när enheten står still). */
  entrench?: number;
  /** Erfarenhet 0–100. */
  experience?: number;
  /** Brigad som sitter på divisionen. */
  brigade?: BrigadeTypeId;
  /** Landstigning: divisionen ligger i en havszon (location) och anfaller kusten från flottan. */
  landing?: { fleet: string };
  /** Fallskärmshopp på väg: transportflottiljen, målet och när divisionen landar. */
  airdrop?: { wing: string; target: ProvinceId; arriveTick: number };
  /** Samordnad ankomst: divisionen står kvar med sin marschorder till denna tick. */
  waitUntil?: number;
  /** Marschgrupp (en armé som går som en enhet): gruppen tar varje steg samtidigt, i den långsammastes takt. */
  group?: string;
  /** Strategisk omgruppering: väntar på tåg eller lastar (departTick satt) för resan till `to`. */
  rail?: { to: ProvinceId; queued: number; departTick?: number };
  /** Expeditionsstyrka: divisionen är utlånad av denna nation (ägaren styr och försörjer den; cooperation.ts). */
  lentFrom?: NationTag;
  /** Frivilliga (events.ts expeditionary): stannar hos mottagaren utan allians så länge den är i krig. */
  volunteer?: boolean;
  /** Utan försörjning sedan (tick): de medförda förråden räcker en tid (tick.ts). */
  cutSince?: number;
  /** När divisionen senast gick iland i fiendeland (tick): går den under kort därefter är landstigningen ett nederlag (dissent.ts). */
  landedAt?: number;
  /** När divisionen senast landade med fallskärm (luftburen försörjning de första dygnen). */
  droppedAt?: number;
  /** Bara i spelarens vy av en främmande division: underrättelsenivån (2 = typ, 3 = allt; intel.ts). */
  seen?: 2 | 3;
}

export interface Battle {
  province: ProvinceId;
  attackers: UnitId[];
  defenders: UnitId[];
  startedTick: number;
  /** Bara i en deltagares vy (battleview.ts): fiendens befälhavare per division, med verkan. */
  commanders?: Record<UnitId, { leader: string; fire: number; protection: number }>;
  /** Bara i en deltagares vy: timmar tills var sida bryter. */
  outlook?: { attackers: number; defenders: number };
}

// --- Fraktioner och diplomati ------------------------------------------------

export interface Faction {
  id: string;
  name: string;
  leader: NationTag;
  /** Medlemmar inklusive ledaren, sorterade. */
  members: NationTag[];
  color: string;
}

// --- Forskning ---------------------------------------------------------------

export type TechArea =
  | "infantry"
  | "armor"
  | "artillery"
  | "naval"
  | "aircraft"
  | "industry"
  | "electronics"
  | "land_doctrine"
  | "naval_doctrine"
  | "air_doctrine"
  | "secret";

/**
 * En teknikeffekt. Procent utom `org` (fast tillägg till max-organisation).
 *  - enheter: anfall, försvar, organisation, fart, förnödenheter och olja per enhetstyp,
 *  - industri: IC, råvaruförbrukning, rekrytering, påfyllningens kostnad, divisioners pris och byggtid,
 *  - engångs: kapacitet för syntetbränsle och syntetiska material när tekniken blir klar.
 */
export type TechEffect =
  | {
      units: UnitTypeId[] | "all";
      /** Både mjuk och hård attack. */
      attack?: number;
      soft_attack?: number;
      hard_attack?: number;
      defense?: number;
      toughness?: number;
      morale?: number;
      org?: number;
      speed?: number;
      supply?: number;
      oil?: number;
    }
  | { brigades: string[]; soft_attack?: number; hard_attack?: number; defense?: number }
  | {
      ships: string[];
      sea_attack?: number;
      sub_attack?: number;
      convoy_attack?: number;
      shore?: number;
      /** Luftvärn (fartygets airAttack). */
      aa?: number;
      sea_defense?: number;
      air_defense?: number;
      detection?: number;
      visibility?: number;
      speed?: number;
      range?: number;
    }
  | {
      air: string[];
      air_attack?: number;
      soft_attack?: number;
      hard_attack?: number;
      naval_attack?: number;
      strategic_attack?: number;
      air_defense?: number;
      surface_defense?: number;
      speed?: number;
      range?: number;
      /** Fast tillägg till max-organisationen. */
      org?: number;
    }
  | { aa_effect: number }
  | { radar_effect: number }
  | { convoy_defense: number }
  | { landing: number }
  | { upgrade_cost: number }
  /** Utbildning: erfarenhet (0–100) som nya förband och påfyllning får (combat.ts). */
  | { training: number }
  /** Officersskolornas takt, ledningstempot (procent) och flygarnas utbildning (officers.ts). */
  | { officers: number }
  | { command: number }
  | { pilots: number }
  /** Serieproduktion: tak för kostnadssänkningen i procentenheter (serial.ts). */
  | { serial: number }
  | { research: number }
  /** Kryptering och kodknäckning (intel.ts): +1 per teknik. */
  | { encryption: number }
  | { decryption: number }
  | { naval_build: number }
  | { air_mission: AirMissionType; value: number }
  | { industry: number }
  | { resource_use: number }
  | { manpower: number }
  | { reinforce: number }
  | { build_cost: number }
  | { build_time: number }
  /** Raffinering: så många procent mer drivmedel ur samma mängd råolja (land, hav och luft). */
  | { refining: number }
  /** Landstigningsfarkoster: så många fler divisioner per vecka kan gå iland utan hamn. */
  | { landing_craft: number }
  | { synthetic_oil: number }
  | { synthetic_rare: number };

export interface Technology {
  id: string;
  name: string;
  area: TechArea;
  /** Historiskt år: före det blir tekniken dyrare, efter billigare. */
  year: number;
  /** Grundtid i dagar med en forskningsplats. */
  days: number;
  requires: string[];
  effects: TechEffect[];
  description?: string;
  /** Raden (grenen) i forskningsfönstrets tidslinje. */
  line?: string;
  /**
   * Modellteknik (generation): effekterna gäller bara enheter med den modellen eller senare.
   * Nya enheter får nationens senaste modell; divisioner och flygflottiljer uppgraderas mot IC.
   */
  model?: boolean;
  /** Valgrupp (doktrinskola): den första som påbörjas utesluter de andra för alltid. */
  exclusive?: string;
}

export interface NationResearch {
  /** Färdiga tekniker (ny lista vid varje ändring, så att modifierarna kan cachas). */
  done: string[];
  /** Tekniker som forskas på just nu (högst antalet platser). */
  active: string[];
  /** Väntande tekniker i ordning. */
  queue: string[];
  /** Andel klar (0–1) per påbörjad teknik; sparas om den tas bort ur kön. */
  progress: Record<string, number>;
  /** Snabbare forskning per område (0,2 = 20 % snabbare). */
  bonus?: Partial<Record<TechArea, number>>;
  /** Senaste dagens IC till forskning och finansierad andel. */
  icSpent?: number;
  funding?: number;
  /** Bara i en spelares vy: bara klara tekniker är kända (främmande nation, intel.ts). */
  hidden?: boolean;
}

/** Icke-angreppspakt mellan a och b (a < b). Uppsagd pakt upphör vid `endsTick`. */
export interface Pact {
  a: NationTag;
  b: NationTag;
  endsTick?: number;
}

/**
 * En förfrågan som en nation ska svara på:
 *  - `call`: kallelse till krig mot `enemy` från en fraktionskamrat (`defensive` om kamraten anfallits),
 *  - `join`: `from` vill gå med i fraktionen; ledaren (`to`) svarar,
 *  - `invite`: ledaren (`from`) bjuder in `to` till fraktionen,
 *  - `access`: `from` ber om militär passage hos `to`,
 *  - `pact`: `from` föreslår en icke-angreppspakt.
 * En kallelse med `guarantee` kommer från en garanti, inte en fraktion (`faction` är då tom).
 */
/** En division på järnvägen. */
export interface RailTransit {
  unit: Unit;
  from: ProvinceId;
  to: ProvinceId;
  departTick: number;
  arriveTick: number;
}

/** Evakuering av industri från en provins till en annan (evacuation.ts). */
export interface Evacuation {
  id: string;
  owner: NationTag;
  from: ProvinceId;
  to: ProvinceId;
  /** IC som ännu inte monterats ned. */
  remaining: number;
  /** IC som monteras ned per dag. */
  perDay: number;
  /** Restid i timmar för det nedmonterade. */
  travelHours: number;
  /** Dagar från framkomst till full kapacitet. */
  restartDays: number;
  /** Andel som går förlorad på vägen (sätts vid start efter beredskapen). */
  loss?: number;
  /** Nedmonterade laster: IC (efter förluster), framkomst och hur mycket som redan byggts upp. */
  shipments: { ic: number; arriveTick: number; applied: number }[];
  startTick: number;
}

/** Byggen som underrättelserna gäller (intel.ts): nivåer, och när de senast sågs. */
export interface KnownBuildings {
  fort?: number;
  airBase?: number;
  aa?: number;
  radar?: number;
  /** Tick då byggena senast sågs (saknas i det offentliga läget). */
  tick?: number;
}

export interface DiploRequest {
  id: string;
  kind: "call" | "join" | "invite" | "access" | "pact" | "alliance" | "demand" | "blueprint" | "trade";
  /** Handel mellan spelare: `from` köper (buy) eller säljer `amount` per dag för `price` IC per dag. */
  trade?: { resource: Resource; amount: number; buy: boolean; price: number; payResource?: Resource; payAmount?: number };
  /** Be om ritning: tekniken `from` vill ha av `to`. */
  tech?: string;
  /** Krav på territorium: provinserna `to` ska lämna till `from`. */
  provinces?: ProvinceId[];
  guarantee?: boolean;
  from: NationTag;
  to: NationTag;
  faction: string;
  enemy?: NationTag;
  defensive?: boolean;
  createdTick: number;
  /** Obesvarad efter denna tick = avböjd. */
  expiresTick: number;
}

// --- Events -----------------------------------------------------------------

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { date_after: string }
  | { flag: string }
  | { controls: { nation: NationTag; province: ProvinceId } }
  | { at_war: { a: NationTag; b: NationTag } }
  | { event_fired: string }
  | { in_faction: { nation: NationTag; faction: string } }
  /** Neutraliteten är högst `max`. */
  | { neutrality_below: { nation: NationTag; max: number } }
  | { date_before: string }
  /** Huvudstaden kontrolleras av någon annan. */
  | { capital_lost: { nation: NationTag } }
  /** Nationen kontrollerar mindre än `share` av värdet av sitt land (kapitulationens mått). */
  | { territory_below: { nation: NationTag; share: number } }
  /** Minst `share` av nationens kärnprovinser (utan kolonier) hålls av fiender. */
  | { homeland_lost: { nation: NationTag; share: number } }
  /** a har färre än `ratio` × b:s divisioner. */
  | { army_ratio_below: { a: NationTag; b: NationTag; ratio: number } }
  /** Nationen är nära kapitulation: högst `margin` (standard 0,15) över sin kapitulationsgräns (peace.ts: willingToConcede). */
  | { near_capitulation: { nation: NationTag; margin?: number } }
  | { capitulated: { nation: NationTag } }
  /** Nationen finns: äger land, har inte kapitulerat och är inte vilande. */
  | { exists: { nation: NationTag } }
  | { at_war_any: { nation: NationTag } }
  | { at_peace: { nation: NationTag } }
  /** Nationen är inte lydstat: herren bestämmer dess krig och fred. */
  | { independent: { nation: NationTag } }
  /** Inga särskilda fredsvillkor (Nation.peaceRule) hindrar fred mellan nationerna. */
  | { may_make_peace: { nation: NationTag; with: NationTag } }
  /** Kontrollerar alla provinserna (eller minst `min` av dem). */
  | { controls_all: { nation: NationTag; provinces: ProvinceId[] } }
  | { controls_count: { nation: NationTag; provinces: ProvinceId[]; min: number } }
  /** Valet i ett avgjort event (för en viss nation, annars någon). */
  | { event_option: { event: string; option: string; nation?: NationTag } }
  | { dissent_above: { nation: NationTag; value: number } }
  | { relation_above: { a: NationTag; b: NationTag; value: number } }
  | { relation_below: { a: NationTag; b: NationTag; value: number } }
  /** Fiendens trupper står i eller intill nationens egna kärnprovinser. */
  | { enemy_near: { nation: NationTag } }
  /** Krigspoängen för `a` mot `b` (peace.ts) är under eller över ett värde. */
  | { war_score: { a: NationTag; b: NationTag; below?: number; above?: number } }
  | { researched: { nation: NationTag; tech: string } }
  /** En av nationens arméer har kapitulerat i en ficka inom `days` dagar. */
  | { army_surrendered: { nation: NationTag; days: number } }
  /** Grundindustrin (stormakt: t.ex. 40). */
  | { ic_above: { nation: NationTag; value: number } }
  | { in_any_faction: { nation: NationTag } }
  | { faction_leader: { nation: NationTag } }
  /** Statsskicket är ett av de angivna (policy.ts). */
  | { government_is: { nation: NationTag; types: string[] } }
  /** Kriget mellan a och b har pågått minst `days` dagar. */
  | { at_war_days: { a: NationTag; b: NationTag; days: number } }
  /** Ett reglage står på minst `value` (policy.ts, t.ex. free_market 3 = planekonomi). */
  | { policy_above: { nation: NationTag; slider: PolicySlider; value: number } };

export type Effect =
  | { set_flag: string }
  | { declare_war: { attacker: NationTag; defender: NationTag; no_calls?: boolean } }
  | { transfer_province: { province: ProvinceId; to: NationTag } }
  | { annex: { nation: NationTag; by: NationTag } }
  | { fire_event: string }
  /** Häver AI-återhållsamheten (aiHold) för `nation` mot `against`. */
  | { allow_offensive: { nation: NationTag; against: NationTag } }
  /** Lägger till AI-återhållsamhet (aiHold). */
  | { hold_offensive: { nation: NationTag; against: NationTag; firm?: boolean; defensive?: boolean } }
  /** Byter mobiliseringslag (se manpower.ts). */
  | { set_mobilization: { nation: NationTag; law: MobilizationLaw } }
  /** Ökar kapaciteten för syntetbränsle (olja per dag). */
  | { add_synthetic_oil: { nation: NationTag; amount: number } }
  /** Ökar kapaciteten för syntetiska strategiska material (per dag). */
  | { add_synthetic_rare: { nation: NationTag; amount: number } }
  /** Nationen går med i fraktionen (lämnar ev. sin gamla), utan neutralitetskrav. */
  | { join_faction: { nation: NationTag; faction: string } }
  | { leave_faction: { nation: NationTag } }
  /** Sätter neutraliteten (0–100). */
  | { set_neutrality: { nation: NationTag; value: number } }
  | { policy: { nation: NationTag; slider: PolicySlider; amount: number } }
  /** Ändrar neutraliteten (negativt = mindre neutral). */
  | { add_neutrality: { nation: NationTag; amount: number } }
  /** Ger `nation` en krigsorsak mot `against`. */
  | { casus_belli: { nation: NationTag; against: NationTag } }
  | { non_aggression_pact: { a: NationTag; b: NationTag } }
  /** Säger upp pakten direkt (utan 30 dagars uppsägning). */
  | { end_pact: { a: NationTag; b: NationTag } }
  | { guarantee: { guarantor: NationTag; target: NationTag } }
  | { end_guarantee: { guarantor: NationTag; target: NationTag } }
  | { add_dissent: { nation: NationTag; amount: number } }
  | { relations: { a: NationTag; b: NationTag; amount: number } }
  /** Flera provinser byter ägare i ett steg (Sudetenland, södra Slovakien). */
  | { transfer_provinces: { provinces: ProvinceId[]; to: NationTag } }
  /** En vilande nation uppstår med provinserna (Slovakien 1939). */
  | { release_nation: { nation: NationTag; provinces: ProvinceId[] } }
  /**
   * Inbördeskrig: den vilande nationen `rebel` tar provinserna och en andel (`units`, 0–1) av
   * `from`s förband i dem, och de två hamnar i krig.
   */
  /** loyal_strength: den gamla statens förband som stannar kvar får så här stor del av sin styrka (armén splittras). */
  | { civil_war: { rebel: NationTag; from: NationTag; provinces: ProvinceId[]; units?: number; loyal_strength?: number } }
  | { create_faction: { id: string; name: string; leader: NationTag; members?: NationTag[]; color?: string } }
  /** Frivilliga: `divisions` förband (helst av typerna) från `from` skickas till `to` (Condorlegionen). */
  | { expeditionary: { from: NationTag; to: NationTag; divisions: number; types?: string[] } }
  /** Utrensning: generalerna försvinner; gäller bara den nation eventet är skrivet för. */
  | {
      leaders_purged: {
        nation: NationTag;
        /** Alla (utan count) eller urvalet som lotten drar ur. */
        leaders: string[];
        /** Så många dras med lott ur listan (viktat med weights, standard 1). */
        count?: number;
        weights?: Record<string, number>;
        /** Andel av de utrensade som bara fängslas och kommer tillbaka efter return_days. */
        return_chance?: number;
        return_days?: number;
      };
    }
  /** Vapenstillestånd/separatfred med `with` och dess sida; ockuperat land avträds om cede. */
  /**
   * Vapenstillestånd med demarkationslinje (Vichy): nationen behåller `keep` och kolonierna, resten
   * av hemlandet går till `by` (eller den fiende som håller det). `army` divisioner får stå kvar hemma.
   */
  | { partition: { nation: NationTag; by: NationTag; keep: ProvinceId[]; army?: number } }
  /** Hela hemlandet besätts, förbanden där upplöses, och regeringen fortsätter kriget från kolonierna. */
  | { occupy_homeland: { nation: NationTag; by: NationTag } }
  | { separate_peace: { nation: NationTag; with: NationTag; cede?: boolean } }
  /** Lämnar fraktionen, sluter fred med den nya sidan och går med i `faction` (mot den gamla ledaren). */
  /** Överraskning: förbandens organisation × org, inga bemannade ställningar, långsamma staber i `days` dagar. */
  | { surprise: { nation: NationTag; org: number; days: number } }
  /** En andel av officerskåren försvinner (utrensning). */
  | { officers_lost: { nation: NationTag; share: number } }
  | { switch_side: { nation: NationTag; faction: string } }
  /** Regeringen flyttar: ny huvudstad i bästa egna kontrollerade provinsen. */
  | { move_capital: { nation: NationTag } }
  /** Beställer förband i produktionskön (betalas med IC och arbetskraft som vanligt). */
  | { queue_units: { nation: NationTag; type: string; count: number } }
  /** Exilregering: `host` får en andel av nationens arbetskraft och flottor och dess förband i värdens land. */
  | { exile: { nation: NationTag; host: NationTag; share: number } }
  /** Handelsstopp från `from` till `to` (alla råvaror om resources saknas). */
  | { embargo: { from: NationTag; to: NationTag; resources?: Resource[] } }
  | { end_embargo: { from: NationTag; to: NationTag } }
  /** Lån och arrende: en andel av givarens IC går till mottagaren så länge en handelsväg finns. */
  | { lend_lease: { from: NationTag; to: NationTag; share: number } }
  /** Fartyg av en typ (t.ex. 50 jagare) går från en nation till en annan som en ny flotta. */
  | { transfer_ships: { from: NationTag; to: NationTag; type: string; count: number } }
  | { make_puppet: { nation: NationTag; master: NationTag } }
  /** AI-uppmarsch: nationens AI behandlar gränsen mot `against` som en front redan i fred (ai.ts). */
  | { ai_focus: { nation: NationTag; against: NationTag } }
  /** AI:n rustar för ett planerat krig (bara produktionen; aiproduction.ts). */
  | { ai_plan: { nation: NationTag; against: NationTag } }
  /** Ett evakueringsråd (Sovjet 1941): organisationen gör evakueringen snabbare (evacuation.ts). */
  | { organise_evacuation: { nation: NationTag; speed: number } }
  /** Forskningsbonus för ett område (andel, läggs till nationens). */
  | { research_bonus: { nation: NationTag; area: string; amount: number } }
  /** Tekniker byts: `to` får de av `from`s färdiga tekniker som listas (eller hela området). */
  | { share_techs: { from: NationTag; to: NationTag; techs?: string[]; area?: string } }
  /** Engångstillskott eller -förlust av en råvara i lagret. */
  | { add_resource: { nation: NationTag; resource: Resource; amount: number } }
  | { sea_redeploy: { nation: NationTag; divisions: number; days: number } }
  | { modifier: { nation: NationTag; key: ModifierKey; amount: number; days: number; fade?: boolean; name: string } }
  | { grant_access: { guest: NationTag; host: NationTag } }
  | { revoke_access: { guest: NationTag; host: NationTag } };

export interface EventOption {
  id: string;
  text: string;
  /** Bara för AI-nationer (sidbyten, separatfred: design-events.md § 9.1). */
  ai_only?: boolean;
  /** Alternativet finns bara när villkoret gäller (t.ex. att motparten lämnat dörren öppen). */
  requires?: Condition;
  ai_weight: number;
  historical: boolean;
  effects: Effect[];
}

export interface EventDef {
  id: string;
  title: string;
  description: string;
  /**
   * Nationerna eventet gäller; "*" = alla. I lägesevents står THIS för nationen och ENEMY,
   * ENEMY_LEADER och ALLY_LEADER fylls i när eventet avfyras (events.ts, bindEvent).
   */
  fire_for: NationTag[];
  trigger: Condition;
  /** Avfyras bara för AI-nationer. */
  ai_only?: boolean;
  mean_time_to_happen_days: number;
  options: EventOption[];
}

/** Ett event som väntar på att en spelare ska välja. */
export interface PendingEvent {
  /** Unik nyckel: `${eventId}:${nation}`. */
  key: string;
  eventId: string;
  nation: NationTag;
  firedTick: number;
  /** Efter denna tick väljer AI:n åt spelaren. */
  deadlineTick: number;
  /** Platshållarna i ett lägesevent (THIS, ENEMY …) → nationer. */
  bind?: Record<string, NationTag>;
}

/** Ett fredsförslag som väntar på svar från en mänsklig spelare. */
export interface PeaceOffer {
  id: string;
  from: NationTag;
  to: NationTag;
  /** Provinser som `to` äger och ska lämna över till `from`. */
  demands: ProvinceId[];
  /** Provinser som `from` äger och lämnar över till `to`. */
  concessions: ProvinceId[];
  /** Ledaren sluter fred för hela fraktionen (alla medlemmar i krig med `to`). */
  forFaction?: boolean;
  /** `to` är fraktionsledare: freden gäller hela dess fraktion, och eftergifterna går till den medlem som håller dem. */
  toFaction?: boolean;
  /** `to` blir lydstat (puppet) under `from`. */
  puppet?: boolean;
  createdTick: number;
  /** Obesvarat efter denna tick = avböjt. */
  expiresTick: number;
}

/** En beställning i produktionskön. */
export interface ProductionItem {
  id: string;
  /** Divisionstyp, eller brigadtyp om `attachTo` är satt. */
  type: UnitTypeId;
  /** Brigad som byggs tillsammans med divisionen. */
  brigade?: BrigadeTypeId;
  /** Brigad till en befintlig division: sätts på när den är klar. */
  attachTo?: UnitId;
  /** Provinsbygge (befästning, infrastruktur, industri); `type` är då byggets slag. */
  building?: { kind: BuildingKind; province: ProvinceId };
  /** Investerad IC (IC-dagar). Klar när den når typens kostnad. */
  progress: number;
  /** IC som gick till beställningen senaste dagen (för tidsuppskattning). */
  daily: number;
}

/** Provinsbyggen i produktionskön. */
export type BuildingKind = "fort" | "infra" | "industry" | "airbase" | "aa" | "radar" | "port";

/** Råvaror: kol (energi), malm (metall), olja och strategiska material. Se resources.ts. */
export type Resource = "coal" | "ore" | "oil" | "rare" | "food";

/** Handelsavtal: en råvara per dag från exportör till importör, betalt i IC per dag. */
export interface Trade {
  id: string;
  exporter: NationTag;
  importer: NationTag;
  resource: Resource;
  /** Enheter per dag. */
  amount: number;
  /** IC per dag som importören betalar (0 vid byteshandel). */
  price: number;
  /** Byteshandel: importören betalar med en annan råvara, så här mycket per dag. */
  payResource?: Resource;
  payAmount?: number;
  /** Tick då avtalet slöts. */
  since: number;
  /** Levererat senaste dagen. */
  delivered?: number;
  /** Sjö- eller landväg senaste dagen, och förlorat till fientliga rädare (andel). */
  route?: "sea" | "land";
  lost?: number;
}

/** Mobiliseringslag: hur stor del av befolkningen som blir rekryter. Se manpower.ts. */
export type MobilizationLaw = "volunteer" | "limited" | "extensive" | "total";

export type TrainingLevel = "rushed" | "short" | "full" | "thorough";

export type OccupationPolicy = "cooperation" | "administration" | "exploitation";

export interface NationEconomy {
  queue: ProductionItem[];
  /** Arbetskraftspool i tusental man. */
  manpower?: number;
  /** Rekryter per dag (tusental) senaste dagen. */
  manpowerGrowth?: number;
  mobilization?: MobilizationLaw;
  /** Andel av påfyllningen som arbetskraften räckte till senaste dagen (0–1). */
  manpowerFunding?: number;
  /** Förnödenhetslager (1 IC under en dag tillverkar 1 förnödenhet). */
  /** IC till uppgraderingar senaste dagen och antal enheter som väntar på uppgradering. */
  upgradeIc?: number;
  /** AI: nödläge med fienden i hemlandet (aiproduction.ts); uppgraderingar väntar då. */
  aiEmergency?: boolean;
  upgradeWaiting?: number;
  supplies?: number;
  /** Lagermål i dagars förbrukning; IC går till förnödenheter tills målet nås. */
  supplyTargetDays?: number;
  /** Tillverkade, förbrukade (trupper) och till påfyllning använda förnödenheter senaste dagen. */
  supplyProduced?: number;
  supplyUsed?: number;
  /** Andel av truppernas behov som lagret räckte till senaste dagen (0–1). */
  supplyFactor?: number;
  /** Råvarulager, produktion och förbrukning senaste dagen. */
  stock?: Partial<Record<Resource, number>>;
  resProduced?: Record<Resource, number>;
  resUsed?: Record<Resource, number>;
  /** Oljebehov senaste dagen. */
  oilNeed?: number;
  /** Civil oljeförbrukning per IC och dag i fred, och dagens civila behov (resources.ts). */
  civilOil?: number;
  oilCivil?: number;
  /** Livsmedelsbehov senaste dagen (befolkning i miljoner) och andelen som räckte (0–1). */
  foodNeed?: number;
  foodFactor?: number;
  /** Missnöje 0–100 och vad som drev det senaste dagen (per dag, dissent.ts). */
  dissent?: number;
  dissentDrivers?: Record<string, number>;
  /** Andel av IC till konsumtionsvaror som spelaren valt; IC till dem och kravet senaste dagen. */
  consumerShare?: number;
  /**
   * Krigsekonomi 0–1 (dissent.ts): hur långt ekonomin ställts om från civil till krigsproduktion.
   * Konsumtionskravet går från fredens till krigets nivå med den. Stiger i krig, i fred mot
   * nationens fredsnivå (scenariot och modifierare).
   */
  warEconomy?: number;
  /** Fredsnivån för krigsekonomin (scenariot; modifieraren warEconomy läggs till). */
  warEconomyBase?: number;
  /** Officerskåren i tusental, och behovet (officers.ts). Saknas i lägen utan scenariodata. */
  officers?: number;
  officerNeed?: number;
  /** Reservofficerare i tusental: kallas in i ett stort krig när kåren inte räcker. */
  officerReserve?: number;
  /** Kårens största storlek hittills (skolorna finns kvar även när fältarmén går under). */
  officerPeak?: number;
  /** Vapenförråden i IC-dagar: äldre gevär, kanoner och utrustning för nya infanteridivisioner i ett stort krig (depots.ts). */
  depots?: number;
  /** Utbildningstiden för nya soldater, ersättare, flygare och officerare. */
  trainingLevel?: TrainingLevel;
  /** Hur ockuperat och annekterat land styrs, och när det senast ändrades (occupation.ts). */
  occupation?: OccupationPolicy;
  occupationSince?: number;
  /** Staberna är överraskade till denna tick. */
  surprisedUntil?: number;
  /** Serieproduktion: vana 0–1 per slag (infantry, vehicles, aircraft, ships; serial.ts). */
  serial?: Partial<Record<"infantry" | "vehicles" | "aircraft" | "ships" | "supplies", number>>;
  consumerGoods?: number;
  consumerNeed?: number;
  /** Bokföring för missnöjet: förlorade divisioner i dag, segrar, landets värde och huvudstaden i går. */
  divisionsLost?: number;
  victories?: number;
  landScore?: number;
  /** Landstigningsfarkoster i bruk: ticken då var och en är ledig igen (landing.ts). */
  landingUse?: number[];
  conquestScore?: number;
  /** Användbar andel av IC efter råvarutillgången (0,25–1). */
  industryFactor?: number;
  /** Andel av förbandens oljebehov som lagret räckte till (0–1). */
  oilFactor?: number;
  /** Kapacitet för syntetbränsle (olja per dag) och vad som tillverkades senaste dagen. */
  syntheticOil?: number;
  /** Kapacitet för syntetiska strategiska material (Buna m.m.) per dag, och senaste dagens tillverkning. */
  syntheticRare?: number;
  synthRareProduced?: number;
  synthProduced?: number;
  /** IC före råvarubrist (efter mobilisering). */
  icBase?: number;
  /** Total industrikapacitet. */
  ic: number;
  /**
   * Senaste dagen: förnödenheter som gick till påfyllning (reinforce), och IC som gick till
   * produktion respektive inte användes. IC till förnödenheter är `supplyProduced`.
   */
  reinforce: number;
  production: number;
  unused: number;
  /** Andel av påfyllningsbehovet som finansierades (0–1). */
  reinforceFunding: number;
  nextItem: number;
  /** Antal byggda divisioner per typ (för numrering). */
  built: Record<UnitTypeId, number>;
  /** Förband vid start och producerade sedan dess, per typ av division, flottilj och fartyg (tally.ts). */
  startForces?: Record<string, number>;
  produced?: Record<string, number>;
  /** Divisioner som gått under i misslyckade landstigningar sedan i går (dissent.ts). */
  landingsLost?: number;
  /** Samlingsplats: nya divisioner åker tåg hit från provinsen där de sattes upp (production.ts). */
  rallyPoint?: ProvinceId;
  /** Antal divisioner som satts upp per provins (fördelar uppsättningen efter befolkning). */
  raised?: Record<ProvinceId, number>;
  /** Bara i en spelares vy: ekonomin är dold (främmande nation, intel.ts); bara IC och mobilisering är kända. */
  hidden?: boolean;
}

export interface GameSettings {
  /** "Historisk AI": AI-nationer väljer alltid det historiska alternativet i events. */
  historicalAI: boolean;
}

/** En havszon (se naval.ts). Hålls skild från provinserna, som alla är land. */
export interface SeaZone {
  id: ProvinceId;
  name: string;
  /** Angränsande havszoner. */
  neighbors: ProvinceId[];
  /** Angränsande kustprovinser. */
  coasts: ProvinceId[];
  x: number;
  y: number;
  lon?: number;
  lat?: number;
}

/** Fartygstypens roll (styr symbol, strid och vad den kan göra). */
export type ShipRole = "capital" | "carrier" | "cruiser" | "screen" | "submarine" | "transport";

export type AirRole = "fighter" | "heavy_fighter" | "cas" | "tactical" | "strategic" | "naval_bomber" | "transport";

/** En flygplanstyp (flottilj), från air_types.json. */
export interface AirType {
  id: string;
  name: string;
  /** Kort beteckning på countern, t.ex. FTR. */
  short: string;
  role: AirRole;
  /** Mot andra plan. */
  airAttack: number;
  /** Mot mjuka och hårda markmål. */
  softAttack: number;
  hardAttack: number;
  /** Mot fartyg. */
  navalAttack: number;
  /** Mot industri och infrastruktur. */
  strategicAttack: number;
  /** Mot plan respektive luftvärn. */
  airDefense: number;
  surfaceDefense: number;
  /** km/h och km (räckvidd från basen). */
  speed: number;
  range: number;
  maxOrg: number;
  cost: number;
  buildDays: number;
  manpower: number;
  /** Olja per insatsdag. */
  oilUse: number;
  /** Transportplan: last (senare fallskärmsjägare). */
  capacity?: number;
  requires?: string;
}

/** En flygflottilj (t.ex. JG 26 eller No. 11 Group): en enhet på en flygbas. */
export interface Wing {
  id: string;
  owner: NationTag;
  name: string;
  type: string;
  /** Flygbasen (provins) flottiljen står på. */
  base: ProvinceId;
  strength: number;
  org: number;
  experience?: number;
  /** Ombasering pågår: ny bas och när den är framme. */
  rebase?: { to: ProvinceId; arriveTick: number };
  /** Pågående uppdrag mot en provins eller havszon, till och med endTick. */
  mission?: { type: AirMissionType; target: ProvinceId; endTick: number };
  /** Modellnivå (generation); saknas = nationens nuvarande. */
  model?: number;
  /** Uppgradering till nationens senaste modell, 0–1. */
  upgrade?: number;
  /** Bara i spelarens vy av en främmande flottilj: underrättelsenivån (intel.ts). */
  seen?: 2 | 3;
  /** Flygkommandot flottiljen hör till (aircommands.ts). */
  command?: string;
}

export type AirMissionType =
  | "air_superiority"
  | "intercept"
  | "escort"
  | "ground_support"
  | "interdiction"
  | "strategic_bombing"
  | "airbase_strike"
  | "naval_strike";

/** En luftstrid (eller luftvärnseld) över en provins/havszon under ett insatspass. */
export interface AirCombat {
  tick: number;
  place: ProvinceId;
  /** Flottiljerna per sida: id, namn, ägare, typ och förlust (styrka) i striden. */
  sides: { tag: NationTag; wings: { id: string; name: string; owner: NationTag; type: string; loss: number; shotDown?: boolean }[] }[];
  /** Skada från luftvärn och fartygens luftvärn (styrka). */
  aa?: number;
  /** Bombarnas verkan på platsen under passet: uppdrag, nation och en kort beskrivning på engelska. */
  strikes?: { tag: NationTag; wing: string; mission: AirMissionType; text: string }[];
}

/** En fartygstyp (flottilj), från ship_types.json. */
export interface ShipType {
  id: string;
  name: string;
  /** Kort beteckning på countern, t.ex. BB, CV, DD. */
  short: string;
  role: ShipRole;
  /** Anfall mot ytfartyg. */
  seaAttack: number;
  /** Anfall mot ubåtar. */
  subAttack: number;
  /** Anfall mot konvojer (räder). */
  convoyAttack: number;
  /** Kustbombardemang. */
  shoreBombard: number;
  /** Luftvärn (anfall mot flyg). */
  airAttack: number;
  /** Försvar mot sjöanfall. */
  seaDefense: number;
  /** Försvar mot flyganfall. */
  airDefense: number;
  /** Förmåga att upptäcka andra fartyg. */
  detection: number;
  /** Hur lätt flottiljen upptäcks. */
  visibility: number;
  /** Fart i km/h. */
  speed: number;
  /** Räckvidd från basen i km. */
  range: number;
  maxOrg: number;
  /** Pris i IC-dagar och minsta byggtid i dagar. */
  cost: number;
  buildDays: number;
  /** Arbetskraft i tusental. */
  manpower: number;
  /** Olja per dag under gång (hälften till sjöss stillastående, inget i hamn). */
  oilUse: number;
  /** Divisioner som kan transporteras (trupptransport). */
  capacity?: number;
  /** Teknik som krävs för att bygga typen. */
  requires?: string;
}

/** En flottilj (ett fartyg eller en grupp små fartyg) i en flotta. */
export interface Ship {
  id: string;
  type: string;
  name: string;
  /** Ägaren (samma som flottans; sätts i tick om den saknas). */
  owner?: NationTag;
  /** Modellnivå (generation) som fartyget byggdes med; saknas = nationens nuvarande. */
  model?: number;
  /** Styrka 0–100. */
  strength: number;
  org: number;
  experience?: number;
}

/** Flottans uppdrag (används av sjöslag och konvojer i senare steg). */
export type FleetMission = "patrol" | "raid" | "escort" | "port";

/** En flotta: flottiljer som rör sig tillsammans mellan havszoner och hamnar. */
export interface Fleet {
  id: string;
  owner: NationTag;
  name: string;
  /** Havszon, eller provins med marinbas när flottan ligger i hamn. */
  location: ProvinceId;
  /** Marinbasen flottan hör till (räckvidden räknas därifrån). */
  base: ProvinceId;
  /** Återstående väg (havszoner och hamnar), exklusive nuvarande plats. */
  path: ProvinceId[];
  progress: number;
  mission: FleetMission;
  ships: Ship[];
  /** Drar sig tillbaka mot basen efter ett sjöslag; deltar inte i nya slag förrän i hamn. */
  retreating?: boolean;
  /** Divisioner ombord (hela enheterna; de finns inte i state.units under tiden). */
  cargo?: Unit[];
  /** Bara i spelarens vy av en främmande flotta: underrättelsenivån (intel.ts). */
  seen?: 2 | 3;
  /** Amiralen som leder flottan (admirals.ts). */
  admiral?: string;
}

/** Närvaro, räder och eskort per havszon och nation (se seacontrol.ts). Räknas om dagligen. */
export type SeaControl = Record<ProvinceId, { power?: Record<NationTag, number>; raid?: Record<NationTag, number>; escort?: Record<NationTag, number> }>;

/** Ett pågående sjöslag i en havszon (se seabattle.ts). Sidorna räknas fram varje timme. */
export interface SeaBattle {
  zone: ProvinceId;
  /** Nationen som upptäckte och anföll, och nationen den anföll. */
  attacker: NationTag;
  defender: NationTag;
  startedTick: number;
  /** Sänkta flottiljer hittills (namn), per sida. */
  sunk: { attackers: string[]; defenders: string[] };
  /** Senaste timmens eld per sida. */
  fire: { attackers: number; defenders: number };
}

/** Inrikespolitikens reglage (policy.ts). */
/** En AI-sjöoperation (amphibai.ts): överskeppning till en hamn eller landstigning på en kust. */
export interface SeaOp {
  id: string;
  nation: NationTag;
  fleet: string;
  kind: "ferry" | "invade";
  /** Hamnen där divisionerna lastas. */
  port: ProvinceId;
  /** Målhamnen (ferry) eller kustprovinsen (invade). */
  target: ProvinceId;
  /** Havszonen landstigningen sker från (invade). */
  zone?: ProvinceId;
  /** Lastning från en strand utan hamn: havszonen flottan hämtar i (port är då kustprovinsen). */
  pickup?: ProvinceId;
  units: UnitId[];
  stage: "gather" | "sail" | "land" | "return";
  since: number;
}

/** Upprustningsmål: antal divisioner och flygflottiljer vid datumet `by` (rearmament.ts). */
export interface Rearmament {
  divisions: number;
  wings?: number;
  by: string;
  /** Antalet vid start (sätts första gången målet räknas). */
  start?: { divisions: number; wings: number; tick: number };
}

/** Vad en nationsmodifierare påverkar (modifiers.ts). */
export type ModifierKey = "landCombat" | "orgRecovery" | "industry" | "research" | "manpower" | "buildCost" | "consumerDemand" | "warEconomy" | "warEconomyRate";

/** Tidsbegränsad verkan på en nation, t.ex. Röda arméns kris efter utrensningarna. */
export interface NationModifier {
  nation: NationTag;
  key: ModifierKey;
  /** Andel (−0,2 = −20 %); för consumerDemand andel av IC som läggs till kravet. */
  amount: number;
  start: number;
  until: number;
  /** Avtar linjärt till noll vid `until`. */
  fade?: boolean;
  /** Namn för gränssnittet (engelska), t.ex. "The Red Army after the purges". */
  name: string;
}

export type PolicySlider = "democratic" | "political_left" | "hawk_dove" | "interventionism" | "free_market" | "standing_army";
/** Reglagen −5 … +5 och när de får ändras nästa gång (tick). */
export type Policy = Record<PolicySlider, number> & { next?: number };

/** Nationella modellnamn: typ -> modellteknik -> nation -> namn; `sources` lånar en annan nations namn. */
export interface ModelNames {
  sources: Record<NationTag, NationTag>;
  names: Record<string, Record<string, Record<NationTag, string>>>;
}

/** Egenskaper hos en general (se leaders.ts). */
export type LeaderTrait =
  | "panzer_leader"
  | "offensive_doctrine"
  | "defensive_doctrine"
  | "mountaineer"
  | "organiser"
  | "winter_specialist"
  | "night_fighter"
  // Amiraler (admirals.ts)
  | "carrier_admiral"
  | "gunnery"
  | "night_action"
  | "sea_wolf"
  | "escort_commander"
  | "spotter"
  | "amphibious"
  // Flygbefälhavare (aircommands.ts)
  | "fighter_tactics"
  | "close_support"
  | "strategic_bombing"
  | "naval_strike"
  | "night_operations"
  | "air_defence";

/** Varför en befälhavare lämnar tjänsten (leaders.ts leaderAvailable). */
export type LeaderExit = "died" | "fell" | "dismissed" | "captured";
/** En period i tjänst: från och med `from`, till `until` (ISO-datum). */
export interface LeaderPeriod {
  from?: string;
  until?: string;
  reason?: LeaderExit;
}

/** En general. Statisk data från leaders.yaml; uppdraget ligger på armén (Army.leader). */
export interface Leader {
  id: string;
  nation: NationTag;
  name: string;
  /** 0 = divisionschef, 1 = kårchef, 2 = armébefälhavare, 3 = armégruppsbefälhavare (styr befälsgränsen). */
  rank: 0 | 1 | 2 | 3;
  /** Skicklighet 1–5. */
  skill: number;
  traits: LeaderTrait[];
  /** Tillgänglig från detta datum (ISO), t.ex. när generalen fick ett högre befäl. */
  from?: string;
  /** Tjänsteperioder (ersätter `from` när de finns), t.ex. Guderian avsatt 1941 och tillbaka 1943. */
  periods?: LeaderPeriod[];
  /** Historiska befordringar: graden gäller från datumet. */
  promotions?: { rank: 0 | 1 | 2 | 3; date: string }[];
  /** Tillfångatagen i spelet (inringad armé förintad; leaders.ts). */
  captured?: boolean;
  /** Vapenslag: armén (standard), flottan (amiraler, admirals.ts) eller flyget. */
  service?: "army" | "navy" | "air";
  // --- I spelet (command.ts) ---
  /** Utnämnd under spelet (commanders.ts), inte en historisk person. */
  commissioned?: boolean;
  /** Erfarenhet av strider; vid trösklar stiger skickligheten (högst två steg). */
  xp?: number;
  /** Skicklighetssteg vunna av erfarenhet. */
  skillGained?: number;
  /** Erfarenhet som gått åt till befordringar. */
  xpSpent?: number;
  /** Grader vunna i spelet (befordran eller kris), utöver de historiska. */
  rankBonus?: number;
  /** Avsatt av spelaren: tillbaka denna tick. */
  relievedUntil?: number;
  /** Stupad i spelet. */
  killed?: boolean;
  /** Utrensad (event, t.ex. Stalins utrensningar). */
  purged?: boolean;
  /** Fängslad men frigiven denna tick (utrensad med återkomst). */
  purgedUntil?: number;
  /** Historiska avsättningar (periodens `until`) som spelaren har godtagit eller som redan frågats om. */
  dismissalsDone?: string[];
  /** Behölls mot ledningens vilja: nästa motgång ger avsättningen utan val. */
  outOfFavour?: boolean;
}

export type CrisisKind = "dismissal" | "encircled" | "failedOffensive" | "victory";
export type CrisisOption = "dismiss" | "keep" | "hold" | "fieldMarshal" | "breakout" | "relieve" | "chance" | "promote" | "decorate";

/** En fråga om en befälhavare (command.ts): historisk avsättning eller kris, med val. */
export interface CommandCrisis {
  id: string;
  nation: NationTag;
  kind: CrisisKind;
  leader: string;
  /** Armén, flottan eller flygkommandot han leder. */
  formation: string;
  /** Platsen (provins) det gäller, om någon. */
  place?: ProvinceId;
  title: string;
  text: string;
  options: CrisisOption[];
  /** Historisk avsättning: periodens slutdatum (ISO). */
  date?: string;
  firedTick: number;
  deadlineTick: number;
}

/** Ett flygkommando (Luftflotte, RAF Command, Air Army): namngiven grupp flygflottiljer, ev. med en befälhavare. */
export interface AirCommand {
  id: string;
  owner: NationTag;
  name: string;
  leader?: string;
}

/** En armé eller kampgrupp: namngiven grupp divisioner, ev. med en general. */
export interface Army {
  id: string;
  owner: NationTag;
  name: string;
  leader?: string;
  /** Kriser och erfarenhet (command.ts): dagar avskuren, håll ut-order, utbrytning, offensiv och seger. */
  cutOffDays?: number;
  hold?: { until: number; promoted?: boolean };
  breakoutUntil?: number;
  offensive?: { since: number; strength: number; lastAttack: number; gained?: boolean };
  /** Ticks då fiendedivisioner förintades i arméns anfall (för krisen Stor seger). */
  kills?: number[];
  /** Senaste krisen per slag (tick), så att samma kris inte kommer tätt. */
  lastCrisis?: Partial<Record<CrisisKind, number>>;
  /** Divisionerna (förstörda tas bort en gång per dag). */
  units: UnitId[];
}

/** Observation på nivå 1 (intel.ts): något av nationen finns på platsen, men inte vad. Bara i spelarens vy. */
export interface Sighting {
  place: ProvinceId;
  owner: NationTag;
  kind: "land" | "sea" | "air";
  /** Ungefärlig storlek: "few" (1–3) eller "many". */
  size: "few" | "many";
}

export interface GameState {
  /** Statistik över tid för statistikfönstret (history.ts). */
  history?: HistoryPoint[];
  /** Bara i spelarens vy: observationer av främmande trupper som inte identifierats (krigsdimma). */
  sightings?: Sighting[];
  /** Vädret per väderregion (weather.ts). Sätts första timmen. */
  weather?: Record<string, RegionWeather>;
  /** Antal spelade timmar sedan scenariots start. 1 tick = 1 timme. */
  tick: number;
  /** ISO-datum för scenariots start, t.ex. "1939-09-01". */
  startDate: string;
  rngState: number;
  /** Kartans skala, för att räkna avstånd mellan provinser. */
  kmPerPixel: number;
  provinces: Record<ProvinceId, Province>;
  nations: Record<NationTag, Nation>;
  unitTypes: Record<UnitTypeId, UnitType>;
  brigadeTypes?: Record<BrigadeTypeId, BrigadeType>;
  /** Teknikträdet (se research.ts). */
  technologies?: Record<string, Technology>;
  /** Nationella modellnamn (model_names.yaml, se research.ts modelLabel). */
  modelNames?: ModelNames;
  /** Inrikespolitikens reglage per nation (policy.ts). */
  policies?: Record<NationTag, Policy>;
  /** Forskning per nation. */
  research?: Record<NationTag, NationResearch>;
  units: Record<UnitId, Unit>;
  /** Pågående krig som sorterade par [a, b] där a < b. */
  wars: [NationTag, NationTag][];
  /** "A-B" (sorterat) → tick då kriget började. */
  warStart: Record<string, number>;
  /**
   * Militär passage som par [gäst, värd]: gästen får gå in i och försörjas genom
   * provinser som värden kontrollerar (t.ex. Kwantungarmén i Manchukuo). Från scenariot,
   * förfrågningar och events; värden kan dra tillbaka den.
   */
  access?: [NationTag, NationTag][];
  /** Historisk AI-återhållsamhet (gäller bara med historisk AI), se AIHold. */
  aiHold?: AIHold[];
  /** Fraktioner (Axis, Allies, Comintern …), se factions.ts. */
  factions?: Faction[];
  /** Neutralitet 0–100 per nation; styr krigsförklaringar och fraktionsmedlemskap. */
  neutrality?: Record<NationTag, number>;
  /** Fraktion som en nation lutar åt (styr AI:ns svar på inbjudningar). */
  lean?: Record<NationTag, string>;
  /** Krigsorsaker från events: [innehavare, mål]. Tillåter krigsförklaring trots hög neutralitet. */
  casusBelli?: [NationTag, NationTag][];
  /** Icke-angreppspakter (se factions.ts). */
  pacts?: Pact[];
  /** Garantier av självständighet: [garantimakt, garanterad]. */
  guarantees?: [NationTag, NationTag][];
  /** Relation −200 … +200 per par, nyckel "A|B" (sorterat); se relations.ts. */
  relations?: Record<string, number>;
  /** Aggressivitet (belligerence) 0–100 per nation. */
  belligerence?: Record<NationTag, number>;
  /** Diplomatiska poäng per nation. */
  diploPoints?: Record<NationTag, number>;
  /** Väntan: nyckel "från|till" → tick då man får kontakta landet igen. */
  diploCooldown?: Record<string, number>;
  /** Diplomatiska förfrågningar som väntar på svar från en människa. */
  diploRequests?: DiploRequest[];
  nextDiplo?: number;
  /**
   * Byggen som var kända av alla vid scenariots start (befästningar och flygbaser; intel.ts).
   * Radar och luftvärn är aldrig offentliga.
   */
  publicBuildings?: Record<ProvinceId, KnownBuildings>;
  /** Senast kända byggen i främmande provinser, per spelad nation (bara där de skiljer sig från det offentliga). */
  knownBuildings?: Record<NationTag, Record<ProvinceId, KnownBuildings>>;
  /** Divisioner på järnvägen (borta från kartan tills de kommer fram; railway.ts). */
  railTransit?: Record<UnitId, RailTransit>;
  /** Spårbyte i provinser med fel spårvidd för den som håller dem: vem och hur långt (0–1). */
  regauge?: Record<ProvinceId, { by: NationTag; progress: number }>;
  /** Bara i en spelares vy: vad AI-nationer kan sälja och vill köpa per dag (trade.ts: marketOf). */
  market?: Record<NationTag, Partial<Record<Resource, { sell: number; want: number }>>>;
  /** Pågående evakueringar av industri (evacuation.ts). */
  evacuations?: Evacuation[];
  /** Militär kontroll: AI-nation → den som styr dess divisioner, flottor och flyg (cooperation.ts). */
  militaryControl?: Record<NationTag, NationTag>;
  /** Lydstater: lydstat → herre (se puppets.ts). */
  puppets?: Record<NationTag, NationTag>;
  /** Pågående strider, per provins. */
  battles: Record<ProvinceId, Battle>;
  /** Alla events i scenariot (statiskt). */
  events: EventDef[];
  /** Globala flaggor som events sätter och läser. */
  flags: Record<string, boolean>;
  /** Events som redan har avfyrats, nyckel `${eventId}:${nation}` → tick. */
  firedEvents: Record<string, number>;
  /** Valet i varje avgjort event: "eventId:nation" → alternativ (villkoret event_option). */
  eventChoices?: Record<string, string>;
  /** Ö-nationernas hemmaförsvar i antal divisioner (amphibai.ts). */
  homeGuard?: Record<NationTag, number>;
  /** Tick då en ledig transportflotta tidigast planerar en sjöoperation igen (amphibai.ts). */
  seaOpRetry?: Record<string, number>;
  /** AI:ns sjöoperationer (amphibai.ts). */
  seaOps?: SeaOp[];
  nextSeaOp?: number;
  /** AI-uppmarsch mot en nation man ännu inte är i krig med (events: ai_focus; ai.ts). */
  aiFocus?: { nation: NationTag; against: NationTag }[];
  /** Planerat krig som AI:n rustar för (events: ai_plan; aiproduction.ts). */
  aiPlan?: { nation: NationTag; against: NationTag }[];
  /** Inbördeskrig (rebell, gammal stat): slutar bara med kapitulation (peace.ts). */
  civilWars?: [NationTag, NationTag][];
  /** Handelsstopp (trade.ts). */
  embargoes?: { from: NationTag; to: NationTag; resources?: Resource[] }[];
  /** Lån och arrende (trade.ts): andel av givarens IC per dag. */
  lendLease?: { from: NationTag; to: NationTag; share: number; delivered?: number }[];
  /** Arméer som kapitulerat i en ficka: nation → ticks (command.ts; villkoret army_surrendered). */
  surrenders?: Record<NationTag, number[]>;
  /** Upprustning i fred för AI med historisk AI (rearmament.ts): mål per nation. */
  rearmament?: Record<NationTag, Rearmament>;
  /** Tidsbegränsade nationsmodifierare från events (modifiers.ts). */
  modifiers?: NationModifier[];
  pendingEvents: PendingEvent[];
  /** Nationer som spelas av människor just nu (sätts av servern). Övriga väljer via AI. */
  humanNations: NationTag[];
  /** Nationer som är ute ur spelet (kapitulerat eller annekterats). */
  capitulated: NationTag[];
  /** Fredsförslag som väntar på svar. */
  peaceOffers: PeaceOffer[];
  /** "FRÅN>TILL" → tick då FRÅN får föreslå fred till TILL igen (efter ett avslag). */
  peaceCooldowns: Record<string, number>;
  /** Handelsavtal (se trade.ts). */
  trades?: Trade[];
  nextTrade?: number;
  /** Gamla blockadmodellen (före flottan steg 3). Används inte längre; blockad följer nu sjöherraväldet. */
  navalPowers?: NationTag[];
  /** Försörjningsnivå 0–1 per nation och kontrollerad provins (räknas om varje timme). */
  supply: Record<NationTag, Record<ProvinceId, number>>;
  /** Ekonomi och produktion per nation. */
  economy: Record<NationTag, NationEconomy>;
  settings: GameSettings;
  nextUnitSeq: number;
  /** Generaler (statiskt, från leaders.yaml). */
  leaders?: Record<string, Leader>;
  /** Arméer och kampgrupper (se leaders.ts). */
  armies?: Record<string, Army>;
  /** Flygkommandon; flottiljernas tillhörighet står på Wing.command. */
  airCommands?: Record<string, AirCommand>;
  /** Löpnummer för befälhavare som utnämns i spelet. */
  nextLeader?: number;
  nextArmy?: number;
  nextAirCommand?: number;
  /** Nästa id för en marschgrupp (orders.ts moveGroup). */
  nextMoveGroup?: number;
  /** Frågor om befälhavare som väntar på svar (command.ts). */
  commandCrises?: CommandCrisis[];
  nextCrisis?: number;
  /** Dagliga mätpunkter per nation för motgångar: kontrollerade provinser och förlorade divisioner (senaste 31 dagarna). */
  setbackMarks?: Record<NationTag, { provinces: number; lost: number }[]>;
  /** Förlorade divisioner sedan start per nation (command.ts, för motgångar). */
  divisionsLostTotal?: Record<NationTag, number>;
  /** Havszoner (statiskt, från kartan). */
  seaZones?: Record<ProvinceId, SeaZone>;
  /** Fartygstyper. */
  shipTypes?: Record<string, ShipType>;
  /** Flottor. */
  fleets?: Record<string, Fleet>;
  nextFleetSeq?: number;
  seaBattles?: Record<ProvinceId, SeaBattle>;
  seaControl?: SeaControl;
  /** Flottornas ytstyrka per nation och bas, räknad varje vecka (kontrabandkontrollen, seacontrol.ts). */
  navalReach?: Record<NationTag, Record<ProvinceId, number>>;
  airTypes?: Record<string, AirType>;
  wings?: Record<string, Wing>;
  /** Senaste luftstriderna (högst AIR_LOG_MAX). */
  airLog?: AirCombat[];
  /** Markstöd per provins och nation (eld som läggs till landstriden), satt varje insatspass. */
  airSupport?: Record<ProvinceId, Record<NationTag, number>>;
  /** Förbindelseanfall per provins och nation (andel försörjning som slås ut för fienden), satt varje insatspass. */
  interdiction?: Record<ProvinceId, Record<NationTag, number>>;
  nextWingSeq?: number;
}
