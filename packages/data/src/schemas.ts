import type { Condition as SimCondition } from "@otw/sim";
import { z } from "zod";

const tag = z.string().regex(/^[A-Z]{3}$/, "Nationstaggar är tre versaler, t.ex. GER");
const provinceId = z.string().regex(/^[a-z0-9_]+$/, "Provins-id: gemener, siffror, _");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const terrain = z.enum(["plains", "forest", "hills", "mountain", "marsh", "urban", "desert", "jungle"]);

/** En karta genererad av tools/mapgen (packages/data/maps/<id>/provinces.json). */
const TechAreaSchema = z.enum(["infantry", "armor", "artillery", "naval", "aircraft", "industry", "electronics", "land_doctrine", "naval_doctrine", "air_doctrine", "secret"]);

export const MapSchema = z.object({
  id: z.string(),
  name: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  kmPerPixel: z.number().positive(),
  tileSize: z.number().int().positive(),
  tiles: z.array(
    z.object({ x: z.number(), y: z.number(), file: z.string(), ox: z.number(), oy: z.number(), w: z.number(), h: z.number() }),
  ),
  owners: z.array(tag),
  provinces: z.array(
    z.object({
      index: z.number().int().positive(),
      id: provinceId,
      name: z.string().min(1),
      /** Land eller havszon (havszoner finns bara på världskartan). */
      kind: z.enum(["land", "sea"]).default("land"),
      /** Ägare 1939 (saknas för havszoner). */
      owner1939: tag.optional(),
      areaKm2: z.number(),
      cityPop: z.number().default(0),
      x: z.number(),
      y: z.number(),
      lon: z.number().optional(),
      lat: z.number().optional(),
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      coastal: z.boolean(),
      neighbors: z.array(provinceId),
      terrain: terrain.default("plains"),
      /** Grannar som ligger på andra sidan en stor flod. */
      riverNeighbors: z.array(provinceId).default([]),
      /** Land: angränsande havszoner. Hav: angränsande kustprovinser. */
      seaNeighbors: z.array(provinceId).default([]),
    }),
  ),
  projection: z.object({ type: z.string(), wrapX: z.boolean().optional() }).passthrough().optional(),
  straits: z.array(z.object({ note: z.string(), a: provinceId, b: provinceId })).default([]),
  terrainTexture: z.object({ file: z.string(), scale: z.number(), classes: z.array(z.string()) }).optional(),
});

/** Scenariots inställningar för en provins. Allt är valfritt – kartan ger standardvärden. */
export const ProvinceSetupSchema = z.object({
  owner: tag.optional(),
  controller: tag.optional(),
  terrain: terrain.optional(),
  infra: z.number().min(0).max(1).optional(),
  name: z.string().min(1).optional(),
  /** Koloni: provinsens befolkning räknas med en liten andel för rekrytering. */
  colonial: z.boolean().optional(),
  /** Industrikapacitet (IC). Utan värde räknas den fram ur städernas storlek och infrastrukturen. */
  industry: z.number().min(0).optional(),
  /** Segerpoäng (victory points) för huvudstäder och viktiga städer. */
  victoryPoints: z.number().int().min(0).optional(),
  /** Befästningar 0–10 (Maginotlinjen, Westwall, Mannerheimlinjen …). */
  fort: z.number().int().min(0).max(10).optional(),
  /** Marinbas 0–10. */
  navalBase: z.number().int().min(0).max(10).optional(),
  airBase: z.number().int().min(0).max(10).optional(),
  aa: z.number().int().min(0).max(10).optional(),
  radar: z.number().int().min(0).max(10).optional(),
  /** Flodhamn som kan ta emot sjöförsörjning trots att provinsen saknar kust (t.ex. Yangtze till Wuhan). */
  port: z.boolean().optional(),
});

