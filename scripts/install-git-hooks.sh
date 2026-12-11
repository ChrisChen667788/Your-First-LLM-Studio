#!/usr/bin/env bash
# 把 scripts/git-hooks/* 拷进 .git/hooks/(在 git worktree 里也装到共用的 hooks 目录)。
# 用拷贝而不是软链:跨文件系统时软链可能悄悄失效。
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DST="$(git -C "$ROOT" rev-parse --git-path hooks)"
case "$DST" in /*) ;; *) DST="$ROOT/$DST" ;; esac
mkdir -p "$DST"
for hook in "$ROOT"/scripts/git-hooks/*; do
  name="$(basename "$hook")"
  cp -f "$hook" "$DST/$name"
  chmod +x "$DST/$name"
  echo "✓ installed $name → $DST/$name"
done
