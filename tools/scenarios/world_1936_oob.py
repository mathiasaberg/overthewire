#!/usr/bin/env python3
"""
Stridsordning 1 januari 1936 för World 1936 (plan/design-1936.md § 4, steg 3).

Samma format som World 1939: grupper med en ankarpunkt (lon, lat), där förbanden placeras i de
närmaste provinserna som nationen kontrollerar. En enhet = en division; brigader och svaga
förband har lägre styrka.

Stormakterna, Kina med krigsherrarna och de länder som finns 1936 men inte 1939 (Österrike,
Tjeckoslovakien, Albanien, Etiopien) har egna listor. Övriga länders arméer var ungefär lika stora
1936 som 1939 och behåller tills vidare 1939 års förband (world_1936.py).

Fredsarméerna 1936 i grova drag (egna sammanställningar ur standardverken om respektive armé;
antalen är ungefärliga och stäms av mot källor i SOURCES.md):
- Tyskland: Wehrmacht under uppbyggnad efter värnplikten 1935, cirka 24 infanteridivisioner och de
  tre första pansardivisionerna (oktober 1935); inget i den demilitariserade Rhenlandet.
- Frankrike: fredsarmén i hemlandet, Maginotlinjens fästningstrupper, Nordafrika och kolonierna.
- Storbritannien: fem reguljära divisioner, Territorialarmén på låg styrka, Indien, Egypten och
  Palestina; dominionernas miliser.
- USA: den lilla reguljära armén och Nationalgardet på låg styrka.
- Sovjet: cirka 90 gevärsdivisioner (många territoriella), kavalleri och de första mekaniserade
  kårerna, Fjärranösterns särskilda armé.
- Italien: armén i Östafrika (kriget mot Etiopien), hemlandet och Libyen.
- Japan: Kwantungarmén i Manchuriet, Korea och hemlandet.
- Kina: Nanjingregeringens armé (de tyskutbildade divisionerna) och krigsherrarnas arméer.
"""


def U(names, typ="infantry", strength=100):
    return [(n, typ, strength) for n in names]


def ordinal(n):
    suf = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suf}"


GROUPS = []


def g(tag, lon, lat, units, host=None):
    GROUPS.append((tag, lon, lat, units, host))


# ---------------------------------------------------------------- Tyskland (GER)
def de_id(ns, strength=100):
    return U([f"{n}. Infanterie-Division" for n in ns], "infantry", strength)


# Wehrkreise; Rhenlandet (Wehrkreis XII) är demilitariserat till mars 1936.
g("GER", 20.5, 54.7, de_id([1, 11, 21]))                      # I Königsberg
g("GER", 14.5, 53.4, de_id([2, 12]))                          # II Stettin
g("GER", 13.4, 52.5, de_id([3, 23]) + U(["3. Panzer-Division"], "armor"))  # III Berlin
g("GER", 13.7, 51.0, de_id([4, 14, 24]))                      # IV Dresden
g("GER", 9.2, 48.8, de_id([5, 25]))                           # V Stuttgart
g("GER", 7.6, 51.9, de_id([6, 16]))                           # VI Münster
g("GER", 11.6, 48.1, de_id([7, 17]) + U(["Gebirgsbrigade"], "mountain", 50))  # VII München
g("GER", 17.0, 51.1, de_id([8, 18, 28]))                      # VIII Breslau
g("GER", 9.5, 51.3, de_id([9, 15]) + U(["2. Panzer-Division"], "armor"))   # IX Kassel / Würzburg
g("GER", 10.0, 53.6, de_id([22, 30]))                         # X Hamburg
g("GER", 9.7, 52.4, de_id([19, 31]) + U(["1. Kavallerie-Brigade"], "cavalry", 50))  # XI Hannover
g("GER", 11.3, 50.98, U(["1. Panzer-Division"], "armor"))     # Weimar

# ---------------------------------------------------------------- Frankrike (FRA)
def fr_di(ns, strength=100):
    return U([("1re" if n == 1 else f"{n}e") + " Division d'Infanterie" for n in ns], "infantry", strength)


