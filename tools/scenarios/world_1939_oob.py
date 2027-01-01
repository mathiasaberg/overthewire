#!/usr/bin/env python3
"""
Stridsordning (order of battle) för scenariot "World 1939" (1 september 1939).

En enhet = en division. Brigader (kavalleribrigader, bergsbrigader, gränstrupper) blir egna,
mindre enheter med lägre styrka. Kinesiska divisioner har reducerad styrka (4 000–5 000 man
mot en europeisk divisions 12 000–17 000).

Varje grupp anges med en ankarpunkt (lon, lat). Enheterna placeras i de närmaste provinserna
som nationen kontrollerar (eller som en värdnation med militär passage kontrollerar), högst
MAX_PER_PROVINCE per provins, utspritt över gruppens närmaste provinser.

Källor: se packages/data/scenarios/world_1939/SOURCES.md.

Kör:  python3 tools/scenarios/world_1939_oob.py
Skriver units, wars, militaryAccess, aiHold och flodhamnar i scenario.json (indent=1, som originalet).
"""
import json
import math
import os
import sys

from world_navy import navy
from world_air import air, air_defences

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SCEN = os.path.join(ROOT, "packages/data/scenarios/world_1939/scenario.json")
PROV = os.path.join(ROOT, "packages/data/maps/world/provinces.json")
MAX_PER_PROVINCE = 3
MAX_DIST_KM = 600



# Upprustning i fred för de neutrala stormakterna (rearmament.ts, design-ai.md § steg 4): mål för
# divisioner och flygflottiljer när de gick in i kriget, i jämn takt från starten. Röda armén
# växte från ungefär 140 till över 300 (ofta halvfulla, utan artilleri och befäl) divisioner till juni
# 1941; spelets mål är mycket lägre eftersom divisionerna här är fulla och utrustade. USA:s armé växte från 9 till 36 divisioner till Pearl Harbor.
REARMAMENT_1939 = {
    "SOV": {"divisions": 200, "wings": 30, "by": "1941-06-22"},
    "USA": {"divisions": 37, "wings": 32, "by": "1941-12-07"},
    "JAP": {"divisions": 80, "wings": 18, "by": "1941-12-07"},
    "ITA": {"divisions": 80, "wings": 16, "by": "1940-06-10"},
}

def ordinal(n):
    if 10 <= n % 100 <= 20:
        suf = "th"
    else:
        suf = {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suf}"


def fr(n):
    return "1re" if n == 1 else f"{n}e"


# Grupp: (nation, lon, lat, [(namn, typ, styrka)], värd eller None)
GROUPS = []


def g(tag, lon, lat, units, host=None):
    GROUPS.append((tag, lon, lat, units, host))


def U(names, typ="infantry", strength=100):
    return [(n, typ, strength) for n in names]


# ---------------------------------------------------------------- Tyskland (GER)
def de_id(ns, strength=100):
    return U([f"{n}. Infanterie-Division" for n in ns], "infantry", strength)


def de_pz(ns):
    return U([f"{n}. Panzer-Division" for n in ns], "armor")


def de_mot(ns):
    return U([f"{n}. Infanterie-Division (mot.)" for n in ns], "motorized")


def de_lt(ns):
    return U([f"{n}. Leichte Division" for n in ns], "motorized")


def de_geb(ns):
    return U([f"{n}. Gebirgs-Division" for n in ns], "mountain")


# Heeresgruppe Nord – 4. Armee (Pommern)
g("GER", 17.0, 53.7, de_id([3, 32, 50]) + de_mot([2, 20]) + de_pz([3]) + de_id([23, 218]))
g("GER", 16.7, 53.15, U(["Brigade Netze"], "infantry", 40) + de_id([73, 206, 208]))
# Heeresgruppe Nord – 3. Armee (Ostpreußen)
g("GER", 20.5, 53.6, de_id([11, 61, 21, 228, 1, 12, 217]) + U(["Panzer-Division Kempf"], "armor")
  + de_pz([10]) + U(["1. Kavallerie-Brigade"], "cavalry", 50)
  + U(["Brigade Lötzen", "Brigade Goldap"], "infantry", 40))
g("GER", 19.4, 54.15, U(["Brigade Eberhardt"], "infantry", 40))
# Heeresgruppe Süd – 8. Armee (Schlesien)
g("GER", 17.6, 51.3, de_id([10, 17, 24, 30]) + U(["Leibstandarte SS Adolf Hitler"], "motorized", 35))
# Heeresgruppe Süd – 10. Armee (Oberschlesien)
g("GER", 18.3, 50.9, de_pz([1, 4]) + de_lt([1, 2, 3]) + de_mot([13, 29]) + de_id([14, 31, 18, 19, 4, 46]))
# Heeresgruppe Süd – 14. Armee (Oberschlesien/Mähren och Slowakei)
g("GER", 18.5, 50.0, de_id([8, 28, 239, 7, 44, 45]) + de_pz([5]) + de_geb([1, 2]))
g("GER", 19.4, 49.15, de_pz([2]) + de_lt([4]) + de_geb([3]), host="SLK")
# Reserv Heeresgruppe Süd
g("GER", 17.0, 51.0, de_id([27, 62, 68, 213, 221]))
# Heeresgruppe C (väst)
g("GER", 7.0, 49.35, de_id([9, 15, 33, 34, 36, 52, 71, 75, 79, 246]))  # 1. Armee, Saarpfalz
g("GER", 8.0, 48.3, de_id([5, 25, 35, 78, 212, 215, 260, 262]))  # 7. Armee, Oberrhein
g("GER", 6.6, 50.5, de_id([16, 26, 69, 86, 87, 211, 214, 227]))  # 5. Armee, Eifel
g("GER", 6.8, 51.5, de_id([216, 225, 253, 254]))  # Armeeabteilung A, Niederrhein
# OKH-reserv i inlandet
g("GER", 10.0, 51.5, de_id([22, 93, 95, 223, 231, 251, 263, 267, 268, 269]))
# Fallskärmsjägare: Students 7. Flieger-Division (under uppbyggnad 1939) vid Berlin med KGr zbV 1.
g("GER", 13.4, 52.52, U(["7. Flieger-Division"], "paratrooper", 60))

# ---------------------------------------------------------------- Polen (POL)


def pl_dp(ns, typ="infantry"):
    return U([f"{n} Dywizja Piechoty" for n in ns], typ)


def pl_leg(ns):
    return U([f"{n} Dywizja Piechoty Legionów" for n in ns])


def pl_bk(names):
    return U([f"{n} Brygada Kawalerii" for n in names], "cavalry", 50)


g("POL", 20.5, 53.0, pl_dp([8, 20]) + pl_bk(["Mazowiecka", "Nowogródzka"]))  # Armia Modlin
g("POL", 18.2, 53.4, pl_dp([4, 9, 15, 16, 27]) + pl_bk(["Pomorska"]))  # Armia Pomorze
g("POL", 17.2, 52.4, pl_dp([14, 17, 25, 26]) + pl_bk(["Wielkopolska", "Podolska"]))  # Armia Poznań
g("POL", 18.8, 51.5, pl_leg([2]) + pl_dp([10, 28, 30]) + pl_bk(["Wołyńska", "Kresowa"]))  # Armia Łódź
g("POL", 19.6, 50.1, pl_dp([6, 7, 23, 55]) + pl_dp([21], "mountain") + pl_bk(["Krakowska"])
  + U(["10 Brygada Kawalerii (zmot.)"], "motorized", 50) + U(["1 Brygada Górska"], "mountain", 50))  # Armia Kraków
g("POL", 21.5, 49.6, pl_dp([22], "mountain") + pl_dp([38])
  + U(["2 Brygada Górska", "3 Brygada Górska"], "mountain", 50))  # Armia Karpaty
g("POL", 20.0, 51.3, pl_leg([3]) + pl_dp([12, 13, 19, 29, 36, 39]) + pl_bk(["Wileńska"]))  # Armia Prusy
g("POL", 22.0, 53.2, pl_dp([18, 33]) + pl_bk(["Podlaska", "Suwalska"]))  # SGO Narew
g("POL", 21.4, 52.6, pl_leg([1]) + pl_dp([35, 41]))  # Grupa Wyszków
g("POL", 21.0, 52.2, pl_dp([44, 45]) + U(["Warszawska Brygada Pancerno-Motorowa"], "motorized", 50))
g("POL", 23.0, 49.8, pl_dp([5, 11, 24]))  # Lwów/Przemyśl
g("POL", 25.5, 53.5, U(["Korpus Ochrony Pogranicza (Wilno)"], "infantry", 50))
g("POL", 26.0, 51.6, U(["Korpus Ochrony Pogranicza (Polesie)"], "infantry", 50))
g("POL", 25.8, 49.5, U(["Korpus Ochrony Pogranicza (Podole)"], "infantry", 50))

# ---------------------------------------------------------------- Sovjetunionen (SOV)
USED_SOV = set()


def su_rd(ns, strength=100):
    USED_SOV.update(ns)
    return U([f"{ordinal(n)} Rifle Division" for n in ns], "infantry", strength)


def su_cd(ns):
    return U([f"{ordinal(n)} Cavalry Division" for n in ns], "cavalry")


# Vitryska militärdistriktet (sedan Vitryska fronten)
# Luftburen brigad (representativ placering vid Moskva, med transportflyget).
g("SOV", 37.6, 55.75, U(["201-ya Vozdushno-desantnaya Brigada"], "paratrooper", 40))
g("SOV", 27.2, 53.8, su_rd([2, 4, 5, 8, 27, 33, 50, 52, 55, 100, 139, 143, 145])
  + su_cd([4, 6, 7, 11, 24, 36]) + U(["15th Tank Corps"], "armor"))
# Kievs särskilda militärdistrikt (sedan Ukrainska fronten)
g("SOV", 27.5, 50.0, su_rd([44, 45, 60, 72, 81, 87, 96, 97, 99])
  + su_cd([3, 5, 14, 16, 32, 34]) + U(["25th Tank Corps"], "armor"))
# Leningrads militärdistrikt
g("SOV", 30.0, 60.0, su_rd([24, 43, 49, 70, 90, 123, 142]))
g("SOV", 34.3, 61.8, su_rd([18, 168]))
g("SOV", 32.4, 67.2, su_rd([54, 104]))
g("SOV", 33.0, 68.9, su_rd([14]))
# 1:a armégruppen i Mongoliet (Chalchin Gol)
g("SOV", 117.5, 47.8, U(["36th Motorized Rifle Division"], "motorized") + su_rd([57, 82])
  + U(["6th Tank Brigade", "11th Tank Brigade"], "armor", 50), host="MON")
# Fjärran Östern: 1:a och 2:a Röda fanans armé, Transbajkal
g("SOV", 132.0, 43.8, su_rd([22, 26, 32, 39, 40, 59, 105]))
g("SOV", 135.0, 48.5, su_rd([3, 12, 34, 66, 69, 78]))
g("SOV", 127.5, 50.3, su_rd([102, 35]))
g("SOV", 113.5, 52.0, su_rd([65, 93, 94]) + su_cd([8, 15]))
# Inre militärdistrikt (numreringen är representativ, se SOURCES.md)
INTERIOR = [
    (37.6, 55.7, 6), (35.9, 56.9, 4), (36.2, 50.0, 5), (36.1, 52.9, 4), (39.7, 47.2, 3),
    (43.5, 43.5, 2), (44.8, 41.7, 3), (49.9, 40.4, 2), (44.5, 40.2, 1), (69.2, 41.3, 2),
    (58.4, 37.9, 2), (50.1, 53.2, 4), (60.6, 56.8, 3), (82.9, 55.0, 3), (30.5, 50.4, 4),
    (30.0, 47.2, 6), (31.0, 54.8, 4),
]
_pool = [n for n in range(1, 200) if n not in USED_SOV and n not in (36, 57, 82, 102)]
for lon, lat, k in INTERIOR:
    ns, _pool = _pool[:k], _pool[k:]
    g("SOV", lon, lat, su_rd(ns))
