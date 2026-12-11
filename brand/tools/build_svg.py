"""Build Ductmap's logo SVG masters (brand/logo, brand/favicon/favicon.svg, brand/tools/icon-*.svg).

Everything is measured in bar heights. The mark is three pills, h = 12 high, with gaps of h/4: a 42 square on a
quarter-bar grid (see brand/index.html, "Construction"). The wordmark is "Ductmap" in Google Sans Flex (wght 650,
ROND 100, wdth 100, opsz 24, letter-spacing -0.01em), outlined so the files need no font.

    python3 -m venv .venv && .venv/bin/pip install fonttools brotli uharfbuzz
    .venv/bin/python brand/tools/build_svg.py path/to/GoogleSansFlex.ttf

The font is the variable Google Sans Flex from Google Fonts (SIL Open Font License). Convert the .woff2 that
fonts.googleapis.com serves to .ttf first (fontTools: TTFont(path).flavor = None, then save).
"""
import json
import os
import sys

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), ".."))
AXES = {"wght": 650, "ROND": 100, "wdth": 100, "opsz": 24}
TRACK = -0.01  # em

H = 12  # bar height
Q = H / 4  # grid quarter, also the gap between bars
MARK = 42  # 3h + 2 gaps

# Bars: (left, top, length) in units. Lengths 10, 11, 8 quarters; the middle bar starts 3 quarters in.
BARS = [(0, 0, 10 * Q), (3 * Q, H + Q, 11 * Q), (0, 2 * (H + Q), 8 * Q)]

COLOURS = {
    # mark on light backgrounds: the brand trio (planned violet, in progress orange, shipped green)
    "light": {"bars": ["#5a3cf0", "#f2a33a", "#2e9b5a"], "text": "#1c1a25"},
    # mark on dark backgrounds: the same trio, lifted for contrast
    "dark": {"bars": ["#aca0fb", "#f3bf48", "#82b97a"], "text": "#e5e0ef"},
    "black": {"bars": ["#000000"] * 3, "text": "#000000"},
    "white": {"bars": ["#ffffff"] * 3, "text": "#ffffff"},
}
# Lockup proportions, in bar heights (see brand/index.html, "Construction")
CAP_H = 2.5  # horizontal: cap height, from the top bar's centre to the bottom bar's centre
GAP_H = 1  # horizontal: mark to the D
CAP_S = 1.5  # stacked: cap height
GAP_S = 0.5  # stacked: mark to the cap line

# on the brand violet (app tile, social images): white, light orange, light green
ON_VIOLET = ["#ffffff", "#ffb963", "#73dc93"]
COLOURS["violet"] = {"bars": ON_VIOLET, "text": "#ffffff"}
VIOLET = "#5a3cf0"


def num(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def pill(x, y, w, h=H, dx=0.0, dy=0.0, k=1.0):
    """A horizontal pill as a path, scaled by k and moved by (dx, dy)."""
    r = h / 2 * k
    x, y, w = x * k + dx, y * k + dy, w * k
    return f"M{num(x + r)} {num(y)}h{num(w - 2 * r)}a{num(r)} {num(r)} 0 0 1 0 {num(2 * r)}h{num(-(w - 2 * r))}a{num(r)} {num(r)} 0 0 1 0 {num(-2 * r)}z"


def mark_paths(colours, dx=0.0, dy=0.0, k=1.0):
    if len(set(colours)) == 1:
        d = "".join(pill(x, y, w, dx=dx, dy=dy, k=k) for x, y, w in BARS)
        return f'<path fill="{colours[0]}" d="{d}"/>'
    return "".join(f'<path fill="{c}" d="{pill(x, y, w, dx=dx, dy=dy, k=k)}"/>' for (x, y, w), c in zip(BARS, colours))


class Wordmark:
    def __init__(self, font_path):
        f = TTFont(font_path)
        self.inst = instantiateVariableFont(f, AXES, inplace=False)
        self.gs = self.inst.getGlyphSet()
        self.upem = self.inst["head"].unitsPerEm
        self.cap = self.inst["OS/2"].sCapHeight
        names = self.inst.getGlyphOrder()
        face = hb.Face(hb.Blob.from_file_path(font_path))
        font = hb.Font(face)
        font.set_variations(AXES)
        buf = hb.Buffer()
        buf.add_str("Ductmap")
        buf.guess_segment_properties()
        hb.shape(font, buf, {"kern": True, "liga": True})
        self.glyphs, x = [], 0
        n = len(buf.glyph_infos)
        for i, (info, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions)):
            self.glyphs.append((names[info.codepoint], x + pos.x_offset, pos.y_offset))
            x += pos.x_advance + (TRACK * self.upem if i < n - 1 else 0)
        bp = BoundsPen(self.gs)
        for g, gx, gy in self.glyphs:
            self.gs[g].draw(TransformPen(bp, (1, 0, 0, 1, gx, gy)))
        self.bounds = bp.bounds  # xMin, yMin, xMax, yMax in font units
        self.descender = -self.bounds[1] / self.cap  # in cap heights

    def width(self, cap):
        return (self.bounds[2] - self.bounds[0]) * cap / self.cap

    def path(self, cap, ink_left, baseline):
        """The outlined word with cap height `cap`, ink starting at x = ink_left, sitting on `baseline`."""
        s = cap / self.cap
        tx = ink_left - self.bounds[0] * s
        pen = SVGPathPen(self.gs, ntos=num)
        for g, gx, gy in self.glyphs:
            self.gs[g].draw(TransformPen(pen, (s, 0, 0, -s, tx + gx * s, baseline - gy * s)))
        return pen.getCommands()