g("FRA", 6.2, 49.1, fr_di([42]) + U(["Secteur fortifié de Metz", "Secteur fortifié de Thionville", "Secteur fortifié de Boulay"], "garrison", 60))
g("FRA", 7.7, 48.6, fr_di([43]) + U(["Secteur fortifié de Haguenau", "Secteur fortifié de Colmar", "Secteur fortifié du Bas-Rhin"], "garrison", 60))
g("FRA", 6.0, 49.5, fr_di([2, 3]) + U(["Secteur fortifié de Montmédy"], "garrison", 60))
g("FRA", 3.1, 50.6, fr_di([1, 4]) + U(["1re Division Légère Mécanique"], "light_armor"))
g("FRA", 2.35, 48.85, fr_di([5, 9, 11]))
g("FRA", 4.0, 49.25, fr_di([12, 13, 14]) + U(["2e Division de Cavalerie", "3e Division de Cavalerie"], "cavalry"))
g("FRA", 5.0, 47.3, fr_di([15, 16]) + U(["4e Division de Cavalerie"], "cavalry"))
g("FRA", 4.8, 45.75, fr_di([17, 25]) + U(["5e Division de Cavalerie"], "cavalry"))
g("FRA", 6.6, 45.0, U(["Secteur fortifié de la Savoie", "Secteur fortifié des Alpes-Maritimes"], "garrison", 60) + fr_di([27, 28]))
g("FRA", -1.6, 47.2, fr_di([18, 19, 21]))
g("FRA", 3.0, 36.75, U(["Division d'Alger", "Division d'Oran", "Division de Constantine"], "infantry", 80))
g("FRA", -6.8, 34.0, U(["Division de Marrakech", "Division de Fès", "Division de Meknès"], "infantry", 80))
g("FRA", 10.2, 36.8, U(["Division de Tunis"], "infantry", 80))
g("FRA", 106.7, 10.8, U(["Division de Cochinchine-Cambodge", "Division du Tonkin"], "infantry", 70))
g("FRA", -17.4, 14.7, U(["Division de l'AOF"], "infantry", 60))
g("FRA", 36.3, 33.5, U(["Troupes du Levant"], "infantry", 70))

# ---------------------------------------------------------------- Storbritannien och samväldet
def uk(ns, strength=100):
    return U([f"{ordinal(n)} Infantry Division" for n in ns], "infantry", strength)


g("ENG", -0.75, 51.25, uk([1, 2]))                            # Aldershot Command
g("ENG", -1.8, 51.1, uk([3]))                                 # Southern Command
g("ENG", -0.1, 51.5, uk([4]))                                 # Eastern Command
g("ENG", -1.5, 53.8, uk([5]) + U([f"{ordinal(n)} Infantry Division (TA)" for n in [49, 50]], "infantry", 40))
g("ENG", -2.2, 53.5, U([f"{ordinal(n)} Infantry Division (TA)" for n in [42, 55]], "infantry", 40))
g("ENG", -1.9, 52.5, U([f"{ordinal(n)} Infantry Division (TA)" for n in [48, 53]], "infantry", 40))
g("ENG", -0.1, 51.55, U([f"{ordinal(n)} Infantry Division (TA)" for n in [44, 54, 56]], "infantry", 40))
g("ENG", -4.25, 55.86, U([f"{ordinal(n)} Infantry Division (TA)" for n in [51, 52]], "infantry", 40))
g("ENG", -3.0, 51.5, U(["43rd Infantry Division (TA)"], "infantry", 40))
g("ENG", 32.3, 30.6, U(["British Troops in Egypt", "Cairo Brigade"], "infantry", 60))
g("ENG", 35.2, 31.8, U(["Palestine Brigade"], "infantry", 50))
g("ENG", 71.5, 34.0, U(["1st Indian Division", "2nd Indian Division", "Peshawar District", "Waziristan District"], "infantry", 80))
g("ENG", 77.2, 28.6, U(["3rd Indian Division", "4th Indian Division"], "infantry", 80) + U(["1st Indian Cavalry Brigade"], "cavalry", 50))
g("ENG", 73.0, 19.0, U(["Southern Command (India)"], "infantry", 60))
g("ENG", 103.8, 1.35, U(["Malaya Command"], "infantry", 60))
g("ENG", 114.2, 22.3, U(["Hong Kong Garrison"], "garrison", 60))
g("ENG", 14.5, 35.9, U(["Malta Garrison"], "garrison", 50))
g("ENG", 96.2, 16.8, U(["Burma Defence Force"], "infantry", 40))
g("CAN", -75.7, 45.4, U(["1st Canadian Division (Militia)", "2nd Canadian Division (Militia)"], "infantry", 40))
g("AST", 151.2, -33.9, U(["1st Australian Division (Militia)", "2nd Australian Division (Militia)"], "infantry", 40))
g("AST", 145.0, -37.8, U(["3rd Australian Division (Militia)"], "infantry", 40))
g("NZL", 174.8, -36.9, U(["New Zealand Military Forces"], "infantry", 30))
g("SAF", 28.0, -26.2, U(["Union Defence Force"], "infantry", 40))