g("SOV", 40.0, 46.0, su_cd([10, 12]))  # Nordkaukasus
g("SOV", 69.0, 40.5, su_cd([18, 19, 20, 21]))  # Centralasien (bergskavalleri)

# ---------------------------------------------------------------- Frankrike (FRA)


def fr_di(ns, strength=100):
    return U([f"{fr(n)} Division d'Infanterie" for n in ns], "infantry", strength)


def fr_dim(ns):
    return U([f"{fr(n)} Division d'Infanterie Motorisée" for n in ns], "motorized")


def fr_dlm(ns):
    return U([f"{fr(n)} Division Légère Mécanique" for n in ns], "armor")


def fr_dlc(ns):
    return U([f"{fr(n)} Division Légère de Cavalerie" for n in ns], "cavalry")


def fr_dina(ns):
    return U([f"{fr(n)} Division d'Infanterie Nord-Africaine" for n in ns])


def fr_dic(ns):
    return U([f"{fr(n)} Division d'Infanterie Coloniale" for n in ns])


def fr_dia(ns, typ="infantry"):
    return U([f"{fr(n)} Division d'Infanterie Alpine" for n in ns], typ)


def fr_dafr(ns, strength=100):
    return U([f"{fr(n)} Division d'Infanterie d'Afrique" for n in ns], "infantry", strength)


g("FRA", 3.0, 50.6, fr_dim([1, 9, 25]) + fr_dlm([1, 2]) + fr_di([21, 60, 68]))  # Flandern
g("FRA", 3.8, 50.3, fr_dim([5, 12, 15]) + fr_di([4, 43]) + fr_dlc([1, 4]) + fr_dina([1, 2]))
g("FRA", 4.8, 49.7, fr_di([18, 22, 53, 55, 61, 71]) + fr_dlc([2, 3, 5]) + fr_dic([3]))  # Ardennerna
g("FRA", 6.3, 49.15, fr_dim([3]) + fr_di([2, 11, 20, 26, 42, 47, 51, 56, 58]) + fr_dina([4]))  # Lorraine
g("FRA", 7.5, 48.4, fr_di([13, 16, 23, 24, 44, 45, 52, 54, 62, 63, 67, 70]))  # Alsace
g("FRA", 6.6, 45.0, fr_dia([27, 28, 30, 64], "mountain"))  # Alperna
g("FRA", 7.0, 43.9, fr_dia([65, 66], "mountain"))
g("FRA", 2.4, 48.9, fr_dic([1, 2]) + fr_di([41, 57, 87]))  # Reserv
g("FRA", 10.4, 33.6, fr_dafr([81, 82, 83, 88]))  # Tunisien (Mareth)
g("FRA", 3.0, 36.7, fr_dafr([84, 85]) + U(["Division d'Oran", "Division de Constantine"]))
g("FRA", -6.0, 34.0, U(["Division de Casablanca", "Division de Fès", "Division de Meknès", "Division de Marrakech"]))
g("FRA", 36.3, 33.5, fr_dafr([86]) + fr_di([191, 192], 70))  # Levanten
g("FRA", 105.8, 21.0, U(["Division du Tonkin"], "infantry", 60))
g("FRA", 106.7, 10.8, U(["Division de Cochinchine-Cambodge"], "infantry", 60))
g("FRA", -17.4, 14.7, U(["Troupes de l'AOF"], "infantry", 50))
g("FRA", 43.1, 11.6, U(["Troupes de la Côte française des Somalis"], "infantry", 30))

# ---------------------------------------------------------------- Storbritannien (ENG) och dominions


def uk_div(ns, strength=100):
    return U([f"{ordinal(n)} Infantry Division" for n in ns], "infantry", strength)


g("ENG", -1.0, 51.25, uk_div([1, 2, 3, 4, 5]) + U(["1st Armoured Division"], "armor"))  # Aldershot/Salisbury
g("ENG", -0.5, 51.6, uk_div([12, 18, 44]) + U(["1st London Division", "2nd London Division"]))
g("ENG", -3.5, 50.8, uk_div([43, 45]))
g("ENG", -4.0, 56.0, uk_div([15, 51, 52]))
g("ENG", -1.6, 54.6, uk_div([23, 50]))
g("ENG", -2.3, 53.5, uk_div([42, 55, 66]))
g("ENG", -1.4, 53.4, uk_div([46, 49]))
g("ENG", -1.9, 52.5, uk_div([48, 61]))
g("ENG", -3.2, 51.6, uk_div([38, 53]))
g("ENG", 27.2, 31.3, U(["Mobile Division (Egypt)"], "armor", 70)
  + U(["4th Indian Infantry Division"], "infantry", 70), host="EGY")
g("ENG", 35.2, 31.8, uk_div([7, 8], 70))  # Palestina
g("ENG", 32.5, 15.6, U(["Sudan Defence Force"], "infantry", 40))
g("ENG", 36.8, -1.3, U(["King's African Rifles"], "infantry", 40))
g("ENG", 14.5, 35.9, U(["Malta Garrison"], "infantry", 30))
g("ENG", 103.8, 1.4, U(["Malaya Command"], "infantry", 60))
g("ENG", 114.2, 22.3, U(["Hong Kong Garrison"], "infantry", 40))
g("ENG", 96.2, 16.8, U(["Burma Rifles"], "infantry", 40))
g("ENG", 71.5, 34.0, U(["Peshawar District", "Kohat District", "Waziristan District"], "infantry", 60))
g("ENG", 73.0, 33.6, U(["Rawalpindi District"], "infantry", 60))
g("ENG", 67.0, 30.2, U(["Quetta District"], "infantry", 60))
g("ENG", 74.3, 31.5, U(["Lahore District"], "infantry", 60))
g("ENG", 77.2, 28.6, U(["Meerut District"], "infantry", 60))
g("ENG", 78.5, 17.4, U(["Deccan District"], "infantry", 50))

g("CAN", -79.4, 43.7, U(["1st Canadian Infantry Division", "2nd Canadian Infantry Division"], "infantry", 60))
g("AST", 151.2, -33.9, U(["1st Division (Militia)", "2nd Division (Militia)", "1st Cavalry Division (Militia)"], "infantry", 50))
g("AST", 145.0, -37.8, U(["3rd Division (Militia)", "4th Division (Militia)"], "infantry", 50))
g("AST", 153.0, -27.5, U(["5th Division (Militia)"], "infantry", 50))
g("NZL", 174.8, -41.3, U(["New Zealand Territorial Force"], "infantry", 50))
g("SAF", 28.2, -25.7, U(["Union Defence Force"], "infantry", 60))
g("IRE", -6.3, 53.35, U(["Irish Army"], "infantry", 50))

# ---------------------------------------------------------------- USA


g("USA", -74.0, 40.6, U(["1st Infantry Division"], "infantry", 70))
g("USA", -98.5, 29.4, U(["2nd Infantry Division"], "infantry", 70))
g("USA", -122.5, 47.1, U(["3rd Infantry Division"], "infantry", 60))
g("USA", -106.4, 31.8, U(["1st Cavalry Division"], "cavalry", 70))
g("USA", -96.8, 39.1, U(["2nd Cavalry Division"], "cavalry", 50))
g("USA", -85.9, 37.9, U(["7th Cavalry Brigade (Mechanized)"], "armor", 40))
g("USA", -158.0, 21.4, U(["Hawaiian Division"], "infantry", 80))
g("USA", 121.0, 14.6, U(["Philippine Division"], "infantry", 60), host="PHI")
g("USA", -79.5, 9.0, U(["Panama Canal Department"], "infantry", 40), host="PAN")
g("PHI", 120.6, 15.5, U(["1st Regular Division"], "infantry", 40))

# ---------------------------------------------------------------- Italien (ITA)


def it(names, typ="infantry", strength=100):
    return U([f"Divisione {n}" for n in names], typ, strength)


g("ITA", 7.3, 45.0, it(["Superga", "Sforzesca", "Ravenna", "Livorno", "Assietta", "Cacciatori delle Alpi", "Forlì"]))
g("ITA", 7.6, 44.3, it(["Cosseria", "Cuneo", "Modena", "Cremona", "Legnano", "Cagliari"]))
g("ITA", 7.3, 45.4, it(["alpina Taurinense", "alpina Tridentina", "alpina Cuneense", "alpina Pusteria"], "mountain"))
g("ITA", 10.5, 45.2, it(["motorizzata Trento", "motorizzata Trieste"], "motorized")
  + it(["corazzata Ariete", "corazzata Littorio"], "armor")
  + it(["celere Eugenio di Savoia", "celere Emanuele Filiberto Testa di Ferro",
        "celere Principe Amedeo Duca d'Aosta"], "cavalry")
  + it(["Pasubio", "Piave", "Torino"]))
g("ITA", 13.7, 45.8, it(["Sassari", "Re", "Isonzo", "Bergamo", "Lombardia", "Friuli", "Messina", "Brennero"]))
g("ITA", 19.9, 41.0, it(["Ferrara", "Arezzo", "Venezia"]) + it(["corazzata Centauro"], "armor")
  + it(["alpina Julia"], "mountain"))  # Albanien
g("ITA", 12.5, 32.6, it(["Pavia", "Bologna", "Brescia", "Savona", "Sabratha", "Sirte"])
  + it(["CC.NN. 23 Marzo", "CC.NN. 28 Ottobre"]) + it(["libica 1", "libica 2"], "infantry", 70))  # Tripolitanien
g("ITA", 22.0, 32.3, it(["Marmarica", "Cirene", "Catanzaro", "CC.NN. 3 Gennaio"]))  # Cyrenaica
g("ITA", 38.7, 9.0, it(["Granatieri di Savoia", "Cacciatori d'Africa"], "infantry", 80))  # Etiopien
g("ITA", 38.9, 15.3, U(["1a Divisione Eritrea", "2a Divisione Eritrea"], "infantry", 60))
g("ITA", 45.3, 2.0, U(["Comando Truppe Somalia"], "infantry", 50))
g("ITA", 28.0, 36.3, it(["Regina"], "infantry", 70))  # Dodekanesos
g("ITA", 14.0, 37.5, it(["Aosta", "Napoli"]))
g("ITA", 9.0, 39.6, it(["Sabauda", "Calabria"]))
g("ITA", 16.0, 40.6, it(["Piemonte", "Bari", "Taro", "Parma", "Siena"]))
g("ITA", 12.5, 42.4, it(["Lupi di Toscana", "Po", "Pinerolo", "Marche", "Acqui", "Puglie", "Firenze", "Casale"]))

# ---------------------------------------------------------------- Japan (JAP)


def jp(ns, strength=100):
    return U([f"{ordinal(n)} Division" for n in ns], "infantry", strength)


g("JAP", 139.7, 35.7, U(["Imperial Guards Division"]))
g("JAP", 127.0, 37.5, jp([20]))
g("JAP", 129.4, 41.8, jp([19]))
g("JAP", 121.5, 25.0, U(["Taiwan Mixed Brigade"], "infantry", 40))
# Kwantungarmén i Manchukuo
g("JAP", 118.6, 47.9, jp([23, 7]), host="MAN")
g("JAP", 131.0, 44.5, jp([8, 11, 12]), host="MAN")
g("JAP", 127.5, 49.5, jp([1, 4]), host="MAN")
g("JAP", 125.3, 43.9, jp([2, 10, 14]), host="MAN")
# Nordkinesiska områdesarmén
g("JAP", 114.9, 40.8, jp([26]) + U(["4th Cavalry Brigade"], "cavalry", 50))
g("JAP", 116.6, 39.5, jp([27, 110]))
g("JAP", 112.5, 37.6, jp([36, 37, 41, 108, 109]))
g("JAP", 117.0, 36.5, jp([32, 5, 114]))
g("JAP", 116.0, 34.5, jp([21, 35]))
# Oberoende blandade brigader (garnisoner längs järnvägar och i städer)
def imb(ns):
    return U([f"{ordinal(n)} Independent Mixed Brigade" for n in ns], "infantry", 50)


