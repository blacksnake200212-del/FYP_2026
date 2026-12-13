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


OPTIONS = {"a": mark_a, "b": mark_b, "c": mark_c}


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


CHOSEN = "b"   # Stage ring, picked 13 Dec 2026


def scaled_mark_svg(option, theme, scale):
    """Transparent mark scaled about the centre (adaptive-icon foreground, splash icon)."""
    t = THEMES[theme]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            f'<g transform="translate(512 512) scale({scale}) translate(-512 -512)">{OPTIONS[option](t)}\n</g></svg>\n')


# Per app: which theme, and the files Expo reads (see each app.json).
# The adaptive foreground is scaled to 0.82 so the ring (60 % of the frame) stays inside
# Android's 61 % safe circle with a margin; the splash icon uses the full mark.
EXPORTS = {
    "operator_app": "operator",
    "public_app": "public",
}


def write_exports(out):
    """SVG sources for every PNG asset; render them with brand/export_logo.sh."""
    for app, th in EXPORTS.items():
        (out / f"{app}-app-icon.svg").write_text(icon_svg(CHOSEN, th), encoding="utf-8")
        (out / f"{app}-adaptive-icon-foreground.svg").write_text(scaled_mark_svg(CHOSEN, th, 0.82), encoding="utf-8")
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
