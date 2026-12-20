#!/bin/bash
# Renders assets/dmg/background.html to background.png (1x), @2x and a
# combined background.tiff that Finder shows sharp on Retina screens.
set -euo pipefail
cd "$(dirname "$0")/../assets/dmg"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless --disable-gpu --hide-scrollbars --window-size=640,400 --force-device-scale-factor=1 --screenshot="$PWD/background.png" "file://$PWD/background.html" 2>/dev/null
"$CHROME" --headless --disable-gpu --hide-scrollbars --window-size=640,400 --force-device-scale-factor=2 --screenshot="$PWD/background@2x.png" "file://$PWD/background.html" 2>/dev/null
tiffutil -cathidpicheck background.png background@2x.png -out background.tiff
