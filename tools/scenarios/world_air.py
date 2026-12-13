"""Flygbaser och flygflottiljer 1939 för world_1939 (se plan/design-flotta-flyg.md § 2).

En flottilj motsvarar ungefär en Geschwader / Group / Groupement / Stormo / divisjon, med
plan av flera typer förenklade till en flygtyp. Antalet följer flygvapnens storlek i
september 1939 (Luftwaffe störst i Europa, VVS störst till antal men sämre, RAF och
Armée de l'Air ungefär hälften av Luftwaffe i första linjen, USA:s armé- och marinflyg
litet). Baserna anges med koordinater och placeras i närmaste provins som ägs av nationen.
Detaljer är förenklade; källor i SOURCES.md (avsnittet om flygvapnen).
"""
import math

# nyckel: (lat, lon, nivå 1–10, ägare)
AIR_BASES = {
    # Tyskland
    "berlin": (52.5, 13.1, 10, "GER"), "hamburg": (53.6, 10.0, 8, "GER"), "cologne": (50.9, 7.0, 8, "GER"),
    "munich": (48.2, 11.6, 6, "GER"), "breslau": (51.1, 17.0, 6, "GER"), "konigsberg": (54.7, 20.5, 6, "GER"),
    "stuttgart": (48.8, 9.2, 4, "GER"), "hannover": (52.4, 9.7, 6, "GER"), "vienna": (48.2, 16.4, 4, "GER"),
    "jever": (53.5, 7.9, 4, "GER"),
    # Storbritannien och samväldet
    "uxbridge": (51.55, -0.48, 10, "ENG"), "duxford": (52.1, 0.13, 8, "ENG"), "newcastle": (55.0, -1.7, 6, "ENG"),
    "lincoln": (53.2, -0.5, 8, "ENG"), "marham": (52.65, 0.55, 6, "ENG"), "york": (54.0, -1.2, 6, "ENG"),
    "mount_batten": (50.36, -4.13, 4, "ENG"), "leuchars": (56.37, -2.87, 4, "ENG"), "heliopolis": (30.1, 31.3, 6, "EGY"),
    "singapore": (1.4, 103.9, 4, "ENG"), "malta": (35.9, 14.48, 4, "ENG"), "risalpur": (34.07, 71.97, 4, "ENG"),
    "ottawa": (45.4, -75.7, 4, "CAN"), "point_cook": (-37.9, 144.75, 4, "AST"), "pretoria": (-25.75, 28.2, 2, "SAF"),
    # Frankrike
    "le_bourget": (48.95, 2.43, 10, "FRA"), "reims": (49.25, 4.03, 8, "FRA"), "nancy": (48.7, 6.2, 6, "FRA"),
    "lyon": (45.73, 5.08, 6, "FRA"), "lille": (50.6, 3.1, 6, "FRA"), "hyeres": (43.1, 6.15, 4, "FRA"),
    "lanveoc": (48.28, -4.45, 4, "FRA"), "algiers": (36.7, 3.2, 4, "FRA"), "tunis": (36.85, 10.2, 2, "FRA"),
    "tours": (47.4, 0.7, 4, "FRA"),
    # Italien
    "turin": (45.2, 7.65, 6, "ITA"), "milan": (45.6, 8.7, 8, "ITA"), "rome": (41.8, 12.6, 10, "ITA"),
    "naples": (40.88, 14.3, 6, "ITA"), "foggia": (41.45, 15.55, 6, "ITA"), "catania": (37.47, 15.07, 4, "ITA"),
    "cagliari_air": (39.25, 9.05, 4, "ITA"), "tripoli_air": (32.67, 13.15, 4, "ITA"), "benghazi": (32.1, 20.27, 4, "ITA"),
    "addis_ababa": (9.0, 38.8, 4, "ITA"),
    # Sovjetunionen
    "moscow": (55.75, 37.6, 10, "SOV"), "leningrad": (59.95, 30.3, 8, "SOV"), "kiev": (50.45, 30.5, 8, "SOV"),
    "minsk": (53.9, 27.55, 8, "SOV"), "kharkov": (50.0, 36.25, 6, "SOV"), "odessa": (46.45, 30.7, 6, "SOV"),
    "smolensk": (54.8, 32.05, 6, "SOV"), "rostov": (47.25, 39.7, 4, "SOV"), "sevastopol_air": (44.6, 33.5, 4, "SOV"),
    "vladivostok_air": (43.15, 131.9, 6, "SOV"), "khabarovsk": (48.5, 135.1, 4, "SOV"), "chita": (52.05, 113.5, 4, "SOV"),
    "tbilisi": (41.7, 44.8, 4, "SOV"), "kronstadt_air": (59.99, 29.77, 4, "SOV"),
    # Japan
    "tokyo": (35.6, 139.7, 10, "JAP"), "kanoya": (31.4, 130.85, 6, "JAP"), "takao_air": (22.6, 120.3, 6, "JAP"),
    "kisarazu": (35.4, 139.9, 4, "JAP"), "keijo": (37.55, 126.95, 4, "JAP"), "hsinking": (43.9, 125.3, 6, "MAN"),
    "harbin": (45.75, 126.65, 4, "MAN"),
    # USA
    "langley": (37.08, -76.36, 8, "USA"), "selfridge": (42.6, -82.8, 6, "USA"), "barksdale": (32.5, -93.65, 6, "USA"),
    "march": (33.9, -117.25, 6, "USA"), "hickam": (21.3, -157.95, 6, "USA"), "san_diego_air": (32.7, -117.2, 6, "USA"),
    "norfolk_air": (36.95, -76.3, 4, "USA"), "clark": (15.2, 120.55, 4, "PHI"),
    # Övriga
    "warsaw": (52.2, 21.0, 6, "POL"), "krakow": (50.07, 19.95, 4, "POL"), "chongqing": (29.55, 106.55, 4, "CHI"),
    "chengdu": (30.65, 104.05, 2, "CHI"), "helsinki_air": (60.3, 24.95, 2, "FIN"), "stockholm": (59.35, 17.95, 4, "SWE"),
    "oslo": (59.9, 10.6, 2, "NOR"), "copenhagen_air": (55.62, 12.65, 2, "DEN"), "soesterberg": (52.12, 5.28, 4, "HOL"),
    "brussels": (50.9, 4.48, 4, "BEL"), "bucharest": (44.5, 26.1, 4, "ROM"), "budapest": (47.43, 19.25, 4, "HUN"),
    "belgrade": (44.82, 20.3, 4, "YUG"), "athens": (37.9, 23.7, 2, "GRE"), "ankara": (39.95, 32.85, 2, "TUR"),
    "madrid": (40.45, -3.55, 4, "SPA"), "lisbon_air": (38.75, -9.13, 2, "POR"),
}

