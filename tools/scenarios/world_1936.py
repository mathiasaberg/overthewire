#!/usr/bin/env python3
"""
Scenariot "World 1936" (1 januari 1936), byggt på World 1939 (plan/design-1936.md).

Steg 1: nationer och gränser 1936.
- Österrike (AUS), Tjeckoslovakien (CZE, med Slovakien och Karpato-Ukraina), Albanien (ALB) och
  Etiopien (ETH) är egna länder; Slovakien (SLK) finns inte; Memel är litauiskt; Hatay hör till
  Franska Syrien.
- Kina med krigsherrarna som i HoI2: Shanxi (SHX), Guangxi (GXC), Yunnan (YUN), Ma-klicken (XSM)
  och kommunisterna i Shaanxi (CHC). Japan har Manchukuo men ingen ockupation i Kina.
- Italien i krig med Etiopien (sedan oktober 1935, norra Tigray ockuperat).
- Fraktioner: bara Komintern. Inga pakter, garantier eller passager.

Gränserna tas fram ur kartans ursprungsregioner (provinsens första `source`, t.ex. "AUT:Tirol").

Stridsordningen, ekonomin och tekniken stäms av i senare steg. Tills dess är 1939-förbanden
kvar där ägaren är densamma (provisoriskt), och teknikerna från 1937–39 är borttagna.

Kör:  python3 tools/scenarios/world_1936.py
"""
import json
import os
import re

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
REMOVED = {"SLK"}
# Befolkning som flyttar (tusental): länder som var större 1939.
POPULATION_1936 = {"GER": 67000, "HUN": 8950, "LIT": 2575 + 150}
# Spelbara 1936 utöver 1939 års (beslut 2026-12-27: Spanien).
PLAYABLE_1936 = {"SPA"}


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
        elif s.startswith("UKR:Zakarpat"):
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
    for tag, d in NEW_NATIONS.items():
        tpl = by_tag[d["template"]]
        m = {k: json.loads(json.dumps(v)) for k, v in tpl.items() if k not in ("lean", "claims", "stockDays", "syntheticOil", "syntheticRare", "researchBonus", "experience", "belligerence", "mobilization")}
        cap = d["capital"]
        if cap is None or cap not in owned.get(tag, []):
            cands = sorted(owned.get(tag, []), key=lambda pid: -(byid[pid].get("cityPop") or 0))
            cap = cands[0] if cands else None
        if cap is None:
            raise SystemExit(f"{tag} äger inga provinser")
        m.update(tag=tag, name=d["name"], color=d["color"], capital=cap, population=d["population"], infra=d["infra"],
                 neutrality=d["neutrality"], policy=d["policy"], playable=d["playable"], techs=techs_1936(tpl.get("techs", [])))
        m.pop("government", None)
        if tag == "CHC":
            m["lean"] = "comintern"
        nations.append(m)
    nations.sort(key=lambda n: n["tag"])

    # --- Förband (provisoriskt): 1939 års där ägaren äger platsen 1936 ---------------
    def owner36(pid):
        return owner.get(pid, owner39.get(pid))

    units = [u for u in src["units"] if u["owner"] not in REMOVED and owner36(u["location"]) == u["owner"]]
    fleets = [f for f in src["fleets"] if f["owner"] not in REMOVED and owner36(f["base"]) == f["owner"]]
    wings = [w for w in src["wings"] if w["owner"] not in REMOVED and owner36(w["base"]) == w["owner"]]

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
        "militaryAccess": [],
        "aiHold": [],
        "navalPowers": src["navalPowers"],
        "factions": [f for f in src["factions"] if f["id"] == "comintern"],
        "pacts": [],
        "guarantees": [],
        "fleets": fleets,
        "wings": wings,
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "scenario.json"), "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    ev = os.path.join(OUT_DIR, "events.yaml")
    if not os.path.exists(ev):
        with open(ev, "w") as f:
            f.write("# Events 1936–39 (plan/design-1936.md § 5). Fylls på i steg 5.\n[]\n")
    counts = {}
    for t in changed.values():
        counts[t] = counts.get(t, 0) + 1
    print("Nya ägare:", ", ".join(f"{t} {n}" for t, n in sorted(counts.items())))
    print(f"{len(nations)} nationer, {len(units)} divisioner, {len(fleets)} flottor, {len(wings)} flygflottiljer (provisoriskt)")


def techs_1936(techs):
    """Första utkastet: 1939 års tekniker utan dem från 1937 och senare (årtalet i id:t)."""
    out = []
    for t in techs:
        m = re.search(r"_(19\d\d)$", t)
        if m and int(m.group(1)) > 1936:
            continue
        out.append(t)
    return out


if __name__ == "__main__":
    main()
