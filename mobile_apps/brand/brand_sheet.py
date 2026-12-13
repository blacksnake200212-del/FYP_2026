"""Builds the SDAS brand sheet: every logo asset of both apps on one page.

Run:  python mobile_apps/brand/brand_sheet.py      -> writes brand/brand-sheet.html
Then: bash mobile_apps/brand/export_logo.sh         -> also renders brand/sdas-brand-sheet.png
Uses the PNGs in each app's assets/ (run export_logo.sh first) and the SVGs in brand/logo/.
"""
from pathlib import Path

from logo_marks import STAGES, THEMES

HERE = Path(__file__).resolve().parent
APPS = {
    "operator_app": {"name": "SDAS Ops", "who": "Operator app", "theme": "operator", "bg": "#0F172A"},
    "public_app": {"name": "SDAS", "who": "Public app", "theme": "public", "bg": "#0284C7"},
}
STAGE_NAMES = ["Normal", "Pre-warning", "Clear area", "Danger"]
STAGE_RANGES = ["0 - 60 %", "60 - 80 %", "80 - 85 %", "85 - 100 %"]


def asset(app, name):
    return (HERE.parent / app / "assets" / name).as_uri()


def app_section(app, a):
    icon = asset(app, "app-icon.png")
    fg = asset(app, "adaptive-icon-foreground.png")
    splash = asset(app, "splash-icon.png")
    sizes = "".join(
        f'<figure><img class="ios" src="{icon}" style="width:{s}px;height:{s}px;border-radius:{s*0.225:.1f}px">'
        f"<figcaption>{s}</figcaption></figure>"
        for s in (96, 64, 48, 32, 24)
    )
    masks = "".join(
        f'<figure><div class="adapt" style="background:{a["bg"]};border-radius:{r}">'
        f'<img src="{fg}"></div><figcaption>{label}</figcaption></figure>'
        for label, r in (("Circle", "50%"), ("Squircle", "34%"), ("Rounded", "18%"))
    )
    return f"""
<section class="app">
  <div class="app-head"><h2>{a['who']}</h2><span class="pill">{a['name']}</span>
    <span class="hex" style="background:{a['bg']}"></span><code>{a['bg']}</code></div>
  <div class="row">
    <div class="card">
      <h3>App icon <small>app-icon.png, 1024 px</small></h3>
      <div class="icon-row">
        <img class="ios big" src="{icon}">
        <div class="sizes">{sizes}</div>
      </div>
    </div>
    <div class="card">
      <h3>Android adaptive icon <small>adaptive-icon-foreground.png</small></h3>
      <div class="masks">{masks}</div>
    </div>
    <div class="card">
      <h3>Splash screen <small>splash-icon.png, 200 dp</small></h3>
      <div class="phones">
        <div class="phone" style="background:{a['bg']};border-color:#334155"><div class="notch"></div><img src="{splash}"></div>
        <div class="phone home">
          <div class="notch"></div>
          <div class="home-grid">
            <span class="ghost"></span><span class="ghost"></span>
            <figure><img class="ios" src="{icon}"><figcaption>{a['name']}</figcaption></figure>
            <span class="ghost"></span>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>"""


