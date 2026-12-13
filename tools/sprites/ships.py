#!/usr/bin/env python3
"""Genererar fartygssiluetter (SVG) till flottcountrarna.

Egna ritningar i HoI2-anda: svart siluett i sidovy, fören åt höger.
Koordinatsystem 120 x 36, vattenlinjen vid y = 31. Varje fartygstyp har
egna drag (torn, skorstenar, flygdäck, ö, lastbommar) så att de går att
skilja åt även i countrarnas storlek.

Kör: python3 tools/sprites/ships.py
Skriver apps/web/public/sprites/ships/<typ>.svg.
"""

from pathlib import Path

INK = "#1d1b16"
OUT = Path(__file__).resolve().parents[2] / "apps/web/public/sprites/ships"


def rect(x0, y0, x1, y1):
    return f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}"/>'


def poly(*pts):
    return '<polygon points="' + " ".join(f"{x},{y}" for x, y in pts) + '"/>'


def barrel(x0, x1, y, h=1.3):
    """Kanonrör från tornets kant (x0) till mynningen (x1)."""
    a, b = sorted((x0, x1))
    return rect(a, y - h / 2, b, y + h / 2)


def turret(x0, x1, y_top, y_deck, muzzle, h=1.3):
    """Kanontorn med rör åt muzzle-hållet (höger om muzzle > x1)."""
    w = x1 - x0
    body = poly((x0 + w * 0.15, y_top), (x1 - w * 0.15, y_top), (x1, y_top + 1.6), (x1, y_deck), (x0, y_deck), (x0, y_top + 1.6))
    y = y_top + 1.6
    start = x1 if muzzle > x1 else x0
    return body + barrel(start, muzzle, y, h)


def funnel(x0, x1, y_top, y_base, rake=1.5):
    return poly((x0 + rake, y_top), (x1 + rake, y_top), (x1, y_base), (x0, y_base))


def mast(x, y_top, y_base, w=0.9):
    return rect(x - w / 2, y_top, x + w / 2, y_base)


def hull(stern, bow, deck_stern, deck_bow, keel=33, sheer=None):
    """Skrov: akter vid stern, för vid bow. Fören lutar framåt."""
    pts = [(stern, deck_stern), (stern + 2, deck_stern - 0.2)]
    if sheer:
        pts += sheer
    pts += [(bow, deck_bow), (bow - 7, keel), (stern + 4, keel), (stern - 1, deck_stern + 3)]
    return poly(*pts)


def battleship():
    s = [hull(4, 117, 25, 23)]
    s.append(turret(12, 22, 20.5, 25, 5))                 # Y-tornet, akterut
    s.append(rect(23, 21, 33, 25) + turret(23, 33, 17, 21, 15))  # X-tornet, överhöjt
    s.append(rect(36, 17, 50, 25) + mast(44, 7, 17))      # akterbyggnad och mast
    s.append(rect(50, 18, 63, 25) + funnel(52, 60, 11, 18))
    s.append(rect(62, 18, 78, 25) + rect(64, 13, 76, 18) + rect(66, 8, 73, 13) + rect(67.5, 5, 71, 8) + mast(69.3, 0.5, 5))
    s.append(rect(80, 21, 90, 25) + turret(80, 90, 17, 21, 101))   # B-tornet, överhöjt
    s.append(turret(92, 102, 20.5, 24, 112))              # A-tornet
    return s


def battlecruiser():
    s = [hull(3, 118, 25.5, 22.5, sheer=[(80, 24.5), (105, 23.5)])]
    s.append(turret(14, 23, 21.5, 25.5, 6))
    s.append(rect(28, 19, 40, 25.5) + mast(35, 9, 19))
    s.append(rect(40, 19, 60, 25.5) + funnel(42, 48, 13, 19))
    s.append(funnel(52, 58, 13, 19))
    s.append(rect(60, 19, 76, 25) + rect(62, 14, 73, 19) + rect(64, 10, 71, 14) + mast(67.5, 2, 10))
    s.append(rect(81, 20.5, 90, 24.5) + turret(81, 90, 17, 20.5, 101))
    s.append(turret(93, 102, 20.5, 24, 113))
    return s


def carrier():
    s = [hull(8, 112, 25, 24)]
    s.append(rect(10, 21, 108, 25))                       # hangar
    s.append(poly((3, 18.5), (117, 18.5), (115, 21), (6, 21)))   # flygdäck med överhäng
    s.append(rect(74, 12, 86, 18.5) + rect(76, 8, 84, 12))       # ön
    s.append(funnel(78, 84, 4, 8, rake=1))
    s.append(mast(73, 3, 12))
    return s