export const NationSchema = z.object({
  tag,
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** Standardvärde för infrastruktur i nationens provinser. */
  infra: z.number().min(0).max(1).default(0.5),
  /** Spelbar i lobbyn (övriga styrs av AI när den finns). */
  playable: z.boolean().default(false),
  /** Huvudstad (provins-id). Krävs för att nationen ska kunna kapitulera. */
  capital: provinceId.optional(),
  /** Truppernas kvalitet som faktor på stridskraften (standard 1). */
  quality: z.number().min(0.2).max(2).optional(),
  /** Outnyttjad kapacitet (andel IC som kan växa med krigsekonomin), t.ex. USA 0,7. */
  idleCapacity: z.number().min(0).max(2).optional(),
  /** Spårvidd (railway.ts): bred (rysk) eller iberisk; standard om den saknas. */
  gauge: z.enum(["standard", "broad", "iberian"]).optional(),
  /** Hur fort industri evakueras (evacuation.ts), standard 1. */
  evacuationSpeed: z.number().min(0.5).max(3).optional(),
  /** Statsskick i grova drag (konsumtionskrav, ockupationsmotstånd); standard auktoritärt. */
  government: z.enum(["democracy", "authoritarian"]).optional(),
  /** Stormakten bakom landets oljebolag: styr vem landet säljer olja till (trade.ts). */
  oilPatron: tag.optional(),
  /** Villkor för förhandlad fred (peace.ts): bara kapitulation, eller först när nationen är utslagen. */
  peaceRule: z
    .object({
      surrenderOnly: z.boolean().optional(),
      knockedOut: z.object({ provinces: z.array(z.string()).min(1), share: z.number().min(0).max(1), west: z.number() }).strict().optional(),
    })
    .strict()
    .optional(),
  /** Vilande nation som uppstår genom ett event: text om när (visas i lobbyn). */
  dormant: z.string().optional(),
  /** Inrikespolitikens reglage −5 … +5 (policy.ts); saknas de används standard efter statsskick. */
  policy: z
    .object({
      democratic: z.number().int().min(-5).max(5),
      political_left: z.number().int().min(-5).max(5),
      hawk_dove: z.number().int().min(-5).max(5),
      interventionism: z.number().int().min(-5).max(5),
      free_market: z.number().int().min(-5).max(5),
      standing_army: z.number().int().min(-5).max(5),
    })
    .optional(),
  /** Missnöje vid start 0–100 (dissent.ts), standard 0. */
  dissent: z.number().min(0).max(100).optional(),
  /** Självförsörjning med livsmedel 1938–39 (produktion ÷ förbrukning), standard 1,05. */
  foodSelfSufficiency: z.number().min(0.1).max(4).optional(),
  /** Befolkning i tusental: kärnlandet, eller hela landet om colonialPopulation saknas. */
  population: z.number().min(0).optional(),
  /** Befolkning i kolonierna, i tusental. */
  colonialPopulation: z.number().min(0).optional(),
  /** Arbetskraftspool vid start, i tusental. Standard: ett halvårs rekryter. */
  manpower: z.number().min(0).optional(),
  /** Kapacitet för syntetbränsle vid start (olja per dag). */
  syntheticOil: z.number().min(0).optional(),
  /** Civil oljeförbrukning per IC och dag i fred (bilar, sjöfart, fabriker), se resources.ts. */
  civilOil: z.number().min(0).max(1).optional(),
  /** Kapacitet för syntetiska strategiska material (Buna m.m.) vid start, per dag. */
  syntheticRare: z.number().min(0).optional(),
  /** Råvarulager vid start i dagars förbrukning (i stället för 180, olja 90), t.ex. Tysklands förråd. */
  stockDays: z
    .object({ coal: z.number().min(0), ore: z.number().min(0), oil: z.number().min(0), rare: z.number().min(0) })
    .partial()
    .optional(),
  /** Råvarulager vid start. Utan värde: 180 dagars förbrukning (olja: 90 dagar). */
  stock: z
    .object({ coal: z.number().min(0), ore: z.number().min(0), oil: z.number().min(0), rare: z.number().min(0) })
    .partial()
    .optional(),
  /** Erfarenhet (0–100) för nationens divisioner vid start. */
  experience: z.number().min(0).max(100).optional(),
  /** Färdiga tekniker vid start (se technologies.yaml). */
  techs: z.array(z.string()).optional(),
  /** Snabbare forskning per område (0,2 = 20 % snabbare). */
  researchBonus: z.record(TechAreaSchema, z.number().min(0).max(1)).optional(),
  /** Neutralitet 0–100 vid start (se factions.ts i @otw/sim). Standard 60 om scenariot har fraktioner. */
  neutrality: z.number().min(0).max(100).optional(),
  /** Aggressivitet vid start (relations.ts). */
  belligerence: z.number().min(0).max(100).optional(),
  /** Historiska anspråk: provinser nationen kan kräva med diplomati (design-diplomati-2 § 6). */
  claims: z.array(z.string()).optional(),
  /** Fraktion (id) som nationen lutar åt; styr AI:ns svar på inbjudningar. */
  lean: z.string().optional(),
  /** Mobiliseringslag vid start. */
  mobilization: z.enum(["volunteer", "limited", "extensive", "total"]).default("limited"),
  /** Krigsekonomi vid start och i fred, 0–1 (dissent.ts); saknas: standard efter krig/fred. */
  warEconomy: z.number().min(0).max(1).optional(),
  /** Fredsnivån som krigsekonomin går mot i fred (upprustning före kriget); saknas: warEconomy. */
  warEconomyPeace: z.number().min(0).max(1).optional(),
  /** Serieproduktionens vana vid start, 0–1, i alla slag (serial.ts). */
  serial: z.number().min(0).max(1).optional(),
  /** Officerskåren vid start som andel av behovet (officers.ts), och reservofficerare därutöver i tusental. */
  officers: z.number().min(0).max(1.25).optional(),
  officerReserve: z.number().min(0).optional(),
  /** Mobiliseringsförråden i IC-dagar (depots.ts). */
  depots: z.number().min(0).optional(),
});