# Luftvärn 1939 (nivå 0–10) i stora städer och industriområden: (lat, lon, nivå, ägare).
AA_SITES = {
    "berlin": (52.52, 13.4, 5, "GER"), "hamburg": (53.55, 10.0, 4, "GER"), "ruhr": (51.45, 7.0, 4, "GER"),
    "cologne": (50.94, 6.96, 3, "GER"), "munich": (48.14, 11.58, 2, "GER"), "kiel": (54.32, 10.14, 3, "GER"),
    "wilhelmshaven": (53.52, 8.13, 3, "GER"), "vienna": (48.2, 16.37, 2, "GER"),
    "london": (51.5, -0.12, 4, "ENG"), "portsmouth": (50.8, -1.1, 3, "ENG"), "scapa": (58.9, -3.1, 2, "ENG"),
    "birmingham": (52.48, -1.9, 2, "ENG"), "liverpool": (53.4, -2.98, 2, "ENG"),
    "paris": (48.86, 2.35, 3, "FRA"), "lille": (50.63, 3.06, 2, "FRA"), "toulon": (43.12, 5.93, 2, "FRA"),
    "rome": (41.9, 12.5, 2, "ITA"), "milan": (45.46, 9.19, 2, "ITA"), "taranto": (40.47, 17.24, 2, "ITA"),
    "moscow": (55.75, 37.6, 4, "SOV"), "leningrad": (59.93, 30.3, 3, "SOV"), "baku": (40.4, 49.87, 2, "SOV"),
    "tokyo": (35.68, 139.7, 2, "JAP"), "warsaw": (52.23, 21.0, 2, "POL"), "prague_aa": (50.08, 14.43, 1, "GER"),
}

# Radar 1939: Chain Home längs Englands öst- och sydkust, Freya vid tyska Nordsjökusten.
RADAR_SITES = {
    "dover": (51.13, 1.3, 3, "ENG"), "essex": (51.75, 0.9, 3, "ENG"), "norfolk": (52.75, 1.3, 3, "ENG"),
    "humber": (53.6, -0.2, 2, "ENG"), "tyne": (55.0, -1.5, 2, "ENG"), "forth": (56.0, -2.6, 2, "ENG"),
    "sussex": (50.85, 0.2, 2, "ENG"), "isle_of_wight": (50.68, -1.3, 2, "ENG"),
    "wangerooge": (53.79, 7.9, 1, "GER"), "heligoland_coast": (54.1, 8.8, 1, "GER"),
}

