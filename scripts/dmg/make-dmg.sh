#!/bin/bash
# Packs a Mac app into a DMG with the standard drag-to-install window: the app
# on the left, a hand-drawn arrow, Applications on the right, a handwritten
# line on top and "Built by Samsad" at the bottom.
# The layout is the same for every app. Only the five brand colours change.
#
#   make-dmg.sh <Name.app> <out.dmg> <brand.env> [volume name]
#   make-dmg.sh --check <brand.env>        only check the colours
#
# This file and background.html are copied from ~/.claude/skills/mac-dmg/scripts.
# Do not edit the copy in a project: change brand.env, or the original.
# Needs Google Chrome (draws the background) and a logged-in Finder (saves the
# window layout). The first run may ask to let the terminal control Finder.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
die() { echo "make-dmg: $*" >&2; exit 1; }

CHECK=0; if [ "${1:-}" = "--check" ]; then CHECK=1; BRAND="${2:-}"; else BRAND="${3:-}"; fi
[ -f "$BRAND" ] || die "no brand file. Usage: make-dmg.sh <Name.app> <out.dmg> <brand.env> [volume name]"
value() { sed -nE "s/^$1=[\"']?(#[0-9A-Fa-f]{6})[\"']?[[:space:]]*(#.*)?$/\1/p" "$BRAND" | tail -1; }
for key in BG_TOP BG_MID BG_BOTTOM ARROW TEXT; do
  printf -v "$key" '%s' "$(value $key)"
  [ -n "${!key}" ] || die "$key is missing in $BRAND, or is not a colour like #D22B0B"
done

STYLE="$(sed -nE "s/^STYLE=[\"']?([a-z]+)[\"']?[[:space:]]*(#.*)?$/\1/p" "$BRAND" | tail -1)"; STYLE="${STYLE:-light}"
[ "$STYLE" = light ] || [ "$STYLE" = dark ] || die "STYLE in $BRAND must be light or dark"

# Finder writes the names under the icons in black. Light style: the background must be
# light enough to read them. Dark style: the background draws its own names in TEXT, and
# must be black behind Finder's (the middle and bottom colours) so those do not show.
awk -v style="$STYLE" -v bgs="$BG_TOP $BG_MID $BG_BOTTOM" -v arrow="$ARROW" -v text="$TEXT" '
function hex(s,  i,n){ n=0; for(i=1;i<=length(s);i++) n=n*16+index("0123456789abcdef",tolower(substr(s,i,1)))-1; return n }
function lin(c){ c/=255; return c<=0.03928 ? c/12.92 : ((c+0.055)/1.055)^2.4 }
function lum(h){ return 0.2126*lin(hex(substr(h,2,2)))+0.7152*lin(hex(substr(h,4,2)))+0.0722*lin(hex(substr(h,6,2))) }
function ratio(a,b,  x,y,t){ x=lum(a); y=lum(b); if(x<y){t=x;x=y;y=t} return (x+0.05)/(y+0.05) }
function need(what,c,b,min){ if(ratio(c,b)<min){ printf "make-dmg: %s %s is hard to see on %s: contrast %.1f, needs %.1f\n",what,c,b,ratio(c,b),min > "/dev/stderr"; bad=1 } }
BEGIN{ n=split(bgs,b," "); for(i=1;i<=n;i++){ if(style=="light") need("Finder label","#000000",b[i],10); else if(i>1 && ratio("#000000",b[i])>1.02){ printf "make-dmg: STYLE=dark needs BG_MID and BG_BOTTOM to be #000000, not %s\n",b[i] > "/dev/stderr"; bad=1 } need("TEXT",text,b[i],4); need("ARROW",arrow,b[i],3) } exit bad }'
if [ "$CHECK" = 1 ]; then echo "colours ok"; exit 0; fi

APP="${1%/}"; DMG="$2"
[ -d "$APP" ] || die "no app at $APP"
FILE="$(basename "$APP")"; NAME="${FILE%.app}"; VOL="${4:-$NAME}"
[ -x "$CHROME" ] || die "Google Chrome is needed to draw the background"
# Finder finds the window by its name, so a second one with that name would get the layout.
[ ! -e "/Volumes/$VOL" ] || die "a disk named \"$VOL\" is open. Eject it in Finder, then run this again."