def svg(w, h, body, title="Ductmap", extra=""):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {num(w)} {num(h)}" width="{num(w)}" height="{num(h)}"{extra}>'
        f"<title>{title}</title>{body}</svg>\n"
    )


def write(rel, text):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)
    print(f"{rel}  {len(text.encode())} B")


def main(font_path):
    wm = Wordmark(font_path)

    # Horizontal lockup: cap height 2h, centred on the mark; 1.25h from the mark to the D.
    cap_h, gap_h = CAP_H * H, GAP_H * H
    base_h = MARK / 2 + cap_h / 2
    w_h = MARK + gap_h + wm.width(cap_h)
    # Stacked lockup: cap height h, one bar height below the mark.
    cap_s = CAP_S * H
    word_s = wm.width(cap_s)
    w_s = max(word_s, MARK)
    base_s = MARK + GAP_S * H + cap_s
    h_s = base_s + wm.descender * cap_s

    for name, c in COLOURS.items():
        suffix = "" if name == "light" else f"-{name}"
        write(f"logo/ductmap-mark{suffix}.svg", svg(MARK, MARK, mark_paths(c["bars"])))
        body = mark_paths(c["bars"]) + f'<path fill="{c["text"]}" d="{wm.path(cap_h, MARK + gap_h, base_h)}"/>'
        h_h = max(MARK, base_h + wm.descender * cap_h)
        write(f"logo/ductmap-lockup{suffix}.svg", svg(w_h, h_h, body))
        mx = (w_s - MARK) / 2
        body = mark_paths(c["bars"], dx=mx) + f'<path fill="{c["text"]}" d="{wm.path(cap_s, (w_s - word_s) / 2, base_s)}"/>'
        write(f"logo/ductmap-stacked{suffix}.svg", svg(w_s, h_s, body))

    # Favicon: the 48 grid with 3 units (one quarter) of padding, so 16, 32 and 48 px land exactly on pixels
    # (at 16 px one quarter is one pixel). Switches to the dark trio when the browser is dark.
    fav = (
        "<style>.a{fill:#5a3cf0}.b{fill:#f2a33a}.c{fill:#2e9b5a}"
        "@media (prefers-color-scheme:dark){.a{fill:#aca0fb}.b{fill:#f3bf48}.c{fill:#82b97a}}</style>"
        + "".join(f'<path class="{k}" d="{pill(x, y, w, dx=Q, dy=Q)}"/>' for (x, y, w), k in zip(BARS, "abc"))
    )
    write("favicon/favicon.svg", svg(48, 48, fav))

    # Sources for the PNG exports (brand/tools/export.mjs). The mark is nudged right by half the gap between its
    # centre of weight and its box centre, so it looks centred on a tile.
    areas = [w for _, _, w in BARS]
    cx = sum((x + w / 2) * w for x, _, w in BARS) / sum(areas)
    nudge = (MARK / 2 - cx) / 2

    def tile(size, mark_share, bg, colours, round_=False, rx=None):
        k = size * mark_share / MARK
        off = (size - MARK * k) / 2
        if bg is None:
            back = ""
        elif round_:
            back = f'<circle cx="{num(size / 2)}" cy="{num(size / 2)}" r="{num(size / 2)}" fill="{bg}"/>'
        else:
            corner = f' rx="{num(rx)}"' if rx else ""
            back = f'<rect width="{num(size)}" height="{num(size)}"{corner} fill="{bg}"/>'
        return svg(size, size, back + mark_paths(colours, dx=off + nudge * k, dy=off, k=k))

    write("tools/src/icon.svg", tile(1024, 0.58, VIOLET, ON_VIOLET))  # app icon, full bleed square
    write("tools/src/icon-light.svg", tile(1024, 0.58, "#f3eeff", COLOURS["light"]["bars"]))
    write("tools/src/icon-rounded.svg", tile(1024, 0.58, VIOLET, ON_VIOLET, rx=230))  # pre-rounded, transparent corners
    write("tools/src/avatar.svg", tile(1024, 0.52, VIOLET, ON_VIOLET))  # safe for round crops
    write("tools/src/avatar-light.svg", tile(1024, 0.52, "#f3eeff", COLOURS["light"]["bars"]))
    write("tools/src/maskable.svg", tile(1024, 0.48, VIOLET, ON_VIOLET))  # inside the 80% safe circle
    write("tools/src/mark-transparent.svg", tile(1024, 0.86, None, COLOURS["light"]["bars"]))
    write("tools/src/mark-transparent-dark.svg", tile(1024, 0.86, None, COLOURS["dark"]["bars"]))
    # numbers the brand book needs to redraw the lockups from the wordmark path (brand/tools/book.ts)
    k = cap_s / cap_h
    write("tools/src/geometry.json", json.dumps({
        "H": H, "mark": MARK, "capH": cap_h, "gapH": gap_h, "baseH": base_h, "lockupW": w_h, "lockupH": max(MARK, base_h + wm.descender * cap_h),
        "inkLeft": MARK + gap_h, "capS": cap_s, "gapS": GAP_S * H, "baseS": base_s, "stackedW": w_s, "stackedH": h_s,
        "stackedWord": {"k": k, "tx": (w_s - word_s) / 2 - (MARK + gap_h) * k, "ty": base_s - base_h * k}, "stackedMarkX": (w_s - MARK) / 2,
    }, indent=1) + "\n")
    print(f"lockup {num(w_h)} x {MARK}; stacked {num(w_s)} x {num(h_s)}; nudge {num(nudge)}")


if __name__ == "__main__":
    main(sys.argv[1])