FTR, HF, CAS, TAC, STR, NAV, TRA = ("fighter", "heavy_fighter", "cas", "tactical", "strategic", "naval_bomber", "transport_plane")

# (ägare, namn, typ, bas)
WINGS = [
    # --- Luftwaffe ---
    ("GER", "Jagdgeschwader 2 Richthofen", FTR, "berlin"), ("GER", "Jagdgeschwader 26", FTR, "cologne"),
    ("GER", "Jagdgeschwader 51", FTR, "munich"), ("GER", "Jagdgeschwader 52", FTR, "stuttgart"),
    ("GER", "Jagdgeschwader 77", FTR, "breslau"), ("GER", "Jagdgeschwader 1", FTR, "konigsberg"),
    ("GER", "Zerstörergeschwader 1", HF, "jever"), ("GER", "Zerstörergeschwader 76", HF, "breslau"),
    ("GER", "Sturzkampfgeschwader 1", CAS, "konigsberg"), ("GER", "Sturzkampfgeschwader 2", CAS, "breslau"),
    ("GER", "Sturzkampfgeschwader 77", CAS, "vienna"),
    ("GER", "Kampfgeschwader 1", TAC, "konigsberg"), ("GER", "Kampfgeschwader 2", TAC, "berlin"),
    ("GER", "Kampfgeschwader 4", TAC, "hannover"), ("GER", "Kampfgeschwader 26", TAC, "hamburg"),
    ("GER", "Kampfgeschwader 27", TAC, "hannover"), ("GER", "Kampfgeschwader 51", TAC, "munich"),
    ("GER", "Kampfgeschwader 53", TAC, "cologne"), ("GER", "Kampfgeschwader 55", TAC, "stuttgart"),
    ("GER", "Küstenfliegergruppe 506", NAV, "hamburg"), ("GER", "Kampfgeschwader zbV 1", TRA, "berlin"),
    # --- RAF och samväldet ---
    ("ENG", "No. 11 Group", FTR, "uxbridge"), ("ENG", "No. 12 Group", FTR, "duxford"), ("ENG", "No. 13 Group", FTR, "newcastle"),
    ("ENG", "No. 1 Group (AASF)", TAC, "marham"), ("ENG", "No. 2 Group", TAC, "marham"),
    ("ENG", "No. 3 Group", STR, "marham"), ("ENG", "No. 4 Group", STR, "york"), ("ENG", "No. 5 Group", STR, "lincoln"),
    ("ENG", "No. 16 Group", NAV, "mount_batten"), ("ENG", "No. 18 Group", NAV, "leuchars"),
    ("ENG", "No. 252 Wing", FTR, "heliopolis"), ("ENG", "No. 202 Group", TAC, "heliopolis"),
    ("ENG", "Far East Command", TAC, "singapore"), ("ENG", "RAF India", TAC, "risalpur"),
    ("CAN", "Royal Canadian Air Force", FTR, "ottawa"), ("AST", "Royal Australian Air Force", TAC, "point_cook"),
    ("SAF", "South African Air Force", FTR, "pretoria"),
    # --- Armée de l'Air ---
    ("FRA", "Groupement de Chasse 21", FTR, "lille"), ("FRA", "Groupement de Chasse 22", FTR, "reims"),
    ("FRA", "Groupement de Chasse 23", FTR, "nancy"), ("FRA", "Groupement de Chasse 24", FTR, "le_bourget"),
    ("FRA", "Groupement de Bombardement 6", TAC, "reims"), ("FRA", "Groupement de Bombardement 9", TAC, "tours"),
    ("FRA", "Groupement de Bombardement 10", TAC, "lyon"), ("FRA", "Groupement de Bombardement 15", TAC, "le_bourget"),
    ("FRA", "Aéronavale Atlantique", NAV, "lanveoc"), ("FRA", "Aéronavale Méditerranée", NAV, "hyeres"),
    ("FRA", "Groupement de Chasse Afrique du Nord", FTR, "algiers"), ("FRA", "Groupement de Bombardement Afrique", TAC, "tunis"),
    # --- Regia Aeronautica ---
    ("ITA", "1° Stormo Caccia", FTR, "turin"), ("ITA", "4° Stormo Caccia", FTR, "milan"),
    ("ITA", "51° Stormo Caccia", FTR, "rome"), ("ITA", "53° Stormo Caccia", FTR, "catania"),
    ("ITA", "7° Stormo Bombardamento", TAC, "milan"), ("ITA", "8° Stormo Bombardamento", TAC, "rome"),
    ("ITA", "9° Stormo Bombardamento", TAC, "naples"), ("ITA", "11° Stormo Bombardamento", TAC, "foggia"),
    ("ITA", "12° Stormo Bombardamento", TAC, "cagliari_air"), ("ITA", "Aviazione Ausiliaria Marina", NAV, "naples"),
    ("ITA", "2° Stormo Caccia (Libia)", FTR, "tripoli_air"), ("ITA", "10° Stormo Bombardamento (Libia)", TAC, "benghazi"),
    ("ITA", "Aeronautica dell'Africa Orientale", TAC, "addis_ababa"),
    # --- VVS (Sovjetunionen) ---
    ("SOV", "VVS Moskovskogo VO", FTR, "moscow"), ("SOV", "VVS Leningradskogo VO", FTR, "leningrad"),
    ("SOV", "VVS Kievskogo OVO", FTR, "kiev"), ("SOV", "VVS Belorusskogo OVO", FTR, "minsk"),
    ("SOV", "VVS Kharkovskogo VO", FTR, "kharkov"), ("SOV", "VVS Odesskogo VO", FTR, "odessa"),
    ("SOV", "VVS Zakavkazskogo VO", FTR, "tbilisi"), ("SOV", "VVS Dalnevostochnogo Fronta", FTR, "khabarovsk"),
    ("SOV", "Bombardirovochnaya Brigada Kiev", TAC, "kiev"), ("SOV", "Bombardirovochnaya Brigada Minsk", TAC, "minsk"),
    ("SOV", "Bombardirovochnaya Brigada Smolensk", TAC, "smolensk"), ("SOV", "Bombardirovochnaya Brigada Leningrad", TAC, "leningrad"),
    ("SOV", "Bombardirovochnaya Brigada Rostov", TAC, "rostov"), ("SOV", "Bombardirovochnaya Brigada Chita", TAC, "chita"),
    ("SOV", "Shturmovaya Brigada", CAS, "kharkov"),
    ("SOV", "1-ya Armiya Osobogo Naznacheniya", STR, "moscow"), ("SOV", "3-ya Armiya Osobogo Naznacheniya", STR, "rostov"),
    ("SOV", "VVS Baltiyskogo Flota", NAV, "kronstadt_air"), ("SOV", "VVS Chernomorskogo Flota", NAV, "sevastopol_air"),
    ("SOV", "VVS Tikhookeanskogo Flota", NAV, "vladivostok_air"), ("SOV", "Transportnaya Aviabrigada", TRA, "moscow"),
    # --- Japan (armé- och marinflyg) ---
    ("JAP", "Hikō Dai-1 Shūdan", FTR, "hsinking"), ("JAP", "Hikō Dai-2 Shūdan", FTR, "harbin"),
    ("JAP", "Hikō Dai-3 Shūdan", TAC, "keijo"), ("JAP", "Hikō Dai-4 Shūdan", TAC, "hsinking"),
    ("JAP", "Rikugun Hikō Sentai (Naichi)", FTR, "tokyo"),
    ("JAP", "Kanoya Kōkūtai", NAV, "kanoya"), ("JAP", "Kisarazu Kōkūtai", NAV, "kisarazu"), ("JAP", "Takao Kōkūtai", NAV, "takao_air"),
    ("JAP", "Dai-12 Kōkūtai", FTR, "takao_air"), ("JAP", "Dai-13 Kōkūtai", TAC, "kanoya"),
    # --- USA (Army Air Corps och marinflyget) ---
    ("USA", "1st Pursuit Group", FTR, "selfridge"), ("USA", "8th Pursuit Group", FTR, "langley"),
    ("USA", "2nd Bombardment Group", STR, "langley"), ("USA", "3rd Attack Group", CAS, "barksdale"),
    ("USA", "19th Bombardment Group", TAC, "march"), ("USA", "Patrol Wing 1", NAV, "san_diego_air"),
    ("USA", "Patrol Wing 5", NAV, "norfolk_air"), ("USA", "Hawaiian Air Force", FTR, "hickam"),
    ("USA", "Philippine Department Air Force", FTR, "clark"),
    # --- Övriga ---
    ("POL", "Brygada Pościgowa", FTR, "warsaw"), ("POL", "Lotnictwo Armii Kraków", FTR, "krakow"),
    ("POL", "Brygada Bombowa", TAC, "warsaw"),
    ("CHI", "Chinese Air Force Fighter Group", FTR, "chongqing"), ("CHI", "Chinese Air Force Bomber Group", TAC, "chengdu"),
    ("FIN", "Lentorykmentti 2", FTR, "helsinki_air"), ("SWE", "Flygflottilj F 8", FTR, "stockholm"),
    ("SWE", "Flygflottilj F 1", TAC, "stockholm"), ("NOR", "Hærens Flyvevesen", FTR, "oslo"),
    ("DEN", "Hærens Flyvertropper", FTR, "copenhagen_air"), ("HOL", "1e Luchtvaartregiment", FTR, "soesterberg"),
    ("HOL", "2e Luchtvaartregiment", TAC, "soesterberg"), ("BEL", "Aéronautique Militaire", FTR, "brussels"),
    ("ROM", "Aeronautica Regală Română", FTR, "bucharest"), ("ROM", "Grupul de Bombardament", TAC, "bucharest"),
    ("HUN", "Magyar Királyi Honvéd Légierő", FTR, "budapest"), ("YUG", "Vazduhoplovstvo Vojske", FTR, "belgrade"),
    ("YUG", "Bombarderski Puk", TAC, "belgrade"), ("GRE", "Polemikí Aeroporía", FTR, "athens"),
    ("TUR", "Türk Hava Kuvvetleri", FTR, "ankara"), ("SPA", "Ejército del Aire", FTR, "madrid"),
    ("SPA", "Grupo de Bombardeo", TAC, "madrid"), ("POR", "Aeronáutica Militar", FTR, "lisbon_air"),
]