export const TechEffectSchema = z.union([
  z
    .object({
      units: z.union([z.literal("all"), z.array(z.string()).min(1)]),
      attack: z.number().optional(),
      soft_attack: z.number().optional(),
      hard_attack: z.number().optional(),
      toughness: z.number().optional(),
      morale: z.number().optional(),
      defense: z.number().optional(),
      org: z.number().optional(),
      speed: z.number().optional(),
      supply: z.number().optional(),
      oil: z.number().optional(),
    })
    .strict(),
  z.object({ brigades: z.array(z.string()).min(1), soft_attack: z.number().optional(), hard_attack: z.number().optional(), defense: z.number().optional() }).strict(),
  z
    .object({
      ships: z.array(z.string()).min(1),
      sea_attack: z.number().optional(),
      sub_attack: z.number().optional(),
      convoy_attack: z.number().optional(),
      shore: z.number().optional(),
      aa: z.number().optional(),
      sea_defense: z.number().optional(),
      air_defense: z.number().optional(),
      detection: z.number().optional(),
      visibility: z.number().optional(),
      speed: z.number().optional(),
      range: z.number().optional(),
    })
    .strict(),
  z
    .object({
      air: z.array(z.string()).min(1),
      air_attack: z.number().optional(),
      soft_attack: z.number().optional(),
      hard_attack: z.number().optional(),
      naval_attack: z.number().optional(),
      strategic_attack: z.number().optional(),
      air_defense: z.number().optional(),
      surface_defense: z.number().optional(),
      speed: z.number().optional(),
      range: z.number().optional(),
      org: z.number().optional(),
    })
    .strict(),
  z.object({ aa_effect: z.number() }).strict(),
  z.object({ radar_effect: z.number() }).strict(),
  z.object({ convoy_defense: z.number() }).strict(),
  z.object({ landing: z.number() }).strict(),
  z.object({ upgrade_cost: z.number() }).strict(),
  z.object({ training: z.number() }).strict(),
  z.object({ officers: z.number() }).strict(),
  z.object({ command: z.number() }).strict(),
  z.object({ pilots: z.number() }).strict(),
  z.object({ serial: z.number() }).strict(),
  z.object({ research: z.number() }).strict(),
  z.object({ encryption: z.number() }).strict(),
  z.object({ decryption: z.number() }).strict(),
  z.object({ naval_build: z.number() }).strict(),
  z
    .object({
      air_mission: z.enum(["air_superiority", "intercept", "escort", "ground_support", "interdiction", "strategic_bombing", "airbase_strike", "naval_strike"]),
      value: z.number(),
    })
    .strict(),
  z.object({ industry: z.number() }).strict(),
  z.object({ resource_use: z.number() }).strict(),
  z.object({ manpower: z.number() }).strict(),
  z.object({ reinforce: z.number() }).strict(),
  z.object({ build_cost: z.number() }).strict(),
  z.object({ build_time: z.number() }).strict(),
  z.object({ refining: z.number() }).strict(),
  z.object({ landing_craft: z.number() }).strict(),
  z.object({ synthetic_oil: z.number() }).strict(),
  z.object({ synthetic_rare: z.number() }).strict(),
]);

export const TechnologySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    name: z.string().min(1),
    area: TechAreaSchema,
    year: z.number().int().min(1914).max(1950),
    days: z.number().positive(),
    requires: z.array(z.string()).default([]),
    effects: z.array(TechEffectSchema).min(1),
    description: z.string().optional(),
    /** Raden i forskningsfönstrets tidslinje. */
    line: z.string().optional(),
    /** Modellteknik (generation). */
    model: z.boolean().optional(),
    /** Valgrupp (doktrinskola). */
    exclusive: z.string().optional(),
  })
  .strict();
