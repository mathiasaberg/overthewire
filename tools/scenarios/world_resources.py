#!/usr/bin/env python3
"""
Råvarukällor för världskartan: packages/data/maps/world/resources.json.

Fyra råvaror: kol (energi), malm (järnmalm), olja och strategiska material (gummi, tenn,
volfram, krom, nickel, mangan, bauxit, molybden och koppar). Varje källa har namn,
koordinat och ungefärlig årsproduktion i slutet av 1930-talet:

- kol, malm och olja i miljoner ton per år (kol inklusive brunkol omräknat till stenkol),
  med koordinater flyttade något där kartans gränser är grova (t.ex. Petsamo),
- strategiska material i en egen poängskala (ungefär betydelsen för krigsindustrin).

Varje källa slås upp i kartrastret (provinsen under koordinaten, eller närmaste land för
kustkällor). Stora fält (RADIUS_KM) fördelas på de provinser de täcker. Dessutom får varje
landprovins en liten grundnivå av kol och malm efter terräng (småproducenter, BASELINE_SHARE). Värdena räknas här om till
spelets enheter per dag, så att världens produktion blir ungefär 15 % större än världens
förbrukning vid start (industrin förbrukar per IC och dag: kol 1, malm 0,5, strategiska 0,1).
Olja räknas 1:1 (1 miljon ton per år = 1 enhet per dag); den förbrukas av motoriserade
förband och pansar.

Siffrorna är avrundade uppgifter ur produktionsstatistik för 1937–38 (från minne av
standardverk och uppslagsverk, inte kontrollerade post för post). De ska ge rätt storleksordning
och rätt flaskhalsar – Tysklands brist på malm och olja, Italiens och Japans importberoende,
Sovjets och USA:s självförsörjning – inte exakta tonnage.

Kör:  python3 tools/scenarios/world_resources.py
"""
import json
import math
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
OUT = os.path.join(ROOT, "packages/data/maps/world/resources.json")

WORLD_IC = 1472  # världens IC vid start i World 1939
SURPLUS = 1.15
PER_IC = {"coal": 1.0, "ore": 0.5, "rare": 0.1}

