/**
 * Världskartan: hela jorden i Millers cylindriska projektion som går runt i öst–väst.
 *
 * Ägarskapet 1939 är en första approximation per land (kolonier och mandat till sina
 * kolonialmakter) plus några undantag per region. Det finjusteras i provinseditorn och i
 * scenariodatan för 1939.
 */
import { balticTest, type LonLat, type OwnerOverride } from "./config.js";
import type { TerrainArea } from "./terrain.js";

export type Tier = "S" | "A" | "B" | "C";

export interface TierArea {
  note: string;
  tier: Exclude<Tier, "C">;
  polygon: LonLat[];
}

export interface Strait {
  note: string;
  a: LonLat;
  b: LonLat;
}

export interface WorldConfig {
  id: string;
  name: string;
  /** Kartans bredd i pixlar (360°). Höjden följer av latitudgränserna. */
  width: number;
  latMin: number;
  latMax: number;
  tileSize: number;
  /** Översiktens nedskalning (1/n). */
  overviewScale: number;
  seed: number;
  /** Målstorlek (km²) per nivå för land respektive hav. */
  landTarget: Record<Tier, number>;
  seaTarget: Record<Tier, number>;
  /** Hav längre än så här (km) från land räknas alltid som nivå C. */
  openOceanKm: number;
  /** Nivåområden; ritas i ordningen B → A → S ovanpå standardnivån C. */
  tiers: TierArea[];
  minIslandKm2: number;
  /** Öar mindre än så här och långt från egna provinser blir vatten. */
  minKeepIslandKm2: number;
  /** Hur långt (km) en liten ö får ligga från en provins med samma ägare för att anslutas. */
  islandAttachKm: number;
  maxLakeScalerank: number;
  countryOwner: Record<string, string>;
  admin1Owner: Record<string, string>;
  overrides: OwnerOverride[];
  placeNames: Record<string, string>;
  straits: Strait[];
  terrain: WorldTerrainConfig;
}

export interface WorldTerrainConfig {
  /** Bergskedjor (Range/mtn) med scalerank ≤ detta blir berg, nästa nivå blir kuperat. */
  mountainMaxRank: number;
  /** Namn som alltid blir berg respektive kuperat (går före rankregeln). */
  mountainRanges: string[];
  hillRanges: string[];
  /** Platåer som räknas som berg. */
  mountainPlateaus: string[];
  /** Öknar (Desert) med scalerank ≤ detta blir öken, utom de som listas i `notDesert`. */
  desertMaxRank: number;
  notDesert: string[];
  /** Barrskogsbälten: lon/lat-rektanglar [väst, syd, öst, nord]. */
  forestBands: [number, number, number, number][];
  areas: TerrainArea[];
  /** Provinser med en ort med minst så här många invånare blir stad. */
  urbanMinPop: number;
  riverDrawMaxScalerank: number;
  riverCrossingMaxScalerank: number;
  riverCrossingNames: string[];
}