# ---------------------------------------------------------------- USA
g("USA", -77.0, 38.9, U(["1st Infantry Division", "3rd Infantry Division"], "infantry", 50))
g("USA", -98.5, 29.4, U(["2nd Infantry Division"], "infantry", 50) + U(["1st Cavalry Division"], "cavalry", 60))
g("USA", -158.0, 21.5, U(["Hawaiian Division"], "infantry", 70))
g("USA", 120.98, 14.6, U(["Philippine Division"], "infantry", 60), host="PHI")
g("USA", -79.5, 9.0, U(["Panama Canal Department"], "garrison", 50), host="PAN")
for (lon, lat), ns in [((-71.0, 42.3), [26, 43, 44]), ((-75.2, 40.0), [27, 28, 29]), ((-84.4, 33.7), [30, 31]),
                       ((-87.6, 41.9), [32, 33, 34]), ((-95.4, 29.8), [35, 36]), ((-83.0, 40.0), [37, 38]),
                       ((-118.2, 34.0), [40, 41]), ((-104.9, 39.7), [45])]:
    g("USA", lon, lat, U([f"{ordinal(n)} Infantry Division (NG)" for n in ns], "infantry", 35))

# ---------------------------------------------------------------- Sovjetunionen (SOV)
_sd = iter(range(1, 200))


def su(n, strength=100):
    return U([f"{next(_sd)}-ya Strelkovaya Diviziya" for _ in range(n)], "infantry", strength)


_cd = iter(range(1, 50))


def su_cav(n):
    return U([f"{next(_cd)}-ya Kavaleriyskaya Diviziya" for _ in range(n)], "cavalry")


g("SOV", 30.3, 59.9, su(6) + su(4, 70))                        # Leningradskiy VO
g("SOV", 27.6, 53.9, su(8) + su(6, 70) + su_cav(4))            # Belorusskiy VO
g("SOV", 26.0, 52.5, U(["5-y Mekhanizirovanny Korpus"], "armor"))
g("SOV", 30.5, 50.45, su(8) + su(6, 70) + su_cav(4))           # Kievskiy VO
g("SOV", 28.5, 49.2, U(["45-y Mekhanizirovanny Korpus"], "armor"))
g("SOV", 36.2, 50.0, su(6, 70) + su_cav(2))                    # Kharkovskiy VO
g("SOV", 37.6, 55.75, su(6) + su(4, 70) + U(["11-y Mekhanizirovanny Korpus"], "armor"))  # Moskovskiy VO
g("SOV", 39.7, 47.2, su(5, 70) + su_cav(2))                    # Severo-Kavkazskiy VO
g("SOV", 44.8, 41.7, su(5, 70))                                # Zakavkazskiy VO
g("SOV", 50.1, 53.2, su(4, 70))                                # Privolzhskiy VO
g("SOV", 60.6, 56.8, su(3, 70))                                # Uralskiy VO
g("SOV", 82.9, 55.0, su(4, 70))                                # Sibirskiy VO
g("SOV", 69.2, 41.3, su(3, 70) + su_cav(2))                    # Sredneaziatskiy VO
g("SOV", 114.0, 51.0, su(4) + su_cav(2) + U(["7-y Mekhanizirovanny Korpus"], "armor"))  # Zabaykalskiy VO
g("SOV", 132.0, 43.8, su(8) + su(4, 70))                       # Osobaya Krasnoznamyonnaya Dalnevostochnaya Armiya
g("SOV", 135.1, 48.5, su(4))
g("MON", 106.9, 47.9, U(["1st Mongolian Cavalry Division", "2nd Mongolian Cavalry Division"], "cavalry", 50))

# ---------------------------------------------------------------- Italien (ITA)
def it(names, typ="infantry", strength=100):
    return U([f"Divisione {n}" for n in names], typ, strength)


