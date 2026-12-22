#!/bin/zsh
# Build Entrelignes from this folder and install it in /Applications (Apple Silicon).
#   ./scripts/install-mac.sh            build and install
#   ./scripts/install-mac.sh --update   first get the latest version from GitHub
# Needs git and Node.js 20 or newer. Never replaces the app while it is running.
set -e
cd "${0:A:h}/.."
APP="Entrelignes.app"
LOG="${TMPDIR:-/tmp}/entrelignes-build.log"
export NODE_ENV=development CSC_IDENTITY_AUTO_DISCOVERY=false

[[ "$(uname -m)" == "arm64" ]] || { echo "This app needs an Apple Silicon Mac."; exit 1; }
command -v node >/dev/null || { echo "Node.js is missing. Install it with: brew install node"; exit 1; }
(( $(node -p 'process.versions.node.split(".")[0]') >= 20 )) || { echo "Node.js 20 or newer is needed."; exit 1; }

if [[ "$1" == "--update" ]]; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "Local changes here: not updating."; exit 1; }
  git pull --ff-only
fi

# Reinstall the libraries only when package-lock.json changed.
STAMP="node_modules/.entrelignes-lock"
if ! cmp -s package-lock.json "$STAMP"; then
  echo "Installing libraries…"
  npm ci --include=dev > "$LOG" 2>&1 || { echo "npm failed, see $LOG"; exit 1; }
  cp package-lock.json "$STAMP"
fi
# npm can skip download scripts; the audio converter needs its own.
[[ -x node_modules/ffmpeg-static/ffmpeg ]] || (cd node_modules/ffmpeg-static && node install.js)

echo "Building…"
npm run dist:dir > "$LOG" 2>&1 || { echo "Build failed, see $LOG"; exit 1; }

running() { pgrep -f "^/Applications/$APP/Contents/MacOS" >/dev/null; }
osascript -e 'tell application id "net.benoitcollins.entrelignes" to quit' >/dev/null 2>&1 || true
for i in {1..30}; do running || break; sleep 1; done
if running; then echo "Entrelignes is still open: quit it, then run this again."; exit 2; fi

codesign --force --deep -s - "release/mac-arm64/$APP" >/dev/null 2>&1
rm -rf "/Applications/$APP"
ditto "release/mac-arm64/$APP" "/Applications/$APP"
echo "Installed: $(git log --oneline -1)"
[[ -n "$SSH_CONNECTION" ]] || open -a "/Applications/$APP"