TMP="$(mktemp -d)"; RW="$TMP/rw.dmg"; STAGE="$TMP/stage"; MOUNTED=0
trap '[ "$MOUNTED" = 0 ] || hdiutil detach "/Volumes/$VOL" -quiet 2>/dev/null || true; rm -rf "$TMP"' EXIT

sed -e "s/@BG_TOP@/$BG_TOP/; s/@BG_MID@/$BG_MID/; s/@BG_BOTTOM@/$BG_BOTTOM/; s/@TEXT@/$TEXT/; s/@ARROW@/$ARROW/g; s/@STYLE@/$STYLE/" \
  -e "s/@NAME@/$(printf '%s' "$NAME" | sed -e 's/&/\&amp;/g' -e 's/[&/\]/\\&/g')/" "$HERE/background.html" > "$TMP/background.html"
for scale in 1 2; do
  "$CHROME" --headless --disable-gpu --hide-scrollbars --user-data-dir="$TMP/chrome" --window-size=640,400 \
    --force-device-scale-factor=$scale --screenshot="$TMP/$scale.png" "file://$TMP/background.html" >/dev/null 2>&1
done
mkdir -p "$STAGE/.background"
[ -s "$TMP/1.png" ] && [ -s "$TMP/2.png" ] || die "Chrome did not draw the background"
# One picture with a normal and a Retina version. `tiffutil -cathidpicheck` should do
# this, but on macOS 27 it leaves the second one unmarked, so mark it here and check.
BG="$STAGE/.background/background.tiff"
sips -s format tiff "$TMP/1.png" --out "$TMP/1.tiff" >/dev/null
sips -s format tiff -s dpiWidth 144 -s dpiHeight 144 "$TMP/2.png" --out "$TMP/2.tiff" >/dev/null
tiffutil -cat "$TMP/1.tiff" "$TMP/2.tiff" -out "$BG" >/dev/null 2>&1
tiffutil -info "$BG" 2>/dev/null | grep -q "Resolution: 144" || die "the Retina background was not made"

ditto "$APP" "$STAGE/$FILE"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$VOL" -srcfolder "$STAGE" -fs HFS+ -format UDRW -ov "$RW" >/dev/null
hdiutil attach "$RW" -readwrite -noverify -noautoopen -mountpoint "/Volumes/$VOL" >/dev/null; MOUNTED=1

osascript - "$VOL" "$FILE" >/dev/null <<'OSA'
on run {vol, appFile}
  tell application "Finder"
    tell disk vol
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
      set position of item appFile of container window to {170, 190}
      set position of item "Applications" of container window to {470, 190}
      update without registering applications
      delay 2
      close
      -- Finder saves the view settings reliably only after a second pass.
      open
      set icon size of the icon view options of container window to 128
      set background picture of the icon view options of container window to file ".background:background.tiff"
      delay 2
      -- Finder can drop a setting without an error, so read them back.
      set opts to the icon view options of container window
      set a to position of item appFile of container window
      set b to position of item "Applications" of container window
      if icon size of opts is not 128 or a is not {170, 190} or b is not {470, 190} then error "Finder did not keep the layout"
      close
    end tell
  end tell
end run
OSA
[ -s "/Volumes/$VOL/.DS_Store" ] || die "Finder did not save the layout. Run it again."

chmod -Rf go-w "/Volumes/$VOL" || true
sync; sleep 1
# Finder or Spotlight can still be reading the disk for a moment, so try a few times.
for try in 1 2 3 4 5 6 7 8; do
  if hdiutil detach "/Volumes/$VOL" -quiet 2>/dev/null; then MOUNTED=0; break; fi
  sleep 2
done
[ "$MOUNTED" = 0 ] || die "could not eject the disk \"$VOL\". Close what is using it, then run this again."
rm -f "$DMG"
hdiutil convert "$RW" -format UDZO -imagekey zlib-level=9 -o "$DMG" >/dev/null
echo "made $DMG"