# Östafrika: norra fronten (de Bono / Badoglio) och södra fronten (Graziani).
g("ITA", 39.5, 13.5, it(["Gavinana", "Gran Sasso", "Sabauda", "Sila", "Assietta", "Cosseria"]) + it(["Pusteria"], "mountain")
  + it(["CC.NN. 23 Marzo", "CC.NN. 28 Ottobre", "CC.NN. 21 Aprile", "CC.NN. 3 Gennaio", "CC.NN. 1 Febbraio"], "infantry", 80))
g("ITA", 38.9, 15.3, it(["Eritrea I", "Eritrea II"], "infantry", 80))
g("ITA", 45.3, 2.05, it(["Peloritana", "Libia", "CC.NN. Tevere"], "infantry", 80))
# Hemlandet och Libyen.
g("ITA", 7.7, 45.1, it(["Superga", "Cagliari", "Monviso", "Assietta II"]) + it(["Taurinense", "Cuneense"], "mountain"))
g("ITA", 9.2, 45.5, it(["Legnano", "Cremona", "Sforzesca"]) + it(["Tridentina"], "mountain"))
g("ITA", 11.9, 45.4, it(["Pasubio", "Torino", "Trieste"]) + it(["Julia"], "mountain"))
g("ITA", 12.5, 41.9, it(["Granatieri di Sardegna", "Piave", "Lupi di Toscana"]))
g("ITA", 14.25, 40.85, it(["Bari", "Pinerolo", "Brennero"]))
g("ITA", 13.4, 38.1, it(["Aosta", "Napoli"]))
g("ITA", 13.2, 32.9, it(["Libia I", "Libia II"], "infantry", 70))

# ---------------------------------------------------------------- Japan (JAP) och Manchukuo
def jp(ns, strength=100):
    return U([f"Dai-{n} Shidan" for n in ns], "infantry", strength)


g("JAP", 125.3, 43.9, jp([2, 7, 16]), host="MAN")                 # Kwantungarmén: Hsinking
g("JAP", 126.6, 45.75, jp([4, 8]), host="MAN")                    # Harbin
g("JAP", 123.4, 41.8, jp([12]) + U(["Kwantung Independent Garrison"], "garrison", 70), host="MAN")  # Mukden
g("JAP", 127.0, 37.55, jp([19, 20]))                              # Chōsen-gun
g("JAP", 139.7, 35.7, U(["Konoe Shidan"]) + jp([1, 14]))
g("JAP", 135.5, 34.7, jp([3, 10]))
g("JAP", 132.5, 34.4, jp([5, 11]))
g("JAP", 130.4, 33.6, jp([6]))
g("JAP", 140.9, 38.3, jp([9]))
g("MAN", 125.3, 43.9, U(["Manchukuo Imperial Guards", "1st Manchukuo Army District", "2nd Manchukuo Army District", "3rd Manchukuo Army District"], "militia", 70))

# ---------------------------------------------------------------- Kina och krigsherrarna
def cn(ns, strength=50, typ="infantry"):
    return U([f"{ordinal(n)} Division" for n in ns], typ, strength)


# Nanjingregeringen: de tyskutbildade divisionerna (full styrka) runt Nanjing och Shanghai.
g("CHI", 118.8, 32.05, cn([36, 87, 88], 80) + cn([2, 3, 11]))
g("CHI", 121.5, 31.2, cn([9, 14, 57]))
g("CHI", 114.3, 30.6, cn([10, 13, 52, 54]))
g("CHI", 113.6, 34.75, cn([25, 32, 47, 85]))
g("CHI", 117.0, 36.65, cn([22, 74, 81]))
g("CHI", 116.4, 39.9, cn([29, 37, 38, 132]))   # 29:e armén (Song Zheyuan) i Hebei
g("CHI", 108.9, 34.3, cn([1, 17, 42, 49]))    # Zhang Xueliangs Nordöstarmé och centralarmén i Shaanxi
g("CHI", 104.1, 30.65, cn([41, 45, 95, 96]))  # Sichuan
g("CHI", 113.3, 23.1, cn([151, 152, 153, 154]))  # Guangdong (Chen Jitang till juli 1936)
g("CHI", 115.9, 28.7, cn([5, 6, 8]))
g("SHX", 112.55, 37.85, U([f"Shanxi {ordinal(n)} Division" for n in range(1, 9)], "infantry", 45) + U(["Suiyuan Cavalry"], "cavalry", 40))
g("SHX", 111.7, 40.8, U(["Fu Zuoyi's 35th Army"], "infantry", 50))
g("GXC", 110.3, 25.3, U([f"Guangxi {ordinal(n)} Division" for n in range(1, 11)], "infantry", 55))
g("YUN", 102.7, 25.05, U([f"Yunnan {ordinal(n)} Division" for n in range(1, 7)], "infantry", 45))
g("XSM", 106.3, 38.5, U(["Ma Hongkui's 15th Route Army", "Ningxia Cavalry"], "infantry", 45))
g("XSM", 101.8, 36.6, U(["Ma Bufang's New 2nd Division", "Qinghai Cavalry", "Ma Buqing's Cavalry"], "cavalry", 45))
g("CHC", 109.5, 36.6, U(["Red Army 1st Front Army", "Red Army 15th Corps"], "infantry", 40) + U(["Shaanbei Guerrillas"], "militia", 40))