g("JAP", 116.0, 39.0, imb([1, 2, 8]))
g("JAP", 112.8, 37.2, imb([3, 4, 9]))
g("JAP", 117.5, 36.0, imb([5, 6, 10]))
g("JAP", 114.8, 36.5, imb([7, 15]))
g("JAP", 118.5, 32.2, imb([11, 12, 13]))
g("JAP", 116.0, 29.8, imb([14, 17]))
# 11:e armén (Wuhan)
g("JAP", 114.0, 30.6, jp([3, 6, 9, 13, 16, 33, 34, 101, 106]))
# 13:e armén (Shanghai–Nanjing)
g("JAP", 120.0, 31.3, jp([15, 17, 22, 116]))
# 21:a armén (Kanton)
g("JAP", 113.4, 23.2, jp([18, 38, 104]))

# ---------------------------------------------------------------- Kina (CHI)
# NRA-divisioner hade 4 000–5 000 man: styrka 50. Numreringen är representativ.
_cn_pool = [n for n in range(1, 200) if n not in (115, 120, 129)]
CN_ZONES = [
    (112.5, 34.6, 12),  # 1:a krigszonen, Henan
    (108.9, 34.4, 8),   # 2:a krigszonen, Shaanxi
    (110.8, 35.3, 6),   # 2:a krigszonen, södra Shanxi
    (118.0, 28.8, 15),  # 3:e krigszonen, Zhejiang/Jiangxi
    (113.6, 24.8, 8),   # 4:e krigszonen, Guangdong
    (109.5, 24.0, 4),   # 4:e krigszonen, Guangxi
    (112.2, 32.0, 18),  # 5:e krigszonen, norra Hubei
    (103.8, 36.1, 4),   # 8:e krigszonen, Gansu
    (113.0, 28.3, 25),  # 9:e krigszonen, Hunan (Changsha)
    (106.5, 29.6, 6),   # Sichuan
    (102.7, 25.0, 5),   # Yunnan
    (106.7, 26.6, 4),   # Guizhou
]
# Bara centralarméns tyskutbildade divisioner (de 40 första) är infanteri; resten är lätt beväpnade
# provinsarméer utan artilleri, här milis (Kinas låga stridsvärde som mekanik, inte som en fast faktor).
CN_CENTRAL = 40
for lon, lat, k in CN_ZONES:
    ns, _cn_pool = _cn_pool[:k], _cn_pool[k:]
    g("CHI", lon, lat, jp([n for n in ns if n <= CN_CENTRAL], 50) + U([f"{ordinal(n)} Division" for n in ns if n > CN_CENTRAL], "militia", 50))
g("CHI", 109.5, 36.6, U(["115th Division (8th Route Army)", "120th Division (8th Route Army)",
                         "129th Division (8th Route Army)"], "infantry", 50))
g("CHI", 118.3, 30.0, U(["New Fourth Army"], "infantry", 40))
g("CHI", 112.9, 27.8, U(["200th Division"], "motorized", 60))
g("CHI", 106.3, 38.5, U(["Ningxia Cavalry Division"], "cavalry", 50))
g("CHI", 101.8, 36.6, U(["Qinghai Cavalry Division"], "cavalry", 50))
g("SIK", 87.6, 43.8, U(["Sinkiang Provincial Army"], "infantry", 40) + U(["Sinkiang Cavalry"], "cavalry", 40))
g("SIK", 76.0, 39.5, U(["Kashgar Garrison"], "infantry", 30))
g("TIB", 91.1, 29.65, U(["Tibetan Army"], "infantry", 30))

# ---------------------------------------------------------------- Europas mindre länder
g("SLK", 20.0, 49.1, U([f"{n}. pešia divízia" for n in (1, 2, 3)], "infantry", 70)
  + U(["Rýchla skupina Kalinčiak"], "motorized", 40))
g("ROM", 28.6, 47.0, U([f"Divizia {n} Infanterie" for n in (11, 12, 13, 14, 15, 21)])
  + U([f"Divizia {n} Cavalerie" for n in (1, 2, 3)], "cavalry"))
g("ROM", 23.6, 46.8, U([f"Divizia {n} Infanterie" for n in (6, 7, 16, 17, 18, 19, 20, 8)]))
g("ROM", 26.1, 44.5, U(["Divizia 1 Gardă"] + [f"Divizia {n} Infanterie" for n in (1, 2, 3)]))
g("ROM", 28.6, 44.2, U([f"Divizia {n} Infanterie" for n in (9, 10)]))
g("ROM", 25.9, 47.6, U([f"Divizia {n} Infanterie" for n in (4, 5)]))
g("ROM", 25.0, 45.7, U([f"Brigada {n} Mixtă Munte" for n in (1, 2, 3, 4)], "mountain", 50))
HU = [f"{n}. gyalogdandár" for n in range(1, 22)]
g("HUN", 19.0, 47.5, U(HU[:6]) + U(["1. lovasdandár", "2. lovasdandár"], "cavalry", 50)
  + U(["1. gépkocsizó dandár", "2. gépkocsizó dandár"], "motorized", 50))
g("HUN", 20.8, 48.2, U(HU[6:11]))
g("HUN", 22.7, 48.4, U(HU[11:15]))
g("HUN", 19.5, 46.3, U(HU[15:18]))
g("HUN", 17.5, 47.3, U(HU[18:21]))
g("YUG", 20.5, 44.8, U(["Dunavska divizija", "Šumadijska divizija", "Drinska divizija"])
  + U(["1. konjička divizija"], "cavalry"))
g("YUG", 16.0, 45.8, U(["Savska divizija", "Osječka divizija"]) + U(["2. konjička divizija"], "cavalry"))
g("YUG", 14.6, 46.1, U(["Dravska divizija", "Triglavska divizija"], "mountain"))
g("YUG", 18.4, 43.9, U(["Bosanska divizija", "Vrbaska divizija"]))
g("YUG", 21.4, 42.0, U(["Vardarska divizija", "Bregalnička divizija", "Kosovska divizija"]))
g("YUG", 21.9, 43.3, U(["Moravska divizija", "Timočka divizija"]) + U(["3. konjička divizija"], "cavalry"))
g("YUG", 19.8, 45.3, U(["Potiska divizija"]))
g("YUG", 18.9, 42.4, U(["Zetska divizija", "Jadranska divizija"], "mountain"))
g("BUL", 23.3, 42.7, U(["1-va Sofiyska Diviziya", "7-ma Rilska Diviziya"]) + U(["1-va Konna Diviziya"], "cavalry", 70))
g("BUL", 24.8, 42.1, U(["2-ra Trakiyska Diviziya", "8-ma Tundzhanska Diviziya"]))
g("BUL", 27.0, 43.2, U(["4-ta Preslavska Diviziya", "3-ta Balkanska Diviziya"]))
g("BUL", 25.9, 43.8, U(["5-ta Dunavska Diviziya", "9-ta Plevenska Diviziya", "6-ta Bdinska Diviziya"]))
g("GRE", 20.9, 39.7, U([f"{n}. Merarchia Pezikou" for n in (1, 8)]))
g("GRE", 22.9, 40.7, U([f"{n}. Merarchia Pezikou" for n in (2, 3, 10, 11, 12)]) + U(["Merarchia Ippikou"], "cavalry"))
g("GRE", 25.4, 41.1, U([f"{n}. Merarchia Pezikou" for n in (6, 7, 14)]))
g("GRE", 23.7, 38.0, U([f"{n}. Merarchia Pezikou" for n in (4, 9, 13)]))
g("GRE", 24.9, 35.3, U(["5. Merarchia Pezikou"]))
g("TUR", 26.7, 41.7, U([f"{n}. Piyade Tümeni" for n in (1, 2, 4, 5, 8, 22)])
  + U(["1. Süvari Tümeni", "2. Süvari Tümeni"], "cavalry"))
g("TUR", 29.0, 41.0, U([f"{n}. Piyade Tümeni" for n in (61, 62)]))
g("TUR", 32.9, 39.9, U([f"{n}. Piyade Tümeni" for n in (3, 15, 17)]))
g("TUR", 27.1, 38.4, U([f"{n}. Piyade Tümeni" for n in (23, 41, 57)]))
g("TUR", 41.5, 40.2, U([f"{n}. Piyade Tümeni" for n in (9, 11, 12, 25, 29, 39)]) + U(["14. Süvari Tümeni"], "cavalry"))
g("TUR", 36.2, 36.8, U([f"{n}. Piyade Tümeni" for n in (6, 20)]))
# Finland: fredsorganisationens tre divisioner plus fältarmén från mobiliseringen (YH) i oktober 1939,
# som annars inte hinner komma till före vinterkriget (spelet har ännu ingen mobilisering).
g("FIN", 28.7, 60.7, U([f"{n}. Divisioona" for n in (2, 4, 5, 10, 11)], "infantry", 70))
g("FIN", 29.5, 61.5, U([f"{n}. Divisioona" for n in (6, 7, 8)], "infantry", 70))
g("FIN", 30.5, 62.5, U(["9. Divisioona", "12. Divisioona", "13. Divisioona"], "infantry", 60))
g("FIN", 24.9, 60.2, U(["1. Divisioona", "3. Divisioona"], "infantry", 70) + U(["Ratsuväkiprikaati"], "cavalry", 50))
g("SWE", 13.5, 55.9, U(["I. arméfördelningen"], "infantry", 70))
g("SWE", 13.85, 58.4, U(["III. arméfördelningen"], "infantry", 70))
g("SWE", 18.06, 59.33, U(["IV. arméfördelningen"], "infantry", 70))
g("SWE", 14.6, 63.2, U(["II. arméfördelningen"], "infantry", 70))
g("SWE", 21.7, 65.8, U(["Övre Norrlands trupper"], "infantry", 50))
g("SWE", 18.3, 57.6, U(["Gotlands trupper"], "infantry", 30))
g("NOR", 10.75, 59.9, U(["1. divisjon", "2. divisjon"], "infantry", 50))
g("NOR", 8.0, 58.15, U(["3. divisjon"], "infantry", 50))
g("NOR", 5.3, 60.4, U(["4. divisjon"], "infantry", 50))
g("NOR", 10.4, 63.4, U(["5. divisjon"], "infantry", 50))
g("NOR", 17.0, 68.8, U(["6. divisjon"], "infantry", 50))
g("DEN", 12.3, 55.6, U(["Sjællandske Division"], "infantry", 60))
g("DEN", 9.9, 56.2, U(["Jyske Division"], "infantry", 60))
g("BEL", 4.4, 51.2, U([f"{fr(n)} Division d'Infanterie" for n in (1, 4, 9, 11, 13, 15)]))
g("BEL", 5.57, 50.63, U([f"{fr(n)} Division d'Infanterie" for n in (2, 3, 7, 8)]))
g("BEL", 4.35, 50.85, U([f"{fr(n)} Division d'Infanterie" for n in (5, 6, 10, 12)]))
g("BEL", 3.7, 51.05, U([f"{fr(n)} Division d'Infanterie" for n in (14, 16, 17, 18)]))
g("BEL", 5.6, 50.0, U(["1re Division de Chasseurs Ardennais", "2e Division de Chasseurs Ardennais"])
  + U(["1re Division de Cavalerie", "2e Division de Cavalerie"], "cavalry"))
