#!/usr/bin/env python3
"""
Scenariot "World 1936" (1 januari 1936), byggt på World 1939 (plan/design-1936.md).

Steg 1: nationer och gränser 1936. Steg 2: ekonomi, forskning och politik 1936.
- Österrike (AUS), Tjeckoslovakien (CZE, med Slovakien och Karpato-Ukraina), Albanien (ALB) och
  Etiopien (ETH) är egna länder; Slovakien (SLK) finns inte; Memel är litauiskt; Hatay hör till
  Franska Syrien.
- Kina med krigsherrarna som i HoI2: Shanxi (SHX), Guangxi (GXC), Yunnan (YUN), Ma-klicken (XSM)
  och kommunisterna i Shaanxi (CHC). Japan har Manchukuo men ingen ockupation i Kina.
- Italien i krig med Etiopien (sedan oktober 1935, norra Tigray ockuperat).
- Fraktioner: bara Komintern. Inga pakter, garantier eller passager.

Gränserna tas fram ur kartans ursprungsregioner (provinsens första `source`, t.ex. "AUT:Tirol").

Steg 2 (ekonomi, forskning, politik): industrin skalas om mot 1936 per land (IC_1936), startteknik
per land och område (TECH_LEVELS_1936, samma motor som 1939), mobilisering, neutralitet, missnöje,
reglage, syntetkapacitet, förråd och arbetskraft 1936.

Steg 3 (stridsordning): stormakterna, Kina med krigsherrarna, Spanien och de nya länderna har
egna listor (world_1936_oob.py); övriga länder behåller 1939 års förband. Flottorna är 1939 års
utan fartyg som inte var i tjänst 1936, flyget en andel av 1939 års flottiljer, befästningarna
1936 års linjer.

Kör:  python3 tools/scenarios/world_1936.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import world_1939_oob as w39  # noqa: E402  (startteknikens motor och skolorna)
import world_1936_oob as oob  # noqa: E402  (stridsordning 1936)
import math  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SRC = os.path.join(ROOT, "packages/data/scenarios/world_1939/scenario.json")
OUT_DIR = os.path.join(ROOT, "packages/data/scenarios/world_1936")
PROV = os.path.join(ROOT, "packages/data/maps/world/provinces.json")

# --- Krigsherrarna i Kina (provins-id) ------------------------------------------------
WARLORDS = {
    # Yan Xishan: Shanxi och Suiyuan.
    "SHX": ["anyang", "datong", "jiaozuo", "jiexiu", "linfen", "shanxi", "taiyuan", "yangquan", "hohhot", "baotou", "jining", "inner_mongol_ii"],
    # Li Zongren och Bai Chongxi.
    "GXC": None,  # alla med källan CHN:Guangxi
    # Long Yun.
    "YUN": None,  # alla med källan CHN:Yunnan
    # Ma-klicken: Ningxia, Qinghai och västra Gansu.
    "XSM": ["yinchuan", "wuhai", "inner_mongol", "lanzhou", "qinghai", "dulan", "golmud", "jyekundo", "zhangye", "yumen"],
    # Kommunisterna efter den långa marschen (Shaan-Gan-Ning).
    "CHC": ["shaanxi_ii", "shaanxi", "yulin"],
}
WARLORD_SOURCE = {"GXC": "CHN:Guangxi", "YUN": "CHN:Yunnan"}

# --- Nya nationer -----------------------------------------------------------------------
# Befolkning i tusental (cirka 1936). Mall: en befintlig nation vars övriga värden lånas.
NEW_NATIONS = {
    "AUS": dict(name="Austria", color="#c7c2b4", capital="vienna", template="HUN", population=6760, infra=0.6, neutrality=70,
                policy=dict(democratic=3, political_left=2, hawk_dove=-1, interventionism=-2, free_market=0, standing_army=0), playable=False),
    "CZE": dict(name="Czechoslovakia", color="#6d8fa8", capital="prague", template="POL", population=15000, infra=0.6, neutrality=60,
                policy=dict(democratic=-3, political_left=-1, hawk_dove=0, interventionism=1, free_market=-1, standing_army=2), playable=False),
    "ALB": dict(name="Albania", color="#a5545c", capital=None, template="YUG", population=1050, infra=0.15, neutrality=80,
                policy=dict(democratic=3, political_left=2, hawk_dove=-2, interventionism=-3, free_market=0, standing_army=0), playable=False),
    "ETH": dict(name="Ethiopia", color="#6f8a3c", capital="addis_ababa", template="AFG", population=10000, infra=0.05, neutrality=50,
                policy=dict(democratic=4, political_left=3, hawk_dove=-3, interventionism=-3, free_market=0, standing_army=1), playable=False),
    "SHX": dict(name="Shanxi", color="#b08a52", capital="taiyuan", template="CHI", population=14000, infra=0.2, neutrality=40,
                policy=dict(democratic=3, political_left=2, hawk_dove=-1, interventionism=-3, free_market=0, standing_army=2), playable=False),
    "GXC": dict(name="Guangxi Clique", color="#c4a66a", capital="guilin", template="CHI", population=13000, infra=0.2, neutrality=40,
                policy=dict(democratic=3, political_left=1, hawk_dove=-1, interventionism=-3, free_market=0, standing_army=3), playable=False),
    "YUN": dict(name="Yunnan", color="#a99064", capital="kunming", template="CHI", population=11500, infra=0.15, neutrality=50,
                policy=dict(democratic=3, political_left=2, hawk_dove=0, interventionism=-3, free_market=0, standing_army=1), playable=False),
    "XSM": dict(name="Xibei San Ma", color="#8f7a55", capital="yinchuan", template="CHI", population=7000, infra=0.1, neutrality=40,
                policy=dict(democratic=4, political_left=3, hawk_dove=-2, interventionism=-3, free_market=0, standing_army=3), playable=False),
    "CHC": dict(name="Communist China", color="#a8433c", capital="shaanxi_ii", template="CHI", population=1500, infra=0.1, neutrality=30,
                policy=dict(democratic=4, political_left=-5, hawk_dove=-2, interventionism=0, free_market=4, standing_army=3), playable=False),
}
REMOVED = {"SLK"}  # 1939 års Slovakien; 1936 är den vilande (DORMANT)
# Vilande nationer som uppstår genom events (steg 4–5): de äger inget vid start men kan väljas i
# lobbyn. Nationalisterna i Spanien (beslut 2026-12-27: båda sidor spelbara) och Slovakien 1939.
DORMANT = {
    # Afrikaarmén och officerskåren: bättre trupper än republikens milis (steg 6).
    "SPN": dict(name="Nationalist Spain", color="#8a6d3b", capital="burgos", template="SPA", population=11000, infra=0.4, neutrality=40, quality=0.9,
                policy=dict(democratic=4, political_left=3, hawk_dove=-2, interventionism=0, free_market=1, standing_army=3), playable=True,
                note="Rises with the Spanish Civil War (July 1936)"),
    "SLK": dict(name="Slovakia", color="#7a8fb0", capital="bratislava", template="HUN", population=2655, infra=0.45, neutrality=45,
                policy=dict(democratic=3, political_left=3, hawk_dove=0, interventionism=0, free_market=0, standing_army=1), playable=False,
                note="Independent if Czechoslovakia breaks up (March 1939)"),
}
# Befolkning som flyttar (tusental): länder som var större 1939.
POPULATION_1936 = {"GER": 67000, "HUN": 8950, "LIT": 2575 + 150}
# Spelbara 1936 utöver 1939 års (beslut 2026-12-27: Spanien).
PLAYABLE_1936 = {"SPA"}

# --- Steg 2: ekonomi, forskning och politik 1936 ----------------------------------------
# Industrin skalas om per land mot 1936 (World 1939 är kalibrerad mot 1938–39). Ungefärligt:
# Tyskland mitt i upprustningen, Sovjet i andra femårsplanen, USA och Japan före uppgången,
# Österrike i depressionen. Övriga länder IC_DEFAULT.
# Spanien 1936: före inbördeskrigets förstörelse (1939 års värden är efter kriget); balans för att
# sidorna ska kunna ersätta förluster (design-ai.md).
IC_1936 = {"SPA": 1.8, "GER": 0.85, "SOV": 0.75, "USA": 0.85, "ENG": 0.9, "JAP": 0.8, "FRA": 1.0, "ITA": 0.95, "AUS": 0.7, "CZE": 1.05, "ALB": 0.3, "ETH": 0.4}
IC_DEFAULT = 0.95
# Teknisk nivå 1936 per område: 1936 = områdets tekniker från 1936 är klara, annars bara grunderna (1918).
ALL_1936 = {a: 1936 for a in ["infantry", "armor", "artillery", "naval", "aircraft", "industry", "electronics", "land_doctrine", "naval_doctrine", "air_doctrine", "secret"]}
TECH_LEVELS_1936 = {
    "GER": dict(ALL_1936),
    "ENG": dict(ALL_1936, secret=1918),
    "FRA": dict(ALL_1936, electronics=1918, secret=1918),
    "USA": dict(ALL_1936, armor=1918, land_doctrine=1918, secret=1918),
    "SOV": dict(ALL_1936, naval=1918, electronics=1918, naval_doctrine=1918, secret=1918),
    "ITA": dict(ALL_1936, electronics=1918, secret=1918),
    "JAP": dict(ALL_1936, electronics=1918, secret=1918),
    "POL": {"infantry": 1936, "artillery": 1936, "aircraft": 1936, "land_doctrine": 1936},
    "CZE": {"infantry": 1936, "armor": 1936, "artillery": 1936, "industry": 1936, "aircraft": 1936, "land_doctrine": 1936},
    "CHI": {"infantry": 1936},
}
SECOND_TIER_1936 = {"infantry": 1936, "artillery": 1936}
MINOR_1936 = {"infantry": 1918}
SECOND_TIER = w39.SECOND_TIER | {"AUS", "CZE"}
# Mobilisering 1936: värnplikt i Frankrike, Sovjet, Polen, Tjeckoslovakien, Finland och Schweiz;
# Tyskland har haft allmän värnplikt sedan 1935 (begränsad); Italien mobiliserat för Etiopien.
MOBILIZATION_1936 = {
    "GER": "limited", "SOV": "extensive", "FRA": "extensive", "POL": "extensive", "CZE": "extensive", "FIN": "extensive",
    "SWI": "extensive", "ITA": "extensive", "JAP": "limited", "ENG": "volunteer", "USA": "volunteer", "AST": "volunteer",
    "CAN": "volunteer", "NZL": "volunteer", "SAF": "volunteer", "IRE": "volunteer",
}
# Krigsekonomi 1 januari 1936 och fredsnivån den går mot (upprustningen 1936–39): Tyskland från
# ~10 % av nationalinkomsten 1935 mot 23 % 1939 (fyraårsplanen), Sovjet, Japan och Italien
# (Etiopien) rustar, demokratierna knappt (dissent.ts, plan/design-krigsekonomi.md).
# Officerskåren 1936 (officers.ts): Reichswehrs hundratusen man var utvalda och utbildade att leda
# nästa nivå, Röda armén var ännu inte utrensad.
OFFICERS_1936 = {"GER": 1.25, "SOV": 0.95, "ITA": 0.75, "JAP": 1.05, "USA": 1.2, "ENG": 1.05, "FRA": 1.0, "POL": 0.95, "SPA": 0.7, "ETH": 0.3, "CHI": 0.4}
OFFICER_RESERVE_1936 = {"SOV": 45, "GER": 10, "USA": 22, "ENG": 8, "JAP": 10, "FRA": 12, "ITA": 10, "POL": 5, "CHI": 4}
WAR_ECONOMY_1936 = {
    "GER": (0.1, 0.3), "SOV": (0.15, 0.3), "JAP": (0.1, 0.2), "ITA": (0.25, 0.1), "ETH": (0.5, 0.15),
    "ENG": (0.02, 0.25), "FRA": (0.05, 0.3), "USA": (0.0, 0.02), "POL": (0.2, 0.35), "CZE": (0.2, 0.3),
}
# Neutralitet 1936 (ingen har krigsorsak än). Övriga: 1939 års värde + 10 (högst 90).
NEUTRALITY_1936 = {
    "GER": 40, "ITA": 25, "ETH": 30, "SOV": 50, "JAP": 45, "MAN": 45, "ENG": 60, "FRA": 55, "USA": 95, "POL": 45,
    "CHI": 30, "CHC": 30, "SPA": 70, "CZE": 55, "AUS": 70, "MON": 40,
}
# Missnöje 1936: Spanien före inbördeskriget, Folkfrontens Frankrike, det splittrade Kina.
DISSENT_1936 = {"SPA": 30, "FRA": 15, "CHI": 25, "GER": 3, "ITA": 8, "JAP": 8, "AUS": 15, "CHC": 5, "SHX": 15, "GXC": 10, "YUN": 10, "XSM": 15, "ETH": 20, "ALB": 10, "CZE": 8}
# Reglage som skiljer sig från 1939: västmakterna duvor (eftergiftspolitiken), Spanien Folkfrontens
# republik, Tyskland ännu inte fullt upprustat.
POLICY_1936 = {
    "ENG": {"hawk_dove": 3},
    "FRA": {"hawk_dove": 3},
    "GER": {"hawk_dove": -2, "standing_army": 2},
    "SPA": {"democratic": -2, "political_left": -3, "hawk_dove": 1, "interventionism": 0, "free_market": -1, "standing_army": -1},
}
# Syntetkapacitet och förråd 1936: Leunaverken före fyraårsplanen, inget Buna än.
SYNTH_1936 = {"GER": {"syntheticOil": 1.0, "syntheticRare": 0.3}, "JAP": {"syntheticOil": 0.1}, "ENG": {"syntheticOil": 0.1}}
STOCK_1936 = {"GER": {"rare": 180}}
# Arbetskraftsreserv vid start (tusental).
MANPOWER_1936 = {"GER": 800, "SOV": 2500, "FRA": 900, "POL": 400, "JAP": 600, "ENG": 300, "USA": 150, "CHI": 1200, "SHX": 150, "GXC": 150, "YUN": 100, "XSM": 80, "CHC": 40}
# Självförsörjning av livsmedel för de nya länderna.
FOOD_1936 = {"AUS": 0.75, "CZE": 0.95, "ALB": 0.9, "ETH": 1.0, "SHX": 0.95, "GXC": 1.0, "YUN": 1.0, "XSM": 0.95, "CHC": 0.9}
# --- Steg 5: events och befälhavare 1936 ----------------------------------------------
EVENTS_1936 = os.path.join(os.path.dirname(__file__), "events_1936.yaml")
EVENTS_1939 = os.path.join(ROOT, "packages/data/scenarios/world_1939/events.yaml")
MR_SIGNED = {"event_option": {"event": "molotov_ribbentrop_pact", "option": "sign", "nation": "SOV"}}
# World 1939:s events gäller också 1936 efter september 1939, men det som 1939 förutsätts ha hänt
# blir villkor här (Molotov–Ribbentrop är ett val, Danzig kan redan vara annekterat).
PATCH_1939 = {
    "soviet_invasion_of_poland": [MR_SIGNED],
    "soviet_annexation_of_baltics": [MR_SIGNED],
    "winter_war": [MR_SIGNED],
    "danzig_annexed": [{"exists": {"nation": "DAN"}}],
}
# Dominionerna var med i Allies 1939; här går de med när de förklarar krig.
JOIN_ALLIES_1939 = {"australia_declares_war", "new_zealand_declares_war", "south_africa_declares_war", "canada_declares_war"}
# Befälhavare som bara finns 1936 (utrensade, avsatta före 1939 eller i inbördeskriget) och
# gemensamma som hör till en krigsherre eller till nationalisterna här.
LEADERS_1936 = [
    # Röda armén före utrensningarna (eventet The Great Purge).
    dict(id="tukhachevsky", nation="SOV", name="Mikhail Tukhachevsky", rank=3, skill=5, traits=["offensive_doctrine", "panzer_leader"]),
    dict(id="yegorov", nation="SOV", name="Alexander Yegorov", rank=3, skill=3, traits=[]),
    dict(id="blyukher", nation="SOV", name="Vasily Blyukher", rank=3, skill=3, traits=["defensive_doctrine"]),
    dict(id="yakir", nation="SOV", name="Iona Yakir", rank=2, skill=4, traits=["organiser"]),
    dict(id="uborevich", nation="SOV", name="Ieronim Uborevich", rank=2, skill=4, traits=["organiser"]),
    dict(id="kork", nation="SOV", name="August Kork", rank=2, skill=3, traits=[]),
    dict(id="primakov", nation="SOV", name="Vitaly Primakov", rank=1, skill=4, traits=["offensive_doctrine"]),
    # Rokossovskij satt fängslad 1937–40; här avgör utrensningseventet om och hur länge.
    dict(id="rokossovsky", nation="SOV", name="Konstantin Rokossovsky", rank=2, skill=5, traits=["panzer_leader", "defensive_doctrine"], promotions=[{"rank": 3, "date": "1942-09-30"}]),
    # Wehrmachts ledning före Blomberg–Fritsch-affären och Becks avgång 1938.
    dict(id="blomberg", nation="GER", name="Werner von Blomberg", rank=3, skill=3, traits=["organiser"], until="1938-01-27", reason="dismissed"),
    dict(id="fritsch", nation="GER", name="Werner von Fritsch", rank=3, skill=4, traits=["organiser"], until="1938-02-04", reason="dismissed"),
    dict(id="beck", nation="GER", name="Ludwig Beck", rank=2, skill=4, traits=["defensive_doctrine"], until="1938-08-18", reason="dismissed"),
    # Spanska inbördeskriget.
    dict(id="franco", nation="SPN", name="Francisco Franco", rank=3, skill=3, traits=["organiser"]),
    dict(id="mola", nation="SPN", name="Emilio Mola", rank=2, skill=3, traits=[], until="1937-06-03", reason="died"),
    dict(id="queipo", nation="SPN", name="Gonzalo Queipo de Llano", rank=2, skill=3, traits=[]),
    dict(id="yague", nation="SPN", name="Juan Yagüe", rank=1, skill=4, traits=["offensive_doctrine"]),
    dict(id="miaja", nation="SPA", name="José Miaja", rank=2, skill=3, traits=["defensive_doctrine"]),
    dict(id="rojo", nation="SPA", name="Vicente Rojo", rank=2, skill=4, traits=["organiser"]),
    dict(id="modesto", nation="SPA", name="Juan Modesto", rank=1, skill=3, traits=[]),
    dict(id="lister", nation="SPA", name="Enrique Líster", rank=1, skill=3, traits=["offensive_doctrine"]),
    # Krigsherrarna och kommunisterna i Kina.
    dict(id="yan_xishan", nation="SHX", name="Yan Xishan", rank=3, skill=2, traits=["organiser"]),
    dict(id="long_yun", nation="YUN", name="Long Yun", rank=3, skill=2, traits=[]),
    dict(id="ma_bufang", nation="XSM", name="Ma Bufang", rank=2, skill=2, traits=[]),
    dict(id="ma_hongkui", nation="XSM", name="Ma Hongkui", rank=2, skill=2, traits=[]),
    dict(id="zhu_de", nation="CHC", name="Zhu De", rank=3, skill=3, traits=["organiser"]),
    dict(id="peng_dehuai", nation="CHC", name="Peng Dehuai", rank=2, skill=4, traits=["offensive_doctrine"]),
    dict(id="lin_biao", nation="CHC", name="Lin Biao", rank=1, skill=4, traits=["mountaineer"]),
]
LEADER_NATIONS_1936 = {"li_zongren": "GXC", "bai_chongxi": "GXC", "fu_zuoyi": "SHX", "varela": "SPN", "munoz_grandes": "SPN"}
# Nationalisternas område i juli 1936: Galicien, León, Gamla Kastilien, Navarra, västra Aragonien,
# Cáceres, Sevilla–Cádiz, Mallorca, Kanarieöarna och Spanska Marocko med kolonierna.
NATIONALIST_SPAIN = [
    "vigo", "lugo", "orense", "leon", "palencia", "burgos", "valladolid", "salamanca", "salamanca_ii", "soria", "navarra",
    "vitoria_2", "zaragoza", "huesca", "teruel", "caceres_ii", "caceres_iii", "seville", "cadiz", "palma", "las_palmas",
    "santa_cruz_de_tenerife", "arrecife", "melilla", "laayoune", "bir_lehlou", "bata", "malabo",
]

# Befolkning: Italien utan Albanien.
POPULATION_1936["ITA"] = 43250
# Segerpoäng för de nya ländernas huvudstäder.
VP_1936 = {"tirana": 3, "addis_ababa": 5, "taiyuan": 3, "guilin": 3, "kunming": 3, "yinchuan": 2, "shaanxi_ii": 2}


def main():
    src = json.load(open(SRC))
    provinces = json.load(open(PROV))["provinces"]
    land = [p for p in provinces if p["kind"] == "land"]
    first = {p["id"]: p["source"][0] if p["source"] else "" for p in land}
    sources = {p["id"]: p["source"] for p in land}
    owner39 = {p["id"]: p["owner1939"] for p in land}
    byid = {p["id"]: p for p in land}

    # --- Ägare 1936 -----------------------------------------------------------------
    owner = {}

    def setowner(pid, tag):
        if pid in byid:
            owner[pid] = tag

    for pid, s in first.items():
        pre = s.split(":")[0]
        allpre = {x.split(":")[0] for x in sources[pid]}
        if pre == "AUT":
            setowner(pid, "AUS")
        elif pre in ("CZE", "SVK"):
            setowner(pid, "CZE")
        elif s == "UKR:Transcarpathia":
            setowner(pid, "CZE")
        elif pre == "ALB":
            setowner(pid, "ALB")
        elif pre == "ETH" and not (allpre & {"ERI", "SOM", "DJI"}):
            setowner(pid, "ETH")
        elif s.startswith("LTU:Klaip") and owner39[pid] == "GER":
            setowner(pid, "LIT")
        elif s.startswith("TUR:Hatay"):
            setowner(pid, "FRA")
    setowner("memel", "LIT")
    for tag, ids in WARLORDS.items():
        if ids is None:
            ids = [pid for pid, s in first.items() if s == WARLORD_SOURCE[tag] and owner39[pid] == "CHI"]
        for pid in ids:
            if owner39.get(pid) == "CHI":
                setowner(pid, tag)
    changed = {pid: t for pid, t in owner.items() if owner39[pid] != t}

    # --- Provinser: ägare, ingen japansk ockupation i Kina, Tigray ockuperat ----------
    prov = {}
    for pid, setup in src["provinces"].items():
        s = dict(setup)
        if s.get("controller") == "JAP" and owner39.get(pid) == "CHI":
            s.pop("controller")
        prov[pid] = s
    for pid, tag in changed.items():
        prov.setdefault(pid, {})["owner"] = tag
        prov[pid].pop("controller", None)
    # Kinesiska provinser som 1939 var japanskt kontrollerade utan att ägas av Japan.
    for pid, s in prov.items():
        if s.get("controller") == "JAP" and owner39.get(pid) != "JAP" and owner.get(pid, owner39.get(pid)) in WARLORDS.keys() | {"CHI"}:
            s.pop("controller")
    # Norra Etiopien (Tigray) ockuperat av Italien sedan hösten 1935.
    for pid, s in first.items():
        if owner.get(pid) == "ETH" and (s.startswith("ETH:Tigray") or (byid[pid]["lat"] > 13.0)):
            prov.setdefault(pid, {})["controller"] = "ITA"
    # Kolonialflagga: de nya länderna är kärnland.
    for pid, tag in changed.items():
        if tag in NEW_NATIONS or tag == "LIT":
            prov[pid].pop("colonial", None)
    prov = {k: v for k, v in prov.items() if v}

    # --- Nationer -------------------------------------------------------------------
    nations = []
    by_tag = {n["tag"]: n for n in src["nations"]}
    owned = {}
    for pid in byid:
        t = owner.get(pid, owner39[pid])
        owned.setdefault(t, []).append(pid)
    for n in src["nations"]:
        if n["tag"] in REMOVED:
            continue
        m = json.loads(json.dumps(n))
        m["techs"] = techs_1936(m.get("techs", []))
        if m["tag"] in POPULATION_1936:
            m["population"] = POPULATION_1936[m["tag"]]
        # Fraktionerna Allies och Axis finns inte 1936 (bildas via events).
        if m.get("lean") not in (None, "comintern"):
            m.pop("lean")
        if m["tag"] in PLAYABLE_1936:
            m["playable"] = True
        # Ingen har krigsorsak eller aktuella anspråk på grannar som inte finns (SLK).
        if "claims" in m:
            m["claims"] = [c for c in m["claims"] if c in byid]
        nations.append(m)
    # Kina minus krigsherrarna.
    chi = next(n for n in nations if n["tag"] == "CHI")
    chi["population"] = max(1000, chi["population"] - sum(NEW_NATIONS[t]["population"] for t in WARLORDS))
    for tag, d in {**NEW_NATIONS, **DORMANT}.items():
        tpl = by_tag[d["template"]]
        m = {k: json.loads(json.dumps(v)) for k, v in tpl.items() if k not in ("lean", "claims", "manpower", "dissent", "foodSelfSufficiency", "population", "stockDays", "syntheticOil", "syntheticRare", "civilOil", "researchBonus", "experience", "belligerence", "mobilization")}
        cap = d["capital"]
        if tag in DORMANT:
            pass  # äger inget förrän eventet
        elif cap is None or cap not in owned.get(tag, []):
            cands = sorted(owned.get(tag, []), key=lambda pid: -(byid[pid].get("cityPop") or 0))
            cap = cands[0] if cands else None
        if cap is None:
            raise SystemExit(f"{tag} äger inga provinser")
        m.update(tag=tag, name=d["name"], color=d["color"], capital=cap, population=d["population"], infra=d["infra"],
                 neutrality=d["neutrality"], policy=d["policy"], playable=d["playable"], techs=techs_1936(tpl.get("techs", [])))
        m.pop("government", None)
        if tag == "CHC":
            m["lean"] = "comintern"
        if tag in DORMANT:
            m["dormant"] = d["note"]
        if "quality" in d:
            m["quality"] = d["quality"]
        nations.append(m)
    nations.sort(key=lambda n: n["tag"])
    for m in nations:
        economy_1936(m)

    # Industri 1936 och segerpoäng.
    for pid, s in prov.items():
        if "industry" in s:
            t = owner.get(pid, owner39.get(pid))
            s["industry"] = round(s["industry"] * IC_1936.get(t, IC_DEFAULT), 3)
    for pid, vp in VP_1936.items():
        prov.setdefault(pid, {})["victoryPoints"] = max(vp, prov.get(pid, {}).get("victoryPoints", 0))

    # --- Förband (provisoriskt): 1939 års där ägaren äger platsen 1936 ---------------
    def owner36(pid):
        return owner.get(pid, owner39.get(pid))

    def controller36(pid):
        return prov.get(pid, {}).get("controller") or owner36(pid)

    units, problems = place_units(land, controller36)
    kept = {}
    for u in src["units"]:
        if u["owner"] in REMOVED | oob.OWN_OOB or owner36(u["location"]) != u["owner"]:
            continue
        # Fredsstyrka 1936 för de länder som var mobiliserade 1939 (var n:te förband tas med).
        k = kept[u["owner"]] = kept.get(u["owner"], 0) + 1
        share = oob.PEACETIME_SHARE.get(u["owner"], 1.0)
        if math.floor(k * share) > math.floor((k - 1) * share):
            units.append(u)
    fleets = []
    for f in src["fleets"]:
        if f["owner"] in REMOVED or owner36(f["base"]) != f["owner"]:
            continue
        ships = [sh for sh in f["ships"] if sh["name"] not in oob.SHIPS_AFTER_1936]
        if ships:
            fleets.append({**f, "ships": ships})
    wings = []
    seen = {}
    for w in src["wings"]:
        if w["owner"] in REMOVED or owner36(w["base"]) != w["owner"]:
            continue
        # Var n:te flottilj tas med, så att andelen blir ungefär rätt och spridningen behålls.
        k = seen[w["owner"]] = seen.get(w["owner"], 0) + 1
        share = oob.AIR_SHARE_1936.get(w["owner"], oob.AIR_SHARE_DEFAULT)
        if math.floor(k * share) > math.floor((k - 1) * share):
            wings.append(w)
    # Befästningar 1936.
    w39.FORT_LINES[:] = oob.FORT_LINES_1936
    w39.FORT_PROVINCES.clear()
    w39.FORT_PROVINCES.update(oob.FORT_PROVINCES_1936)
    forts = w39.assign_forts({"provinces": prov}, land)
    access = sorted({(t, h) for t, _, _, _, h in oob.GROUPS if h} | {("JAP", "MAN"), ("SOV", "MON")})
    for p_ in problems:
        print("VARNING:", p_)

    out = {
        "id": "world_1936",
        "name": "World 1936",
        "startDate": "1936-01-01",
        "seed": 1936,
        "map": src["map"],
        "nations": nations,
        "provinces": prov,
        "units": units,
        "wars": [["ITA", "ETH"]],
        "historicalAI": True,
        "militaryAccess": [list(a) for a in access],
        "aiHold": [],
        "navalPowers": src["navalPowers"],
        "factions": [f for f in src["factions"] if f["id"] == "comintern"],
        "pacts": [],
        "guarantees": [],
        "fleets": fleets,
        "wings": wings,
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    out["rearmament"] = rearmament(src, out)
    # Manchukuo är Japans lydstat: Kwantungarmén kan gå in i Kina därifrån och Manchukuo följer
    # Japan i krig (steg 6; utan detta saknade Japan landfront mot Kina 1937).
    out["puppets"] = {"MAN": "JAP", "PHI": "USA"}
    out["leaders"] = LEADERS_1936
    out["leaderNations"] = LEADER_NATIONS_1936
    with open(os.path.join(OUT_DIR, "scenario.json"), "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_events(land, owner, owner39, first)
    counts = {}
    for t in changed.values():
        counts[t] = counts.get(t, 0) + 1
    print("Nya ägare:", ", ".join(f"{t} {n}" for t, n in sorted(counts.items())))
    print(f"{len(nations)} nationer, {len(units)} divisioner, {len(fleets)} flottor, {len(wings)} flygflottiljer, {len(forts)} befästa provinser")


# Upprustningen 1936–39 (steg 6): AI-nationerna bygger i fred mot styrkan i World 1939.
# Spanien utelämnas (inbördeskriget avgör, och 1939 års SPA är Francos), likaså Kina, vars
# 1939-armé också rymmer krigsherrarnas; Kinas mål är 1939 års armé minus krigsherrarnas 1936.
REARM_SKIP = {"SPA", "SPN"}


def rearmament(src, out):
    from collections import Counter

    div39 = Counter(u["owner"] for u in src["units"])
    wing39 = Counter(w["owner"] for w in src.get("wings", []))
    div36 = Counter(u["owner"] for u in out["units"])
    wing36 = Counter(w["owner"] for w in out.get("wings", []))
    tags = {n["tag"] for n in out["nations"]}
    res = {}
    for tag in sorted(tags - REARM_SKIP):
        d = div39.get(tag, 0)
        if tag == "CHI":
            d -= sum(div36.get(t, 0) for t in WARLORDS)
        w = wing39.get(tag, 0)
        if d > div36.get(tag, 0) or w > wing36.get(tag, 0):
            r = {"divisions": max(d, div36.get(tag, 0)), "by": "1939-09-01"}
            if w > wing36.get(tag, 0):
                r["wings"] = w
            res[tag] = r
    return res


def write_events(land, owner, owner39, first):
    """Steg 5: 1936 års events (events_1936.yaml, provinslistor fyllda) och World 1939:s events anpassade."""
    import yaml

    byid = {p["id"]: p for p in land}

    def own(pid):
        return owner.get(pid, owner39.get(pid))

    cze = [pid for pid in byid if own(pid) == "CZE"]
    bohemia = [pid for pid in cze if first[pid].startswith("CZE:")]
    slovak = [pid for pid in cze if first[pid].startswith("SVK:")]
    lists = {
        # Gränsprovinserna i Böhmen och Mähren mot Tyskland och Österrike.
        "@sudetenland": sorted(pid for pid in bohemia if any(own(n) in ("GER", "AUS") for n in byid[pid]["neighbors"] if n in byid)),
        # Wienskiljedomen och Slovakiens självständighet: gränserna 1939 (ungerska resp. SLK).
        "@south_slovakia": sorted(pid for pid in slovak if owner39[pid] == "HUN"),
        "@slovakia": sorted(pid for pid in slovak if owner39[pid] == "SLK"),
        "@carpatho_ukraine": sorted(pid for pid in cze if first[pid].startswith("UKR:")),
        "@nationalist_spain": [pid for pid in NATIONALIST_SPAIN if own(pid) == "SPA"],
    }
    missing = [pid for pid in NATIONALIST_SPAIN if pid not in byid]
    if missing:
        raise SystemExit(f"okända provinser för nationalisterna: {missing}")

    def expand(x):
        if isinstance(x, dict):
            return {k: expand(v) for k, v in x.items()}
        if isinstance(x, list):
            return [expand(v) for v in x]
        if isinstance(x, str) and x.startswith("@"):
            if not lists.get(x):
                raise SystemExit(f"tom provinslista {x}")
            return lists[x]
        return x

    events = expand(yaml.safe_load(open(EVENTS_1936)))
    own_ids = {e["id"] for e in events}
    for e in yaml.safe_load(open(EVENTS_1939)):
        if e["id"] in own_ids:
            continue
        extra = PATCH_1939.get(e["id"])
        if extra:
            trig = e["trigger"]
            e["trigger"] = {"all": (trig["all"] if "all" in trig else [trig]) + extra}
        if e["id"] in JOIN_ALLIES_1939:
            for o in e["options"]:
                if any("declare_war" in fx for fx in o["effects"]):
                    attacker = next(fx["declare_war"]["attacker"] for fx in o["effects"] if "declare_war" in fx)
                    o["effects"].append({"join_faction": {"nation": attacker, "faction": "allies"}})
        events.append(e)
    with open(os.path.join(OUT_DIR, "events.yaml"), "w") as f:
        f.write("# Genererad av tools/scenarios/world_1936.py ur tools/scenarios/events_1936.yaml och World 1939:s events.\n")
        f.write("# Ändra i källfilerna, inte här.\n")
        yaml.safe_dump(events, f, allow_unicode=True, sort_keys=False, width=100)
    print("Provinslistor:", ", ".join(f"{k} {len(v)}" for k, v in lists.items()))
    print(f"{len(events)} events ({len(own_ids)} för 1936–39)")


def place_units(land, controller):
    """Placerar 1936 års grupper som World 1939 gör: närmaste provinser, högst tre per provins."""
    def dist_km(p, lon, lat):
        dx = (p["lon"] - lon + 540) % 360 - 180
        return 111.2 * math.hypot(dx * math.cos(math.radians((p["lat"] + lat) / 2)), p["lat"] - lat)

    by_ctrl = {}
    for p in land:
        by_ctrl.setdefault(controller(p["id"]), []).append(p)
    occupancy = {}
    units = []
    problems = []
    for tag, lon, lat, us, host in oob.GROUPS:
        cand = sorted(by_ctrl.get(host or tag, []), key=lambda p: (dist_km(p, lon, lat), p["id"]))
        cand = [p for p in cand if occupancy.get(p["id"], 0) < w39.MAX_PER_PROVINCE]
        if not cand:
            problems.append(f"{tag}: inga provinser nära {lon},{lat}")
            continue
        if dist_km(cand[0], lon, lat) > w39.MAX_DIST_KM:
            problems.append(f"{tag} ({us[0][0]}): närmaste provins {cand[0]['id']} ligger {dist_km(cand[0], lon, lat):.0f} km bort")
        slots = cand[: max(1, math.ceil(len(us) / 2))]
        i = 0
        for name, typ, strength in us:
            while True:
                if i >= len(slots):
                    extra = [p for p in cand if p not in slots and occupancy.get(p["id"], 0) < w39.MAX_PER_PROVINCE]
                    slots += extra[:1]
                    i = len(slots) - 1 if extra else 0
                pid = slots[i % len(slots)]["id"]
                i += 1
                if occupancy.get(pid, 0) < w39.MAX_PER_PROVINCE:
                    break
            occupancy[pid] = occupancy.get(pid, 0) + 1
            u = {"owner": tag, "name": name, "type": typ, "location": pid}
            if strength != 100:
                u["strength"] = strength
            units.append(u)
    names = {}
    for u in units:
        names[(u["owner"], u["name"])] = names.get((u["owner"], u["name"]), 0) + 1
    problems += [f"Dubblettnamn: {o} {n}" for (o, n), c in names.items() if c > 1]
    # Pansar i länder med mest lätta stridsvagnar; artilleribrigader som 1939.
    for u in units:
        if u["type"] == "armor" and u["owner"] in w39.LIGHT_ARMOR_NATIONS | {"GER", "SOV", "CZE"}:
            u["type"] = "light_armor"
    seen = {}
    for u in units:
        share = w39.ARTILLERY_SHARE.get(u["owner"])
        if not share or u["type"] not in ("infantry", "mountain"):
            continue
        k = seen[u["owner"]] = seen.get(u["owner"], 0) + 1
        if k % round(1 / share) == 0:
            u["brigade"] = "artillery"
    return units, problems


def techs_1936(techs):
    """Provisoriskt (ersätts i economy_1936): 1939 års tekniker utan dem från 1937 och senare."""
    out = []
    for t in techs:
        m = re.search(r"_(19\d\d)$", t)
        if m and int(m.group(1)) > 1936:
            continue
        out.append(t)
    return out


def economy_1936(m):
    """Steg 2: teknik, mobilisering, neutralitet, missnöje, reglage, syntet, förråd och arbetskraft 1936."""
    tag = m["tag"]
    # Nationalisterna tar med sig armén och dess teknik: samma nivå som republiken.
    src_tag = "SPA" if tag == "SPN" else tag
    levels = TECH_LEVELS_1936.get(src_tag) or (SECOND_TIER_1936 if src_tag in SECOND_TIER else MINOR_1936)
    saved = w39.TECH_LEVELS.get(tag), w39.SECOND_TIER, w39.SECOND_TIER_LEVELS, w39.MINOR_LEVELS
    w39.EXTRA_TECHS = {}  # 1939 års försprång gäller inte 1936
    w39.TECH_LEVELS[tag] = levels
    try:
        m["techs"] = w39.start_techs(tag, {"syntheticOil": SYNTH_1936.get(tag, {}).get("syntheticOil")})
    finally:
        if saved[0] is None:
            w39.TECH_LEVELS.pop(tag, None)
        else:
            w39.TECH_LEVELS[tag] = saved[0]
    if tag in MOBILIZATION_1936:
        m["mobilization"] = MOBILIZATION_1936[tag]
    else:
        m.pop("mobilization", None)
    m.pop("warEconomy", None)
    m.pop("warEconomyPeace", None)
    m.pop("serial", None)
    m.pop("officerReserve", None)
    # Förråden 1936: hälften av 1939, Tyskland hade inga.
    if "depots" in m:
        m["depots"] = 0 if tag == "GER" else round(m["depots"] / 2)
    m["officers"] = OFFICERS_1936.get(tag, m.get("officers", 0.9))
    if tag in OFFICER_RESERVE_1936:
        m["officerReserve"] = OFFICER_RESERVE_1936[tag]
    if tag in WAR_ECONOMY_1936:
        m["warEconomy"], m["warEconomyPeace"] = WAR_ECONOMY_1936[tag]
    m["neutrality"] = NEUTRALITY_1936.get(tag, min(90, m.get("neutrality", w39.DEFAULT_NEUTRALITY) + 10))
    if tag in DISSENT_1936:
        m["dissent"] = DISSENT_1936[tag]
    if tag in POLICY_1936 and "policy" in m:
        m["policy"] = {**m["policy"], **POLICY_1936[tag]}
    for k in ("syntheticOil", "syntheticRare", "stockDays"):
        m.pop(k, None)
    m.update(SYNTH_1936.get(tag, {}))
    if tag in STOCK_1936:
        m["stockDays"] = STOCK_1936[tag]
    if tag in MANPOWER_1936:
        m["manpower"] = MANPOWER_1936[tag]
    if tag in FOOD_1936:
        m["foodSelfSufficiency"] = FOOD_1936[tag]
    # Erfarenhet 1936: Italien i Etiopien, Japan i Manchuriet, Kina i inbördeskriget.
    m["experience"] = {"JAP": 10, "ITA": 5, "CHI": 5, "CHC": 5}.get(tag, 0) or None
    if m["experience"] is None:
        m.pop("experience")


if __name__ == "__main__":
    main()