# ---------------------------------------------------------------- Tjeckoslovakien, Österrike, Albanien, Etiopien
g("CZE", 14.4, 50.1, U([f"{n}. Pěší Divize" for n in (1, 2, 3)]) + U(["1. Rychlá Divize"], "cavalry"))
g("CZE", 16.6, 49.2, U([f"{n}. Pěší Divize" for n in (4, 5, 6)]) + U(["2. Rychlá Divize"], "cavalry"))
g("CZE", 17.1, 48.15, U([f"{n}. Pěší Divize" for n in (7, 8, 9)]))
g("CZE", 21.25, 48.7, U([f"{n}. Pěší Divize" for n in (10, 11, 12)]) + U(["3. Rychlá Divize"], "cavalry"))
g("CZE", 15.0, 50.75, U(["Hraniční pásmo I", "Hraniční pásmo II"], "garrison", 60))
g("AUS", 16.37, 48.2, U(["1. Division", "2. Division"], "infantry", 70) + U(["Schnelle Division"], "cavalry", 60))
g("AUS", 14.3, 48.3, U(["4. Division"], "infantry", 70))
g("AUS", 15.4, 47.07, U(["5. Division"], "infantry", 70))
g("AUS", 11.4, 47.27, U(["6. Division"], "mountain", 70))
g("AUS", 13.05, 47.8, U(["7. Division"], "mountain", 70))
g("AUS", 16.3, 47.85, U(["3. Division"], "infantry", 70))
g("ALB", 19.8, 41.3, U(["Albanian Army"], "infantry", 40) + U(["Albanian Gendarmerie"], "militia", 40))
g("ETH", 38.75, 9.0, U(["Kebur Zabangna (Imperial Guard)"], "infantry", 70) + U(["Army of Ras Getachew"], "militia", 70))
g("ETH", 39.5, 12.6, U(["Army of Ras Kassa", "Army of Ras Seyoum", "Army of Ras Mulugeta"], "militia", 70))
g("ETH", 37.4, 11.6, U(["Army of Ras Imru"], "militia", 70))
g("ETH", 38.5, 6.5, U(["Army of Ras Desta Damtew"], "militia", 70))
g("ETH", 42.5, 8.5, U(["Army of Dejazmach Nasibu", "Army of Ras Mokonnen"], "militia", 70))