g("HOL", 5.6, 52.0, U([f"{n}e Divisie" for n in (1, 2, 3, 4)]))
g("HOL", 4.6, 52.1, U([f"{n}e Divisie" for n in (5, 6, 7, 8)]))
g("HOL", 5.8, 51.5, U(["Peeldivisie"], "infantry", 50) + U(["Lichte Divisie"], "cavalry"))
g("HOL", 106.8, -6.5, U(["1e Divisie KNIL", "2e Divisie KNIL"], "infantry", 50))
g("HOL", 112.7, -7.3, U(["3e Divisie KNIL"], "infantry", 50))
SWI_DIV = [f"{n}. Division" for n in range(1, 10)]
g("SWI", 7.45, 46.95, U(SWI_DIV[0:3]))
g("SWI", 8.55, 47.37, U(SWI_DIV[3:6]))
g("SWI", 7.6, 47.5, U(SWI_DIV[6:8]))
g("SWI", 8.95, 46.0, U([SWI_DIV[8]], "mountain"))
g("SWI", 9.5, 46.85, U([f"Gebirgsbrigade {n}" for n in (10, 11, 12)], "mountain", 50)
  + U([f"Leichte Brigade {n}" for n in (1, 2, 3)], "cavalry", 40))
g("EST", 24.75, 59.4, U(["1. Diviis", "3. Diviis"], "infantry", 50))
g("EST", 26.7, 58.4, U(["2. Diviis"], "infantry", 50))
g("LAT", 21.0, 56.5, U(["Kurzemes divīzija"], "infantry", 50))
g("LAT", 25.4, 57.5, U(["Vidzemes divīzija"], "infantry", 50))
g("LAT", 26.5, 55.9, U(["Latgales divīzija"], "infantry", 50))
g("LAT", 23.7, 56.65, U(["Zemgales divīzija"], "infantry", 50))
g("LIT", 23.9, 54.9, U(["1-oji pėstininkų divizija", "2-oji pėstininkų divizija"], "infantry", 60))
g("LIT", 23.3, 55.9, U(["3-ioji pėstininkų divizija"], "infantry", 60))
g("SPA", -3.7, 40.4, U([f"División {n}" for n in (11, 12, 13)]))
g("SPA", -6.0, 37.4, U([f"División {n}" for n in (21, 22, 23)]))
g("SPA", -0.4, 39.5, U([f"División {n}" for n in (31, 32, 33)]))
g("SPA", 2.0, 41.6, U([f"División {n}" for n in (41, 42, 43)]))
g("SPA", -0.9, 41.65, U([f"División {n}" for n in (51, 52, 53)]))
g("SPA", -3.7, 42.35, U([f"División {n}" for n in (61, 62, 63)]))
g("SPA", -4.7, 41.65, U([f"División {n}" for n in (71, 72, 73)]) + U(["División de Caballería"], "cavalry"))
g("SPA", -8.4, 43.0, U([f"División {n}" for n in (81, 82, 83)]))
g("SPA", -5.4, 35.5, U(["Ejército de África (Ceuta)", "Ejército de África (Melilla)"]))
g("POR", -9.1, 38.8, U(["1.ª Divisão", "3.ª Divisão"], "infantry", 50))
g("POR", -8.6, 41.15, U(["2.ª Divisão", "4.ª Divisão"], "infantry", 50))

# ---------------------------------------------------------------- Asien och Mellanöstern i övrigt
g("MAN", 125.3, 43.9, U(["Manchukuo Imperial Army (Hsinking)"], "infantry", 40))
g("MAN", 123.4, 41.8, U(["Manchukuo Imperial Army (Mukden)"], "infantry", 40))
g("MAN", 126.6, 45.8, U(["Manchukuo Imperial Army (Harbin)"], "infantry", 40))
g("MAN", 123.9, 47.3, U(["Manchukuo Imperial Army (Tsitsihar)"], "infantry", 40) + U(["Hsingan Cavalry"], "cavalry", 40))
g("MAN", 118.9, 41.0, U(["Manchukuo Imperial Army (Jehol)"], "infantry", 40))
g("MON", 115.0, 47.5, U([f"{n}th Cavalry Division (MPRA)" for n in (5, 6, 8)], "cavalry", 40))
g("MON", 106.9, 47.9, U(["7th Cavalry Division (MPRA)"], "cavalry", 40))
g("IRQ", 44.4, 33.3, U(["1st Division", "3rd Division"], "infantry", 50))
g("IRQ", 44.4, 35.5, U(["2nd Division"], "infantry", 50))
g("IRQ", 47.8, 30.5, U(["4th Division"], "infantry", 50))
g("PER", 51.4, 35.7, U(["1st Division", "2nd Division"], "infantry", 40))
for i, (lon, lat) in enumerate([(46.3, 38.1), (59.6, 36.3), (47.1, 34.3), (52.5, 29.6), (51.7, 32.7), (48.7, 31.3), (49.6, 37.3)]):
    g("PER", lon, lat, U([f"{ordinal(i + 3)} Division"], "infantry", 40))
g("EGY", 31.2, 30.05, U(["Egyptian Army"], "infantry", 40))
g("SAU", 46.7, 24.7, U(["Saudi Army"], "infantry", 30))
g("YEM", 44.2, 15.35, U(["Yemeni Army"], "infantry", 30))
g("AFG", 69.2, 34.5, U(["Kabul Central Corps"], "infantry", 40))
g("AFG", 62.2, 34.3, U(["Herat Division"], "infantry", 30))
g("NEP", 85.3, 27.7, U(["Nepalese Army"], "infantry", 40))
g("SIA", 100.5, 13.75, U(["1st Division", "2nd Division"], "infantry", 50))
g("SIA", 102.1, 14.97, U(["3rd Division"], "infantry", 50))
g("SIA", 99.0, 18.8, U(["4th Division"], "infantry", 50))
g("SIA", 100.5, 7.0, U(["5th Division"], "infantry", 50))

# ---------------------------------------------------------------- Latinamerika
g("BRA", -43.2, -22.9, U(["1ª Divisão de Infantaria", "2ª Divisão de Infantaria"], "infantry", 50))
g("BRA", -51.2, -30.0, U(["3ª Divisão de Infantaria"], "infantry", 50) + U(["1ª Divisão de Cavalaria"], "cavalry", 50))
g("BRA", -46.6, -23.5, U(["4ª Divisão de Infantaria"], "infantry", 50))
g("ARG", -58.4, -34.6, U(["1.ª División de Ejército", "2.ª División de Ejército"], "infantry", 50))
g("ARG", -60.7, -32.9, U(["3.ª División de Ejército"], "infantry", 50))
g("ARG", -64.2, -31.4, U(["4.ª División de Ejército"], "infantry", 50))
g("ARG", -65.4, -24.8, U(["5.ª División de Ejército"], "infantry", 50))
g("CHL", -70.65, -33.45, U(["2.ª División"], "infantry", 50))
g("CHL", -70.65, -33.0, U(["1.ª División"], "infantry", 50))
g("CHL", -73.05, -36.8, U(["3.ª División"], "infantry", 50))
g("PRU", -77.0, -12.05, U(["1.ª División Ligera", "2.ª División Ligera"], "infantry", 40))
g("BOL", -68.15, -16.5, U(["Ejército de Bolivia"], "infantry", 40))
g("PAR", -57.6, -25.3, U(["Ejército Paraguayo"], "infantry", 40))
g("COL", -74.1, 4.6, U(["Ejército de Colombia"], "infantry", 30))
g("VEN", -66.9, 10.5, U(["Ejército de Venezuela"], "infantry", 30))
g("ECU", -78.5, -0.2, U(["Ejército del Ecuador"], "infantry", 30))
g("URU", -56.2, -34.9, U(["Ejército del Uruguay"], "infantry", 30))
g("MEX", -99.1, 19.4, U(["Ejército Mexicano (Centro)"], "infantry", 40))
g("MEX", -106.1, 28.6, U(["Ejército Mexicano (Norte)"], "infantry", 40))
g("CUB", -82.4, 23.1, U(["Ejército de Cuba"], "infantry", 30))

# Flodhamnar längs Yangtze (japanska flottans flodeskader försörjde Wuhan uppför floden).
YANGTZE_PORTS = ["zhenjiang", "nanking", "maanshan", "tongling", "anqing", "jiujiang", "huangshi", "hankow", "yueyang"]
WARS = [["GER", "POL"], ["CHI", "JAP"], ["CHI", "MAN"]]
# USA och Japan efter BNP 1939 mot Tyskland (2,26 och 0,48; plan/design-krigsekonomi.md).
# Industri (IC) 1939: ungefärliga nivåer för stormakterna och de krigförande, i proportion till
# industriproduktionen 1938–39. Kolonier (provinser som inte hänger ihop med huvudstaden över land)
# (provinser som inte hänger ihop med huvudstaden och ligger mer än COLONY_MIN_KM bort)
# räknas med COLONIAL_WEIGHT. Övriga nationer behåller IC ur städernas storlek, med samma kolonivikt.
IC_TARGET = {
    "GER": 165, "ENG": 135, "FRA": 95, "SOV": 160, "USA": 340, "ITA": 65, "JAP": 80, "POL": 25,
    "CHI": 45, "CAN": 25, "AST": 15, "HOL": 25, "BEL": 20, "SWE": 25, "HUN": 14, "ROM": 14, "SPA": 18,
    "MAN": 12, "TUR": 14, "BRA": 14, "ARG": 12, "SAF": 10, "YUG": 10, "SWI": 12, "MEX": 8, "PER": 6,
    "EGY": 6, "POR": 6, "SIA": 4, "CHL": 4, "IRQ": 3, "VEN": 3, "COL": 3, "PHI": 3, "PRU": 3, "SAU": 2,
    "CUB": 2, "AFG": 1,
}
COLONIAL_WEIGHT = 0.15

