#!/usr/bin/env python3
"""Hamnpunkter: var en flotta i hamn ritas, räknat ur provinsrastret.

Riktningen ut mot havet går från provinsens mittpunkt mot medelpunkten av alla havspixlar
inom 60 px, och hamnpunkten är havspixeln närmast en punkt 20 px ut i den riktningen. Det
ger öppet vatten på rätt sida även när havszonens mittpunkt ligger bortom land
(t.ex. Helsingfors i Bottniska viken, Leningrad längst in i Finska viken).

Kör: python3 tools/mapgen/harbors.py [karta]   (standard world)
Skriver maps/<karta>/harbors.json: { provins-id: [x, y, dx, dy, havszon-id] }.
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MAP = sys.argv[1] if len(sys.argv) > 1 else "world"
DIR = Path(__file__).resolve().parents[2] / "packages/data/maps" / MAP
RADIUS = 60


def raster(meta):
    w, h = meta["width"], meta["height"]
    out = np.zeros((h, w), dtype=np.uint16)
    for t in meta["tiles"]:
        im = np.asarray(Image.open(DIR / t["file"]).convert("RGB"), dtype=np.uint32)
        idx = im[..., 0] | (im[..., 1] << 8) | (im[..., 2] << 16)
        # Tilen har en marginal: ox/oy är tilens övre vänstra hörn i kartan (kan vara -1).
        x0, y0 = max(0, t["ox"]), max(0, t["oy"])
        x1, y1 = min(w, t["ox"] + t["w"]), min(h, t["oy"] + t["h"])
        out[y0:y1, x0:x1] = idx[y0 - t["oy"] : y1 - t["oy"], x0 - t["ox"] : x1 - t["ox"]]
    return out


def main():
    meta = json.loads((DIR / "provinces.json").read_text())
    provs = meta["provinces"]
    n = max(p["index"] for p in provs) + 1
    by_index = {p["index"]: p for p in provs}
    sea = np.zeros(n + 1, dtype=bool)
    for p in provs:
        if p["kind"] == "sea":
            sea[p["index"]] = True
    r = raster(meta)
    print(f"raster {r.shape}")

    # Grannpar land–hav (vågrätt och lodrätt): landpixel, havspixel.
    lands, seas = [], []
    for a, b, da in ((r[:, :-1], r[:, 1:], (0, 1)), (r[:-1, :], r[1:, :], (1, 0))):
        for s_is_b in (True, False):
            m = (sea[b] & ~sea[a] & (a > 0)) if s_is_b else (sea[a] & ~sea[b] & (b > 0))
            ys, xs = np.nonzero(m)
            ly, lx = (ys, xs) if s_is_b else (ys + da[0], xs + da[1])
            sy, sx = (ys + da[0], xs + da[1]) if s_is_b else (ys, xs)
            lands.append(np.stack([lx, ly, r[ly, lx]], 1))
            seas.append(np.stack([sx, sy, r[sy, sx]], 1))
    land = np.concatenate(lands).astype(np.int64)
    seap = np.concatenate(seas).astype(np.int64)
    order = np.argsort(land[:, 2], kind="stable")
    land, seap = land[order], seap[order]
    starts = np.searchsorted(land[:, 2], np.arange(n + 1))
    print(f"{len(land)} kustpar")

    out = {}
    h, w = r.shape
    for idx in range(1, n):
        if starts[idx] == starts[idx + 1]:
            continue
        p = by_index.get(idx)
        if not p or p["kind"] == "sea":
            continue
        cx, cy = int(round(p["x"])), int(round(p["y"]))
        # Havet runt provinsens mittpunkt: medelpunkten av alla havspixlar inom RADIUS.
        x0, x1 = max(0, cx - RADIUS), min(w, cx + RADIUS + 1)
        y0, y1 = max(0, cy - RADIUS), min(h, cy + RADIUS + 1)
        win = r[y0:y1, x0:x1]
        ys, xs = np.nonzero(sea[win])
        if len(xs) == 0:
            # Kusten långt från mittpunkten: kustpixeln närmast mittpunkten.
            L, S = land[starts[idx] : starts[idx + 1]], seap[starts[idx] : starts[idx + 1]]
            i = int(np.argmin((S[:, 0] - cx) ** 2 + (S[:, 1] - cy) ** 2))
            dx, dy = float(S[i, 0] - L[i, 0]), float(S[i, 1] - L[i, 1])
            ln = (dx * dx + dy * dy) ** 0.5 or 1.0
            out[p["id"]] = [int(S[i, 0]), int(S[i, 1]), round(dx / ln, 3), round(dy / ln, 3), by_index[int(S[i, 2])]["id"]]
            continue
        xs, ys = xs + x0, ys + y0
        inside = (xs - cx) ** 2 + (ys - cy) ** 2 <= RADIUS * RADIUS
        if inside.sum() > 0:
            xs, ys = xs[inside], ys[inside]
        mx, my = xs.mean(), ys.mean()
        dx, dy = mx - cx, my - cy
        ln = (dx * dx + dy * dy) ** 0.5
        if ln < 1:
            # Havet runt om (udde, ö): närmaste kustpunkt mot land i stället.
            L, S = land[starts[idx] : starts[idx + 1]], seap[starts[idx] : starts[idx + 1]]
            i = int(np.argmin((S[:, 0] - cx) ** 2 + (S[:, 1] - cy) ** 2))
            dx, dy = float(S[i, 0] - L[i, 0]), float(S[i, 1] - L[i, 1])
            ln = (dx * dx + dy * dy) ** 0.5 or 1.0
        ux, uy = dx / ln, dy / ln
        # Hamnpunkten: den havspixel som ligger närmast en punkt en bit ut i den riktningen.
        tx, ty = cx + ux * min(ln, 20), cy + uy * min(ln, 20)
        i = int(np.argmin((xs - tx) ** 2 + (ys - ty) ** 2))
        hx, hy = int(xs[i]), int(ys[i])
        zone = by_index[int(r[hy, hx])]["id"]
        out[p["id"]] = [hx, hy, round(ux, 3), round(uy, 3), zone]
    (DIR / "harbors.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"{len(out)} hamnpunkter -> {DIR / 'harbors.json'}")


if __name__ == "__main__":
    main()