export type TechnologyData = z.infer<typeof TechnologySchema>;

/** En fartygstyp (ship_types.json). */
export const ShipTypeSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    name: z.string(),
    short: z.string().max(3),
    role: z.enum(["capital", "carrier", "cruiser", "screen", "submarine", "transport"]),
    seaAttack: z.number().min(0),
    subAttack: z.number().min(0),
    convoyAttack: z.number().min(0),
    shoreBombard: z.number().min(0),
    airAttack: z.number().min(0),
    seaDefense: z.number().min(0),
    airDefense: z.number().min(0),
    detection: z.number().min(0),
    visibility: z.number().min(0),
    speed: z.number().positive(),
    range: z.number().positive(),
    maxOrg: z.number().positive(),
    cost: z.number().positive(),
    buildDays: z.number().positive(),
    manpower: z.number().min(0),
    oilUse: z.number().min(0),
    capacity: z.number().int().min(1).optional(),
    requires: z.string().optional(),
  })
  .strict();
export type ShipTypeData = z.infer<typeof ShipTypeSchema>;

/** En flygplanstyp (air_types.json). */
export const AirTypeSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    name: z.string(),
    short: z.string().max(3),
    role: z.enum(["fighter", "heavy_fighter", "cas", "tactical", "strategic", "naval_bomber", "transport"]),
    airAttack: z.number().min(0),
    softAttack: z.number().min(0),
    hardAttack: z.number().min(0),
    navalAttack: z.number().min(0),
    strategicAttack: z.number().min(0),
    airDefense: z.number().min(0),
    surfaceDefense: z.number().min(0),
    speed: z.number().positive(),
    range: z.number().positive(),
    maxOrg: z.number().positive(),
    cost: z.number().positive(),
    buildDays: z.number().positive(),
    manpower: z.number().min(0),
    oilUse: z.number().min(0),
    capacity: z.number().int().min(1).optional(),
    requires: z.string().optional(),
  })
  .strict();
export type AirTypeData = z.infer<typeof AirTypeSchema>;

/** En flygflottilj i scenariot, på en flygbas. */
export const WingSetupSchema = z.object({
  owner: z.string().regex(/^[A-Z]{3}$/),
  name: z.string(),
  type: z.string(),
  base: z.string(),
});
export type WingSetup = z.infer<typeof WingSetupSchema>;

/** En flotta i scenariot: flottiljer med typ och namn, i en marinbas (eller en havszon). */
export const FleetSetupSchema = z.object({
  owner: z.string().regex(/^[A-Z]{3}$/),
  name: z.string(),
  /** Marinbas (provins). */
  base: z.string(),
  /** Havszon om flottan börjar till sjöss; annars ligger den i basen. */
  at: z.string().optional(),
  ships: z.array(z.object({ type: z.string(), name: z.string() })).min(1),
});
export type FleetSetup = z.infer<typeof FleetSetupSchema>;

/** En general (leaders.yaml). Skicklighet och egenskaper är egna bedömningar. */
export const LeaderSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    nation: z.string().regex(/^[A-Z]{3}$/),
    name: z.string().min(1),
    rank: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    skill: z.number().int().min(1).max(5),
    traits: z
      .array(z.enum(["panzer_leader", "offensive_doctrine", "defensive_doctrine", "mountaineer", "organiser", "winter_specialist", "night_fighter", "carrier_admiral", "gunnery", "night_action", "sea_wolf", "escort_commander", "spotter", "amphibious", "fighter_tactics", "close_support", "strategic_bombing", "naval_strike", "night_operations", "air_defence"]))
      .max(3)
      .default([]),
    /** Vapenslag: army (standard), navy (amiraler i admirals.yaml) eller air. */
    service: z.enum(["army", "navy", "air"]).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    /** Slut på tjänsten (en period): datum och orsak (died, fell, dismissed, captured). */
    until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    reason: z.enum(["died", "fell", "dismissed", "captured"]).optional(),
    /** Flera perioder (ersätter from/until), t.ex. avsatt och återkallad. */
    periods: z
      .array(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reason: z.enum(["died", "fell", "dismissed", "captured"]).optional() }).strict())
      .optional(),
    /** Historiska befordringar. */
    promotions: z.array(z.object({ rank: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict()).optional(),
  })
  .strict();
export type LeaderData = z.infer<typeof LeaderSchema>;