# Befolkning 1939 i tusental (Wikipedia, "List of countries by population in 1939"; uppskattning
# där landet saknas i listan). För imperier delas siffran i kärnland och kolonier; listans
# siffra för Japan innehåller ockuperade Kina och Manchukuo, som här är egna nationer.
POPULATION = {
    "GER": 86755, "SOV": 170919, "POL": 34849, "BRA": 40289, "ROM": 19934, "MEX": 19320,
    "TUR": 17370, "EGY": 16492, "YUG": 15490, "SIA": 15023, "PER": 14340, "ARG": 13948, "CAN": 11267,
    "SAF": 10644, "HUN": 9129, "COL": 8896, "AST": 8260, "GRE": 7222, "AFG": 6970, "PRU": 6572,
    "BUL": 6458, "SWE": 6341, "NEP": 6087, "CHL": 4914, "CUB": 4235, "SWI": 4210, "DEN": 3840,
    "FIN": 3700, "IRQ": 3698, "VEN": 3628, "IRE": 2960, "NOR": 2945, "YEM": 2775, "HAI": 2707,
    "SAU": 2670, "BOL": 2659, "SLK": 2655, "LIT": 2575, "ECU": 2412, "GUA": 2150, "LAT": 1995,
    "URU": 1953, "NZL": 1707, "DOM": 1634, "SAL": 1460, "EST": 1134, "HON": 1097, "PAR": 932,
    "MON": 819, "NIC": 806, "LIB": 780, "COS": 623, "PAN": 605, "BHU": 470, "DAN": 408, "OMA": 386,
    "LUX": 295, "ICL": 119,
    # Uppskattningar (saknas i listan som egna länder)
    "PHI": 16000, "MAN": 43000, "SIK": 4000, "TIB": 1000, "TAN": 80,
    # Kina: fria Kina 267,6 miljoner plus ockuperade områden (cirka 163 miljoner) som Kina äger
    # men inte kontrollerar och därför inte rekryterar från.
    "CHI": 430000,
}
# Imperier: (kärnland, kolonier) i tusental.
POPULATION_SPLIT = {
    "ENG": (47760, 490414), "FRA": (41500, 70024), "JAP": (72000, 28800), "USA": (131000, 2500),
    "HOL": (8780, 69586), "ITA": (44300, 13297), "BEL": (8400, 14091), "POR": (7700, 10895),
    "SPA": (25800, 1023),
}
# Mobiliseringslag 1 september 1939 (standard: begränsad värnplikt).
MOBILIZATION = {
    "GER": "extensive", "SOV": "extensive", "FRA": "extensive", "POL": "extensive", "JAP": "extensive",
    "FIN": "extensive", "SWI": "extensive",
    "USA": "volunteer", "CAN": "volunteer", "AST": "volunteer", "NZL": "volunteer", "SAF": "volunteer",
    "IRE": "volunteer",
}
# Krigsekonomi 1 september 1939 (0 = civil ekonomi, 1 = fullt omställd; dissent.ts och
# plan/design-krigsekonomi.md). Efter andelen av nationalinkomsten till försvaret: Tyskland 23–25 %
# (tak ~70 %), Storbritannien 15 %, USA 1–2 %, Sovjet ~17 % 1940 men med planekonomins
# förberedelser, Japan i krig med Kina sedan 1937, Italien 8 %. Övriga: 0,5 i krig, annars 0,15.
WAR_ECONOMY = {
    "GER": 0.3, "SOV": 0.3, "JAP": 0.2, "CHI": 0.4, "MAN": 0.3, "ITA": 0.1, "ENG": 0.25, "FRA": 0.3, "POL": 0.4,
    "USA": 0.02, "CAN": 0.05, "AST": 0.05, "NZL": 0.05, "SAF": 0.05, "FIN": 0.2,
}
# Fredsnivån som ekonomin går mot före kriget (upprustningen 1939–41).
WAR_ECONOMY_PEACE = {"SOV": 0.4, "JAP": 0.3, "ITA": 0.15}
# Serieproduktionens vana 1939 (serial.ts): de som rustat i stor skala har börjat lära sig.
# Frankrike mobiliserade B-divisioner med gamla reservofficerare.
# Officerskåren 1939 som andel av behovet (officers.ts) och reservofficerare i tusental. Tyskland hade
# byggt ut Reichswehrs utvalda kår; Röda armén saknade en fjärdedel och hade förlorat de äldsta i
# utrensningarna; USA hade en liten armé men stora kurser för reservofficerare (ROTC).
OFFICERS = {"GER": 1.12, "ENG": 1.0, "FRA": 0.8, "SOV": 0.58, "JAP": 1.05, "ITA": 0.7, "POL": 0.9, "CHI": 0.4, "FIN": 1.1, "USA": 1.2, "CAN": 1.1, "AST": 1.1, "SWE": 1.0, "SWI": 1.0, "ROM": 0.7, "HUN": 0.85, "TUR": 0.75, "SPA": 0.8, "YUG": 0.75, "GRE": 0.9}
OFFICER_RESERVE = {"SOV": 60, "USA": 26, "GER": 12, "FRA": 12, "JAP": 12, "ENG": 10, "ITA": 12, "POL": 6, "CAN": 2, "AST": 2, "CHI": 5, "ROM": 4, "HUN": 3, "TUR": 4}
# Mobiliseringsförråden 1939 i IC-dagar (depots.ts); en infanteridivision kostar cirka 300. Röda armén
# satte upp omkring 280 nya divisioner andra halvåret 1941, till stor del med äldre vapen.
DEPOTS = {"SOV": 26000, "GER": 3000, "FRA": 2500, "ITA": 1500, "JAP": 2500, "POL": 600, "ENG": 600, "USA": 1500, "CHI": 0, "ROM": 600, "HUN": 300, "TUR": 600}
SERIAL = {"GER": 0.25, "SOV": 0.25, "JAP": 0.1, "ITA": 0.1, "ENG": 0.1, "FRA": 0.1, "POL": 0.05}
# Outnyttjad kapacitet (andel IC som kan växa med krigsekonomin): arbetslöshet och stilla fabriker
# efter depressionen. USA:s BNP växte 72 % 1939–44, Kanadas och Australiens mycket, Storbritanniens
# 20 % (plan/design-krigsekonomi.md). Sovjet: tre skift, sjudagarsveckor och kvinnor och ungdomar i
# fabrikerna höll uppe tillverkningen 1942 trots att en tredjedel av industrin låg bakom fronten.
IDLE_CAPACITY = {"USA": 0.7, "CAN": 0.5, "AST": 0.3, "NZL": 0.2, "SAF": 0.2, "ENG": 0.15, "SOV": 0.35}
# Arbetskraftspool vid start (tusental); övriga får ett halvårs rekryter.
MANPOWER = {
    "GER": 1200, "SOV": 3000, "FRA": 900, "ENG": 300, "ITA": 700, "JAP": 800, "USA": 150, "POL": 400,
    "CHI": 1500,
}
# Kapacitet för syntetbränsle 1939 (olja per dag, 1 = 1 miljon ton per år): de tyska
# hydrerverken (Leuna, Pölitz m.fl.), lite i Japan och Storbritannien (Billingham).
# Civil oljeförbrukning per IC och dag i fred (1 = 1 Mton per år), ungefär efter förbrukningen 1938.
CIVIL_OIL = {"USA": 0.33, "SOV": 0.09, "ENG": 0.05, "CAN": 0.15, "FRA": 0.06, "AST": 0.08, "JAP": 0.03, "GER": 0.008, "ITA": 0.01}
SYNTHETIC_OIL = {"GER": 2.2, "JAP": 0.2, "ENG": 0.15}
# Kolonier: provinser som inte hänger ihop med huvudstaden över land och ligger längre bort än så.
COLONY_MIN_KM = 800
# Kärnland som räknas så trots att det saknar landförbindelse: (lon0, lon1, lat0, lat1).
# Japans huvudöar (Hokkaido, Kyushu och Shikoku hänger inte ihop med Honshu på kartan).
CORE_BOX = {"JAP": (129.5, 146.0, 30.0, 45.6)}

# Sjömakter: den som är i krig med en av dem är blockerad (ingen sjöhandel) tills flottan finns.
# Lydstater: Manchukuo följer Japan i krig (mot Kina sedan 1937), samväldet Filippinerna följer USA.
PUPPETS = {"MAN": "JAP", "PHI": "USA"}
NAVAL_POWERS = ["ENG", "FRA", "ITA", "JAP", "USA"]

# Truppkvalitet (fast faktor på stridskraften): används inte längre. Skillnaderna kommer i stället
# ur mekaniken (plan/design-krigsekonomi.md): doktrinerna och utbildningen (combat.ts), erfarenheten,
# befälhavarna, utrensningarnas modifierare och utrustningen (Kinas milis, teknikerna).
QUALITY = {}
# Historisk AI-återhållsamhet. Låtsaskriget: varken Tyskland eller de allierade anfaller i väst
# förrän Fall Gelb (event). Kina försvarar sig (vinteroffensiven 1939–40 styrs av events).
AI_HOLD = [
    {"nation": "CHI", "against": "JAP", "firm": True},
    {"nation": "ENG", "against": "GER"},
    {"nation": "FRA", "against": "GER"},
    {"nation": "GER", "against": "ENG"},
    {"nation": "GER", "against": "FRA"},
]
# Fraktioner 1 september 1939. Italien (Stålpakten maj 1939) var "icke-krigförande" och går med i
# Axis när det går in i kriget i juni 1940 (event); Japan med Tremaktspakten i september 1940.
FACTIONS = [
    {"id": "allies", "name": "Allies", "leader": "ENG", "members": ["AST", "CAN", "ENG", "FRA", "NZL", "POL", "SAF"], "color": "#3f6fb5"},
    {"id": "axis", "name": "Axis", "leader": "GER", "members": ["GER"], "color": "#5a5a5a"},
    {"id": "comintern", "name": "Comintern", "leader": "SOV", "members": ["MON", "SOV"], "color": "#b33a3a"},
]
# Neutralitet 0–100 (krigsförklaring kräver ≤ 40, fraktion ≤ 60). Ungefärlig opinion och politik
# 1939. Kanada och Sydafrika över 50: de tackar nej till Storbritanniens kallelse och går in i
# kriget på sina historiska datum (events). Övriga nationer: 70.
# Aggressivitet 1939 (relations.ts): Tyskland efter Österrike, Tjeckoslovakien och Memel; Italien efter
# Etiopien och Albanien; Japan efter kriget i Kina; Sovjet efter gränskrigen i öst.
BELLIGERENCE = {"GER": 40, "ITA": 25, "JAP": 30, "SOV": 10}

# Spårvidd (railway.ts): rysk bred spårvidd och iberisk.
# Stormakten bakom landets oljebolag: Anglo-Iranian, Iraq Petroleum och Royal Dutch Shell (Storbritannien),
# Standard Oil, Gulf, Shell m.fl. i Latinamerika och Arabien (USA). Styr oljehandeln (trade.ts).
OIL_PATRON = {"PER": "ENG", "IRQ": "ENG", "HOL": "ENG", "VEN": "USA", "COL": "USA", "MEX": "USA", "PRU": "USA", "ECU": "USA",
              "ARG": "USA", "BOL": "USA", "BRA": "USA", "CHL": "USA", "SAU": "USA"}
# Fred (Mathias 2026-12-31): Tyskland slåss till kapitulationen, och Sovjet kan sluta separatfred först när det är utslaget.
PEACE_RULE = {
    "GER": {"surrenderOnly": True},
    "SOV": {"knockedOut": {"provinces": ["leningrad", "moscow", "stalingrad"], "share": 0.67, "west": 60}},
}
GAUGE = {"SOV": "broad", "FIN": "broad", "EST": "broad", "LAT": "broad", "LIT": "broad", "MON": "broad", "TAN": "broad",
         "SPA": "iberian", "POR": "iberian"}
# Statsskick i grova drag (konsumtionskrav, ockupationsmotstånd; design-inrikes.md § 2). Övriga: auktoritära.
DEMOCRACIES = {"ENG", "FRA", "USA", "CAN", "AST", "NZL", "SAF", "IRE", "BEL", "HOL", "LUX", "DEN", "NOR", "SWE", "FIN",
               "SWI", "ICL", "CHL", "URU", "COS"}
# Missnöje vid start 1939 (0–100): inre splittring, krig eller kris.
DISSENT = {"CHI": 25, "FRA": 10, "ITA": 10, "SPA": 20, "ROM": 10, "YUG": 15, "POL": 5, "JAP": 5, "ENG": 3, "GER": 5,
           "SOV": 8, "MAN": 20, "SIK": 20, "HUN": 8, "BUL": 8, "GRE": 8}

