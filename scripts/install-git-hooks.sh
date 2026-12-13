#!/usr/bin/env bash
# Install only the repository's pre-push hook. Worktrees share the common hooks directory.
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if git config --get core.hooksPath >/dev/null; then
  echo "core.hooksPath is configured. Keep your hook and integrate scripts/git-hooks/pre-push manually." >&2
  exit 1
fi
DST="$(git rev-parse --git-common-dir)/hooks"
FILE="$DST/pre-push"
SRC=scripts/git-hooks/pre-push
if [ -L "$DST" ] || [ -L "$FILE" ] || [ -L "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "Refusing a symlink or missing hook. Check your Git hooks directory." >&2
  exit 1
fi
mkdir -p "$DST"
# Only replace this project's exact original hook. Leave custom and Git LFS hooks untouched.
if [ -e "$FILE" ]; then
  if [ ! -f "$FILE" ] || { ! cmp -s "$FILE" "$SRC" && [ "$(git hash-object --no-filters "$FILE")" != d3fffdfec588cae0e8d848db202b013e941eaf33 ]; }; then
    echo "Another pre-push hook is installed. Integrate the checks manually to preserve it." >&2
    exit 1
  fi
  if cmp -s "$FILE" "$SRC" && [ -x "$FILE" ]; then exit 0; fi
fi
temp="$(mktemp "$DST/.pre-push.XXXXXX")"
trap 'rm -f "$temp"' EXIT
cat "$SRC" >"$temp"
chmod 755 "$temp"
mv "$temp" "$FILE"
echo "Installed pre-push"
