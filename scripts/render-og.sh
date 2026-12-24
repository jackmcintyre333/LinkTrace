#!/usr/bin/env bash
# Render frontend/og/og-card.html to frontend/public/og-image.png (1200x630),
# the image shown when someone shares a linktrace.org link. Uses the Edge
# that ships with Windows; set BROWSER to another Chromium to override.
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSER="${BROWSER:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
IN="$(cd frontend/og && pwd -W 2>/dev/null || pwd)/og-card.html"
OUT="$(cd frontend/public && pwd -W 2>/dev/null || pwd)/og-image.png"
"$BROWSER" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --virtual-time-budget=5000 --window-size=1200,630 --screenshot="$OUT" "file:///$IN"
echo "wrote $OUT"
