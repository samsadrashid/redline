#!/bin/bash
# Packs Redline.app into a DMG whose window shows Redline, a curved arrow and
# Applications, the usual drag-to-install layout.
#   scripts/make-dmg.sh <Redline.app> <out.dmg> [volume name]
# The background is assets/dmg/background.tiff (1x and 2x), drawn from
# background.html. Finder lays the window out via AppleScript, so the first
# run may ask to let the terminal control Finder.
set -euo pipefail
APP="$1"; DMG="$2"; VOL="${3:-Redline}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BG="$ROOT/assets/dmg/background.tiff"
TMP="$(mktemp -d)"; RW="$TMP/rw.dmg"; STAGE="$TMP/stage"
trap 'hdiutil detach "/Volumes/$VOL" -quiet 2>/dev/null || true; rm -rf "$TMP"' EXIT

hdiutil detach "/Volumes/$VOL" -quiet 2>/dev/null || true
mkdir -p "$STAGE/.background"
ditto "$APP" "$STAGE/Redline.app"
ln -s /Applications "$STAGE/Applications"
cp "$BG" "$STAGE/.background/background.tiff"
hdiutil create -volname "$VOL" -srcfolder "$STAGE" -fs HFS+ -format UDRW -ov "$RW" >/dev/null
hdiutil attach "$RW" -readwrite -noverify -noautoopen -mountpoint "/Volumes/$VOL" >/dev/null

osascript <<OSA
tell application "Finder"
  tell disk "$VOL"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set bounds of container window to {200, 120, 840, 548}
    set opts to the icon view options of container window
    set arrangement of opts to not arranged
    set icon size of opts to 128
    set text size of opts to 13
    set background picture of opts to file ".background:background.tiff"
    set position of item "Redline.app" of container window to {170, 190}
    set position of item "Applications" of container window to {470, 190}
    update without registering applications
    delay 2
    close
    -- Finder saves the view settings reliably only after a second pass.
    open
    set icon size of the icon view options of container window to 128
    set background picture of the icon view options of container window to file ".background:background.tiff"
    delay 2
    close
  end tell
end tell
OSA

chmod -Rf go-w "/Volumes/$VOL" || true
sync; sleep 1
hdiutil detach "/Volumes/$VOL" -quiet
rm -f "$DMG"
hdiutil convert "$RW" -format UDZO -imagekey zlib-level=9 -o "$DMG" >/dev/null
echo "made $DMG"