export const UnitTypeSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  name: z.string().min(1),
  symbol: z.enum(["infantry", "armor", "motorized", "cavalry", "mountain", "militia", "garrison", "mechanized", "light_armor", "heavy_armor", "paratrooper"]),
  speed: z.number().positive(),
  softAttack: z.number().min(0),
  hardAttack: z.number().min(0),
  defense: z.number().min(0),
  toughness: z.number().min(0),
  softness: z.number().min(0).max(1),
  maxOrg: z.number().positive(),
  morale: z.number().positive().default(1),
  /** Teknik som krävs för att bygga typen. */
  requires: z.string().optional(),
  /** Fallskärmstrupp (kan släppas från transportplan). */
  airborne: z.boolean().optional(),
  /** Brigader som får sitta på typen. */
  brigades: z.array(z.string()).optional(),
  /** Produktionskostnad i IC-dagar. */
  cost: z.number().positive(),
  /** Kortaste byggtid i dagar. */
  buildDays: z.number().positive(),
  /** Arbetskraft för en ny division, i tusental man. */
  manpower: z.number().positive().default(12),
  /** Förnödenheter per dag vid full styrka (dubbelt i strid). */
  supplyUse: z.number().min(0).default(0.4),
  /** Olja per dag vid full styrka (dubbelt i strid eller på marsch). */
  oilUse: z.number().min(0).default(0),
});

export const BrigadeTypeSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    name: z.string().min(1),
    short: z.string().min(1).max(3),
    softAttack: z.number().optional(),
    hardAttack: z.number().optional(),
    defense: z.number().optional(),
    toughness: z.number().optional(),
    speedFactor: z.number().positive().optional(),
    entrenchFactor: z.number().positive().optional(),
    riverFactor: z.number().min(0).max(1).optional(),
    requires: z.string().optional(),
    cost: z.number().positive(),
    buildDays: z.number().positive(),
    manpower: z.number().min(0),
    supplyUse: z.number().min(0),
    oilUse: z.number().min(0).optional(),
  })
  .strict();
export type BrigadeTypeData = z.infer<typeof BrigadeTypeSchema>;

export const UnitSchema = z.object({
  owner: tag,
  name: z.string().min(1),
  type: z.string(),
  location: provinceId,
  strength: z.number().min(0).max(100).default(100),
  /** Brigad som sitter på divisionen vid start. */
  brigade: z.string().optional(),
});

export const ScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  startDate: isoDate,
  seed: z.number().int(),
  /** Id för kartan i packages/data/maps/. */
  map: z.string(),
  nations: z.array(NationSchema),
  /** Avvikelser från kartans standardvärden, per provins-id. */
  provinces: z.record(provinceId, ProvinceSetupSchema).default({}),
  units: z.array(UnitSchema),
  /** Flottor 1939 (se plan/design-flotta-flyg.md). */
  fleets: z.array(FleetSetupSchema).default([]),
  wings: z.array(WingSetupSchema).default([]),
  /** "Historisk AI" som standard (kan ändras i lobbyn senare). */
  historicalAI: z.boolean().default(true),
  /** Krig som pågår vid start, som par av nationstaggar. */
  wars: z.array(z.tuple([tag, tag])).default([]),
  /** Militär passage vid start, som par [gäst, värd]. */
  militaryAccess: z.array(z.tuple([tag, tag])).default([]),
  /** Sjömakter: den som är i krig med en av dem har ingen sjöhandel (blockad). */
  navalPowers: z.array(tag).default([]),
  /** Fraktioner vid start. */
  factions: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9_]+$/),
        name: z.string().min(1),
        leader: tag,
        members: z.array(tag).min(1),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      }).strict(),
    )
    .default([]),
  /** Icke-angreppspakter vid start, som par av nationstaggar. */
  pacts: z.array(z.tuple([tag, tag])).default([]),
  /** Garantier vid start: [garantimakt, garanterad]. */
  guarantees: z.array(z.tuple([tag, tag])).default([]),
  /** Historisk AI-återhållsamhet vid start (se AIHold i @otw/sim). */
  aiHold: z
    .array(z.object({ nation: tag, against: tag, firm: z.boolean().optional(), defensive: z.boolean().optional() }).strict())
    .default([]),
  /** Nationsmodifierare vid start (modifiers.ts), t.ex. Röda armén efter utrensningarna i World 1939. */
  modifiers: z
    .array(
      z.object({
        nation: tag,
        key: z.enum(["landCombat", "orgRecovery", "industry", "research", "manpower", "buildCost", "consumerDemand", "warEconomy", "warEconomyRate"]),
        amount: z.number().min(-0.9).max(2),
        days: z.number().min(1).max(3650),
        fade: z.boolean().optional(),
        name: z.string(),
      }).strict(),
    )
    .default([]),
  /** Lydstater vid start: lydstat → herre (puppets.ts), t.ex. Manchukuo under Japan. */
  puppets: z.record(tag, tag).default({}),
  /** Upprustning i fred för AI (rearmament.ts): mål för divisioner och flygflottiljer vid ett datum. */
  rearmament: z.record(tag, z.object({ divisions: z.number().int().min(0), wings: z.number().int().min(0).optional(), by: isoDate }).strict()).default({}),
  /** Befälhavare som bara finns i det här scenariot (t.ex. de utrensade sovjetiska generalerna 1936). */
  leaders: z.array(LeaderSchema).default([]),
  /** Gemensamma befälhavare som hör till en annan nation i det här scenariot (krigsherrarna 1936). */
  leaderNations: z.record(z.string(), tag).default({}),
});

