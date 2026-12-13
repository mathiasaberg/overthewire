#!/usr/bin/env python3
"""Genererar flygplanssiluetter (SVG) till flygcountrarna.

Egna ritningar: svart siluett sedd ovanifrån, nosen åt höger (planform syns tydligast i
countrarnas storlek). Koordinatsystem 48 x 36. Typerna skiljs åt genom spännvidd, antal
motorer på vingarna (0, 2 eller 4; transportplanet tre med nosmotorn), dubbla fenor
(tung jakt), glasad nos (bombare) och flottörer (sjöbombare).

Kör: python3 tools/sprites/planes.py
Skriver apps/web/public/sprites/planes/<typ>.svg.
"""

from pathlib import Path

INK = "#1d1b16"
PAPER = "#f3ecd8"
OUT = Path(__file__).resolve().parents[2] / "apps/web/public/sprites/planes"
CY = 18


def poly(*pts):
    return '<polygon points="' + " ".join(f"{x:.1f},{y:.1f}" for x, y in pts) + '"/>'


def ellipse(cx, cy, rx, ry, fill=None):
    f = f' fill="{fill}"' if fill else ""
    return f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}"{f}/>'


def body(x0, x1, w):
    """Flygkropp från stjärten (x0) till nosen (x1), bredd w."""
    return poly((x0, CY - w * 0.25), (x0 + (x1 - x0) * 0.3, CY - w / 2), (x1 - 3, CY - w / 2), (x1, CY),
                (x1 - 3, CY + w / 2), (x0 + (x1 - x0) * 0.3, CY + w / 2), (x0, CY + w * 0.25))


def wings(x, span, root, tip, sweep=1.5):
    """Vingpar: framkant vid x (roten), spännvidd span, korda vid roten och spetsen."""
    h = span / 2
    return poly((x, CY), (x - sweep, CY - h), (x - sweep - tip, CY - h), (x - root, CY - 2), (x - root, CY + 2),
                (x - sweep - tip, CY + h), (x - sweep, CY + h))


def tailplane(x, span, chord):
    h = span / 2
    return poly((x, CY - 1), (x - 1, CY - h), (x - 1 - chord, CY - h), (x - chord, CY), (x - 1 - chord, CY + h), (x - 1, CY + h), (x, CY + 1))


def nacelle(x, y, length=9, w=3.2):
    return poly((x - length, y - w / 2 + 0.5), (x - 1, y - w / 2), (x, y), (x - 1, y + w / 2), (x - length, y + w / 2 - 0.5))


def prop(x, y, h=7):
    return f'<rect x="{x}" y="{y - h / 2}" width="1" height="{h}"/>'


def fighter():
    return [body(6, 44, 5), wings(30, 32, 8, 4), tailplane(11, 12, 4), prop(44.5, CY, 9)]


def heavy_fighter():
    s = [body(5, 44, 4.5), wings(29, 34, 9, 4), tailplane(10, 16, 4)]
    for y in (CY - 7, CY + 7):
        s += [nacelle(36, y), prop(36.5, y, 7)]
    # dubbla fenor (ses som små plattor i stabilisatorns ändar)
    s += [poly((6, CY - 8.5), (11, CY - 8.5), (11, CY - 7), (6, CY - 7)), poly((6, CY + 7), (11, CY + 7), (11, CY + 8.5), (6, CY + 8.5))]
    return s


def cas():
    # Störtbombare: kort spännvidd, bred korda med knäckt framkant, lång glasad huv.
    s = [body(6, 44, 5.5), tailplane(11, 13, 4.5)]
    s.append(poly((31, CY), (29, CY - 6), (30, CY - 14), (24, CY - 14), (21, CY - 2), (21, CY + 2), (24, CY + 14), (30, CY + 14), (29, CY + 6)))
    s.append(f'<rect x="24" y="{CY - 0.8}" width="12" height="1.6" fill="{PAPER}"/>')
    s.append(prop(44.5, CY, 9))
    return s


def tactical():
    s = [body(4, 45, 5), wings(30, 34, 10, 4), tailplane(9, 14, 4.5)]
    for y in (CY - 7.5, CY + 7.5):
        s += [nacelle(37, y), prop(37.5, y, 7)]
    s.append(ellipse(42.5, CY, 1.6, 1.2, PAPER))  # glasad nos
    return s


def strategic():
    s = [body(3, 46, 5), wings(31, 34, 11, 4, 2), tailplane(8, 15, 5)]
    for y in (CY - 6.5, CY - 12.5, CY + 6.5, CY + 12.5):
        s += [nacelle(37 if abs(y - CY) < 10 else 34, y, 8, 3), prop(37.5 if abs(y - CY) < 10 else 34.5, y, 5.5)]
    s.append(ellipse(43.5, CY, 1.6, 1.2, PAPER))
    return s


def naval_bomber():
    s = [body(5, 44, 4.5), wings(28, 34, 9, 4), tailplane(10, 14, 4.5)]
    for y in (CY - 7, CY + 7):
        s += [nacelle(35, y), prop(35.5, y, 7)]
    # flottörer framför vingen
    for y in (CY - 4.5, CY + 4.5):
        s.append(poly((26, y - 1.2), (40, y - 1.2), (42, y), (40, y + 1.2), (26, y + 1.2)))
    return s


def transport():
    # Tremotorigt: motor i nosen och en på varje vinge, bred kropp.
    s = [body(4, 43, 6.5), wings(28, 34, 10, 5), tailplane(9, 15, 5)]
    for y in (CY - 8, CY + 8):
        s += [nacelle(33, y), prop(33.5, y, 7)]
    s.append(prop(43.5, CY, 8))
    return s


PLANES = {
    "fighter": fighter,
    "heavy_fighter": heavy_fighter,
    "cas": cas,
    "tactical": tactical,
    "strategic": strategic,
    "naval_bomber": naval_bomber,
    "transport_plane": transport,
}


def svg(parts):
    body_ = "\n  ".join(parts)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="48" height="36">\n'
        f'  <g fill="{INK}">\n  {body_}\n  </g>\n</svg>\n'
    )


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in PLANES.items():
        (OUT / f"{name}.svg").write_text(svg(fn()))
    print(f"{len(PLANES)} siluetter -> {OUT}")


if __name__ == "__main__":
    main()
