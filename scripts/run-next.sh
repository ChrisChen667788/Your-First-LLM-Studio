#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PRIMARY_NODE="/opt/homebrew/opt/node@22/bin/node"
NODE_BIN="${NODE22_BIN:-}"
CURRENT_NODE="$(command -v node || true)"

node_runtime_supported() {
  local binary="$1"
  [[ -x "$binary" ]] || return 1
  "$binary" --input-type=module -e '
    import { supportsLocalNode } from "./lib/agent/local-data-root.mjs";
    if (!supportsLocalNode() || !process.getBuiltinModule("node:sqlite")?.DatabaseSync) process.exitCode = 1;
  ' 2>/dev/null
}

load_env_file() {
  local file="$1"
  [[ -f "$file" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ -z "$line" || "${line#\#}" != "$line" ]] && continue
    if [[ "$line" == *=* ]]; then
      local key="${line%%=*}"
      local value="${line#*=}"
      if printenv "$key" >/dev/null 2>&1; then
        continue
      fi
      value="${value%\"}"
      value="${value#\"}"
      value="${value%\'}"
      value="${value#\'}"
      export "$key=$value"
    fi
  done <"$file"
}

cd "$ROOT"
if [[ -n "$NODE_BIN" ]]; then
  node_runtime_supported "$NODE_BIN" || NODE_BIN=""
elif node_runtime_supported "$PRIMARY_NODE"; then
  NODE_BIN="$PRIMARY_NODE"
elif node_runtime_supported "$CURRENT_NODE"; then
  NODE_BIN="$CURRENT_NODE"
fi
if [[ -z "$NODE_BIN" ]]; then
  echo "Select Node 22.13 or later in the 22.x line with node:sqlite. Install node@22 or set NODE22_BIN." >&2
  exit 1
fi

COMMAND="${1:-dev}"
PORT="${2:-3011}"
NEXT_DEV_DIST_DIR="${NEXT_DEV_DIST_DIR:-.next-local-dev}"
NEXT_BUILD_DIST_DIR="${NEXT_BUILD_DIST_DIR:-.next-build}"

load_env_file "$ROOT/.env.local"
load_env_file "$ROOT/.env"
WEB_HOST="${FIRST_LLM_WEB_HOST:-127.0.0.1}"
export PATH="$(dirname "$NODE_BIN"):$PATH"
export NODE="$NODE_BIN"
export npm_node_execpath="$NODE_BIN"
export NODE_BINARY="$NODE_BIN"
LOCAL_AGENT_DATA_DIR="$("$NODE_BIN" --input-type=module -e '
  import { outsideWebOutput, resolveLocalDataRoot, storageAvailable } from "./lib/agent/local-data-root.mjs";
  try {
    const {dir, source} = resolveLocalDataRoot();
    if (!storageAvailable(dir)) throw new Error();
    if (!outsideWebOutput(dir, process.cwd())) {
      console.error("Keep data outside public and build output.");
      process.exit(1);
    }
    if (source === "legacy") console.error("Using the previous data directory. No files were moved.");
    console.log(dir);
  } catch (error) {
    console.error(error.code === "ambiguous_history"
      ? "Both data directories contain files. Set LOCAL_AGENT_DATA_DIR to select one."
      : "Reconnect the original drive or set LOCAL_AGENT_DATA_DIR to a writable folder with free space.");
    process.exitCode = 1;
  }
')"
export LOCAL_AGENT_DATA_DIR
export FIRST_LLM_WORKSPACE_ROOT="${FIRST_LLM_WORKSPACE_ROOT:-$ROOT}"
# Local prompts and responses must stay on loopback even if dataset downloads use a proxy.
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}${no_proxy:+$no_proxy,}localhost,127.0.0.1,[::1],::1"
export no_proxy="$NO_PROXY"
# macOS Bash 3.2 treats an empty array as unset with nounset enabled.
NODE_RUNTIME=("$NODE_BIN")
if [[ -n "${HTTP_PROXY:-}${HTTPS_PROXY:-}${ALL_PROXY:-}" ]]; then
  if "$NODE_BIN" -p 'process.allowedNodeEnvironmentFlags.has("--use-env-proxy")' | grep -qx true; then
    NODE_RUNTIME+=(--use-env-proxy)
  fi
fi

case "$COMMAND" in
  check) exit 0 ;;
  dev)
    export NEXT_DIST_DIR="${NEXT_DIST_DIR:-$NEXT_DEV_DIST_DIR}"
    exec "${NODE_RUNTIME[@]}" node_modules/next/dist/bin/next dev -H "$WEB_HOST" -p "$PORT"
    ;;
  build)
    export NEXT_DIST_DIR="${NEXT_DIST_DIR:-$NEXT_BUILD_DIST_DIR}"
    exec "${NODE_RUNTIME[@]}" node_modules/next/dist/bin/next build
    ;;
  start)
    export NEXT_DIST_DIR="${NEXT_DIST_DIR:-$NEXT_BUILD_DIST_DIR}"
    STANDALONE_DIR="$ROOT/$NEXT_DIST_DIR/standalone"
    if [[ ! -f "$STANDALONE_DIR/server.js" ]]; then
      echo "Standalone build is missing. Run npm run build before npm run start." >&2
      exit 1
    fi
    mkdir -p "$STANDALONE_DIR/$NEXT_DIST_DIR/static"
    cp -R "$ROOT/$NEXT_DIST_DIR/static/." "$STANDALONE_DIR/$NEXT_DIST_DIR/static/"
    if [[ -d "$ROOT/public" ]]; then
      mkdir -p "$STANDALONE_DIR/public"
      cp -R "$ROOT/public/." "$STANDALONE_DIR/public/"
    fi
    export HOSTNAME="$WEB_HOST"
    export PORT
    exec "${NODE_RUNTIME[@]}" "$STANDALONE_DIR/server.js"
    ;;
  *)
    echo "usage: $0 {check|dev|build|start} [port]" >&2
    exit 2
    ;;
esac
