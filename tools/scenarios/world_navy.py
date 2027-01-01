"""Marinbaser och flottor 1939 för world_1939 (se plan/design-flotta-flyg.md).

Baserna anges med koordinater och placeras på närmaste kustprovins. Kapitalfartyg och
hangarfartyg är egna flottiljer; kryssare grupperas i eskadrar, jagare och ubåtar i
flottiljer. Fördelningen på baser följer ungefär läget 1 september 1939 (källor i SOURCES.md,
avsnittet om flottorna); detaljer är förenklade.
"""
import math

# nyckel: (lat, lon, nivå 1–10[, ägare]) – med ägare väljs närmaste kustprovins i det landet
NAVAL_BASES = {
    # Storbritannien och samväldet
    "scapa_flow": (58.9, -3.1, 8), "rosyth": (56.03, -3.4, 6), "portsmouth": (50.8, -1.1, 10),
    "plymouth": (50.37, -4.14, 8), "chatham": (51.38, 0.52, 6), "gibraltar": (36.14, -5.35, 6),
    "malta": (35.9, 14.5, 8), "alexandria": (31.2, 29.9, 8), "aden": (12.8, 45.0, 4),
    "trincomalee": (8.57, 81.23, 6), "singapore": (1.29, 103.85, 10), "hong_kong": (22.3, 114.2, 6),
    "halifax": (44.65, -63.57, 6), "freetown": (8.48, -13.23, 4), "simonstown": (-34.19, 18.43, 4),
    "bombay": (18.94, 72.84, 4), "sydney": (-33.86, 151.2, 6), "auckland": (-36.85, 174.76, 4),
    "esquimalt": (48.43, -123.43, 4),
    # Frankrike
    "brest": (48.38, -4.49, 10), "toulon": (43.12, 5.93, 10), "cherbourg": (49.64, -1.62, 6),
    "lorient": (47.75, -3.37, 4), "mers_el_kebir": (35.73, -0.7, 6), "bizerte": (37.27, 9.87, 6),
    "dakar": (14.7, -17.44, 4), "saigon": (10.78, 106.7, 4), "casablanca": (33.6, -7.6, 4),
    # Stora handelshamnar: de avgör hur stor armé som kan försörjas över havet (overseas.ts)
    "le_havre": (49.49, 0.11, 4), "bordeaux": (45.2, -0.9, 2), "antwerp": (51.25, 4.4, 6), "genoa": (44.4, 8.93, 4),
    "benghazi": (32.12, 20.07, 2), "haifa": (32.82, 34.98, 2), "calcutta": (22.55, 88.33, 4), "rangoon": (16.78, 96.16, 2),
    "trondheim": (63.43, 10.39, 2),
    # Tyskland
    "kiel": (54.32, 10.14, 10), "wilhelmshaven": (53.52, 8.13, 10), "pillau": (54.64, 19.9, 4),
    # Italien
    "taranto": (40.47, 17.24, 10), "la_spezia": (44.1, 9.82, 8), "naples": (40.84, 14.25, 6),
    "messina": (38.19, 15.55, 4), "brindisi": (40.64, 17.94, 4), "pola": (44.87, 13.85, 6),
    "tripoli": (32.9, 13.18, 4), "tobruk": (32.08, 23.96, 4), "massawa": (15.61, 39.45, 4),
    "leros": (37.15, 26.85, 4), "cagliari": (39.22, 9.12, 4),
    # USA
    "norfolk": (36.95, -76.33, 10), "new_york": (40.7, -74.0, 8), "boston": (42.36, -71.05, 6),
    "charleston": (32.78, -79.93, 4), "balboa": (8.95, -79.57, 4, "PAN"), "san_diego": (32.7, -117.2, 10, "USA"), "san_francisco": (37.8, -122.4, 8),
    "bremerton": (47.56, -122.63, 8), "pearl_harbor": (21.35, -157.97, 10), "cavite": (14.48, 120.9, 6),
    # Japan
    "yokosuka": (35.28, 139.67, 10), "kure": (34.24, 132.56, 10), "sasebo": (33.16, 129.72, 10),
    "maizuru": (35.47, 135.38, 8), "ryojun": (38.81, 121.26, 6), "takao": (22.62, 120.27, 4),
    # Kinas stora hamnar, som Japans armé försörjdes genom
    "shanghai": (31.2, 121.5, 4), "tsingtao": (36.1, 120.35, 4), "whampoa": (23.1, 113.35, 2), "haiphong": (20.86, 106.7, 2),
    # Sovjetunionen
    "kronstadt": (59.99, 29.77, 8), "sevastopol": (44.6, 33.52, 8), "polyarny": (69.2, 33.45, 4),
    "vladivostok": (43.1, 131.9, 8),
    # Övriga
    "gdynia": (54.52, 18.53, 4), "karlskrona": (56.16, 15.59, 6), "horten": (59.42, 10.48, 4),
    "bergen": (60.39, 5.32, 4), "den_helder": (52.96, 4.76, 6), "surabaya": (-7.2, 112.73, 6),
    "ferrol": (43.48, -8.23, 6), "cartagena": (37.6, -0.98, 6), "lisbon": (38.7, -9.15, 4),
    "salamis": (37.95, 23.5, 4), "kotor": (42.42, 18.77, 4), "constanta": (44.17, 28.65, 4),
    "istanbul": (41.0, 28.97, 6), "copenhagen": (55.68, 12.6, 4), "helsinki": (60.15, 24.95, 2),
    "tallinn": (59.44, 24.75, 2), "liepaja": (56.5, 21.0, 2), "puerto_belgrano": (-38.9, -62.1, 4),
    "rio_de_janeiro": (-22.9, -43.2, 4, "BRA"), "valparaiso": (-33.04, -71.63, 4), "sattahip": (12.65, 100.9, 2),
}


