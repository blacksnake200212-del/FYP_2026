"""SDAS logo marks (SVG), shared by both apps.

Each option is a function that returns the SVG elements of the mark, drawn in a 1024 x 1024
frame and kept inside the centre 600 px, so the same artwork fits the iOS icon, the Android
adaptive-icon safe zone and the splash screen. Colours come from a theme so the operator
app (dark) and the public app (blue) share one mark.

Run:  python mobile_apps/brand/logo_marks.py   -> writes mobile_apps/brand/logo/*.svg
Then: bash mobile_apps/brand/export_logo.sh       -> renders the PNGs into each app's assets/
"""
from pathlib import Path

THEMES = {
    "public":   {"bg0": "#0EA5E9", "bg1": "#0369A1", "water": "#7DD3FC", "fg": "#FFFFFF", "cut": "#0369A1"},
    "operator": {"bg0": "#1E293B", "bg1": "#020617", "water": "#2DD4BF", "fg": "#FFFFFF", "cut": "#0B1220"},
}
STAGES = ["#22C55E", "#FACC15", "#F97316", "#EF4444"]  # NORMAL, PRE-WARNING, CLEAR AREA, DANGER
ALERT = "#F97316"


def mark_a(t):
    """Dam & reservoir: a bold dam wedge holding back the water, with a red danger line above it."""
    return f"""
  <path fill="{t['water']}" d="M212 812V548c44-40 88-40 132 0s88 40 132 0 88-40 132 0V812Z"/>
  <path fill="{t['fg']}" d="M608 212h104l100 600H608Z"/>
  <rect x="212" y="372" width="352" height="52" rx="26" fill="{STAGES[3]}"/>"""


def _arc(cx, cy, r, a0, a1):
    import math
    p = lambda a: (cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a)))
    x0, y0 = p(a0)
    x1, y1 = p(a1)
    large = 1 if (a1 - a0) > 180 else 0
    return f"M{x0:.1f} {y0:.1f}A{r} {r} 0 {large} 1 {x1:.1f} {y1:.1f}"


def mark_b(t):
    """Stage ring: the four alert stages as a gauge around a single wave."""
    arcs = []
    a = 135.0
    for color in STAGES:
        arcs.append(f'<path d="{_arc(512, 512, 270, a + 4, a + 63.5)}" stroke="{color}" '
                    f'stroke-width="72" stroke-linecap="round" fill="none"/>')
        a += 67.5
    wave = "M352 540q40-72 80 0t80 0 80 0 80 0"
    # The ring is open at the bottom, so its visual centre sits high; drop it 36 px to look centred.
    return '\n  <g transform="translate(0 36)">\n  ' + "\n  ".join(arcs) + f"""
  <path d="{wave}" stroke="{t['fg']}" stroke-width="84" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </g>"""


def mark_c(t):
    """Water drop with a rising level: two wave cut-outs and an alert tip."""
    drop = "M512 212C512 212 292 452 292 596a220 220 0 0 0 440 0C732 452 512 212 512 212Z"
    return f"""
  <defs><clipPath id="drop"><path d="{drop}"/></clipPath></defs>
  <path fill="{t['fg']}" d="{drop}"/>
  <g clip-path="url(#drop)" fill="none" stroke="{t['cut']}" stroke-width="44" stroke-linecap="round">
    <path d="M262 586q50-44 100 0t100 0 100 0 100 0 100 0"/>
    <path d="M262 690q50-44 100 0t100 0 100 0 100 0 100 0"/>
  </g>"""


def _stage_arcs(cx, cy, r, a0, a1, width, gap=3.0):
    """The four stage colours as one arc split into equal segments, green first."""
    step = (a1 - a0) / 4
    return "\n  ".join(
        f'<path d="{_arc(cx, cy, r, a0 + i * step + gap, a0 + (i + 1) * step - gap)}" stroke="{c}" '
        f'stroke-width="{width}" stroke-linecap="round" fill="none"/>'
        for i, c in enumerate(STAGES))


def mark_d(t):
    """Gauge dam: the 4-stage ring (as in the current logo) with the dam itself inside it,
    holding back the reservoir, and water released through the sluice gate."""
    cid = f"gd-{t['cut'][1:]}"
    arcs = "\n  ".join(
        f'<path d="{_arc(512, 548, 286, a + 4, a + 63.5)}" stroke="{c}" stroke-width="64" stroke-linecap="round" fill="none"/>'
        for a, c in zip((135, 202.5, 270, 337.5), STAGES))
    return f"""
  <defs><clipPath id="{cid}"><circle cx="512" cy="548" r="232"/></clipPath></defs>
  {arcs}
  <g clip-path="url(#{cid})">
    <path d="M270 548q36-30 72 0t72 0 72 0 72 0V800H270Z" fill="{t['water']}"/>
    <path d="M612 712q46 0 70 34t62 34" stroke="{t['water']}" stroke-width="30" stroke-linecap="round" fill="none"/>
  </g>
  <path d="M552 372h70l132 384H532Z" fill="{t['fg']}"/>
  <rect x="546" y="672" width="62" height="54" rx="10" fill="{t['cut']}"/>"""


