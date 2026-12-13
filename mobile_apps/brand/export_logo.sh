#!/usr/bin/env bash
# Renders the SDAS logo SVGs (from logo_marks.py) to the PNGs each Expo app uses.
# Needs Microsoft Edge (headless) and Python with Pillow. Run from anywhere.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APPS="$(cd "$HERE/.." && pwd)"
EDGE="${EDGE:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
PROFILES="$(mktemp -d)"
python "$HERE/logo_marks.py" >/dev/null

render() {  # $1 = svg, $2 = png. A fresh profile per call, otherwise a second Edge
  # launch hands off to the first one and exits without taking the screenshot.
  local prof; prof="$(mktemp -d -p "$PROFILES")"
  rm -f "$2"
  "$EDGE" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --user-data-dir="$(cygpath -w "$prof")" --default-background-color=00000000 \
    --window-size=1024,1024 --screenshot="$(cygpath -w "$2")" "file:///$(cygpath -m "$1")" 2>/dev/null
}

for app in operator_app public_app; do
  for kind in app-icon adaptive-icon-foreground splash-icon; do
    render "$HERE/logo/$app-$kind.svg" "$APPS/$app/assets/$kind.png"
  done
done
# Brand sheet: every asset on one page (brand/sdas-brand-sheet.png).
python "$HERE/brand_sheet.py" >/dev/null
SHEET_PROF="$(mktemp -d -p "$PROFILES")"
rm -f "$HERE/sdas-brand-sheet.png"
"$EDGE" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --user-data-dir="$(cygpath -w "$SHEET_PROF")" --window-size=1600,2000 \
  --screenshot="$(cygpath -w "$HERE/sdas-brand-sheet.png")" "file:///$(cygpath -m "$HERE/brand-sheet.html")" 2>/dev/null

rm -rf "$PROFILES" 2>/dev/null || true   # Edge may still hold files; the temp dir is cleaned later

# App icons must have no transparency (iOS rejects alpha); flatten them to RGB.
python - "$APPS" <<'PY'
import sys
from pathlib import Path
from PIL import Image
apps = Path(sys.argv[1])
for app in ("operator_app", "public_app"):
    for kind in ("app-icon", "adaptive-icon-foreground", "splash-icon"):
        p = apps / app / "assets" / f"{kind}.png"
        im = Image.open(p)
        assert im.size == (1024, 1024), (p, im.size)
        if kind == "app-icon":
            im.convert("RGB").save(p)
        print(f"{app}/assets/{kind}.png", im.size, Image.open(p).mode)
# Trim the empty space under the brand sheet.
sheet = apps / "brand" / "sdas-brand-sheet.png"
if sheet.exists():
    from PIL import ImageChops
    im = Image.open(sheet).convert("RGB")
    box = ImageChops.difference(im, Image.new("RGB", im.size, (241, 245, 249))).getbbox()
    im.crop((0, 0, im.width, box[3] + 48)).save(sheet)
    print("brand/sdas-brand-sheet.png", Image.open(sheet).size)
PY