# (namn, lon, lat, mängd)
COAL = [
    ("Pennsylvania coalfields", -79.5, 40.6, 110), ("West Virginia coalfields", -81.0, 38.5, 110),
    ("Kentucky coalfields", -83.5, 37.2, 45), ("Illinois coalfields", -89.3, 38.0, 45),
    ("Alabama coalfields", -87.0, 33.5, 12), ("Colorado and Utah coal", -108.0, 39.5, 12),
    ("Wyoming coal", -107.0, 41.6, 6),
    ("South Wales coalfield", -3.4, 51.7, 35), ("Yorkshire coalfield", -1.5, 53.6, 45),
    ("Durham and Northumberland", -1.6, 54.8, 50), ("Scottish coalfields", -3.9, 55.9, 30),
    ("Lancashire coalfield", -2.5, 53.6, 15), ("Nottinghamshire coalfield", -1.2, 53.1, 40),
    ("Ruhr", 7.2, 51.5, 128), ("Saar", 7.0, 49.3, 14), ("Aachen coalfield", 6.1, 50.8, 7),
    ("Upper Silesia (German)", 18.68, 50.33, 26), ("Waldenburg", 16.3, 50.8, 5), ("Zwickau", 12.5, 50.7, 3),
    ("Central German lignite", 12.0, 51.3, 45), ("Lusatian lignite", 14.0, 51.5, 20),
    ("Rhenish lignite", 6.6, 50.9, 15), ("Ostrava", 18.3, 49.8, 10), ("North Bohemian lignite", 13.6, 50.5, 10),
    ("Dąbrowa Basin", 19.1, 50.3, 36), ("Karviná", 18.75, 49.85, 6),
    ("Nord-Pas-de-Calais", 2.8, 50.4, 28), ("Lorraine coalfield", 6.7, 49.1, 7),
    ("Saint-Étienne", 4.4, 45.4, 5), ("Blanzy", 4.4, 46.7, 5),
    ("Hainaut and Liège", 4.4, 50.4, 18), ("Campine", 5.4, 51.0, 7), ("Dutch Limburg", 5.95, 50.9, 13),
    ("Donbass", 38.0, 48.0, 80), ("Kuzbass", 86.5, 54.0, 20), ("Karaganda", 73.1, 49.8, 6),
    ("Moscow lignite", 37.6, 54.0, 9), ("Urals coal", 61.4, 55.1, 8),
    ("Chikuho", 130.7, 33.6, 30), ("Ishikari", 141.9, 43.2, 15), ("Joban", 140.8, 37.0, 4),
    ("Fushun", 123.9, 41.9, 10), ("Benxi", 123.8, 41.3, 3), ("Kailuan", 118.2, 39.6, 6),
    ("Datong", 113.3, 40.1, 2), ("Jiaozuo", 113.2, 35.2, 2), ("Pingxiang", 113.8, 27.6, 1),
    ("Sichuan coal", 106.5, 29.6, 2), ("Pyongyang anthracite", 125.8, 39.0, 3), ("Hon Gai", 107.1, 20.95, 2.5),
    ("Jharia and Raniganj", 86.4, 23.7, 25), ("Witbank", 29.2, -25.9, 13), ("Natal coal", 30.2, -28.0, 3),
    ("Wankie", 26.5, -18.4, 1), ("Newcastle (NSW)", 151.7, -32.9, 10), ("Ipswich", 152.7, -27.6, 1.5),
    ("Nova Scotia coal", -60.2, 46.1, 6), ("Alberta coal", -113.5, 53.5, 5),
    ("Asturias", -5.8, 43.3, 6), ("Pécs", 18.2, 46.1, 3), ("Zonguldak", 31.8, 41.45, 2.5),
    ("West Coast coal (NZ)", 171.2, -42.4, 2.5), ("Lota", -73.2, -37.1, 2), ("Sulcis", 8.6, 39.2, 1.5),
    ("Arsa", 14.1, 45.1, 1), ("Jiu Valley", 23.3, 45.4, 2), ("Pernik", 23.0, 42.6, 2),
    ("Coahuila coal", -101.4, 27.9, 1), ("Serbian lignite", 21.0, 44.3, 2),
    ("Keelung coal", 121.6, 25.0, 2.2), ("Karafuto coal", 142.6, 47.3, 4), ("Zibo and Zaozhuang coal", 117.9, 36.6, 4),
]
ORE = [
    ("Lorraine minette", 5.9, 49.3, 33), ("Normandy iron", -0.4, 49.0, 2), ("Ouenza", 8.1, 35.9, 2.5),
    ("Tunisian iron", 8.8, 35.4, 1), ("Luxembourg minette", 6.0, 49.5, 5),
    # Tyskland bröt omkring 15 miljoner ton 1939, men malmen höll bara runt 30 % järn mot Kirunas 60 %:
    # mängderna är omräknade till rik malm.
    ("Salzgitter", 10.4, 52.1, 3), ("Peine and Ilsede", 10.2, 52.3, 1), ("Siegerland", 8.0, 50.85, 2), ("Lahn-Dill", 8.3, 50.6, 1),
    ("Baden iron", 8.55, 47.9, 0.6), ("Amberg iron", 11.85, 49.45, 0.5),
    ("Erzberg", 14.9, 47.5, 2.6), ("Nučice", 14.1, 50.0, 1),
    ("Kiruna and Gällivare", 20.2, 67.85, 11), ("Bergslagen", 14.9, 60.1, 3), ("Kirkenes", 30.0, 69.7, 1.4),
    ("Cleveland iron", -1.1, 54.55, 3), ("Northamptonshire iron", -0.7, 52.6, 8), ("Cumberland iron", -3.4, 54.5, 1),
    ("Bilbao", -2.9, 43.3, 3), ("Almería iron", -1.9, 37.5, 1.5), ("Rif mines", -2.9, 35.2, 1),
    ("Krivoi Rog", 33.4, 47.9, 17), ("Magnitogorsk", 59.0, 53.4, 8), ("Kerch iron", 36.5, 45.35, 1.5),
    ("Lipetsk iron", 39.6, 52.6, 1),
    ("Mesabi Range", -92.6, 47.5, 55), ("Michigan and Wisconsin iron", -88.0, 46.5, 10), ("Birmingham iron", -86.8, 33.5, 6),
    ("Wabana", -53.0, 47.6, 1.6), ("Singhbhum", 85.7, 22.3, 2.7), ("Trengganu iron", 103.1, 5.3, 1.6),
    ("Camarines iron", 122.6, 14.3, 1.2), ("Daye", 114.97, 30.1, 1.5), ("Dangtu iron", 118.5, 31.7, 1), ("Longyan iron", 115.05, 40.6, 1),
    ("Hainan iron", 109.0, 19.2, 1), ("Anshan", 122.9, 41.1, 2.5),
    ("Musan", 129.2, 42.2, 1), ("Hwanghae iron", 125.5, 38.5, 1), ("Kamaishi", 141.9, 39.3, 1), ("Kutchan", 140.75, 42.9, 0.7), ("Miaoerkou", 123.8, 41.3, 0.8),
    ("Iron Knob", 137.15, -32.7, 2.4), ("El Tofo", -71.2, -29.4, 1.6), ("Itabira", -43.2, -19.6, 0.4),
    ("Ljubija", 16.6, 44.9, 0.6), ("Częstochowa iron", 19.1, 50.8, 0.8), ("Elba", 10.3, 42.8, 1),
    ("Thabazimbi", 27.4, -24.6, 0.5), ("Hunedoara", 22.9, 45.75, 0.2), ("Marampa", -12.4, 8.7, 0.9), ("Divriği", 38.1, 39.4, 0.25),
]
OIL = [
    ("East Texas oilfield", -94.9, 32.3, 30), ("Permian Basin", -102.4, 31.9, 25), ("Texas Gulf Coast", -95.3, 29.8, 18),
    ("Oklahoma oilfields", -96.9, 35.8, 25), ("Los Angeles Basin", -118.2, 34.0, 30), ("Kern County oil", -119.0, 35.4, 10),
    ("Louisiana oilfields", -92.5, 30.3, 12), ("Kansas oilfields", -98.0, 38.0, 8), ("Illinois oil", -88.4, 38.7, 3),
    ("Baku", 49.9, 40.4, 22), ("Grozny", 45.7, 43.3, 2.8), ("Maikop", 40.1, 44.6, 2.3), ("Emba", 53.5, 47.2, 0.5),
    ("Ishimbay", 56.0, 53.45, 1), ("Okha", 142.8, 53.5, 0.3),
    ("Lake Maracaibo", -71.6, 10.6, 25), ("Eastern Venezuela oil", -64.2, 9.0, 3),
    ("Masjed Soleyman", 49.3, 31.9, 10.4), ("Kirkuk", 44.4, 35.5, 4.3), ("Bahrain oil", 50.55, 26.05, 1.1),
    ("Dhahran", 50.1, 26.3, 0.1),
    ("Palembang", 104.75, -2.99, 3.5), ("Balikpapan", 116.8, -1.25, 2.2), ("Pangkalan Brandan", 98.3, 4.0, 1.0),
    ("Cepu", 111.6, -7.15, 0.7),
    ("Ploiești", 26.0, 44.95, 6.6), ("Borysław", 23.4, 49.3, 0.5), ("Nienhagen", 10.1, 52.55, 0.5),
    ("Zistersdorf", 16.55, 48.4, 0.6), ("Lispe", 16.8, 46.6, 0.4),  # 1941 års nivå: fälten byggdes ut under kriget
    ("Devoli", 19.95, 40.7, 0.13), ("Poza Rica and Tampico", -97.6, 21.8, 5.5),
    ("Barrancabermeja", -73.85, 7.07, 3), ("Trinidad oil", -61.5, 10.3, 2.6), ("Comodoro Rivadavia", -67.5, -45.86, 2.4),
    ("Talara", -81.27, -4.58, 2.1), ("Santa Elena", -80.85, -2.2, 0.3), ("Yenangyaung", 94.87, 20.47, 1.1),
    ("Digboi", 95.6, 27.4, 0.3), ("Miri", 114.0, 4.4, 0.9), ("Akita and Niigata oil", 139.9, 39.7, 0.37),
    ("Fushun shale oil", 123.9, 41.85, 0.2), ("Ras Gharib", 33.0, 28.35, 0.2), ("Turner Valley", -114.3, 50.7, 0.9),
    ("Kohtla-Järve shale oil", 27.3, 59.4, 0.15), ("Pechelbronn", 7.9, 48.9, 0.1),
]
RARE = [
    # gummi
    ("Malayan rubber", 101.7, 3.1, 30), ("Sumatran rubber", 99.0, 3.0, 12), ("Javanese rubber", 107.6, -6.9, 10),
    ("Ceylon rubber", 80.6, 7.3, 5), ("Cochinchina rubber", 106.6, 11.5, 5), ("Siamese rubber", 100.5, 7.5, 4),
    ("Firestone plantations", -10.3, 6.3, 1.5), ("Amazon rubber", -60.0, -3.1, 1),
    # tenn
    ("Kinta Valley tin", 101.1, 4.6, 8), ("Bolivian tin", -66.0, -18.5, 6), ("Bangka tin", 106.1, -2.1, 4),
    ("Jos Plateau tin", 8.9, 9.9, 2), ("Katanga tin", 27.5, -5.0, 2), ("Gejiu tin", 103.2, 23.4, 2),
    # volfram
    ("Jiangxi tungsten", 114.4, 25.4, 5), ("Mawchi tungsten", 97.3, 18.8, 1.5), ("Panasqueira", -7.75, 40.15, 1.5),
    ("Galician tungsten", -8.0, 42.5, 0.5), ("Nevada tungsten", -117.0, 40.0, 1), ("Sangdong", 128.8, 37.1, 1),
    # krom
    ("Guleman chrome", 39.3, 38.4, 4), ("Fethiye chrome", 29.1, 36.6, 2), ("Urals chrome", 58.3, 50.3, 4),
    ("Rustenburg chrome", 27.2, -25.7, 3), ("Selukwe chrome", 30.0, -19.6, 3), ("Masinloc chrome", 120.0, 15.5, 1.5),
    ("Macedonian chrome", 21.2, 42.1, 1), ("Greek chrome", 22.0, 40.3, 1), ("Cuban chrome", -77.0, 20.5, 0.5),
    # nickel
    ("Sudbury nickel", -81.0, 46.5, 12), ("Petsamo nickel", 29.5, 69.3, 2), ("Monchegorsk nickel", 32.9, 67.9, 2),
    ("Norilsk nickel", 88.2, 69.35, 1), ("New Caledonian nickel", 165.8, -21.3, 4),
    # mangan
    ("Chiatura manganese", 43.3, 42.3, 6), ("Nikopol manganese", 34.4, 47.6, 4), ("Central Indian manganese", 79.3, 21.8, 4),
    ("Nsuta manganese", -1.97, 5.28, 3), ("Postmasburg manganese", 23.1, -28.3, 2), ("Minas Gerais manganese", -43.9, -20.4, 1.5),
    # bauxit
    ("Var bauxite", 6.1, 43.4, 3), ("Bakony bauxite", 17.9, 47.2, 2), ("Dalmatian bauxite", 16.4, 43.5, 1.5),
    ("Istrian bauxite", 13.9, 45.1, 2), ("Gargano bauxite", 15.9, 41.8, 0.5), ("British Guiana bauxite", -58.2, 6.0, 2), ("Surinam bauxite", -55.2, 5.6, 1.5),
    ("Tikhvin bauxite", 33.6, 59.6, 1), ("Urals bauxite", 60.1, 60.0, 0.5), ("Greek bauxite", 22.6, 38.5, 0.5),
    ("Bintan bauxite", 104.5, 1.0, 1), ("Arkansas bauxite", -92.6, 34.6, 1),
    # molybden och koppar
    ("Climax molybdenum", -106.2, 39.4, 3), ("Chuquicamata copper", -68.9, -22.3, 3),
    ("Copperbelt", 28.2, -12.8, 3), ("Katanga copper", 27.5, -11.7, 3), ("Arizona copper", -110.9, 32.4, 3),
    ("Noranda copper", -79.0, 48.2, 1), ("Bor copper", 22.1, 44.1, 1), ("Balkhash copper", 75.0, 46.8, 1),
    ("Ashio copper", 139.45, 36.6, 1), ("Rio Tinto", -6.6, 37.7, 1),
    ("Butte copper", -112.5, 46.0, 3), ("Bingham Canyon copper", -112.15, 40.5, 3), ("El Teniente copper", -70.4, -34.1, 3),
    ("Flin Flon copper", -101.9, 54.8, 1), ("Urals copper", 60.2, 58.4, 1.5), ("Ufaley nickel", 60.2, 56.1, 1),
    # antimon, kvicksilver, bly och zink
    ("Xikuangshan antimony", 111.5, 27.8, 2), ("Almadén mercury", -4.8, 38.8, 1), ("Idrija mercury", 14.0, 46.0, 0.5),
    ("Trepča lead and zinc", 20.9, 42.9, 1.5),
    ("Mansfeld copper", 11.55, 51.55, 1.5), ("Outokumpu copper", 29.0, 62.7, 1),
    ("Knaben molybdenum", 6.9, 58.7, 0.5), ("Bulqizë chrome", 20.3, 41.5, 0.5),
]


