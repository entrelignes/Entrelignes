#!/bin/zsh
# Make the installer (.dmg) to give to other people. Apple chips only.
#   ./scripts/make-dmg.sh        writes release/Entrelignes-<version>.dmg
# The ffmpeg that npm installs may NOT be given to others ("nonfree"), so it is
# replaced by a redistributable one: ENTRELIGNES_FFMPEG, or /usr/local/bin/ffmpeg.
set -e
cd "${0:A:h}/.."
export CSC_IDENTITY_AUTO_DISCOVERY=false
LOG="${TMPDIR:-/tmp}/entrelignes-dmg.log"
FFMPEG="${ENTRELIGNES_FFMPEG:-/usr/local/bin/ffmpeg}"
VERSION="$(node -p 'require("./package.json").version')"
APP="release/mac-arm64/Entrelignes.app"
DMG="release/Entrelignes-$VERSION.dmg"

[[ -x "$FFMPEG" ]] || { echo "No ffmpeg at $FFMPEG"; exit 1; }
"$FFMPEG" -hide_banner -L 2>&1 | grep -q "General Public License" || { echo "$FFMPEG: licence not recognised."; exit 1; }
if "$FFMPEG" -hide_banner -L 2>&1 | grep -qi "nonfree"; then echo "$FFMPEG may not be redistributed."; exit 1; fi
if otool -L "$FFMPEG" | tail -n +2 | grep -qvE "^[[:space:]]+(/usr/lib|/System)/"; then echo "$FFMPEG needs other libraries."; exit 1; fi

echo "Building $VERSION…"
NODE_ENV=production npm run dist:dir > "$LOG" 2>&1 || { echo "Build failed, see $LOG"; exit 1; }

RES="$APP/Contents/Resources"
STATIC="$RES/app.asar.unpacked/node_modules/ffmpeg-static"
cp "$FFMPEG" "$STATIC/ffmpeg"; chmod 755 "$STATIC/ffmpeg"
rm -f "$STATIC/ffmpeg.LICENSE" "$STATIC/ffmpeg.README"
node scripts/make-notices.mjs "$RES/THIRD-PARTY-NOTICES.txt"
if grep -qaF "$HOME" "$RES/app.asar"; then echo "The app contains a path of this Mac: $HOME"; exit 1; fi

xattr -cr "$APP"
codesign --force --deep -s - "$APP" >/dev/null 2>&1
codesign --verify --deep --strict "$APP"

STAGE="$(mktemp -d)"
ditto "$APP" "$STAGE/Entrelignes.app"
ln -s /Applications "$STAGE/Applications"
cp docs/installer-read-me.txt "$STAGE/Read me first - A lire - お読みください.txt"
cp "$RES/THIRD-PARTY-NOTICES.txt" "$STAGE/Licences.txt"
rm -f "$DMG"
hdiutil create -volname "Entrelignes $VERSION" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG" >> "$LOG" 2>&1
rm -rf "$STAGE"
hdiutil verify "$DMG" >> "$LOG" 2>&1
echo "Ready: $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