def place_air_bases(provs, owner_of):
    """Nyckel → provins-id: närmaste landprovins som ägs av basens nation."""
    land = [p for p in provs if p.get("kind") != "sea" and "lat" in p]

    def dist(lat, lon, p):
        r = math.pi / 180
        dl, dn = (p["lat"] - lat) * r, (p["lon"] - lon) * r
        h = math.sin(dl / 2) ** 2 + math.cos(lat * r) * math.cos(p["lat"] * r) * math.sin(dn / 2) ** 2
        return 2 * 6371 * math.asin(min(1, math.sqrt(h)))

    out, warn = {}, []
    for key, (lat, lon, _lvl, owner) in AIR_BASES.items():
        cand = [p for p in land if owner_of(p["id"]) == owner]
        if not cand:
            warn.append(f"flygbas {key}: {owner} äger ingen provins")
            continue
        best = min(cand, key=lambda p: dist(lat, lon, p))
        d = dist(lat, lon, best)
        if d > 250:
            warn.append(f"flygbas {key}: närmaste provins i {owner} ({best['id']}) ligger {d:.0f} km bort")
        out[key] = best["id"]
    return out, warn


def place_sites(provs, owner_of, sites):
    """Nyckel → provins-id för luftvärn och radar (närmaste provins i ägarens land)."""
    land = [p for p in provs if p.get("kind") != "sea" and "lat" in p]

    def dist(lat, lon, p):
        return (p["lat"] - lat) ** 2 + ((p["lon"] - lon) * math.cos(lat * math.pi / 180)) ** 2

    out = {}
    for key, (lat, lon, lvl, owner) in sites.items():
        cand = [p for p in land if owner_of(p["id"]) == owner]
        if cand:
            pid = min(cand, key=lambda p: dist(lat, lon, p))["id"]
            out[pid] = max(out.get(pid, 0), lvl)
    return out


def air_defences(provs, owner_of):
    """Returnerar ({provins: luftvärn}, {provins: radar})."""
    return place_sites(provs, owner_of, AA_SITES), place_sites(provs, owner_of, RADAR_SITES)


def air(provs, owner_of, nations):
    """Returnerar (flygbaser {provins: nivå}, flottiljer, varningar)."""
    places, warn = place_air_bases(provs, owner_of)
    bases = {}
    for key, pid in places.items():
        bases[pid] = max(bases.get(pid, 0), AIR_BASES[key][2])
    wings = []
    for owner, name, typ, base in WINGS:
        if owner not in nations:
            warn.append(f"flottilj {name}: nationen {owner} finns inte")
            continue
        if base not in places:
            warn.append(f"flottilj {name}: basen {base} saknas")
            continue
        wings.append({"owner": owner, "name": name, "type": typ, "base": places[base]})
    return bases, wings, warn