# Inrikespolitikens reglage 1939 (policy.ts): democratic, political_left, hawk_dove, interventionism,
# free_market, standing_army; −5 … +5. Övriga får standard efter statsskick.
POLICY = {
    "GER": (5, 5, -4, -3, 3, 4),    # nationalsocialism
    "ITA": (3, 4, -2, -2, 2, 3),    # fascism
    "SOV": (5, -5, -2, 0, 5, 5),    # stalinism
    "JAP": (3, 2, -4, -3, 2, 4),    # paternalistisk autokrati
    "ENG": (-4, 3, 0, 0, -3, -3),   # socialkonservatism
    "FRA": (-3, -1, 1, 0, -1, 3),   # vänsterliberalism
    "USA": (-5, 0, 3, 4, -3, -4),   # socialliberalism, isolationism
    "POL": (3, 2, -1, -1, 1, 3),
    "CHI": (3, 2, -2, -1, 1, 3),
    "SPA": (3, 4, -1, 2, 1, 2),
    "ROM": (3, 2, -1, -1, 1, 3),
    "HUN": (2, 2, -1, -1, 0, 2),
    "FIN": (-2, 1, 1, 2, -2, 4),
    "SWE": (-4, -3, 3, 4, -2, 3),
    "SWI": (-5, 1, 4, 5, -3, 5),
    "CAN": (-4, 1, 1, 0, -3, -3),
    "AST": (-4, 0, 1, 0, -2, -3),
    "NZL": (-4, -3, 1, 0, -1, -3),
    "SAF": (-3, 2, 1, 1, -2, -3),
    "MAN": (4, 2, -3, 0, 2, 3),
    "TUR": (3, 1, 1, 3, 2, 4),
    "POR": (3, 3, 1, 3, 1, 2),
    "YUG": (2, 2, 1, 1, 0, 3),
    "GRE": (3, 3, 0, 1, 0, 3),
    "BUL": (2, 2, 0, 1, 0, 3),
}
POLICY_KEYS = ("democratic", "political_left", "hawk_dove", "interventionism", "free_market", "standing_army")

# Självförsörjning med livsmedel 1938–39 (produktion ÷ förbrukning; ungefärliga värden).
FOOD = {
    "ENG": 0.35, "BEL": 0.6, "HOL": 0.7, "NOR": 0.55, "SWI": 0.6, "GRE": 0.7, "FIN": 0.85, "SWE": 0.95, "DEN": 1.6, "IRE": 1.3,
    "JAP": 0.8, "GER": 0.85, "ITA": 0.95, "FRA": 0.95, "SPA": 0.95, "POR": 0.85,
    "SOV": 1.05, "POL": 1.1, "ROM": 1.25, "HUN": 1.25, "YUG": 1.15, "BUL": 1.2, "LIT": 1.15, "LAT": 1.15, "EST": 1.1,
    "USA": 1.15, "CAN": 1.8, "ARG": 2.0, "AST": 1.8, "NZL": 1.7, "SAF": 1.1, "CHI": 0.98, "MAN": 1.3,
}
# Evakuering av industri: Sovjets evakueringsråd 1941 (evacuation.ts).
# Evakueringens fart följer nu av reglagen och missnöjet (evacuation.ts) och evakueringsrådet (event).
EVACUATION_SPEED = {}

# Historiska anspråk (design-diplomati-2 § 6): provinser som kan krävas med diplomati.
CLAIMS = {
    # Korridoren, Posen och Övre Schlesien; Elsass-Lothringen.
    "GER": ["gdingen", "bydgoszcz", "grudziadz", "inowroclaw", "poznan", "greater_poland", "greater_poland_ii",
            "greater_poland_iii", "katowice", "strasbourg", "bas_rhin", "mulhouse", "metz", "moselle"],
    # Nice, Savojen och Korsika; Dalmatien.
    "ITA": ["nice", "savoie", "ajaccio", "split", "zadar"],
    # Bessarabien och norra Bukovina; Karelska näset; östra Polen (Kresy).
    "SOV": ["chisinau", "balti", "orhei", "izmayil", "cernauti", "viipuri",
            "wilno", "lida", "grodno", "molodeczno", "baranowicze", "pinsk", "brest_ii", "kowel", "volyn", "luck",
            "rowne", "rivne", "lwow", "l_viv", "tarnopol", "ternopil", "stanislawow", "drohobycz"],
    # Norra Transsylvanien (Wienskiljedomen 1940); Vojvodina.
    "HUN": ["oradea", "cluj_napoca", "baia_mare", "bistrita", "tirgu_mures", "harghita", "subotica", "novi_sad"],
    # Södra Dobrudja; Makedonien och västra Thrakien.
    "BUL": ["constanta", "skopje", "bitola", "kavadartsi", "anatoliki_makedonia_kai_thraki", "kavala"],
    # Vilnius.
    "LIT": ["wilno"],
}

NEUTRALITY = {
    "GER": 10, "ITA": 30, "JAP": 30, "MAN": 30, "SLK": 45, "POL": 20, "CHI": 20, "SOV": 40, "MON": 30,
    "ENG": 40, "FRA": 40, "AST": 45, "NZL": 45, "CAN": 55, "SAF": 55,
    "USA": 90, "SWE": 85, "SWI": 95, "IRE": 95, "POR": 80, "SPA": 65, "TUR": 75,
    "ROM": 60, "HUN": 50, "BUL": 60, "YUG": 70, "GRE": 70, "FIN": 70,
    "NOR": 85, "DEN": 85, "BEL": 80, "HOL": 85, "LUX": 90, "ICL": 95,
    "EST": 70, "LAT": 70, "LIT": 70,
}
DEFAULT_NEUTRALITY = 70
# Syntetiska strategiska material (Buna-gummi i Schkopau från 1939; utbyggnad via events).
SYNTHETIC_RARE = {"GER": 1}
# Förråd vid krigsutbrottet i dagars förbrukning (standard 180, olja 90). Tyskland hade byggt upp
# lager av legeringsmetaller och gummi inför kriget.
# Japan köpte skrot, malm och olja på lager för krig (omkring 6 miljoner ton olja 1941).
STOCK_DAYS = {"GER": {"rare": 360}, "JAP": {"ore": 400, "oil": 1500}}
# Forskning: färdiga tekniker vid start, som det senaste året per område (alla tekniker i området
# fram till och med det året, om kraven finns) plus uttryckligen valda doktriner. Ungefärligt läge
# hösten 1939. Övriga nationer: småstater 1936 (bara grunderna).
# Teknisk nivå 1939 per område (år): alla tekniker i området till och med året är klara.
# Områdena följer forskning 2.0 (tools/tech/build_techs.py, plan/design-forskning.md).
TECH_LEVELS = {
    "GER": {"infantry": 1939, "armor": 1939, "artillery": 1939, "naval": 1939, "aircraft": 1939, "industry": 1939, "electronics": 1938, "land_doctrine": 1939, "naval_doctrine": 1939, "air_doctrine": 1939, "secret": 1938},
    "ENG": {"infantry": 1938, "armor": 1938, "artillery": 1939, "naval": 1939, "aircraft": 1939, "industry": 1939, "electronics": 1939, "land_doctrine": 1938, "naval_doctrine": 1939, "air_doctrine": 1939},
    "FRA": {"infantry": 1938, "armor": 1938, "artillery": 1939, "naval": 1938, "aircraft": 1937, "industry": 1938, "electronics": 1937, "land_doctrine": 1939, "naval_doctrine": 1938, "air_doctrine": 1937},
    "USA": {"infantry": 1938, "armor": 1937, "artillery": 1938, "naval": 1939, "aircraft": 1939, "industry": 1939, "electronics": 1938, "land_doctrine": 1937, "naval_doctrine": 1939, "air_doctrine": 1938},
    # Landdoktrin 1936: utrensningarna slog ut Tuchatjevskijs djupa operationer 1937–38.
    "SOV": {"infantry": 1938, "armor": 1938, "artillery": 1939, "naval": 1937, "aircraft": 1938, "industry": 1938, "electronics": 1936, "land_doctrine": 1936, "naval_doctrine": 1937, "air_doctrine": 1938},
    "ITA": {"infantry": 1937, "armor": 1936, "artillery": 1937, "naval": 1939, "aircraft": 1938, "industry": 1937, "electronics": 1936, "land_doctrine": 1937, "naval_doctrine": 1938, "air_doctrine": 1937},
    "JAP": {"infantry": 1938, "armor": 1936, "artillery": 1937, "naval": 1939, "aircraft": 1939, "industry": 1938, "electronics": 1936, "land_doctrine": 1938, "naval_doctrine": 1939, "air_doctrine": 1938},
    "POL": {"infantry": 1937, "armor": 1936, "artillery": 1938, "naval": 1937, "aircraft": 1937, "industry": 1937, "land_doctrine": 1936, "air_doctrine": 1936},
    "CHI": {"infantry": 1936, "artillery": 1936, "land_doctrine": 1936},
}
SECOND_TIER = {"BEL", "HOL", "SWE", "SWI", "FIN", "CAN", "AST", "NZL", "SAF", "HUN", "ROM", "YUG", "DEN", "NOR",
               "SPA", "POR", "GRE", "TUR", "BUL", "SLK", "MAN", "EST", "LAT", "LIT", "IRE"}
SECOND_TIER_LEVELS = {"infantry": 1937, "armor": 1936, "artillery": 1937, "naval": 1936, "aircraft": 1936, "industry": 1936, "land_doctrine": 1936}
MINOR_LEVELS = {"infantry": 1936}
# Doktrinskolor 1939 (valgrupperna i forskningen): land, sjö och jakt. Övriga väljer själva.
SCHOOLS = {
    "GER": {"land_school": "Mobile Warfare", "naval_school": "Submarine Warfare", "fighter_school": "First strike"},
    "ENG": {"land_school": "Superior Firepower", "naval_school": "Battleship Fleet", "fighter_school": "Perimeter defence"},
    "FRA": {"land_school": "Grand Battle Plan", "naval_school": "Battleship Fleet"},
    "USA": {"land_school": "Superior Firepower", "naval_school": "Battleship Fleet"},
    "SOV": {"land_school": "Mass Assault", "naval_school": "Submarine Warfare"},
    "ITA": {"land_school": "Grand Battle Plan", "naval_school": "Battleship Fleet"},
    "JAP": {"land_school": "Mass Assault", "naval_school": "Carrier Fleet"},
    "POL": {"land_school": "Grand Battle Plan"},
    "CHI": {"land_school": "Mass Assault"},
}
# Syntetbränsle och syntetgummi som tekniker bara för den som har kapaciteten från start.
SYNTH_TECHS = {"ind_hydrogenation_1938": "syntheticOil", "ind_synthetic_rubber_1940": "syntheticRare"}
# Nationella styrkor: snabbare forskning per område.
RESEARCH_BONUS = {
    "GER": {"armor": 0.2, "land_doctrine": 0.2, "secret": 0.1},
    "USA": {"industry": 0.2, "armor": 0.1},
    "SOV": {"artillery": 0.2, "armor": 0.1},
    "ENG": {"electronics": 0.2, "industry": 0.1, "naval": 0.1},
    "FRA": {"artillery": 0.2},
    "JAP": {"infantry": 0.2, "naval": 0.1},
    "ITA": {"infantry": 0.1},
}


# Länder med fallskärmstrupper 1939 (Tyskland, Sovjet, Italien, Frankrike).
AIRBORNE_1939 = {"GER", "SOV", "ITA", "FRA"}


# Luckor mot områdets nivå: fransk och sovjetisk ledning gick med kurir och telefon; radion var få förunnad.
MISSING_TECHS = {"FRA": ("elc_radio_1936",), "SOV": ("elc_radio_1936", "ldoc_officer_schools_1937"), "ITA": ("elc_radio_1936",)}


# Enskilda tekniker före områdets nivå: Japan hade 1939 världens främsta landstigningsvapen
# (Daihatsu-båtarna och Shinshū Maru, brukade i Kina från 1937).
EXTRA_TECHS = {"JAP": ["inf_marines_1939"]}