export type UnitTypeData = z.infer<typeof UnitTypeSchema>;

export type MapData = z.infer<typeof MapSchema>;

/** Råvarukällor för en karta (maps/<id>/resources.json). */
export const ResourceSourcesSchema = z.object({
  note: z.string().optional(),
  sources: z.array(
    z.object({
      name: z.string().min(1),
      lon: z.number(),
      lat: z.number(),
      /** Provinsen under koordinaten (slås upp i kartrastret av generatorn). */
      province: z.string().nullable().optional(),
      resource: z.enum(["coal", "ore", "oil", "rare"]),
      /** Enheter per dag. */
      amount: z.number().min(0),
    }),
  ),
});
export type ResourceSourcesData = z.infer<typeof ResourceSourcesSchema>;

// ---- Events --------------------------------------------------------------

/** Samma typ som simuleringens (packages/sim/src/state.ts). */
export type Condition = SimCondition;

/** I events: en nation eller en platshållare som fylls i när eventet avfyras (events.ts). */
const etag = z.union([tag, z.enum(["THIS", "ENEMY", "ENEMY_LEADER", "ALLY_LEADER"])]);

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(ConditionSchema) }).strict(),
    z.object({ any: z.array(ConditionSchema) }).strict(),
    z.object({ not: ConditionSchema }).strict(),
    z.object({ date_after: isoDate }).strict(),
    z.object({ flag: z.string() }).strict(),
    z.object({ controls: z.object({ nation: etag, province: provinceId }) }).strict(),
    z.object({ at_war: z.object({ a: etag, b: etag }) }).strict(),
    z.object({ event_fired: z.string() }).strict(),
    z.object({ in_faction: z.object({ nation: etag, faction: z.string() }) }).strict(),
    z.object({ neutrality_below: z.object({ nation: etag, max: z.number() }) }).strict(),
    z.object({ date_before: isoDate }).strict(),
    z.object({ capital_lost: z.object({ nation: etag }) }).strict(),
    z.object({ territory_below: z.object({ nation: etag, share: z.number().min(0).max(1) }) }).strict(),
    z.object({ homeland_lost: z.object({ nation: etag, share: z.number().min(0).max(1) }) }).strict(),
    z.object({ army_ratio_below: z.object({ a: etag, b: etag, ratio: z.number().min(0) }) }).strict(),
    z.object({ near_capitulation: z.object({ nation: etag, margin: z.number().min(0).max(1).optional() }) }).strict(),
    z.object({ capitulated: z.object({ nation: etag }) }).strict(),
    z.object({ exists: z.object({ nation: etag }) }).strict(),
    z.object({ at_war_any: z.object({ nation: etag }) }).strict(),
    z.object({ at_peace: z.object({ nation: etag }) }).strict(),
    z.object({ independent: z.object({ nation: etag }) }).strict(),
    z.object({ may_make_peace: z.object({ nation: etag, with: etag }) }).strict(),
    z.object({ controls_all: z.object({ nation: etag, provinces: z.array(provinceId).min(1) }) }).strict(),
    z.object({ controls_count: z.object({ nation: etag, provinces: z.array(provinceId).min(1), min: z.number().int().min(1) }) }).strict(),
    z.object({ event_option: z.object({ event: z.string(), option: z.string(), nation: etag.optional() }) }).strict(),
    z.object({ dissent_above: z.object({ nation: etag, value: z.number() }) }).strict(),
    z.object({ relation_above: z.object({ a: etag, b: etag, value: z.number() }) }).strict(),
    z.object({ relation_below: z.object({ a: etag, b: etag, value: z.number() }) }).strict(),
    z.object({ enemy_near: z.object({ nation: etag }) }).strict(),
    z.object({ war_score: z.object({ a: etag, b: etag, below: z.number().optional(), above: z.number().optional() }).strict() }).strict(),
    z.object({ researched: z.object({ nation: etag, tech: z.string() }) }).strict(),
    z.object({ army_surrendered: z.object({ nation: etag, days: z.number().min(1) }) }).strict(),
    z.object({ ic_above: z.object({ nation: etag, value: z.number() }) }).strict(),
    z.object({ in_any_faction: z.object({ nation: etag }) }).strict(),
    z.object({ faction_leader: z.object({ nation: etag }) }).strict(),
    z.object({ government_is: z.object({ nation: etag, types: z.array(z.string()).min(1) }) }).strict(),
    z.object({ at_war_days: z.object({ a: etag, b: etag, days: z.number().min(1) }) }).strict(),
    z.object({ policy_above: z.object({ nation: etag, slider: z.enum(["democratic", "political_left", "hawk_dove", "interventionism", "free_market", "standing_army"]), value: z.number() }) }).strict(),
  ]),
);