def heavy_cruiser():
    s = [hull(8, 114, 25.5, 23.5)]
    s.append(turret(15, 23, 21.5, 25.5, 8, 1.1))
    s.append(rect(25, 21.5, 32, 25.5) + turret(25, 32, 18.5, 21.5, 17, 1.1))
    s.append(rect(36, 19, 46, 25.5) + mast(42, 8, 19))
    s.append(rect(46, 19, 64, 25.5) + funnel(48, 54, 13, 19))
    s.append(funnel(56, 62, 13, 19))
    s.append(rect(64, 18, 78, 25) + rect(66, 13, 76, 18) + rect(68, 9, 74, 13) + mast(71, 2, 9))
    s.append(rect(81, 21, 88, 25) + turret(81, 88, 18, 21, 97, 1.1))
    s.append(turret(91, 98, 21, 24.5, 106, 1.1))
    return s


def light_cruiser():
    s = [hull(10, 112, 26, 24)]
    s.append(turret(16, 22, 22.5, 26, 10, 1))
    s.append(rect(24, 23, 30, 26) + turret(24, 30, 20, 23, 17, 1))
    s.append(rect(34, 21, 44, 26) + mast(40, 11, 21))
    s.append(rect(44, 21, 63, 26) + funnel(47, 52, 16, 21))
    s.append(funnel(55, 60, 16, 21))
    s.append(rect(63, 20, 76, 26) + rect(65, 15, 74, 20) + rect(67, 11, 72, 15) + mast(69.5, 4, 11))
    s.append(rect(80, 22.5, 86, 25.5) + turret(80, 86, 19.5, 22.5, 94, 1))
    s.append(turret(89, 95, 22, 25, 103, 1))
    return s


def destroyer():
    # Hög back förut, låg akter: typisk jagarprofil.
    s = [poly((14, 26.5), (16, 26.3), (68, 26.3), (70, 24.5), (106, 23.5), (100, 32), (18, 32), (13, 29))]
    s.append(turret(18, 23, 23.5, 26.5, 13, 0.9))
    s.append(turret(26, 31, 23.5, 26.5, 21, 0.9))
    s.append(rect(34, 24.5, 46, 26.5))                    # torpedtuber
    s.append(funnel(47, 51, 17, 26.3))
    s.append(funnel(54, 58, 17, 26.3))
    s.append(rect(61, 20, 72, 26) + rect(63, 16, 70, 20) + mast(66.5, 7, 16))
    s.append(turret(77, 82, 21, 24.3, 89, 0.9))
    s.append(turret(85, 90, 21.5, 24, 97, 0.9))
    return s


def submarine():
    # Uppdykt ubåt: långt lågt skrov, torn med periskop och däckspjäs.
    s = [poly((8, 27.5), (20, 26.5), (100, 26.5), (113, 27.5), (108, 31), (14, 31))]
    s.append(poly((50, 18), (63, 18), (65, 21), (66, 26.5), (47, 26.5), (48, 21)))
    s.append(mast(57, 10, 18, 1) + mast(60, 13, 18, 0.8))
    s.append(rect(70, 24.5, 74, 26.5) + barrel(74, 80, 25, 0.9))
    s.append(rect(85, 25.5, 100, 26.5))                   # förskeppets däck
    return s


def transport():
    # Handelsfartyg: back och poop, midskeppsbrygga, en skorsten, lastbommar.
    s = [poly((10, 23), (24, 23), (24, 24.5), (90, 24.5), (90, 22), (111, 21), (104, 32), (16, 32), (9, 27))]
    s.append(rect(48, 17, 68, 24.5) + rect(52, 13, 64, 17))
    s.append(funnel(56, 62, 6, 13, rake=1))
    for x in (32, 80):
        s.append(mast(x, 4, 24.5, 1.1))
        s.append(f'<line x1="{x}" y1="7" x2="{x + (9 if x < 50 else -9)}" y2="22" stroke="{INK}" stroke-width="0.9"/>')
    s.append(rect(28, 22.5, 42, 24.5) + rect(74, 22.5, 86, 24.5))   # lastluckor
    return s


SHIPS = {
    "battleship": battleship,
    "battlecruiser": battlecruiser,
    "carrier": carrier,
    "heavy_cruiser": heavy_cruiser,
    "light_cruiser": light_cruiser,
    "destroyer": destroyer,
    "submarine": submarine,
    "transport": transport,
}


def svg(parts):
    body = "\n  ".join(parts)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 36" width="120" height="36">\n'
        f'  <g fill="{INK}">\n  {body}\n  </g>\n</svg>\n'
    )


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in SHIPS.items():
        (OUT / f"{name}.svg").write_text(svg(fn()))
    print(f"{len(SHIPS)} siluetter -> {OUT}")


if __name__ == "__main__":
    main()