def build():
    mark_op = (HERE / "logo" / "sdas-mark-operator.svg").as_uri()
    mark_pub = (HERE / "logo" / "sdas-mark-public.svg").as_uri()
    stages = "".join(
        f'<div class="sw"><span style="background:{c}"></span><b>{n}</b><code>{c}</code><small>{r}</small></div>'
        for c, n, r in zip(STAGES, STAGE_NAMES, STAGE_RANGES)
    )
    themes = "".join(
        f'<div class="sw"><span style="background:linear-gradient(135deg,{t["bg0"]},{t["bg1"]})"></span>'
        f'<b>{k.title()} icon</b><code>{t["bg0"]} &rarr; {t["bg1"]}</code><small>background gradient</small></div>'
        for k, t in THEMES.items()
    )
    sections = "".join(app_section(app, a) for app, a in APPS.items())
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>SDAS brand sheet</title>
<style>
*{{box-sizing:border-box;margin:0}}
body{{width:1600px;background:#F1F5F9;font-family:'Segoe UI',system-ui,sans-serif;color:#0F172A;padding:48px 56px}}
header{{display:flex;align-items:center;gap:28px;margin-bottom:36px}}
header img{{width:110px;height:110px;border-radius:25px;box-shadow:0 8px 24px #0f172a33}}
h1{{font-size:44px;font-weight:800;letter-spacing:-.5px}}
header p{{font-size:18px;color:#475569;margin-top:6px;max-width:980px;line-height:1.45}}
.app{{margin-bottom:34px}}
.app-head{{display:flex;align-items:center;gap:12px;margin-bottom:14px}}
h2{{font-size:26px;font-weight:800}}
.pill{{background:#0F172A;color:#fff;border-radius:99px;padding:3px 12px;font-weight:700;font-size:14px}}
.hex{{width:18px;height:18px;border-radius:5px;margin-left:8px;border:1px solid #0002}}
code{{font-family:Consolas,monospace;font-size:13px;color:#475569}}
.row{{display:grid;grid-template-columns:1.15fr 1fr 1fr;gap:18px}}
.card{{background:#fff;border-radius:18px;padding:20px 22px;box-shadow:0 1px 3px #0f172a14;min-height:330px}}
h3{{font-size:16px;font-weight:700;margin-bottom:18px}}
h3 small{{font-weight:500;color:#94A3B8;font-size:12px;margin-left:6px}}
.icon-row{{display:flex;align-items:center;gap:26px}}
.ios{{display:block;box-shadow:0 4px 14px #0f172a26}}
.ios.big{{width:190px;height:190px;border-radius:43px}}
.sizes{{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap}}
figure{{display:flex;flex-direction:column;align-items:center;gap:6px}}
figcaption{{font-size:12px;color:#64748B;font-weight:600}}
.masks{{display:flex;justify-content:space-between;padding-top:30px}}
.adapt{{width:120px;height:120px;overflow:hidden;position:relative;box-shadow:0 4px 14px #0f172a26}}
.adapt img{{position:absolute;width:150%;height:150%;left:-25%;top:-25%}}
.phones{{display:flex;gap:18px;justify-content:center}}
.phone{{width:128px;height:262px;border-radius:22px;border:5px solid #0F172A;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}}
.phone>img{{width:66px;height:66px}}
.notch{{position:absolute;top:6px;left:50%;transform:translateX(-50%);width:34px;height:7px;border-radius:9px;background:#0F172A}}
.phone.home{{background:linear-gradient(160deg,#FDE68A,#F472B6 55%,#6366F1)}}
.home-grid{{display:grid;grid-template-columns:1fr 1fr;gap:16px 18px}}
.home-grid .ios{{width:42px;height:42px;border-radius:10px}}
.home-grid figcaption{{color:#fff;font-size:10px;text-shadow:0 1px 2px #0008}}
.ghost{{width:42px;height:42px;border-radius:10px;background:#ffffff59}}
.bottom{{display:grid;grid-template-columns:1fr 1.25fr 1fr;gap:18px}}
.marks{{display:flex;gap:14px}}
.marks div{{flex:1;border-radius:14px;display:flex;align-items:center;justify-content:center;height:150px}}
.marks img{{width:130px;height:130px}}
.sw{{display:grid;grid-template-columns:34px 1fr auto;grid-template-rows:auto auto;column-gap:12px;margin-bottom:10px;align-items:center}}
.sw span{{grid-column:1;grid-row:1/3;width:34px;height:34px;border-radius:9px}}
.sw b{{grid-column:2;grid-row:1;font-size:14.5px}}
.sw code{{grid-column:3;grid-row:1/3;text-align:right}}
.sw small{{grid-column:2;grid-row:2;color:#94A3B8;font-size:12px}}
ul{{list-style:none;padding:0;font-size:13.5px;line-height:1.75;color:#334155}}
ul code{{color:#0F172A;font-size:13px}}
</style></head><body>
<header><img src="{asset('public_app', 'app-icon.png')}"><img src="{asset('operator_app', 'app-icon.png')}">
<div><h1>SDAS logo &amp; app assets</h1>
<p>The level sensor: the ultrasonic sensor mounted on the dam sends colour-coded waves (normal, pre-warning, danger)
down to the reservoir the dam holds back. One mark for both apps, blue for the public app and dark for the operator console.</p></div></header>
{sections}
<div class="bottom">
  <div class="card"><h3>The mark <small>sdas-mark-*.svg, transparent</small></h3>
    <div class="marks"><div style="background:#0369A1"><img src="{mark_pub}"></div>
    <div style="background:#020617"><img src="{mark_op}"></div></div>
    <p style="font-size:12.5px;color:#64748B;margin-top:14px;line-height:1.5">In the apps the mark is drawn live
    (SdasMark.js): the sensor waves pulse and the water rises to the current level.</p></div>
  <div class="card"><h3>Colours</h3>{stages}{themes}</div>
  <div class="card"><h3>Files <small>in each app's assets/</small></h3><ul>
    <li><code>app-icon.png</code> &mdash; 1024 px, no transparency (iOS + Android)</li>
    <li><code>adaptive-icon-foreground.png</code> &mdash; 1024 px, transparent</li>
    <li><code>splash-icon.png</code> &mdash; 1024 px, transparent</li>
    <li style="margin-top:8px">Sources: <code>brand/logo/*.svg</code></li>
    <li>Rebuild: <code>bash brand/export_logo.sh</code></li>
    <li>Set in <code>app.json</code>: icon, android.adaptiveIcon, expo-splash-screen plugin</li></ul></div>
</div>
</body></html>"""
    (HERE / "brand-sheet.html").write_text(html, encoding="utf-8")


if __name__ == "__main__":
    build()
    print("wrote", HERE / "brand-sheet.html")
