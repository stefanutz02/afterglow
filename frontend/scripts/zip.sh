#!/usr/bin/env bash
# Face build-ul și pune conținutul lui out/ într-un zip gata de urcat în public_html/ pe DirectAdmin.
# Folosire: bash scripts/zip.sh  ->  ../zips/afterglow-frontend-v<versiune>.zip
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
ZIP="$PWD/../zips/afterglow-frontend-v$VERSION.zip"
mkdir -p ../zips

npm run build >/dev/null
rm -f "$ZIP"
# conținutul lui out/ (nu folderul), cu .htaccess inclus
(cd out && zip -qr -X "$ZIP" . -x "*.DS_Store")
echo "$ZIP"