def place_bases(provs, owner):
    """Nyckel → provins-id: närmaste kustprovins (landprovins med havsgrannar)."""
    coast = [p for p in provs if p.get("kind") != "sea" and p.get("seaNeighbors")]

    def dist(lat, lon, p):
        r = math.pi / 180
        dl, dn = (p["lat"] - lat) * r, (p["lon"] - lon) * r
        h = math.sin(dl / 2) ** 2 + math.cos(lat * r) * math.cos(p["lat"] * r) * math.sin(dn / 2) ** 2
        return 2 * 6371 * math.asin(min(1, math.sqrt(h)))

    out, warn = {}, []
    for key, spec in NAVAL_BASES.items():
        lat, lon = spec[0], spec[1]
        cand = [p for p in coast if len(spec) < 4 or owner(p["id"]) == spec[3]] or coast
        best = min(cand, key=lambda p: dist(lat, lon, p))
        d = dist(lat, lon, best)
        if d > 250:
            warn.append(f"marinbas {key}: närmaste kust {best['id']} ligger {d:.0f} km bort")
        out[key] = best["id"]
    return out, warn


def S(t, *names):
    return [{"type": t, "name": n} for n in names]


BB, BC, CV, CA, CL, DD, SS, TP = ("battleship", "battlecruiser", "carrier", "heavy_cruiser",
                                  "light_cruiser", "destroyer", "submarine", "transport")

