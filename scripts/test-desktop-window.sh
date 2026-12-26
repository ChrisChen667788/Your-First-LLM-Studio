#!/bin/bash
# Exercise the preview's actual AppKit window without opening browser tabs or using a live service.
set -euo pipefail
cd "$(dirname "$0")/.."
source_app="${1:?Pass a built decision preview .app path}"
# macOS often gives TMPDIR a trailing slash. LaunchServices expects a canonical bundle path.
base=$(cd "${TMPDIR:-/tmp}" && pwd -P)
temp=$(mktemp -d "${base%/}/studio-appkit.XXXXXX")
trap 'rm -rf "$temp"' EXIT
dest="$temp/StudioTest.app/Contents"
mkdir -p "$dest"/{Resources,MacOS}
cp "$source_app/Contents/Info.plist" "$dest/"
plutil -replace CFBundleIdentifier -string local.studio.windowcheck "$dest/Info.plist"
plutil -replace CFBundleExecutable -string check "$dest/Info.plist"
cp -r "$source_app"/Contents/Resources/{*.lproj,Studio.icns} "$dest/Resources/"
xcrun clang -fobjc-arc -framework AppKit -mmacosx-version-min=13.0 tests/desktop-window.m -o "$dest/MacOS/check"
for lang in en zh-Hans zh-Hant ja ko; do
  for mode in light dark; do
    (
      unset NIGHT OUT
      if [ "$mode" = dark ]; then export NIGHT=1; fi
      if [ -n "${2:-}" ]; then
        mkdir -p "$2"
        export OUT="$2/$lang-$mode.png"
      fi
      "$dest/MacOS/check" -AppleLanguages "($lang)"
    )
  done
done