export const EffectSchema = z.union([
  z.object({ separate_peace: z.object({ nation: etag, with: etag, cede: z.boolean().optional() }).strict() }).strict(),
  z.object({ partition: z.object({ nation: etag, by: etag, keep: z.array(provinceId).min(1), army: z.number().int().min(0).optional() }).strict() }).strict(),
  z.object({ occupy_homeland: z.object({ nation: etag, by: etag }).strict() }).strict(),
  z.object({ surprise: z.object({ nation: etag, org: z.number().min(0).max(1), days: z.number().min(0) }).strict() }).strict(),
  z.object({ officers_lost: z.object({ nation: etag, share: z.number().min(0).max(1) }).strict() }).strict(),
  z.object({ switch_side: z.object({ nation: etag, faction: z.string() }).strict() }).strict(),
  z.object({ move_capital: z.object({ nation: etag }).strict() }).strict(),
  z.object({ embargo: z.object({ from: etag, to: etag, resources: z.array(z.enum(["coal", "ore", "oil", "rare", "food"])).optional() }).strict() }).strict(),
  z.object({ end_embargo: z.object({ from: etag, to: etag }).strict() }).strict(),
  z.object({ lend_lease: z.object({ from: etag, to: etag, share: z.number().min(0).max(0.5) }).strict() }).strict(),
  z.object({ transfer_ships: z.object({ from: etag, to: etag, type: z.string(), count: z.number().int().min(1).max(50) }).strict() }).strict(),
  z.object({ make_puppet: z.object({ nation: etag, master: etag }).strict() }).strict(),
  z.object({ ai_focus: z.object({ nation: etag, against: etag }).strict() }).strict(),
  z.object({ ai_plan: z.object({ nation: etag, against: etag }).strict() }).strict(),
  z.object({ organise_evacuation: z.object({ nation: etag, speed: z.number().min(1).max(2) }).strict() }).strict(),
  z.object({ research_bonus: z.object({ nation: etag, area: TechAreaSchema, amount: z.number().min(-1).max(1) }).strict() }).strict(),
  z.object({ share_techs: z.object({ from: etag, to: etag, techs: z.array(z.string()).optional(), area: TechAreaSchema.optional() }).strict() }).strict(),
  z.object({ add_resource: z.object({ nation: etag, resource: z.enum(["coal", "ore", "oil", "rare", "food"]), amount: z.number() }).strict() }).strict(),
  z.object({ queue_units: z.object({ nation: etag, type: z.string(), count: z.number().int().min(1).max(20) }).strict() }).strict(),
  z.object({ exile: z.object({ nation: etag, host: etag, share: z.number().min(0).max(1) }).strict() }).strict(),
  z.object({ set_flag: z.string() }).strict(),
  /** no_calls: fraktionskamrater kallas inte in (t.ex. Sovjets anfall på Polen 1939). */
  z.object({ declare_war: z.object({ attacker: etag, defender: etag, no_calls: z.boolean().optional() }) }).strict(),
  z.object({ transfer_province: z.object({ province: provinceId, to: etag }) }).strict(),
  z.object({ annex: z.object({ nation: etag, by: etag }) }).strict(),
  z.object({ fire_event: z.string() }).strict(),
  z.object({ allow_offensive: z.object({ nation: etag, against: etag }) }).strict(),
  z.object({
    hold_offensive: z.object({ nation: etag, against: etag, firm: z.boolean().optional(), defensive: z.boolean().optional() }),
  }).strict(),
  z.object({ set_mobilization: z.object({ nation: etag, law: z.enum(["volunteer", "limited", "extensive", "total"]) }) }).strict(),
  z.object({ add_synthetic_oil: z.object({ nation: etag, amount: z.number() }) }).strict(),
  z.object({ add_synthetic_rare: z.object({ nation: etag, amount: z.number() }) }).strict(),
  z.object({ join_faction: z.object({ nation: etag, faction: z.string() }) }).strict(),
  z.object({ leave_faction: z.object({ nation: etag }) }).strict(),
  z.object({ set_neutrality: z.object({ nation: etag, value: z.number().min(0).max(100) }) }).strict(),
  z.object({ policy: z.object({ nation: etag, slider: z.enum(["democratic", "political_left", "hawk_dove", "interventionism", "free_market", "standing_army"]), amount: z.number().int().min(-10).max(10) }) }).strict(),
  z.object({ add_neutrality: z.object({ nation: etag, amount: z.number() }) }).strict(),
  z.object({ casus_belli: z.object({ nation: etag, against: etag }) }).strict(),
  z.object({ non_aggression_pact: z.object({ a: etag, b: etag }) }).strict(),
  z.object({ end_pact: z.object({ a: etag, b: etag }) }).strict(),
  z.object({ guarantee: z.object({ guarantor: etag, target: etag }) }).strict(),
  z.object({ end_guarantee: z.object({ guarantor: etag, target: etag }) }).strict(),
  z.object({ grant_access: z.object({ guest: etag, host: etag }) }).strict(),
  z.object({ revoke_access: z.object({ guest: etag, host: etag }) }).strict(),
  z.object({ add_dissent: z.object({ nation: etag, amount: z.number() }) }).strict(),
  z.object({ relations: z.object({ a: etag, b: etag, amount: z.number() }) }).strict(),
  z.object({ transfer_provinces: z.object({ provinces: z.array(provinceId).min(1), to: etag }) }).strict(),
  z.object({ release_nation: z.object({ nation: etag, provinces: z.array(provinceId).min(1) }) }).strict(),
  z.object({ civil_war: z.object({ rebel: etag, from: etag, provinces: z.array(provinceId).min(1), units: z.number().min(0).max(1).optional(), loyal_strength: z.number().min(0.1).max(1).optional() }) }).strict(),
  z.object({ create_faction: z.object({ id: z.string().regex(/^[a-z_]+$/), name: z.string(), leader: etag, members: z.array(etag).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }) }).strict(),
  z.object({ expeditionary: z.object({ from: etag, to: etag, divisions: z.number().int().min(1).max(20), types: z.array(z.string()).optional() }) }).strict(),
  z
    .object({
      leaders_purged: z
        .object({
          nation: etag,
          leaders: z.array(z.string()).min(1),
          count: z.number().int().min(1).optional(),
          weights: z.record(z.string(), z.number().positive()).optional(),
          return_chance: z.number().min(0).max(1).optional(),
          return_days: z.number().min(1).optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ sea_redeploy: z.object({ nation: etag, divisions: z.number().int().min(1).max(60), days: z.number().min(1).max(90) }).strict() }).strict(),
  z
    .object({
      modifier: z
        .object({
          nation: etag,
          key: z.enum(["landCombat", "orgRecovery", "industry", "research", "manpower", "buildCost", "consumerDemand", "warEconomy", "warEconomyRate"]),
          amount: z.number().min(-0.9).max(2),
          days: z.number().min(1).max(3650),
          fade: z.boolean().optional(),
          name: z.string().min(1),
        })
        .strict(),
    })
    .strict(),
]);

export const EventSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string(),
  description: z.string(),
  /** "*" = alla nationer (lägesevents). */
  fire_for: z.array(z.union([tag, z.literal("*")])).min(1),
  ai_only: z.boolean().optional(),
  trigger: ConditionSchema,
  mean_time_to_happen_days: z.number().int().min(0).default(0),
  options: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        ai_weight: z.number().min(0).default(1),
        historical: z.boolean().default(false),
        ai_only: z.boolean().optional(),
        requires: ConditionSchema.optional(),
        effects: z.array(EffectSchema),
      }),
    )
    .min(1)
    .max(4),
});

export type ScenarioData = z.infer<typeof ScenarioSchema>;
export type EventData = z.infer<typeof EventSchema>;
export type Effect = z.infer<typeof EffectSchema>;