# ---------------------------------------------------------------- Spanien (före inbördeskriget)
g("SPA", -3.7, 40.4, U(["1.ª División Orgánica"]) + U(["División de Caballería"], "cavalry", 70))
g("SPA", -5.98, 37.4, U(["2.ª División Orgánica"], "infantry", 80))
g("SPA", -0.38, 39.47, U(["3.ª División Orgánica"], "infantry", 80))
g("SPA", 2.17, 41.38, U(["4.ª División Orgánica"], "infantry", 80))
g("SPA", -0.88, 41.65, U(["5.ª División Orgánica"], "infantry", 80))
g("SPA", -3.7, 42.35, U(["6.ª División Orgánica"], "infantry", 80))
g("SPA", -4.72, 41.65, U(["7.ª División Orgánica"], "infantry", 80))
g("SPA", -8.4, 43.37, U(["8.ª División Orgánica"], "infantry", 80))
g("SPA", -5.35, 35.9, U(["Ejército de África – Legión", "Ejército de África – Regulares"], "infantry", 90))
g("SPA", 2.65, 39.57, U(["Comandancia de Baleares"], "garrison", 60))
# Ordningsmakt och milis (steg 6/AI: inbördeskriget var ett krig mellan milis och delar av armén):
# Guardia Civil (~34 000), Guardia de Asalto (~18 000), Carabineros (~15 000), requetés i Navarra.
g("SPA", -3.7, 40.4, U(["Guardia de Asalto (Madrid)"], "militia", 80) + U(["Guardia Civil (Madrid)"], "garrison", 80))
g("SPA", 2.17, 41.38, U(["Guardia de Asalto (Barcelona)"], "militia", 80) + U(["Guardia Civil (Cataluña)"], "garrison", 80))
g("SPA", -5.98, 37.4, U(["Guardia Civil (Andalucía)"], "garrison", 80))
g("SPA", -4.72, 41.65, U(["Guardia Civil (Castilla)"], "garrison", 80))
g("SPA", -0.38, 39.47, U(["Carabineros"], "garrison", 80))
g("SPA", -1.64, 42.81, U(["Requetés de Navarra"], "militia", 70))
g("SPA", -15.4, 28.1, U(["Comandancia de Canarias"], "garrison", 60))

# Länder som var mobiliserade i september 1939: i fredstid 1936 ungefär två tredjedelar av förbanden.
PEACETIME_SHARE = {"POL": 0.7, "BEL": 0.6, "HOL": 0.6, "SWI": 0.5, "ROM": 0.7, "HUN": 0.7, "YUG": 0.7, "GRE": 0.7, "FIN": 0.6, "TUR": 0.8, "BUL": 0.8}

# Länder med egna listor (resten behåller 1939 års förband, se world_1936.py).
OWN_OOB = {t for t, *_ in GROUPS}

# --- Flottor: fartyg som inte var i tjänst 1 januari 1936 tas bort ur 1939 års flottor -----
SHIPS_AFTER_1936 = {
    "Scharnhorst", "Gneisenau", "Admiral Hipper", "Blücher",
    "1. Zerstörerflottille", "2. Zerstörerflottille", "3. Zerstörerflottille", "4. Zerstörerflottille",
    "U-Flottille Lohs", "U-Flottille Emsmann", "U-Flottille Hundius", "U-Flottille Wegener",
    "HMS Ark Royal", "Dunkerque", "Strasbourg", "Kirov", "USS Enterprise", "USS Yorktown", "Sōryū", "Hiryū",
}

# --- Flyg: andel av 1939 års flottiljer som fanns 1936 (Luftwaffe offentlig sedan 1935) --------
AIR_SHARE_1936 = {"GER": 0.45, "SOV": 0.8, "ENG": 0.6, "FRA": 0.8, "ITA": 0.8, "JAP": 0.7, "USA": 0.7, "POL": 0.8}
AIR_SHARE_DEFAULT = 0.7

# --- Befästningar 1936 -----------------------------------------------------------------
# Westwall (1938–39), Mława och KW-linjen (1939) finns inte. Maginotlinjen är klar, de tjeckoslovakiska
# gränsbefästningarna och Metaxaslinjen påbörjade, Mannerheimlinjen och Stalinlinjen äldre.
FORT_LINES_1936 = [
    ("Maginotlinjen", "FRA", ["GER"], 8, None),
    ("Maginotlinjen mot Luxemburg", "FRA", ["LUX"], 5, None),
    ("Alpina Maginotlinjen", "FRA", ["ITA"], 5, None),
    ("Liège", "BEL", ["GER"], 3, None),
    ("Vallo Alpino", "ITA", ["FRA", "YUG"], 2, None),
    ("Mannerheimlinjen", "FIN", ["SOV"], 4, (27.0, 31.5, 59.5, 61.6)),
    ("Metaxaslinjen", "GRE", ["BUL"], 1, None),
    ("Stalinlinjen", "SOV", ["POL", "LAT", "EST", "ROM"], 3, None),
    ("Sovjetiska Fjärran östern", "SOV", ["MAN"], 2, None),
    ("Tjeckoslovakiska gränsbefästningar", "CZE", ["GER"], 2, None),
    ("Tjeckoslovakiska gränsbefästningar mot Österrike och Ungern", "CZE", ["AUS", "HUN"], 1, None),
]
FORT_PROVINCES_1936 = {"singapore": 2, "sevastopol": 3}