def mark_e(t):
    """Shield: the dam wall with three sluice gates holds the reservoir, under four stage lights."""
    cid = f"sh-{t['cut'][1:]}"
    shield = ("M512 150C622 206 724 228 828 228V516C828 712 696 830 512 898"
              "C328 830 196 712 196 516V228C300 228 402 206 512 150Z")
    gates = "".join(f'<path d="M{x - 34} 790V750a34 34 0 0 1 68 0V790Z" fill="{t["cut"]}"/>' for x in (402, 512, 622))
    jets = "".join(f'<path d="M{x} 790V920" stroke="{t["water"]}" stroke-width="40"/>' for x in (402, 512, 622))
    lights = "".join(f'<circle cx="{x}" cy="352" r="30" fill="{c}"/>' for x, c in zip((392, 472, 552, 632), STAGES))
    return f"""
  <defs><clipPath id="{cid}"><path d="{shield}"/></clipPath></defs>
  <path d="{shield}" fill="{t['cut']}" fill-opacity=".55"/>
  <g clip-path="url(#{cid})">
    <path d="M150 470q45-30 90 0t90 0 90 0 90 0 90 0 90 0 90 0 90 0V980H150Z" fill="{t['water']}"/>
    <path d="M150 640H880V800H150Z" fill="{t['fg']}"/>
    <path d="M150 640H880" stroke="{t['cut']}" stroke-opacity=".25" stroke-width="14"/>
    {gates}{jets}
  </g>
  {lights}
  <path d="{shield}" stroke="{t['fg']}" stroke-width="44" stroke-linejoin="round" fill="none"/>"""


def mark_f(t):
    """Level sensor: the ultrasonic sensor, mounted on the dam, sends colour-coded waves down to
    the reservoir that the dam wall holds back."""
    arcs = "\n  ".join(
        f'<path d="{_arc(452, 330, r, 52, 128)}" stroke="{c}" stroke-width="42" stroke-linecap="round" fill="none"/>'
        for r, c in ((108, STAGES[0]), (178, STAGES[1]), (248, STAGES[3])))
    eyes = "".join(
        f'<circle cx="{x}" cy="258" r="50" fill="{t["cut"]}"/><circle cx="{x}" cy="258" r="28" '
        f'stroke="#94A3B8" stroke-width="10" fill="none"/>' for x in (362, 542))
    return f"""
  <path d="M140 666q44-30 88 0t88 0 88 0 88 0 88 0 88 0V884H140Z" fill="{t['water']}"/>
  <path d="M664 548h76l144 336H640Z" fill="{t['fg']}"/>
  <rect x="654" y="800" width="58" height="46" rx="8" fill="{t['cut']}"/>
  <rect x="680" y="226" width="30" height="330" rx="12" fill="{t['fg']}"/>
  <rect x="600" y="226" width="110" height="30" rx="12" fill="{t['fg']}"/>
  <rect x="256" y="180" width="392" height="156" rx="38" fill="{t['fg']}"/>
  {eyes}
  {arcs}"""


OPTIONS = {"a": mark_a, "b": mark_b, "c": mark_c, "d": mark_d, "e": mark_e, "f": mark_f}


def icon_svg(option, theme, background=True):
    """Full app icon (square background) or transparent mark (background=False)."""
    t = THEMES[theme]
    bg = ""
    if background:
        bg = f"""
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="{t['bg0']}"/><stop offset="1" stop-color="{t['bg1']}"/>
  </linearGradient></defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>"""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            f'{bg}{OPTIONS[option](t)}\n</svg>\n')


CHOSEN = "f"   # Level sensor, picked 13 Dec 2026 (replaced "b", the stage ring)

# How much to shrink each mark for the Android adaptive-icon foreground, so its widest point
# stays inside the 66/108 safe circle that every launcher mask keeps.
ADAPTIVE_SCALE = {"b": 0.82, "d": 0.8, "e": 0.62, "f": 0.58}


def scaled_mark_svg(option, theme, scale):
    """Transparent mark scaled about the centre (adaptive-icon foreground, splash icon)."""
    t = THEMES[theme]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            f'<g transform="translate(512 512) scale({scale}) translate(-512 -512)">{OPTIONS[option](t)}\n</g></svg>\n')


# Per app: which theme, and the files Expo reads (see each app.json).
# The adaptive foreground is shrunk by ADAPTIVE_SCALE (above); the splash icon uses the full mark.
EXPORTS = {
    "operator_app": "operator",
    "public_app": "public",
}


def write_exports(out):
    """SVG sources for every PNG asset; render them with brand/export_logo.sh."""
    for app, th in EXPORTS.items():
        (out / f"{app}-app-icon.svg").write_text(icon_svg(CHOSEN, th), encoding="utf-8")
        (out / f"{app}-adaptive-icon-foreground.svg").write_text(scaled_mark_svg(CHOSEN, th, ADAPTIVE_SCALE.get(CHOSEN, 0.6)), encoding="utf-8")
        (out / f"{app}-splash-icon.svg").write_text(scaled_mark_svg(CHOSEN, th, 1.0), encoding="utf-8")
        (out / f"sdas-mark-{th}.svg").write_text(icon_svg(CHOSEN, th, background=False), encoding="utf-8")
        (out / f"sdas-icon-{th}.svg").write_text(icon_svg(CHOSEN, th), encoding="utf-8")


if __name__ == "__main__":
    out = Path(__file__).parent / "logo"
    out.mkdir(exist_ok=True)
    for o in OPTIONS:
        for th in THEMES:
            (out / f"option-{o}-{th}.svg").write_text(icon_svg(o, th), encoding="utf-8")
    write_exports(out)
    print("wrote", sorted(p.name for p in out.glob("*.svg")))
