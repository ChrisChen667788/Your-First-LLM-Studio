#!/bin/bash
# Run a locally built decision preview from a writable copy with a disposable profile.
# A read-only DMG or a check before launch alone will miss writes that invalidate the signature.
set -euo pipefail
dmg=${1:?Pass the path to a locally built decision preview DMG}
port=${FIRST_LLM_DESKTOP_VERIFY_PORT:-3464}
[[ $port =~ ^[1-9][0-9]{3,4}$ ]] && ((port >= 1024 && port <= 65535)) || exit 2
evidence="$(cd "$(dirname "$0")" && pwd -P)/desktop-install-evidence.mjs"
reports=${FIRST_LLM_DESKTOP_REPORT_DIR:-"$PWD/output/desktop-checks"}
command -v node >/dev/null || { echo "Use Node 22 for install diagnostics." >&2; exit 2; }
stage=port
build=""
routes=0
SECONDS=0
base=$(cd "${TMPDIR:-/tmp}" && pwd -P)
dir=$(mktemp -d "${base%/}/studio-install.XXXXXX")
app="$dir/Applications/First LLM Studio.app"
mounted=0
stop_service() {
  local pid
  [[ -s "$dir/data/desktop-server.pid" ]] || return 0
  pid=$(cat "$dir/data/desktop-server.pid")
  [[ "$pid" =~ ^[1-9][0-9]+$ ]] || return 1
  if kill -0 "$pid" 2>/dev/null; then
    # Never stop a server belonging to a different install, even if a PID was recycled.
    lsof -a -p "$pid" -d cwd -Fn | grep -F "n$app/" >/dev/null || return 1
    kill -TERM "$pid"
    for ((i=0; i<100; ++i)); do
      kill -0 "$pid" 2>/dev/null || return 0
      sleep .1
    done
    return 1
  fi
}
cleanup() {
  local status=$?
  # Save before stopping the process or clearing the profile. Never keep raw logs.
  node "$evidence" "$reports" "$dir/data" "$dmg" "$build" "$stage" "$status" "$SECONDS" "$port" "$routes" || {
    echo "Could not save the install summary. Keeping the test profile for inspection." >&2
    stop_service || true
    if ((mounted)); then hdiutil detach "$dir/image" || true; fi
    exit 1
  }
  stop_service || { echo "Check the test service in $dir" >&2; exit 1; }
  if ((mounted)); then hdiutil detach "$dir/image" || exit 1; fi
  rm -rf "$dir"
}
trap cleanup EXIT
mkdir "$dir"/{image,Applications,home,data}
if lsof -nP -iTCP:"$port" -sTCP:LISTEN -t >/dev/null; then echo "Port $port in use" >&2; exit 2; fi
stage=verify
hdiutil verify "$dmg"
stage=mount
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$dir/image" "$dmg"
mounted=1
stage=copy
test "$(readlink "$dir/image/Applications")" = /Applications
test -s "$dir/image/Start Here.html"
ditto "$dir/image/First LLM Studio.app" "$app"
hdiutil detach "$dir/image"
mounted=0
stage=signature
codesign --verify --deep --strict --verbose=2 "$app"
build=$(plutil -extract StudioBuild raw "$app/Contents/Info.plist")
echo "$build"
stage=launch
env -i HOME="$dir/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin NEXT_TELEMETRY_DISABLED=1 \
  FIRST_LLM_STUDIO_PORT="$port" FIRST_LLM_STUDIO_NO_BROWSER=1 FIRST_LLM_PREVIEW_DATA_DIR="$dir/data" \
  "$app/Contents/MacOS/first-llm-studio"
test -s "$dir/data/desktop-server.pid"
stage=routes
for route in / /benchmarks/upgrade /compare /models /agent /fine-tune '/benchmarks/upgrade?example=1' \
  /benchmarks/upgrade/portable /benchmarks /benchmarks/device-check /retrieval /experiments \
  /workflows /admin /release /agent/rescue /benchmarks/rescue; do
  status=$(curl -q --noproxy '*' -sS --max-time 20 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port$route")
  echo "$status $route"
  test "$status" = 200
  routes=$((routes+1))
done
stage=shutdown
stop_service
stage=post-signature
codesign --verify --deep --strict --verbose=2 "$app"
test -z "$(find "$app" -path '*/server/route-cache/*' -type f -print -quit)"
stage=complete
