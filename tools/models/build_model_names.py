"""
Bygger packages/data/model_names.yaml ur tabellerna i plan/design-modeller.md.

Tabellerna har en rad per generation (år) och en kolumn per nation. Raden knyts till
modelltekniken i typens kedja med samma år. Markeringar inom parentes som bara förklarar
varifrån utrustningen kom, t.ex. (LL) och (FFL), tas bort. "–" betyder generiskt namn.
Mindre nationer (§ 8) läggs in för hand nedan.
"""
import re
import sys
import yaml
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAN = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "plan" / "design-modeller.md"
TECHS = yaml.safe_load((ROOT / "packages/data/technologies.yaml").read_text())

MARKERS = re.compile(r"\s*\((LL|FFL|Soviet|US|AVG|CACW|German)\)")

# Brigadernas kedjor (brigader har inga generationer; namnet följer senaste tekniken).
BRIGADE_CHAINS = {
    "artillery": ["art_model_1936", "art_model_1939", "art_model_1941", "art_model_1943", "art_model_1945"],
    "anti_tank": ["art_at_guns_1938", "art_at_1940", "art_at_1942", "art_at_1944"],
    "rocket_artillery": ["art_rockets_1941", "art_rockets_1943", "art_rockets_1945"],
    "sp_artillery": ["art_self_propelled_1941", "art_sp_1943", "art_sp_1945"],
}


def chains():
    """Typ -> lista av (år, tekniknamn) för modelltekniker."""
    out = {}
    for t in TECHS:
        if not t.get("model"):
            continue
        for e in t.get("effects", []):
            for key in ("units", "ships", "air"):
                for typ in e.get(key, []) or []:
                    out.setdefault(typ, []).append((t["year"], t["id"]))
    for typ, ids in BRIGADE_CHAINS.items():
        out[typ] = [(int(i[-4:]), i) for i in ids]
    return out


def main():
    text = PLAN.read_text()
    ch = chains()
    names = {}
    typ = None
    header = None
    for line in text.splitlines():
        m = re.match(r"^###? .*\(`([a-z_*0-9]+)`", line)
        if m:
            typ = m.group(1)
            if typ.startswith("art_model"):
                typ = "artillery"
            elif typ.startswith("art_at"):
                typ = "anti_tank"
            elif typ.startswith("art_rockets"):
                typ = "rocket_artillery"
            elif typ.startswith("art_self_propelled"):
                typ = "sp_artillery"
            header = None
            continue
        if line.startswith("## "):
            typ = None
            continue
        if not typ or not line.startswith("|") or line.startswith("|---"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells[0] == "Gen.":
            header = cells[1:]
            continue
        if not header:
            continue
        gen = cells[0]
        target = typ
        if gen.startswith("BB "):
            target, gen = "battleship", gen[3:]
        elif gen.startswith("BC "):
            target, gen = "battlecruiser", gen[3:]
        year = int(re.match(r"\d{4}", gen).group(0))
        tech = next((i for y, i in ch.get(target, []) if y == year), None)
        if not tech:
            print(f"VARNING: ingen modellteknik {target} {year}", file=sys.stderr)
            continue
        for nation, cell in zip(header, cells[1:]):
            name = MARKERS.sub("", cell).strip()
            if not name or name in ("–", "-"):
                continue
            names.setdefault(target, {}).setdefault(tech, {})[nation] = name

    # Mindre nationer med egna modeller (§ 8).
    extra = {
        ("light_armor", "arm_light_1936"): {"ROM": "R-1", "HUN": "38M Toldi", "FIN": "Vickers 6-ton", "SWE": "Strv m/38"},
        ("light_armor", "arm_light_1938"): {"ROM": "R-2", "HUN": "38M Toldi", "SWE": "Strv m/38", "SLK": "LT vz. 38"},
        ("light_armor", "arm_light_1940"): {"ROM": "R-2", "HUN": "38M Toldi II", "SWE": "Strv m/40", "SLK": "LT vz. 38"},
        ("armor", "arm_medium_1941"): {"HUN": "40M Turán I", "SWE": "Strv m/42"},
        ("armor", "arm_medium_1943"): {"HUN": "41M Turán II", "FIN": "T-34"},
        ("anti_tank", "art_at_1942"): {"ROM": "TACAM R-2"},
        ("sp_artillery", "art_sp_1943"): {"HUN": "44M Zrínyi"},
        ("fighter", "ftr_model_1936"): {"ROM": "P.11f", "FIN": "Fokker D.XXI", "SWE": "Gladiator J 8", "SLK": "Avia B-534"},
        ("fighter", "ftr_model_1939"): {"HUN": "CR.42 Falco", "FIN": "Brewster Buffalo"},
        ("fighter", "ftr_model_1941"): {"ROM": "IAR 80", "HUN": "Re.2000 Héja", "SLK": "Bf 109 E"},
        ("fighter", "ftr_model_1943"): {"ROM": "IAR 81C", "FIN": "Bf 109 G", "SWE": "FFVS J 22"},
        ("cas", "cas_model_1942"): {"SWE": "Saab 17"},
        ("tactical", "tac_model_1939"): {"ROM": "JRS-79B"},
        ("tactical", "tac_model_1943"): {"SWE": "Saab 18"},
    }
    for (t, tech), per in extra.items():
        names.setdefault(t, {}).setdefault(tech, {}).update(per)

    out = {
        "# ": None,
    }
    doc = "# Nationella modellnamn (genereras av tools/models/build_model_names.py ur plan/design-modeller.md).\n"
    doc += "# typ -> modellteknik -> nation -> namn. Nationer utan namn får det generiska (\"Medium Tank 1943\").\n"
    doc += "# sources: nationer som lånar en annan nations namn.\n"
    data = {
        "sources": {"CAN": "ENG", "AST": "ENG", "NZL": "ENG", "SAF": "ENG", "MAN": "JAP", "SLK": "GER"},
        "names": names,
    }
    doc += yaml.safe_dump(data, allow_unicode=True, sort_keys=True, width=200)
    (ROOT / "packages/data/model_names.yaml").write_text(doc)
    n = sum(len(v) for t in names.values() for v in t.values())
    print(f"{n} namn i {len(names)} typer")


if __name__ == "__main__":
    main()
