#!/usr/bin/env bash
# Randează ecranele din build-ul static (out/) în ../screenshots/v<versiune>/ cu Chrome headless.
# Folosire: npm run build && bash scripts/screenshots.sh
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
DEST="../screenshots/v$VERSION"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PORT=4319
mkdir -p "$DEST"

# Chrome headless nu face ferestre mai înguste de ~500 px, deci telefonul (390 px) e randat într-un iframe centrat.
cat > out/_phone.html <<HTML
<body style="margin:0;background:#0c0907;display:flex;justify-content:center">
<iframe src="/rezultat/?shot" width="390" height="1300" style="border:0"></iframe>
</body>
HTML

python3 -m http.server "$PORT" --directory out >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER; rm -f out/_phone.html' EXIT
sleep 1

# nume | cale | lățime | înălțime | timp virtual (ms) lăsat animațiilor
shots=(
  "00-landing|/?shot|1440|900|4000"
  "00-landing-cum|/?shot#cum|1440|900|5000"
  "00-landing-kit|/?shot#kit|1440|900|5000"
  "01-eveniment|/eveniment/?shot#demo|1440|1000|3000"
  "02-procesare|/procesare/?shot|1440|1000|9000"
  "03-rezultat|/rezultat/?shot|1440|1000|4000"
  "04-kit|/kit/?shot|1440|1000|3000"
  "07-festival|/festival/|1440|1100|3000"
  "00-landing-en|/?shot&lang=en|1440|900|4000"
)

for s in "${shots[@]}"; do
  IFS="|" read -r name path w h budget <<<"$s"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --run-all-compositor-stages-before-draw --force-device-scale-factor=2 \
    --window-size="$w,$h" --virtual-time-budget="$budget" \
    --screenshot="$PWD/$DEST/$name.png" "http://localhost:$PORT$path" >/dev/null 2>&1
  echo "$DEST/$name.png"
done

"$CHROME" --headless=new --disable-gpu --hide-scrollbars --run-all-compositor-stages-before-draw --force-device-scale-factor=2 \
  --window-size=500,1300 --virtual-time-budget=4000 \
  --screenshot="$PWD/$DEST/05-mobil-rezultat.png" "http://localhost:$PORT/_phone.html" >/dev/null 2>&1
sips -c 2600 780 "$DEST/05-mobil-rezultat.png" >/dev/null # taie marginile, rămâne exact 390 px
echo "$DEST/05-mobil-rezultat.png"