def start_techs(tag, nation):
    import yaml
    techs = yaml.safe_load(open(os.path.join(ROOT, "packages", "data", "technologies.yaml")))
    levels = TECH_LEVELS.get(tag) or (SECOND_TIER_LEVELS if tag in SECOND_TIER else MINOR_LEVELS)
    schools = SCHOOLS.get(tag, {})
    by_id = {t["id"]: t for t in techs}

    def group_of(t):
        """Valgruppen för teknikens skola (roten bakåt längs samma rad), eller None."""
        seen = set()
        stack = [t]
        while stack:
            x = stack.pop()
            if x["id"] in seen:
                continue
            seen.add(x["id"])
            if x.get("exclusive"):
                return x["exclusive"], x["line"]
            for q in x.get("requires", []):
                p = by_id[q]
                if p["area"] == t["area"] and p.get("line") == t.get("line"):
                    stack.append(p)
        return None

    done = set(EXTRA_TECHS.get(tag, []))
    # Flera varv tills inget mer tillkommer (kraven kommer inte alltid före i sorteringen).
    changed = True
    while changed:
        changed = False
        for t in sorted(techs, key=lambda t: (t["year"], t["id"])):
            if t["id"] in done or t["year"] > levels.get(t["area"], 0):
                continue
            g = group_of(t)
            # Skolor: bara den nationen valt 1939 (andra väljer själva under spelet).
            if g and schools.get(g[0]) != g[1]:
                continue
            if t["id"] in SYNTH_TECHS and not nation.get(SYNTH_TECHS[t["id"]]):
                continue
            # Fallskärmstrupper fanns 1939 bara i några länder.
            if t["id"] == "para_model_1938" and tag not in AIRBORNE_1939:
                continue
            if t["id"] in MISSING_TECHS.get(tag, ()):
                continue
            if all(q in done for q in t.get("requires", [])):
                done.add(t["id"])
                changed = True
    return sorted(done)


# Erfarenhet (0–100) vid start: krigen i Kina och Spanien, Polenfälttåget, Khalkhin Gol.
EXPERIENCE = {"JAP": 20, "GER": 10, "CHI": 10, "ITA": 5, "SOV": 5}
# Nationer vars pansar 1939 mest bestod av lätta stridsvagnar.
LIGHT_ARMOR_NATIONS = {"ITA", "JAP", "POL", "HUN", "ROM", "CHI", "MAN"}
# Andel infanteri- och bergsdivisioner med artilleribrigad vid start (kårartilleri och liknande).
ARTILLERY_SHARE = {"GER": 0.2, "FRA": 0.25, "SOV": 0.2, "ENG": 0.2, "USA": 0.2, "ITA": 0.1, "JAP": 0.1, "POL": 0.1}

# Molotov–Ribbentrop-pakten (23 augusti 1939). Bryts av Barbarossa (event).
# Segerpoäng (victory points), ungefär som i HoI2: stormakternas huvudstäder högst, sedan andra
# huvudstäder och de viktigaste industri-, hamn- och oljestäderna. Övriga huvudstäder får
# CAPITAL_VP (MAJOR_CAPITAL_VP för stormakterna) om de inte står i listan.
MAJOR_CAPITAL_VP = 30
CAPITAL_VP = 5
VICTORY_POINTS = {
    # Storbritannien och samväldet
    "london": 30, "manchester": 5, "birmingham": 5, "glasgow": 3, "ottawa": 5, "montreal": 3, "toronto": 3,
    "canberra": 5, "sydney": 3, "melbourne": 3, "auckland": 3, "johannesburg": 5, "cape_town": 3,
    "delhi": 10, "bombay": 5, "calcutta": 5, "singapore": 10, "cairo": 10, "alexandria": 5, "rangoon": 3,
    # Frankrike
    "paris": 30, "lyon": 5, "marseille": 5, "lille": 5, "bordeaux": 3, "hanoi": 3, "saigon": 3,
    # Tyskland
    "berlin": 30, "hamburg": 5, "munich": 5, "cologne": 5, "essen": 5, "dresden": 3, "leipzig": 3,
    "vienna": 10, "prague": 10, "konigsberg": 3, "danzig": 3,
    # Italien
    "rome": 20, "milan": 5, "turin": 5, "naples": 3,
    # Sovjetunionen
    "moscow": 30, "leningrad": 15, "stalingrad": 10, "kiev": 10, "kharkov": 5, "baku": 10, "minsk": 5,
    "odessa": 5, "sevastopol": 5, "gorky": 5, "sverdlovsk": 5, "murmansk": 3,
    # USA
    "washington_d_c": 30, "new_york": 10, "chicago": 5, "detroit": 5, "los_angeles": 5, "san_francisco": 5,
    "honolulu": 5, "manila": 10,
    # Japan, Manchukuo och Kina
    "tokyo": 30, "osaka": 5, "nagoya": 5, "keijo": 5, "hsinking": 5, "harbin": 3,
    "chungking": 15, "nanking": 10, "shanghai": 10, "peiping": 10, "canton": 5, "hankow": 5,
    # Övriga Europa och Mellanöstern
    "warszawa": 15, "krakow": 3, "lodz": 3, "amsterdam": 10, "brussels": 10, "kobenhavn": 5, "oslo": 5,
    "stockholm": 5, "helsinki": 5, "budapest": 5, "bucharest": 5, "ploiesti": 5, "sofia": 5, "belgrade": 5,
    "athens": 5, "madrid": 10, "barcelona": 3, "lisbon": 5, "dublin": 5, "ankara": 5, "istanbul": 5,
    "tehran": 5, "baghdad": 5, "batavia": 5, "bangkok": 5,
}
MAJORS = {"GER", "ENG", "FRA", "ITA", "SOV", "USA", "JAP"}


def assign_victory_points(scen, by_id):
    vp = dict(VICTORY_POINTS)
    for n in scen["nations"]:
        cap = n.get("capital")
        if cap and cap not in vp:
            vp[cap] = MAJOR_CAPITAL_VP if n["tag"] in MAJORS else CAPITAL_VP
    for entry in scen["provinces"].values():
        entry.pop("victoryPoints", None)
    for pid, v in sorted(vp.items()):
        assert pid in by_id, f"okänd provins för segerpoäng: {pid}"
        scen["provinces"].setdefault(pid, {})["victoryPoints"] = v


# Befästningar 1939 (nivå 0–10). Varje linje: ägarens provinser som gränsar till någon av
# grannarna, valfritt inom en ruta (lon0, lon1, lat0, lat1). Högsta nivån vinner.
FORT_LINES = [
    ("Maginotlinjen", "FRA", ["GER"], 8, None),
    ("Maginotlinjen mot Luxemburg", "FRA", ["LUX"], 5, None),
    ("Alpina Maginotlinjen", "FRA", ["ITA"], 5, None),
    ("Westwall", "GER", ["FRA"], 4, None),
    ("Westwall i norr", "GER", ["LUX", "BEL", "HOL"], 2, None),
    ("KW-linjen och Liège", "BEL", ["GER"], 4, None),
    ("Vallo Alpino", "ITA", ["FRA", "YUG"], 3, None),
    ("Mannerheimlinjen", "FIN", ["SOV"], 6, (27.0, 31.5, 59.5, 61.6)),
    ("Metaxaslinjen", "GRE", ["BUL"], 6, None),
    ("Stalinlinjen", "SOV", ["POL", "LAT", "EST", "ROM"], 3, None),
    ("Sovjetiska Fjärran östern", "SOV", ["MAN"], 3, None),
    ("Mława", "POL", ["GER", "DAN"], 2, (19.0, 21.5, 52.8, 54.5)),
]
# Enskilda fästen. Kiev: Kievs befästa område (KiUR), Stalinlinjens starkaste, med Korosten norr
# om – staden höll från juli till september 1941 (här låg den bara två provinser från gränsen).
FORT_PROVINCES = {"singapore": 4, "sevastopol": 3, "kiev": 4, "korosten": 3}


def assign_forts(scen, provs):
    by_id = {p["id"]: p for p in provs}
    setup = scen["provinces"]

    def owner(p):
        return setup.get(p["id"], {}).get("owner") or p["owner1939"]

    forts = dict(FORT_PROVINCES)
    for _name, tag, against, level, box in FORT_LINES:
        for p in provs:
            if p.get("kind") == "sea" or owner(p) != tag:
                continue
            if box and not (box[0] <= p["lon"] <= box[1] and box[2] <= p["lat"] <= box[3]):
                continue
            if any(n in by_id and by_id[n].get("kind") != "sea" and owner(by_id[n]) in against for n in p["neighbors"]):
                forts[p["id"]] = max(forts.get(p["id"], 0), level)
    for entry in setup.values():
        entry.pop("fort", None)
    for pid, level in sorted(forts.items()):
        assert pid in by_id, f"okänd provins för befästning: {pid}"
        setup.setdefault(pid, {})["fort"] = level
    return forts


PACTS = [["GER", "SOV"]]
# Brittiska och franska garantier från april 1939 (Polens ersätts av fraktionen Allies).
GUARANTEES = [["ENG", "GRE"], ["ENG", "ROM"], ["FRA", "GRE"], ["FRA", "ROM"]]
# Lutning mot en fraktion: styr AI:ns svar när en ledare bjuder in.
LEAN = {
    "ITA": "axis", "JAP": "axis", "MAN": "axis", "SLK": "axis", "HUN": "axis", "ROM": "axis", "BUL": "axis",
    "SPA": "axis",
    "USA": "allies", "CHI": "allies", "BEL": "allies", "HOL": "allies", "NOR": "allies", "DEN": "allies",
    "GRE": "allies", "YUG": "allies", "EGY": "allies", "IRQ": "allies",
}
ACCESS = sorted({(t, h) for t, _, _, _, h in GROUPS if h} | {("JAP", "MAN"), ("SOV", "MON")})


def industry_for(city_pop, infra):
    # Samma formel som industryFor i packages/data/src/index.ts.
    base = 4 if city_pop >= 1_000_000 else 2.5 if city_pop >= 500_000 else 1.5 if city_pop >= 200_000 else 0.8 if city_pop >= 50_000 else 0.3
    return round(base * (0.5 + infra) * 100) / 100


def mark_colonies(scen, provs):
    """Sätter colonial: true på provinser som inte hänger ihop med huvudstaden och ligger långt bort."""
    setup = scen["provinces"]
    by_id = {p["id"]: p for p in provs}

    def owner(p):
        return setup.get(p["id"], {}).get("owner") or p["owner1939"]

    def km(a, b):
        dlon = math.radians(((a["lon"] - b["lon"] + 540) % 360) - 180)
        la, lb = math.radians(a["lat"]), math.radians(b["lat"])
        return 6371 * math.acos(min(1, math.sin(la) * math.sin(lb) + math.cos(la) * math.cos(lb) * math.cos(dlon)))

    for entry in setup.values():
        entry.pop("colonial", None)
    for n in scen["nations"]:
        cap = n.get("capital")
        if not cap or cap not in by_id:
            continue
        tag = n["tag"]
        core = {cap}
        stack = [cap]
        while stack:
            cur = stack.pop()
            for nb in by_id[cur]["neighbors"]:
                if nb in by_id and nb not in core and owner(by_id[nb]) == tag:
                    core.add(nb)
                    stack.append(nb)
        box = CORE_BOX.get(tag)
        for p in provs:
            if box and box[0] <= p["lon"] <= box[1] and box[2] <= p["lat"] <= box[3]:
                continue
            if owner(p) == tag and p["id"] not in core and km(p, by_id[cap]) > COLONY_MIN_KM:
                setup.setdefault(p["id"], {})["colonial"] = True
    for pid in [k for k, v in setup.items() if not v]:
        del setup[pid]


# Infrastruktur i kolonierna: inte moderlandets (förr fick hela Brittiska Afrika Storbritanniens
# 0,8). Låg i inlandet, något bättre vid kusten (hamnar, kustbanor) och i storstäderna.
COLONIAL_INFRA = 0.15
COLONIAL_COAST_INFRA = 0.3
COLONIAL_CITY_INFRA = 0.45
COLONIAL_CITY_POP = 500_000