# (ägare, flottans namn, bas, flottiljer)
FLEETS = [
    # --- Tyskland (Kriegsmarine) ---
    ("GER", "Flottenstreitkräfte", "wilhelmshaven",
     S(BC, "Scharnhorst", "Gneisenau") + S(CA, "Admiral Hipper", "Deutschland", "Admiral Scheer", "Admiral Graf Spee")
     + S(CL, "Aufklärungsgruppe 1", "Aufklärungsgruppe 2") + S(DD, "1. Zerstörerflottille", "2. Zerstörerflottille")),
    ("GER", "Ostseestreitkräfte", "kiel",
     S(CA, "Blücher") + S(CL, "Leichte Kreuzer Ostsee") + S(DD, "3. Zerstörerflottille", "4. Zerstörerflottille")),
    ("GER", "U-Boot-Waffe", "kiel",
     S(SS, "U-Flottille Weddigen", "U-Flottille Saltzwedel", "U-Flottille Lohs", "U-Flottille Emsmann", "U-Flottille Hundius", "U-Flottille Wegener")),
    # --- Storbritannien (Royal Navy) ---
    ("ENG", "Home Fleet", "scapa_flow",
     S(BB, "HMS Nelson", "HMS Rodney", "HMS Royal Oak", "HMS Royal Sovereign", "HMS Ramillies")
     + S(BC, "HMS Hood", "HMS Renown", "HMS Repulse") + S(CV, "HMS Ark Royal")
     + S(CL, "2nd Cruiser Squadron", "18th Cruiser Squadron") + S(CA, "1st Cruiser Squadron")
     + S(DD, "6th Destroyer Flotilla", "7th Destroyer Flotilla", "8th Destroyer Flotilla")),
    ("ENG", "Channel Force", "portsmouth",
     S(BB, "HMS Resolution", "HMS Revenge") + S(CV, "HMS Courageous", "HMS Hermes")
     + S(CL, "Channel Cruiser Squadron") + S(DD, "Portsmouth Destroyer Flotilla", "Dover Patrol")),
    ("ENG", "Western Approaches", "plymouth",
     S(DD, "11th Destroyer Flotilla", "12th Destroyer Flotilla") + S(SS, "6th Submarine Flotilla")),
    ("ENG", "Rosyth Command", "rosyth", S(CL, "Humber Force") + S(SS, "2nd Submarine Flotilla")),
    ("ENG", "Mediterranean Fleet", "alexandria",
     S(BB, "HMS Warspite", "HMS Barham", "HMS Malaya") + S(CV, "HMS Glorious")
     + S(CL, "3rd Cruiser Squadron") + S(CA, "Mediterranean Heavy Squadron")
     + S(DD, "1st Destroyer Flotilla", "2nd Destroyer Flotilla", "3rd Destroyer Flotilla")),
    ("ENG", "Malta Submarines", "malta", S(SS, "1st Submarine Flotilla")),
    ("ENG", "China Station", "singapore",
     S(CV, "HMS Eagle") + S(CA, "5th Cruiser Squadron") + S(DD, "21st Destroyer Flotilla") + S(SS, "4th Submarine Flotilla")),
    ("ENG", "East Indies Station", "trincomalee", S(CL, "4th Cruiser Squadron")),
    ("ENG", "America and West Indies", "halifax", S(CL, "8th Cruiser Squadron")),
    ("ENG", "South Atlantic Station", "freetown", S(CA, "Force G"), ),
    ("AST", "Royal Australian Navy", "sydney", S(CA, "HMAS Australia", "HMAS Canberra") + S(CL, "Australian Cruiser Squadron") + S(DD, "Scrap Iron Flotilla")),
    ("CAN", "Royal Canadian Navy", "halifax", S(DD, "Canadian Destroyer Flotilla")),
    ("NZL", "New Zealand Division", "auckland", S(CL, "HMS Achilles", "HMS Leander")),
    # --- Frankrike (Marine nationale) ---
    ("FRA", "Force de Raid", "brest",
     S(BC, "Dunkerque", "Strasbourg") + S(CL, "4e Division de Croiseurs") + S(DD, "2e Escadre légère", "Flottille de Brest")),
    ("FRA", "Escadre de l'Atlantique", "brest",
     S(BB, "Bretagne", "Provence", "Lorraine") + S(CV, "Béarn") + S(SS, "Sous-marins de l'Atlantique", "Sous-marins de la Manche")),
    ("FRA", "Division de Cherbourg", "cherbourg", S(BB, "Courbet", "Paris") + S(DD, "Flottille de Cherbourg")),
    ("FRA", "Escadre de la Méditerranée", "toulon",
     S(CA, "1re Division de Croiseurs", "3e Division de Croiseurs") + S(CL, "3e Division Légère")
     + S(DD, "3e Escadre légère", "5e Escadre légère") + S(SS, "Sous-marins de Toulon", "Sous-marins de Toulon II")),
    ("FRA", "Forces de Bizerte", "bizerte", S(DD, "Flottille de Bizerte") + S(SS, "Sous-marins de Bizerte")),
    ("FRA", "Forces Navales d'Extrême-Orient", "saigon", S(CL, "Lamotte-Picquet")),
    # --- Italien (Regia Marina) ---
    ("ITA", "1ª Squadra Navale", "taranto",
     S(BB, "Conte di Cavour", "Giulio Cesare") + S(CA, "1ª Divisione Incrociatori") + S(CL, "8ª Divisione Incrociatori")
     + S(DD, "7ª Squadriglia Cacciatorpediniere", "8ª Squadriglia Cacciatorpediniere", "9ª Squadriglia Cacciatorpediniere")),
    ("ITA", "2ª Squadra Navale", "la_spezia",
     S(CA, "3ª Divisione Incrociatori") + S(CL, "2ª Divisione Incrociatori", "4ª Divisione Incrociatori")
     + S(DD, "10ª Squadriglia Cacciatorpediniere", "11ª Squadriglia Cacciatorpediniere")),
    ("ITA", "Sommergibili del Tirreno", "naples", S(SS, "I Gruppo Sommergibili", "II Gruppo Sommergibili", "III Gruppo Sommergibili")),
    ("ITA", "Sommergibili dello Ionio", "taranto", S(SS, "IV Gruppo Sommergibili", "V Gruppo Sommergibili")),
    ("ITA", "Comando Marina Messina", "messina", S(DD, "12ª Squadriglia Cacciatorpediniere") + S(SS, "VI Gruppo Sommergibili")),
    ("ITA", "Mar Rosso", "massawa", S(DD, "Squadriglia del Mar Rosso") + S(SS, "Sommergibili del Mar Rosso")),
    # --- Sovjetunionen ---
    ("SOV", "Krasnoznamyonny Baltiysky Flot", "kronstadt",
     S(BB, "Marat", "Oktyabrskaya Revolutsiya") + S(CL, "Kirov") + S(DD, "Baltic Destroyer Division")
     + S(SS, "1st Baltic Submarine Brigade", "2nd Baltic Submarine Brigade")),
    ("SOV", "Chernomorsky Flot", "sevastopol",
     S(BB, "Parizhskaya Kommuna") + S(CL, "Krasny Kavkaz", "Chervona Ukraina") + S(DD, "Black Sea Destroyer Division")
     + S(SS, "Black Sea Submarine Brigade")),
    ("SOV", "Severny Flot", "polyarny", S(DD, "Northern Destroyer Division") + S(SS, "Northern Submarine Brigade")),
    ("SOV", "Tikhookeansky Flot", "vladivostok", S(DD, "Pacific Destroyer Division") + S(SS, "1st Pacific Submarine Brigade", "2nd Pacific Submarine Brigade", "3rd Pacific Submarine Brigade")),
    # --- USA ---
    ("USA", "Battle Force", "san_diego",
     S(BB, "USS California", "USS Tennessee", "USS Maryland", "USS Colorado", "USS West Virginia", "USS Pennsylvania",
       "USS Arizona", "USS Nevada", "USS Oklahoma", "USS New Mexico", "USS Mississippi", "USS Idaho")
     + S(CV, "USS Lexington", "USS Saratoga", "USS Enterprise")
     + S(CA, "Cruiser Division 4", "Cruiser Division 5", "Cruiser Division 6") + S(CL, "Cruiser Division 9")
     + S(DD, "Destroyer Squadron 1", "Destroyer Squadron 2", "Destroyer Squadron 3", "Destroyer Squadron 4")),
    ("USA", "Hawaiian Detachment", "pearl_harbor", S(CA, "Cruiser Division 7") + S(SS, "Submarine Squadron 4")),
    ("USA", "Atlantic Squadron", "norfolk",
     S(BB, "USS New York", "USS Texas", "USS Arkansas") + S(CV, "USS Ranger", "USS Yorktown")
     + S(CA, "Cruiser Division 8") + S(DD, "Destroyer Squadron 10", "Destroyer Squadron 11") + S(SS, "Submarine Squadron 2")),
    ("USA", "Scouting Force (West)", "san_francisco", S(CL, "Cruiser Division 2", "Cruiser Division 3") + S(SS, "Submarine Squadron 6")),
    ("USA", "Asiatic Fleet", "cavite", S(CA, "USS Houston") + S(CL, "USS Marblehead") + S(DD, "Destroyer Squadron 29") + S(SS, "Submarine Squadron 5")),
    # --- Japan (Kaigun) ---
    ("JAP", "Rengō Kantai", "kure",
     S(BB, "Nagato", "Mutsu", "Ise", "Hyūga", "Fusō", "Yamashiro") + S(CV, "Akagi", "Kaga")
     + S(CA, "Sentai 4", "Sentai 5") + S(CL, "Suirai Sentai 1")
     + S(DD, "Kuchikukantai 1", "Kuchikukantai 2", "Kuchikukantai 3")),
    ("JAP", "Dai-ni Kantai", "yokosuka",
     S(BC, "Kongō", "Haruna", "Kirishima", "Hiei") + S(CV, "Sōryū", "Hiryū", "Ryūjō", "Hōshō")
     + S(CA, "Sentai 7", "Sentai 8") + S(CL, "Suirai Sentai 2") + S(DD, "Kuchikukantai 4", "Kuchikukantai 5")),
    ("JAP", "Sensui Butai", "sasebo", S(SS, "Sensuitai 1", "Sensuitai 2", "Sensuitai 3", "Sensuitai 4", "Sensuitai 5")),
    ("JAP", "Shina Hōmen Kantai", "ryojun", S(CA, "Sentai 6") + S(CL, "Sentai 14") + S(DD, "Kuchikukantai 6")),
    ("JAP", "Maizuru Chinjufu", "maizuru", S(CL, "Sentai 3") + S(DD, "Kuchikukantai 7")),
    # --- Mindre sjömakter ---
    ("POL", "Polska Marynarka Wojenna", "gdynia", S(DD, "Dywizjon Kontrtorpedowców") + S(SS, "Dywizjon Okrętów Podwodnych")),
    ("NOR", "Sjøforsvaret", "horten", S(CA, "Norge-klassen") + S(DD, "Jagerdivisjon")),
    ("SWE", "Kustflottan", "karlskrona", S(CA, "Sverige-klassen", "Gotland") + S(DD, "Jagardivision") + S(SS, "Ubåtsdivision")),
    ("DEN", "Søværnet", "copenhagen", S(CA, "Niels Juel")),
    ("FIN", "Merivoimat", "helsinki", S(CA, "Väinämöinen", "Ilmarinen") + S(SS, "Sukellusvenelaivue")),
    ("HOL", "Koninklijke Marine", "den_helder", S(CL, "HNLMS Sumatra") + S(DD, "Divisie Torpedobootjagers Nederland") + S(SS, "Onderzeedienst Nederland")),
    ("HOL", "Eskader Nederlands-Indië", "surabaya", S(CL, "HNLMS De Ruyter", "HNLMS Java") + S(DD, "Divisie Torpedobootjagers Indië") + S(SS, "Onderzeedienst Indië")),
    ("SPA", "Armada Española", "ferrol", S(CA, "Canarias") + S(CL, "Almirante Cervera") + S(DD, "Flotilla de Destructores")),
    ("SPA", "Base de Cartagena", "cartagena", S(CL, "Navarra") + S(SS, "Flotilla de Submarinos")),
    ("TUR", "Türk Deniz Kuvvetleri", "istanbul", S(BC, "Yavuz") + S(DD, "Muhrip Filotillası") + S(SS, "Denizaltı Filotillası")),
    ("GRE", "Polemikó Naftikó", "salamis", S(CA, "Georgios Averof") + S(DD, "Stolíska Antitorpillikón")),
    ("YUG", "Kraljevska Mornarica", "kotor", S(DD, "Divizija Razarača") + S(SS, "Podmornička Divizija")),
    ("ROM", "Marina Regală Română", "constanta", S(DD, "Escadrila de Distrugătoare")),
    ("POR", "Marinha Portuguesa", "lisbon", S(DD, "Flotilha de Contratorpedeiros")),
    ("ARG", "Armada Argentina", "puerto_belgrano", S(BB, "ARA Rivadavia", "ARA Moreno") + S(CA, "División de Cruceros") + S(DD, "Flotilla de Destructores")),
    ("BRA", "Marinha do Brasil", "rio_de_janeiro", S(BB, "Minas Geraes", "São Paulo") + S(DD, "Flotilha de Contratorpedeiros")),
    ("CHL", "Armada de Chile", "valparaiso", S(BB, "Almirante Latorre") + S(DD, "Flotilla de Destructores")),
    ("SIA", "Royal Thai Navy", "sattahip", S(CA, "Sri Ayudhya-klassen")),
    # --- Trupptransporter (rekvirerade handelsfartyg, 1 division per flottilj) ---
    # Representativa: de stora sjömakterna kunde 1939 snabbt ställa tonnage till förfogande
    # (BEF över Kanalen, japanska landstigningar i Kina, tyska Weserübung 1940).
    ("ENG", "Sea Transport Service", "portsmouth", S(TP, "1st Transport Flotilla", "2nd Transport Flotilla", "3rd Transport Flotilla", "4th Transport Flotilla")),
    ("GER", "Seetransportflottille", "kiel", S(TP, "1. Seetransportstaffel", "2. Seetransportstaffel", "3. Seetransportstaffel")),
    ("JAP", "Senpaku Butai", "kure", S(TP, "Dai-ichi Yusō Sentai", "Dai-ni Yusō Sentai", "Dai-san Yusō Sentai", "Dai-yon Yusō Sentai", "Dai-go Yusō Sentai", "Dai-roku Yusō Sentai", "Dai-shichi Yusō Sentai", "Dai-hachi Yusō Sentai")),
    ("USA", "Naval Transportation Service", "norfolk", S(TP, "Transport Division 1", "Transport Division 2")),
    ("ITA", "Trasporti Militari", "naples", S(TP, "1° Gruppo Trasporti", "2° Gruppo Trasporti")),
    ("FRA", "Transports Maritimes", "toulon", S(TP, "1re Flottille de Transport", "2e Flottille de Transport")),
    ("SOV", "Transportny Otryad", "sevastopol", S(TP, "1-y Transportny Otryad")),
]


def navy(provs, owner_of, nations, access=()):
    """Returnerar (marinbaser {provins: nivå}, flottor, varningar)."""
    places, warn = place_bases(provs, owner_of)
    bases = {}
    for key, pid in places.items():
        bases[pid] = max(bases.get(pid, 0), NAVAL_BASES[key][2])
    fleets = []
    for owner, name, base, ships in FLEETS:
        if owner not in nations:
            warn.append(f"flotta {name}: nationen {owner} finns inte")
            continue
        pid = places[base]
        if owner_of(pid) != owner and (owner, owner_of(pid)) not in set(map(tuple, access)):
            warn.append(f"flotta {name}: basen {base} ({pid}) ägs av {owner_of(pid)}, inte {owner}")
        fleets.append({"owner": owner, "name": name, "base": pid, "ships": ships})
    return bases, fleets, warn
