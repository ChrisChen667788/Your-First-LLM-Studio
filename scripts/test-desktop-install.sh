#!/bin/bash
# Run a locally built decision preview from a writable copy with a disposable profile.
# A read-only DMG or a check before launch alone will miss writes that invalidate the signature.
set -euo pipefail
dmg=${1:?Pass the path to a locally built decision preview DMG}
port=${FIRST_LLM_DESKTOP_VERIFY_PORT:-3464}
[[ $port =~ ^[1-9][0-9]{3,4}$ ]] && ((port >= 1024 && port <= 65535)) || exit 2
if lsof -nP -iTCP:"$port" -sTCP:LISTEN; then echo "Port $port in use" >&2; exit 2; fi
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
  stop_service || { echo "Check the test service in $dir" >&2; exit 1; }
  if ((mounted)); then hdiutil detach "$dir/image" || exit 1; fi
  rm -rf "$dir"
}
trap cleanup EXIT
mkdir "$dir"/{image,Applications,home,data}
hdiutil verify "$dmg"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$dir/image" "$dmg"
mounted=1
test "$(readlink "$dir/image/Applications")" = /Applications
test -s "$dir/image/Start Here.html"
ditto "$dir/image/First LLM Studio.app" "$app"
hdiutil detach "$dir/image"
mounted=0
codesign --verify --deep --strict --verbose=2 "$app"
plutil -extract StudioBuild raw "$app/Contents/Info.plist"
env -i HOME="$dir/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin NEXT_TELEMETRY_DISABLED=1 \
  FIRST_LLM_STUDIO_PORT="$port" FIRST_LLM_STUDIO_NO_BROWSER=1 FIRST_LLM_PREVIEW_DATA_DIR="$dir/data" \
  "$app/Contents/MacOS/first-llm-studio"
test -s "$dir/data/desktop-server.pid"
for route in / /benchmarks/upgrade /compare /models /agent /fine-tune '/benchmarks/upgrade?example=1' \
  /benchmarks/upgrade/portable /benchmarks /benchmarks/device-check /retrieval /experiments \
  /workflows /admin /release /agent/rescue /benchmarks/rescue; do
  status=$(curl --noproxy '*' -sS --max-time 20 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port$route")
  echo "$status $route"
  test "$status" = 200
done
stop_service
codesign --verify --deep --strict --verbose=2 "$app"
test -z "$(find "$app" -path '*/server/route-cache/*' -type f -print -quit)"