def colonial_infra(scen, provs):
    setup = scen["provinces"]
    for p in provs:
        entry = setup.get(p["id"])
        if not entry or not entry.get("colonial"):
            continue
        if p.get("cityPop", 0) >= COLONIAL_CITY_POP:
            entry["infra"] = COLONIAL_CITY_INFRA
        elif p.get("coastal"):
            entry["infra"] = COLONIAL_COAST_INFRA
        else:
            entry["infra"] = COLONIAL_INFRA


def calibrate_industry(scen, provs, controller):
    setup = scen["provinces"]
    nations = {n["tag"]: n for n in scen["nations"]}
    by_id = {p["id"]: p for p in provs}

    def owner(p):
        return setup.get(p["id"], {}).get("owner") or p["owner1939"]

    # Kärnland: allt som inte är koloni (se mark_colonies).
    core = {p["id"] for p in provs if not setup.get(p["id"], {}).get("colonial")}
    raw = {}
    for p in provs:
        o = owner(p)
        infra = setup.get(p["id"], {}).get("infra", nations.get(o, {}).get("infra", 0.5))
        w = 1 if p["id"] in core else COLONIAL_WEIGHT
        raw[p["id"]] = industry_for(p.get("cityPop", 0), infra) * w
    totals = {}
    for p in provs:
        totals[owner(p)] = totals.get(owner(p), 0) + raw[p["id"]]
    for p in provs:
        o = owner(p)
        scale = IC_TARGET[o] / totals[o] if o in IC_TARGET and totals.get(o) else 1
        ic = round(raw[p["id"]] * scale, 2)
        entry = setup.get(p["id"], {})
        default = industry_for(p.get("cityPop", 0), entry.get("infra", nations.get(o, {}).get("infra", 0.5)))
        if abs(ic - default) > 0.005:
            setup.setdefault(p["id"], {})["industry"] = ic
        elif "industry" in entry:
            del entry["industry"]


def main():
    scen = json.load(open(SCEN))
    provs = [p for p in json.load(open(PROV))["provinces"] if p["kind"] == "land"]
    setup = scen.get("provinces", {})

    def controller(p):
        s = setup.get(p["id"], {})
        return s.get("controller") or s.get("owner") or p["owner1939"]

    def dist_km(p, lon, lat):
        dx = (p["lon"] - lon + 540) % 360 - 180
        return 111.2 * math.hypot(dx * math.cos(math.radians((p["lat"] + lat) / 2)), p["lat"] - lat)

    by_ctrl = {}
    for p in provs:
        by_ctrl.setdefault(controller(p), []).append(p)
    occupancy = {}
    units = []
    problems = []
    for tag, lon, lat, us, host in GROUPS:
        cand = sorted(by_ctrl.get(host or tag, []), key=lambda p: (dist_km(p, lon, lat), p["id"]))
        cand = [p for p in cand if occupancy.get(p["id"], 0) < MAX_PER_PROVINCE]
        if not cand:
            problems.append(f"{tag}: inga provinser nära {lon},{lat}")
            continue
        spread = max(1, math.ceil(len(us) / 2))
        slots = cand[:spread]
        if dist_km(slots[0], lon, lat) > MAX_DIST_KM:
            problems.append(f"{tag} ({us[0][0]}): närmaste provins {slots[0]['id']} ligger "
                            f"{dist_km(slots[0], lon, lat):.0f} km bort")
        i = 0
        for name, typ, strength in us:
            # Nästa lediga plats bland gruppens provinser (utökas vid behov).
            while True:
                if i >= len(slots):
                    extra = [p for p in cand if p not in slots and occupancy.get(p["id"], 0) < MAX_PER_PROVINCE]
                    slots += extra[:1]
                    i = len(slots) - 1 if extra else 0
                pid = slots[i % len(slots)]["id"]
                i += 1
                if occupancy.get(pid, 0) < MAX_PER_PROVINCE:
                    break
            occupancy[pid] = occupancy.get(pid, 0) + 1
            u = {"owner": tag, "name": name, "type": typ, "location": pid}
            if strength != 100:
                u["strength"] = strength
            units.append(u)

    names = {}
    for u in units:
        k = (u["owner"], u["name"])
        names[k] = names.get(k, 0) + 1
    problems += [f"Dubblettnamn: {o} {n}" for (o, n), c in names.items() if c > 1]

    # Pansar med mest lätta stridsvagnar 1939 blir lätt pansar.
    for u in units:
        if u["type"] == "armor" and u["owner"] in LIGHT_ARMOR_NATIONS:
            u["type"] = "light_armor"
    # Artilleribrigader: var n:te infanteri- eller bergsdivision hos stormakterna.
    seen = {}
    for u in units:
        share = ARTILLERY_SHARE.get(u["owner"])
        if not share or u["type"] not in ("infantry", "mountain"):
            continue
        k = seen[u["owner"]] = seen.get(u["owner"], 0) + 1
        if k % round(1 / share) == 0:
            u["brigade"] = "artillery"

    mark_colonies(scen, provs)
    colonial_infra(scen, provs)
    calibrate_industry(scen, provs, controller)
    for pid in YANGTZE_PORTS:
        scen["provinces"].setdefault(pid, {})["port"] = True
    assign_victory_points(scen, {p["id"]: p for p in provs})
    forts = assign_forts(scen, provs)
    scen["units"] = units
    scen["wars"] = sorted([sorted(w) for w in WARS])
    scen["puppets"] = PUPPETS
    scen["militaryAccess"] = [list(a) for a in ACCESS]
    scen["aiHold"] = AI_HOLD
    # Utrensningarna syns i officerskåren (OFFICERS), inte som en fast faktor på striden.
    scen.pop("modifiers", None)
    scen["navalPowers"] = NAVAL_POWERS
    scen["rearmament"] = REARMAMENT_1939
    scen["factions"] = FACTIONS
    scen["pacts"] = PACTS
    scen["guarantees"] = GUARANTEES
    for n in scen["nations"]:
        t = n["tag"]
        n["neutrality"] = NEUTRALITY.get(t, DEFAULT_NEUTRALITY)
        if t in BELLIGERENCE:
            n["belligerence"] = BELLIGERENCE[t]
        else:
            n.pop("belligerence", None)
        if t in POLICY:
            n["policy"] = dict(zip(POLICY_KEYS, POLICY[t]))
        else:
            n.pop("policy", None)
        if t in DEMOCRACIES:
            n["government"] = "democracy"
        else:
            n.pop("government", None)
        for key, table in (("gauge", GAUGE), ("oilPatron", OIL_PATRON), ("peaceRule", PEACE_RULE), ("evacuationSpeed", EVACUATION_SPEED), ("foodSelfSufficiency", FOOD), ("dissent", DISSENT)):
            if t in table:
                n[key] = table[t]
            else:
                n.pop(key, None)
        if t in CLAIMS:
            n["claims"] = CLAIMS[t]
        else:
            n.pop("claims", None)
        if t in LEAN:
            n["lean"] = LEAN[t]
        else:
            n.pop("lean", None)
        for k in ("population", "colonialPopulation", "manpower", "mobilization", "syntheticOil", "syntheticRare", "civilOil", "stockDays", "warEconomy", "warEconomyPeace", "serial", "officers", "officerReserve", "depots"):
            n.pop(k, None)
        if t in POPULATION_SPLIT:
            n["population"], n["colonialPopulation"] = POPULATION_SPLIT[t]
        elif t in POPULATION:
            n["population"] = POPULATION[t]
        if t in MANPOWER:
            n["manpower"] = MANPOWER[t]
        if t in MOBILIZATION:
            n["mobilization"] = MOBILIZATION[t]
        if t in WAR_ECONOMY:
            n["warEconomy"] = WAR_ECONOMY[t]
        if t in WAR_ECONOMY_PEACE:
            n["warEconomyPeace"] = WAR_ECONOMY_PEACE[t]
        if t in OFFICERS:
            n["officers"] = OFFICERS[t]
        if t in OFFICER_RESERVE:
            n["officerReserve"] = OFFICER_RESERVE[t]
        if t in DEPOTS:
            n["depots"] = DEPOTS[t]
        if t in SERIAL:
            n["serial"] = SERIAL[t]
        if t in SYNTHETIC_OIL:
            n["syntheticOil"] = SYNTHETIC_OIL[t]
        if t in CIVIL_OIL:
            n["civilOil"] = CIVIL_OIL[t]
        if t in SYNTHETIC_RARE:
            n["syntheticRare"] = SYNTHETIC_RARE[t]
        if t in STOCK_DAYS:
            n["stockDays"] = STOCK_DAYS[t]
        n["techs"] = start_techs(t, n)
        if t in EXPERIENCE:
            n["experience"] = EXPERIENCE[t]
        else:
            n.pop("experience", None)
        if t in RESEARCH_BONUS:
            n["researchBonus"] = RESEARCH_BONUS[t]
        else:
            n.pop("researchBonus", None)
    for n in scen["nations"]:
        if n["tag"] in QUALITY:
            n["quality"] = QUALITY[n["tag"]]
        else:
            n.pop("quality", None)
        if n["tag"] in IDLE_CAPACITY:
            n["idleCapacity"] = IDLE_CAPACITY[n["tag"]]
        else:
            n.pop("idleCapacity", None)
    # Marinbaser och flottor 1939 (world_navy.py).
    by_id = {p["id"]: p for p in provs}

    def owner_of(pid):
        return setup.get(pid, {}).get("owner") or by_id[pid]["owner1939"]

    for entry in setup.values():
        entry.pop("navalBase", None)
        entry.pop("airBase", None)
        entry.pop("aa", None)
        entry.pop("radar", None)
    bases, fleets, naval_warn = navy(provs, owner_of, {n["tag"] for n in scen["nations"]}, scen.get("militaryAccess", []) + [["ENG", "CAN"]])
    for pid, lvl in sorted(bases.items()):
        setup.setdefault(pid, {})["navalBase"] = lvl
    # Flygbaser och flygflottiljer 1939 (world_air.py).
    abases, wings, air_warn = air(provs, owner_of, {n["tag"] for n in scen["nations"]})
    for pid, lvl in sorted(abases.items()):
        setup.setdefault(pid, {})["airBase"] = lvl
    aa_sites, radar_sites = air_defences(provs, owner_of)
    for pid, lvl in sorted(aa_sites.items()):
        setup.setdefault(pid, {})["aa"] = lvl
    for pid, lvl in sorted(radar_sites.items()):
        setup.setdefault(pid, {})["radar"] = lvl
    scen["provinces"] = setup
    scen["fleets"] = fleets
    scen["wings"] = wings
    problems.extend(naval_warn)
    problems.extend(air_warn)

    with open(SCEN, "w") as f:
        json.dump(scen, f, indent=1, ensure_ascii=False)
        f.write("\n")

    count = {}
    for u in units:
        count[u["owner"]] = count.get(u["owner"], 0) + 1
    print(f"Befästningar: {len(forts)} provinser")
    print(f"Flygbaser: {len(abases)}, flygflottiljer: {len(wings)}, luftvärn: {len(aa_sites)}, radar: {len(radar_sites)}")
    print(f"Marinbaser: {len(bases)}, flottor: {len(fleets)} med {sum(len(f['ships']) for f in fleets)} flottiljer")
    print(f"{len(units)} enheter:", ", ".join(f"{t} {c}" for t, c in sorted(count.items(), key=lambda x: -x[1])))
    for p in problems:
        print("VARNING:", p, file=sys.stderr)


if __name__ == "__main__":
    main()
