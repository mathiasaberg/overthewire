/**
 * Kartkonfiguration. En "karta" är en region + projektion + regler för 1939 års ägare.
 *
 * VIKTIGT: Ägarreglerna här är grova approximationer av 1939 års gränser, byggda på dagens
 * admin-1-indelning plus några handritade polygoner. De är tänkta som en startpunkt.
 * Exakta gränser justeras senare i en provinseditor.
 */

export type LonLat = [number, number];

export interface OwnerOverride {
  /** Kommentar om vad polygonen representerar. */
  note: string;
  owner: string;
  /** Polygon i lon/lat (stängs automatiskt). */
  polygon: LonLat[];
  /** Gäller bara land som i dag tillhör dessa länder (ISO A3). */
  onlyCountries: string[];
}

import type { TerrainConfig } from "./terrain.js";

export interface MapConfig {
  id: string;
  name: string;
  /** Geografisk utsträckning [väst, syd, öst, nord] i grader. */
  bbox: [number, number, number, number];
  /** Lambert conformal conic. */
  projection: { parallels: [number, number]; centralMeridian: number };
  kmPerPixel: number;
  tileSize: number;
  /** Måltyta per provins i km² vid "normal" täthet (söder om 58°N). */
  targetProvinceKm2: number;
  /** Öar/landbitar mindre än detta blir del av närmaste provins med samma ägare. */
  minIslandKm2: number;
  /** Sjöar med Natural Earth scalerank <= detta ritas som vatten. */
  maxLakeScalerank: number;
  /** Dagens land (ISO A3) → 1939 års nationstag. Land som saknas här tas inte med. */
  countryOwner: Record<string, string>;
  /** Undantag per admin-1-enhet: "ISO_A3:namn" → tagg. */
  admin1Owner: Record<string, string>;
  overrides: OwnerOverride[];
  /** Namnbyten för platser (dagens namn → 1939 års namn). Nyckel = "ISO_A3:namn". */
  placeNames: Record<string, string>;
  seed: number;
  terrain: TerrainConfig;
}