// Kolonier och självständiga länder 1939, per dagens land (Natural Earth adm0_a3).
const countryOwner: Record<string, string> = {
  // Europa
  DEU: "GER", AUT: "GER", CZE: "GER", SVK: "SLK", POL: "POL", LTU: "LIT", LVA: "LAT", EST: "EST",
  FIN: "FIN", ALD: "FIN", SWE: "SWE", NOR: "NOR", DNK: "DEN", FRO: "DEN", GRL: "DEN", ISL: "ICL",
  BLR: "SOV", UKR: "SOV", RUS: "SOV", MDA: "ROM", HUN: "HUN", ROU: "ROM", BGR: "BUL", GRC: "GRE",
  SVN: "YUG", HRV: "YUG", SRB: "YUG", BIH: "YUG", MNE: "YUG", MKD: "YUG", KOS: "YUG", ALB: "ITA",
  NLD: "HOL", BEL: "BEL", LUX: "LUX", FRA: "FRA", MCO: "FRA", CHE: "SWI", LIE: "SWI", ITA: "ITA",
  SMR: "ITA", VAT: "ITA", MLT: "ENG", ESP: "SPA", AND: "SPA", PRT: "POR", GIB: "ENG",
  GBR: "ENG", IRL: "IRE", IMN: "ENG", GGY: "ENG", JEY: "ENG", TUR: "TUR",
  CYP: "ENG", CYN: "ENG", ESB: "ENG", WSB: "ENG",
  // Sovjetunionen i Asien och Kaukasus
  KAZ: "SOV", UZB: "SOV", TKM: "SOV", KGZ: "SOV", TJK: "SOV", AZE: "SOV", ARM: "SOV", GEO: "SOV", KAB: "SOV",
  // Mellanöstern
  SYR: "FRA", LBN: "FRA", ISR: "ENG", PSX: "ENG", JOR: "ENG", IRQ: "IRQ", KWT: "ENG", BHR: "ENG",
  QAT: "ENG", ARE: "ENG", OMN: "OMA", YEM: "YEM", SAU: "SAU", IRN: "PER", AFG: "AFG",
  // Afrika
  MAR: "FRA", DZA: "FRA", TUN: "FRA", LBY: "ITA", EGY: "EGY", SDN: "ENG", SDS: "ENG",
  ERI: "ITA", ETH: "ITA", SOM: "ITA", SOL: "ENG", DJI: "FRA", KEN: "ENG", UGA: "ENG", TZA: "ENG",
  RWA: "BEL", BDI: "BEL", COD: "BEL", COG: "FRA", GAB: "FRA", CMR: "FRA", CAF: "FRA", TCD: "FRA",
  NER: "FRA", MLI: "FRA", MRT: "FRA", SEN: "FRA", GMB: "ENG", GNB: "POR", GIN: "FRA", SLE: "ENG",
  LBR: "LIB", CIV: "FRA", BFA: "FRA", GHA: "ENG", TGO: "FRA", BEN: "FRA", NGA: "ENG", GNQ: "SPA",
  STP: "POR", CPV: "POR", SAH: "SPA", AGO: "POR", ZMB: "ENG", MWI: "ENG", MOZ: "POR", ZWE: "ENG",
  BWA: "ENG", NAM: "SAF", ZAF: "SAF", LSO: "ENG", SWZ: "ENG", MDG: "FRA", COM: "FRA", MUS: "ENG",
  SYC: "ENG", SHN: "ENG", ATF: "FRA", IOT: "ENG",
  // Syd- och Sydostasien
  IND: "ENG", PAK: "ENG", BGD: "ENG", LKA: "ENG", MMR: "ENG", MDV: "ENG", KAS: "ENG", NPL: "NEP",
  BTN: "BHU", THA: "SIA", LAO: "FRA", KHM: "FRA", VNM: "FRA", MYS: "ENG", SGP: "ENG", BRN: "ENG",
  IDN: "HOL", TLS: "POR", PHL: "PHI", PGA: "FRA", IOA: "AST",
  // Östasien
  CHN: "CHI", HKG: "ENG", MAC: "POR", TWN: "JAP", PRK: "JAP", KOR: "JAP", JPN: "JAP", MNG: "MON",
  // Oceanien
  AUS: "AST", ATC: "AST", CSI: "AST", NFK: "AST", PNG: "AST", NRU: "AST", NZL: "NZL", COK: "NZL",
  NIU: "NZL", WSM: "NZL", FJI: "ENG", SLB: "ENG", VUT: "ENG", KIR: "ENG", TUV: "ENG", TON: "ENG",
  PCN: "ENG", NCL: "FRA", PYF: "FRA", WLF: "FRA", FSM: "JAP", MHL: "JAP", PLW: "JAP", MNP: "JAP",
  GUM: "USA", ASM: "USA", UMI: "USA", HMD: "AST",
  // Amerika
  USA: "USA", PRI: "USA", VIR: "USA", USG: "USA", CAN: "CAN", SPM: "FRA", BMU: "ENG", BHS: "ENG",
  MEX: "MEX", GTM: "GUA", BLZ: "ENG", HND: "HON", SLV: "SAL", NIC: "NIC", CRI: "COS", PAN: "PAN",
  CUB: "CUB", HTI: "HAI", DOM: "DOM", JAM: "ENG", CYM: "ENG", TCA: "ENG", VGB: "ENG", AIA: "ENG",
  KNA: "ENG", ATG: "ENG", MSR: "ENG", DMA: "ENG", LCA: "ENG", VCT: "ENG", BRB: "ENG", GRD: "ENG",
  TTO: "ENG", ABW: "HOL", CUW: "HOL", SXM: "HOL", MAF: "FRA", BLM: "FRA", COL: "COL", VEN: "VEN",
  GUY: "ENG", SUR: "HOL", ECU: "ECU", PER: "PRU", BOL: "BOL", BRA: "BRA", PRY: "PAR", URY: "URU",
  ARG: "ARG", CHL: "CHL", FLK: "ENG", SGS: "ENG", CLP: "FRA",
};