class Raster:
    """Slår upp provinsen under en koordinat i världskartans tiles (samma projektion som kartan)."""

    def __init__(self):
        mdir = os.path.join(ROOT, "packages/data/maps/world")
        self.meta = json.load(open(os.path.join(mdir, "provinces.json")))
        self.W, self.H = self.meta["width"], self.meta["height"]
        proj = self.meta["projection"]
        self.R = self.W / (2 * math.pi)
        self.y_top = self.miller(proj["latMax"])
        self.tiles = {(t["x"], t["y"]): t for t in self.meta["tiles"]}
        self.cache = {}
        self.dir = mdir
        self.by_index = {p["index"]: p for p in self.meta["provinces"]}

    @staticmethod
    def miller(lat):
        return 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(lat)))

    def index_at(self, x, y):
        x %= self.W
        if y < 0 or y >= self.H:
            return 0
        t = self.tiles[(x // 2048, y // 2048)]
        img = self.cache.get(t["file"])
        if img is None:
            img = self.cache[t["file"]] = Image.open(os.path.join(self.dir, t["file"])).convert("RGB").load()
        r, g, b = img[x - t["ox"], y - t["oy"]]
        return r | (g << 8) | (b << 16)

    def province(self, lon, lat):
        x = int((lon + 180) / 360 * self.W)
        y = int(self.R * (self.y_top - self.miller(lat)))
        # Närmaste landprovins i en växande ruta (kustkällor kan hamna i havet).
        for rad in range(0, 40):
            best = None
            for dy in range(-rad, rad + 1):
                for dx in range(-rad, rad + 1):
                    if max(abs(dx), abs(dy)) != rad:
                        continue
                    p = self.by_index.get(self.index_at(x + dx, y + dy))
                    if p and p["kind"] == "land":
                        d = dx * dx + dy * dy
                        if best is None or d < best[0]:
                            best = (d, p["id"])
            if best:
                return best[1]
        return None


# Utbredning (km) för stora fält som sträcker sig över flera provinser. Mängden fördelas på
# provinserna (samma ägare som fältets mittpunkt) efter hur stor del av fältet de täcker.
RADIUS_KM = {
    "Pennsylvania coalfields": 130, "West Virginia coalfields": 120, "Kentucky coalfields": 90,
    "Illinois coalfields": 110, "Ruhr": 40, "Upper Silesia (German)": 25, "Central German lignite": 50,
    "Lusatian lignite": 35, "Dąbrowa Basin": 25, "Nord-Pas-de-Calais": 45, "Hainaut and Liège": 50,
    "Yorkshire coalfield": 35, "Durham and Northumberland": 35, "Scottish coalfields": 45,
    "Nottinghamshire coalfield": 35, "South Wales coalfield": 35, "Donbass": 130, "Kuzbass": 120,
    "Chikuho": 25, "Jharia and Raniganj": 70, "Witbank": 60,
    "Lorraine minette": 30, "Kiruna and Gällivare": 60, "Krivoi Rog": 35, "Mesabi Range": 70,
    "Michigan and Wisconsin iron": 100, "Magnitogorsk": 40, "Northamptonshire iron": 40,
    "East Texas oilfield": 60, "Permian Basin": 160, "Texas Gulf Coast": 120, "Oklahoma oilfields": 160,
    "Los Angeles Basin": 40, "Louisiana oilfields": 120, "Kansas oilfields": 120, "Baku": 35,
    "Lake Maracaibo": 80, "Masjed Soleyman": 80, "Palembang": 120, "Ploiești": 35,
    "Malayan rubber": 180, "Sumatran rubber": 150, "Javanese rubber": 250, "Cochinchina rubber": 120,
    "Kinta Valley tin": 50, "Bolivian tin": 150, "Copperbelt": 120, "Katanga copper": 120,
    "Sudbury nickel": 40, "Chiatura manganese": 25, "Nikopol manganese": 30,
}
# Småproducenter: en grundnivå per landprovins efter terräng (relativa vikter), som får
# BASELINE_SHARE av världens produktion av kol respektive malm.
BASELINE_SHARE = 0.08
BASELINE_WEIGHT = {
    "coal": {"hills": 1.0, "mountain": 0.5, "plains": 0.4, "forest": 0.4, "urban": 0.4, "marsh": 0.1},
    "ore": {"mountain": 1.0, "hills": 0.8, "forest": 0.3, "plains": 0.15, "urban": 0.15},
}


def spread(raster, lon, lat, radius_km):
    """Andel per provins för ett fält med utbredning radius_km (bara fältets egen ägare)."""
    centre = raster.province(lon, lat)
    if not radius_km or not centre:
        return {centre: 1.0} if centre else {}
    owner = raster.by_id[centre]["owner1939"]
    x0 = (lon + 180) / 360 * raster.W
    y0 = raster.R * (raster.y_top - raster.miller(lat))
    # Kartpixlar per km i öst–väst vid latituden; Millers skala i nord–syd är nära densamma.
    px_per_km = raster.W / (40075 * math.cos(math.radians(lat)))
    r = max(2.0, radius_km * px_per_km)
    step = max(1, int(r / 12))
    hits = {}
    for dy in range(-int(r), int(r) + 1, step):
        for dx in range(-int(r), int(r) + 1, step):
            if dx * dx + dy * dy > r * r:
                continue
            p = raster.by_index.get(raster.index_at(int(x0 + dx), int(y0 + dy)))
            if p and p["kind"] == "land" and p["owner1939"] == owner:
                hits[p["id"]] = hits.get(p["id"], 0) + 1
    total = sum(hits.values())
    if not total:
        return {centre: 1.0}
    # Små snuttar (under 5 %) slås ihop med mittprovinsen.
    shares = {k: v / total for k, v in hits.items() if v / total >= 0.05}
    rest = 1 - sum(shares.values())
    shares[centre] = shares.get(centre, 0) + rest
    return shares


def main():
    raster = Raster()
    raster.by_id = {p["id"]: p for p in raster.meta["provinces"]}
    land = [p for p in raster.meta["provinces"] if p["kind"] == "land"]
    scale = {}
    base_total = {}
    for res, rows in (("coal", COAL), ("ore", ORE), ("rare", RARE)):
        total = sum(r[3] for r in rows)
        world = SURPLUS * WORLD_IC * PER_IC[res]
        named = world * (1 - BASELINE_SHARE) if res in BASELINE_WEIGHT else world
        base_total[res] = world - named
        scale[res] = named / total
    scale["oil"] = 1.0
    sources = []
    for res, rows in (("coal", COAL), ("ore", ORE), ("oil", OIL), ("rare", RARE)):
        for name, lon, lat, amount in rows:
            for pid, share in sorted(spread(raster, lon, lat, RADIUS_KM.get(name, 0)).items()):
                sources.append({
                    "name": name, "lon": lon, "lat": lat, "province": pid,
                    "resource": res, "amount": round(amount * scale[res] * share, 2),
                })
    # Småproducenter.
    for res, weights in BASELINE_WEIGHT.items():
        wsum = sum(weights.get(p["terrain"], 0) for p in land)
        for p in sorted(land, key=lambda q: q["id"]):
            w = weights.get(p["terrain"], 0)
            if not w:
                continue
            amount = round(base_total[res] * w / wsum, 3)
            if amount > 0:
                sources.append({"name": "Local mines", "lon": p["lon"], "lat": p["lat"], "province": p["id"], "resource": res, "amount": amount})
    with open(OUT, "w") as f:
        # En källa per rad: läsbart i diffar utan att filen blir onödigt stor.
        f.write('{"note": "Råvarukällor (enheter per dag). Genereras av tools/scenarios/world_resources.py.",\n "sources": [\n')
        f.write(",\n".join("  " + json.dumps(s, ensure_ascii=False) for s in sources))
        f.write("\n ]\n}\n")
    named = sum(1 for s in sources if s["name"] != "Local mines")
    print(len(sources), "poster,", named, "från namngivna källor; skalor", {k: round(v, 3) for k, v in scale.items()})


if __name__ == "__main__":
    main()