export const balticTest: MapConfig = {
  id: "baltic_test",
  name: "Testkarta: Östersjön, Polen och Skandinavien",
  bbox: [5, 47, 32, 71.5],
  projection: { parallels: [52, 66], centralMeridian: 18 },
  kmPerPixel: 0.75,
  tileSize: 2048,
  targetProvinceKm2: 11000,
  minIslandKm2: 450,
  maxLakeScalerank: 4,
  seed: 1939,
  terrain: {
    mountainRanges: ["ALPS", "KJØLEN MOUNTAINS", "Hardanger-vidda"],
    // Natural Earths "Tatra Mts." täcker hela västra Karpaterna/Beskiderna, så den räknas som kuperat.
    hillRanges: [
      "Tatra Mts.", "CARPATHIAN MOUNTAINS", "Sudetes Mts.", "Erzgebirge", "Böhmerwald", "Harz",
      "Vosges", "Ardennes", "Jura",
    ],
    areas: [
      { note: "Pripjatträsken (Polesie)", terrain: "marsh", polygon: [[23.6, 51.4], [25.0, 51.9], [26.5, 52.3], [28.2, 52.4], [30.2, 52.2], [30.5, 51.6], [29.0, 51.2], [27.0, 51.3], [25.5, 51.1], [24.2, 51.1]] },
      { note: "Biebrza-/Narewträsken", terrain: "marsh", polygon: [[22.2, 53.2], [22.9, 53.2], [23.4, 53.6], [22.9, 53.8], [22.3, 53.5]] },
      { note: "Masuriska skogarna", terrain: "forest", polygon: [[20.6, 53.5], [21.3, 53.35], [22.2, 53.4], [22.7, 53.7], [22.4, 54.05], [21.6, 54.15], [20.8, 53.95]] },
      { note: "Białowieża- och Augustówskogarna", terrain: "forest", polygon: [[22.9, 52.5], [23.6, 52.4], [24.2, 52.8], [24.1, 53.4], [23.6, 53.95], [23.0, 54.05], [22.75, 53.6], [23.1, 53.1]] },
      { note: "Tucholaskogen", terrain: "forest", polygon: [[17.3, 53.45], [17.7, 53.35], [18.2, 53.45], [18.35, 53.75], [18.1, 54.0], [17.6, 53.95], [17.25, 53.7]] },
      { note: "Thüringer Wald", terrain: "hills", polygon: [[10.0, 50.55], [10.5, 50.4], [11.2, 50.35], [11.65, 50.45], [11.4, 50.7], [10.7, 50.8], [10.2, 50.85]] },
      { note: "Schwarzwald", terrain: "hills", polygon: [[7.8, 47.65], [8.3, 47.6], [8.6, 47.9], [8.65, 48.5], [8.5, 48.9], [8.15, 48.95], [7.95, 48.5], [7.7, 48.0]] },
      { note: "Lüneburger Heide/Heide-skogar", terrain: "forest", polygon: [[9.7, 52.9], [10.1, 52.75], [10.6, 52.8], [10.9, 53.05], [10.7, 53.3], [10.2, 53.35], [9.8, 53.2]] },
      { note: "Brjansk-/Smolenskskogarna", terrain: "forest", polygon: [[30.6, 53.2], [31.2, 52.9], [31.9, 53.3], [32.0, 54.2], [31.7, 55.0], [31.1, 55.4], [30.6, 54.8], [30.8, 54.0]] },
    ],
    forestNorthOfLat: 59.5,
    urbanMinPop: 1_000_000,
    riverDrawMaxScalerank: 9,
    riverCrossingMaxScalerank: 8,
    riverCrossingNames: [
      "Vistula", "Oder", "Elbe", "Donau", "Danube", "Dnipro", "Daugava", "Dniester", "Bug", "Warta",
      "Neman", "Rhine", "Rhein", "Rhin", "Weser", "Maas", "Prut", "Southern Bug", "Pripyat", "Neris",
    ],
  },
  countryOwner: {
    DEU: "GER", AUT: "GER", CZE: "GER", // Böhmen-Mähren förenklat som tyskt
    SVK: "SLK", POL: "POL", LTU: "LIT", LVA: "LAT", EST: "EST",
    FIN: "FIN", SWE: "SWE", NOR: "NOR", DNK: "DEN",
    BLR: "SOV", UKR: "SOV", RUS: "SOV",
    HUN: "HUN", ROU: "ROM", MDA: "ROM",
    NLD: "HOL", BEL: "BEL", LUX: "LUX", FRA: "FRA", CHE: "SWI", ITA: "ITA",
    SVN: "YUG", HRV: "YUG", SRB: "YUG", LIE: "SWI",
  },
  admin1Owner: {
    "POL:West Pomeranian": "GER",
    "POL:Lubusz": "GER",
    "POL:Lower Silesian": "GER",
    "POL:Opole": "GER",
    "POL:Warmian-Masurian": "GER",
    "LTU:Vilniaus": "POL",
    "LTU:Klaipedos": "GER", // Memelland, annekterat mars 1939
    "BLR:Grodno": "POL",
    "BLR:Brest": "POL",
    "UKR:Volyn": "POL",
    "UKR:Rivne": "POL",
    "UKR:L'viv": "POL",
    "UKR:Ternopil'": "POL",
    "UKR:Ivano-Frankivs'k": "POL",
    "UKR:Transcarpathia": "HUN",
    "UKR:Chernivtsi": "ROM",
    "RUS:Kaliningrad": "GER",
  },
  overrides: [
    {
      note: "Fria staden Danzig",
      owner: "DAN",
      onlyCountries: ["POL"],
      polygon: [[18.35, 54.3], [18.55, 54.48], [18.95, 54.36], [19.3, 54.28], [19.25, 54.1], [18.95, 54.12], [18.6, 54.15], [18.4, 54.2]],
    },
    {
      note: "Östra Pommern (Stolp/Lauenburg) – tyskt",
      owner: "GER",
      onlyCountries: ["POL"],
      polygon: [[16.6, 54.65], [17.75, 54.85], [17.75, 54.0], [16.6, 53.9]],
    },
    {
      note: "Tyska Oberschlesien (Gleiwitz/Hindenburg/Beuthen/Ratibor)",
      owner: "GER",
      onlyCountries: ["POL"],
      polygon: [[17.9, 50.0], [18.3, 49.95], [18.6, 50.2], [18.85, 50.33], [18.95, 50.6], [18.5, 50.8], [17.9, 50.6]],
    },
    {
      note: "Västra Vitryssland – polskt 1939",
      owner: "POL",
      onlyCountries: ["BLR", "LTU"],
      polygon: [[25.0, 53.0], [26.9, 53.0], [27.0, 53.8], [27.6, 54.4], [28.2, 55.0], [28.0, 55.55], [26.6, 55.6], [25.0, 55.4]],
    },
    {
      note: "Karelska näset och Ladoga-Karelen – finskt 1939",
      owner: "FIN",
      onlyCountries: ["RUS"],
      polygon: [[27.8, 60.5], [29.95, 60.15], [31.0, 60.65], [32.2, 61.15], [32.0, 61.8], [31.2, 62.6], [30.0, 62.0], [28.0, 61.2]],
    },
    {
      note: "Petsamo – finskt 1939",
      owner: "FIN",
      onlyCountries: ["RUS"],
      polygon: [[28.5, 69.0], [29.3, 69.1], [31.1, 69.8], [31.0, 69.95], [29.3, 69.95], [28.5, 69.4]],
    },
  ],
  placeNames: {
    "POL:Gdańsk": "Danzig",
    "POL:Gdynia": "Gdingen",
    "POL:Wrocław": "Breslau",
    "POL:Szczecin": "Stettin",
    "POL:Olsztyn": "Allenstein",
    "POL:Opole": "Oppeln",
    "POL:Gliwice": "Gleiwitz",
    "POL:Koszalin": "Köslin",
    "POL:Zielona Góra": "Grünberg",
    "POL:Gorzów Wielkopolski": "Landsberg",
    "POL:Słupsk": "Stolp",
    "POL:Wałbrzych": "Waldenburg",
    "POL:Legnica": "Liegnitz",
    "POL:Elbląg": "Elbing",
    "POL:Ełk": "Lyck",
    "RUS:Kaliningrad": "Königsberg",
    "RUS:Sovetsk": "Tilsit",
    "RUS:Vyborg": "Viipuri",
    "RUS:Sortavala": "Sortavala",
    "RUS:St. Petersburg": "Leningrad",
    "RUS:St.  Petersburg": "Leningrad",
    "UKR:Kyiv": "Kiev",
    "LTU:Klaipėda": "Memel",
    "POL:Warsaw": "Warszawa",
    "BLR:Baranavichy": "Baranowicze",
    "BLR:Pinsk": "Pińsk",
    "BLR:Maladzyechna": "Mołodeczno",
    "UKR:Kovel": "Kowel",
    "UKR:Drohobych": "Drohobycz",
    "LTU:Vilnius": "Wilno",
    "BLR:Hrodna": "Grodno",
    "BLR:Brest": "Brześć",
    "UKR:Lviv": "Lwów",
    "UKR:Ivano-Frankivsk": "Stanisławów",
    "UKR:Ternopil": "Tarnopol",
    "UKR:Lutsk": "Łuck",
    "UKR:Rivne": "Równe",
    "UKR:Chernivtsi": "Cernăuți",
    "UKR:Uzhgorod": "Ungvár",
    "UKR:Dnipro": "Dnepropetrovsk",
    "RUS:Tver": "Kalinin",
    "CZE:Ústí nad Labem": "Aussig",
    "CZE:Karlovy Vary": "Karlsbad",
    "CZE:Liberec": "Reichenberg",
  },
};

export const MAPS: Record<string, MapConfig> = { [balticTest.id]: balticTest };