export const world: WorldConfig = {
  id: "world",
  name: "Världen 1939",
  width: 12288,
  latMin: -56,
  latMax: 78,
  tileSize: 2048,
  overviewScale: 4,
  seed: 1939,
  landTarget: { S: 3500, A: 9000, B: 50000, C: 260000 },
  seaTarget: { S: 60000, A: 90000, B: 260000, C: 900000 },
  openOceanKm: 350,
  minIslandKm2: 1500,
  minKeepIslandKm2: 120,
  islandAttachKm: 450,
  maxLakeScalerank: 2,
  countryOwner,
  admin1Owner: {
    ...balticTest.admin1Owner,
    "BGR:Dobrich": "ROM", "BGR:Silistra": "ROM", // södra Dobrudja – rumänsk till 1940
    "HRV:Istarska": "ITA",
    "CHN:Heilongjiang": "MAN", "CHN:Jilin": "MAN", "CHN:Liaoning": "MAN",
    "CHN:Xizang": "TIB", "CHN:Xinjiang": "SIK",
    "RUS:Tuva": "TAN",
    "CAN:Newfoundland and Labrador": "ENG",
  },
  overrides: [
    ...balticTest.overrides,
    { note: "Juliska Venetien och Istrien – italienskt", owner: "ITA", onlyCountries: ["SVN", "HRV"], polygon: [[13.3, 45.4], [14.6, 45.25], [14.7, 45.6], [14.4, 46.0], [13.9, 46.45], [13.4, 46.5], [13.35, 45.9]] },
    { note: "Dodekanesos – italienskt", owner: "ITA", onlyCountries: ["GRC"], polygon: [[26.4, 35.3], [28.5, 35.3], [28.5, 37.6], [26.4, 37.6]] },
    { note: "Spanska Marocko", owner: "SPA", onlyCountries: ["MAR"], polygon: [[-6.2, 35.95], [-5.3, 35.95], [-2.9, 35.45], [-1.9, 35.15], [-2.9, 34.8], [-4.6, 34.75], [-6.2, 34.95]] },
    { note: "Södra Sachalin (Karafuto) – japanskt", owner: "JAP", onlyCountries: ["RUS"], polygon: [[141, 45.8], [145.5, 45.8], [145.5, 50.0], [141, 50.0]] },
    { note: "Kurilerna – japanska", owner: "JAP", onlyCountries: ["RUS"], polygon: [[145.2, 43.2], [150.5, 45.5], [157.5, 50.5], [156.5, 51.2], [149.5, 46.5], [145.0, 44.2]] },
    { note: "Rehe (Jehol) och östra Inre Mongoliet – Manchukuo", owner: "MAN", onlyCountries: ["CHN"], polygon: [[115.5, 40.6], [118.0, 40.0], [119.8, 40.4], [122.5, 42.0], [124.0, 45.5], [125.5, 48.5], [123.0, 53.5], [119.5, 50.5], [117.8, 46.5], [116.0, 44.5], [115.2, 42.5]] },
    { note: "Adenprotektoratet – brittiskt", owner: "ENG", onlyCountries: ["YEM"], polygon: [[43.3, 12.6], [45.0, 12.7], [48.5, 13.8], [53.2, 15.6], [53.2, 17.4], [51.0, 18.8], [47.0, 17.0], [45.2, 14.8], [44.0, 13.5]] },
  ],
  placeNames: {
    ...balticTest.placeNames,
    "RUS:Volgograd": "Stalingrad", "RUS:Samara": "Kuybyshev", "RUS:Nizhny Novgorod": "Gorky",
    "RUS:Yekaterinburg": "Sverdlovsk", "RUS:Perm": "Molotov", "RUS:Vladikavkaz": "Ordzhonikidze",
    "UKR:Donetsk": "Stalino", "UKR:Kharkiv": "Kharkov", "UKR:Zaporizhzhya": "Zaporozhye", "UKR:Luhansk": "Voroshilovgrad",
    "KAZ:Almaty": "Alma-Ata", "KGZ:Bishkek": "Frunze", "TJK:Dushanbe": "Stalinabad", "GEO:Tbilisi": "Tiflis",
    "TUR:Istanbul": "Istanbul", "IRN:Tehran": "Tehran",
    "CHN:Beijing": "Peiping", "CHN:Guangzhou": "Canton", "CHN:Nanjing": "Nanking", "CHN:Chongqing": "Chungking",
    "CHN:Shenyang": "Mukden", "CHN:Changchun": "Hsinking", "CHN:Dalian": "Dairen", "CHN:Xi'an": "Sian",
    "CHN:Tianjin": "Tientsin", "CHN:Wuhan": "Hankow", "CHN:Qingdao": "Tsingtao", "CHN:Ürümqi": "Tihwa",
    "PRK:Pyongyang": "Heijo", "KOR:Seoul": "Keijo", "KOR:Busan": "Fusan", "TWN:Taipei": "Taihoku",
    "VNM:Ho Chi Minh City": "Saigon", "IDN:Jakarta": "Batavia", "MMR:Yangon": "Rangoon",
    "IND:Mumbai": "Bombay", "IND:Chennai": "Madras", "IND:Kolkata": "Calcutta", "BGD:Dhaka": "Dacca",
    "ZWE:Harare": "Salisbury", "COD:Kinshasa": "Léopoldville", "COD:Lubumbashi": "Élisabethville",
    "MOZ:Maputo": "Lourenço Marques", "AGO:Luanda": "Luanda", "TZA:Dar es Salaam": "Dar es Salaam",
    "MLI:Bamako": "Bamako", "BFA:Ouagadougou": "Ouagadougou",
  },
  straits: [
    { note: "Gibraltar", a: [-5.6, 36.1], b: [-5.5, 35.8] },
    { note: "Bosporen", a: [28.98, 41.03], b: [29.05, 41.02] },
    { note: "Dardanellerna", a: [26.4, 40.15], b: [26.5, 40.05] },
    { note: "Öresund", a: [12.6, 55.95], b: [12.8, 56.05] },
    { note: "Stora Bält", a: [10.85, 55.3], b: [11.15, 55.35] },
    { note: "Lilla Bält", a: [9.7, 55.5], b: [9.85, 55.45] },
    { note: "Kertjsundet", a: [36.45, 45.3], b: [36.6, 45.25] },
    { note: "Messinasundet", a: [15.6, 38.25], b: [15.65, 38.2] },
    { note: "Johorsundet (Singapore)", a: [103.75, 1.45], b: [103.8, 1.35] },
    { note: "Kanmonsundet", a: [130.9, 33.95], b: [130.95, 33.9] },
    { note: "Suezkanalen", a: [32.35, 30.6], b: [32.4, 30.55] },
  ],
  tiers: [
    // --- B: medeltät ---------------------------------------------------------
    { note: "Norra Europa (norr om 62°)", tier: "B", polygon: [[4, 62], [45, 62], [60, 66], [60, 72], [4, 72]] },
    { note: "Volga–Ural", tier: "B", polygon: [[44, 44], [62, 46], [62, 62], [44, 64]] },
    { note: "Mellanöstern och Iran", tier: "B", polygon: [[33, 12], [60, 12], [63, 37], [54, 41], [44, 40], [33, 32]] },
    { note: "Indien, Sydostasien, Indonesien, Filippinerna", tier: "B", polygon: [[60, 30], [60, 5], [95, -11], [141, -11], [128, 4], [127, 20], [110, 24], [98, 29], [88, 31], [74, 37]] },
    { note: "Kina inland och Mongoliets gräns", tier: "B", polygon: [[98, 22], [110, 20], [123, 41], [126, 50], [116, 46], [106, 42], [98, 35]] },
    { note: "USA och södra Kanada", tier: "B", polygon: [[-125, 30], [-117, 32], [-97, 25], [-80, 24], [-66, 44], [-52, 46], [-60, 51], [-95, 50], [-125, 50]] },
    { note: "Karibien och Panama", tier: "B", polygon: [[-90, 8], [-60, 9], [-59, 25], [-90, 25]] },
    { note: "Australiens östkust", tier: "B", polygon: [[140, -39], [150, -38.5], [154, -28], [146, -16], [142, -10], [140, -17], [144, -28]] },
    { note: "Östafrika (Etiopien–Kenya)", tier: "B", polygon: [[33, -5], [42, -5], [52, 11], [44, 16], [36, 17], [33, 5]] },
    { note: "Sudan och Nilen", tier: "B", polygon: [[24, 9], [38, 9], [38, 23], [24, 23]] },
    { note: "Sydafrika", tier: "B", polygon: [[16, -35], [33, -35], [33, -22], [16, -22]] },
    // --- A: tät ----------------------------------------------------------------
    { note: "Europa söder om 62°", tier: "A", polygon: [[-11, 35.5], [-11, 62], [30, 62], [44, 62], [50, 52], [48, 44], [41, 41], [36, 35.8], [26, 34.6], [10, 36.3], [-6, 35.6]] },
    { note: "Maghrebkusten", tier: "A", polygon: [[-10, 29.5], [11, 30.5], [11.5, 37.6], [-6, 36]] },
    { note: "Libyens och Egyptens kust", tier: "A", polygon: [[10, 30], [30, 29], [33.6, 30.2], [33.6, 32.3], [25, 33], [20, 33.2], [11, 33.8]] },
    { note: "Nildeltat och Suez", tier: "A", polygon: [[29.5, 26], [33.8, 26], [33.8, 31.8], [29.5, 31.8]] },
    { note: "Anatolien, Levanten, Kaukasus, norra Mesopotamien", tier: "A", polygon: [[25.5, 36], [34, 30.5], [36.5, 29.3], [47, 31], [50, 37], [50, 42], [46, 44], [40, 44.5], [29, 42.5], [25.5, 41.5]] },
    { note: "Japan, Korea, Taiwan, Manchuriets söder, östra Kina", tier: "A", polygon: [[108, 18], [122, 21], [123, 26], [130, 26], [142, 32], [146, 40], [146, 46], [131, 46], [124, 44], [118, 42], [110, 38], [109, 28]] },
    { note: "Luzon", tier: "A", polygon: [[119.5, 13], [124.5, 13], [123, 19], [119.5, 19]] },
    // --- S: kritiska kärnor ----------------------------------------------------
    { note: "England och Wales, södra Skottland", tier: "S", polygon: [[-5.8, 50.0], [1.9, 50.8], [1.9, 53.0], [-0.5, 54.6], [-3.0, 56.1], [-5.0, 55.9], [-5.3, 53.2], [-5.8, 51.6]] },
    { note: "Benelux, norra Frankrike, Ruhr och Rhenlandet", tier: "S", polygon: [[-1.9, 48.6], [1.5, 48.2], [5.0, 47.8], [8.6, 48.6], [9.0, 50.3], [8.8, 52.0], [7.0, 53.6], [4.6, 53.4], [2.5, 51.2], [1.5, 51.0], [-1.0, 49.7]] },
    { note: "Poslätten", tier: "S", polygon: [[7.0, 44.4], [8.5, 44.3], [12.6, 44.4], [13.6, 45.6], [12.2, 46.2], [9.0, 46.1], [7.0, 45.6]] },
    { note: "Berlin, Sachsen, Schlesien, Böhmen", tier: "S", polygon: [[11.0, 50.0], [12.5, 48.8], [15.0, 48.7], [17.5, 49.4], [19.6, 49.6], [20.2, 50.6], [18.0, 51.5], [14.8, 52.8], [13.0, 53.0], [11.0, 52.5], [10.2, 51.2]] },
    { note: "Moskva", tier: "S", polygon: [[34.5, 54.0], [39.5, 54.0], [40.5, 55.5], [39.0, 57.0], [35.0, 57.0], [34.0, 55.5]] },
    { note: "Leningrad", tier: "S", polygon: [[28.5, 58.8], [32.5, 58.8], [32.5, 60.5], [28.8, 60.5]] },
    { note: "Japan: Kanto–Kansai", tier: "S", polygon: [[132.0, 33.5], [135.0, 33.4], [140.9, 34.8], [140.9, 36.8], [138.5, 37.0], [135.8, 35.8], [133.0, 35.0]] },
  ],
  terrain: {
    mountainMaxRank: 2,
    mountainRanges: ["ALPS", "CAUCASUS MTS.", "KJØLEN MOUNTAINS", "Hardanger-vidda", "PYRENEES", "HAUT ATLAS"],
    hillRanges: [
      ...balticTest.terrain.hillRanges, "APPALACHIAN MTS.", "Siwalik Hills", "GREATER KHINGAN RANGE", "APPENNINI",
      "DINARIC ALPS", "BALKAN MTS.", "Pindus Mts.", "Cordillera Cantábrica", "Massif Central", "URAL MOUNTAINS",
      "GREAT DIVIDING RANGE",
    ],
    mountainPlateaus: ["PLATEAU OF TIBET", "PAMIRS"],
    desertMaxRank: 4,
    notDesert: ["PUNJAB", "CAATINGAS"],
    forestBands: [
      [10, 59.5, 30, 70], [30, 56.5, 180, 68], [-170, 50, -55, 64], [-180, 60, -170, 66],
    ],
    areas: [
      ...balticTest.terrain.areas,
      { note: "Amazonas", terrain: "jungle", polygon: [[-79, 2], [-70, 6], [-60, 6], [-50, 2], [-45, -3], [-50, -10], [-62, -13], [-72, -12], [-77, -6]] },
      { note: "Kongobäckenet", terrain: "jungle", polygon: [[9, 4], [17, 5], [26, 5], [30, 2], [30, -5], [25, -8], [16, -6], [11, -3], [9, 1]] },
      { note: "Västafrikas regnskog", terrain: "jungle", polygon: [[-13, 9], [-8, 9], [-2, 7.5], [5, 7.5], [9, 6], [9, 3.5], [4, 4.3], [-4, 4.8], [-8, 4.3], [-13, 7]] },
      { note: "Burma–Indokina–Malaya", terrain: "jungle", polygon: [[92, 26], [97, 27], [102, 22], [107, 22], [109, 15], [106, 9], [103, 1], [100, 2], [98, 8], [97, 16], [94, 19], [92, 22]] },
      { note: "Sumatra, Borneo, Sulawesi", terrain: "jungle", polygon: [[95, 5], [105, 6], [119, 7.5], [125, 2], [123, -5], [116, -4.5], [106, -6], [101, -4], [95, 2]] },
      { note: "Nya Guinea och Salomonöarna", terrain: "jungle", polygon: [[130, -1], [141, -2], [151, -4], [163, -8], [161, -11], [150, -11], [141, -9.5], [134, -5]] },
      { note: "Filippinernas inre", terrain: "jungle", polygon: [[118, 6], [126.5, 6], [126.5, 12.5], [121, 13], [118, 10]] },
      { note: "Sudd-träsken", terrain: "marsh", polygon: [[29.5, 6], [32.5, 6], [33, 9.5], [30, 9.8]] },
      { note: "Vasjugan-träsken", terrain: "marsh", polygon: [[70, 55.5], [84, 55.5], [84, 59.5], [70, 59.5]] },
    ],
    urbanMinPop: 2_000_000,
    riverDrawMaxScalerank: 6,
    riverCrossingMaxScalerank: 8,
    riverCrossingNames: [
      ...balticTest.terrain.riverCrossingNames,
      "Volga", "Don", "Seine", "Loire", "Meuse", "Po", "Ebro", "Somme", "Marne", "Moselle", "Dnieper", "Dniester",
      "Severskiy Donets", "Desna", "Berezina", "Western Dvina", "Kuban", "Nile", "Euphrates", "Tigris", "Yangtze",
      "Chang Jiang", "Huang He", "Yellow", "Indus", "Ganges", "Irrawaddy", "Mekong", "Mississippi", "St. Lawrence",
    ],
  },
};
