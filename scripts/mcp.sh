#!/bin/sh
# Starts the Vantage MCP server from a checkout, installing dependencies and building the viewer on first run.
set -e
# The session's own folder, read before the move into the plugin: its git facts ride on the run's beats (VAN-3080).
export VANTAGE_SESSION_DIR="${VANTAGE_SESSION_DIR:-$PWD}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
# An installed listener (ORCR-233) starts from the plugin folder the bridge last ran from.
cfg="${XDG_CONFIG_HOME:-$HOME/.config}/vantage"
if [ -f "$cfg/listener.json" ]; then printf '%s\n' "$root" > "$cfg/plugin-root"; fi
if ! command -v bun >/dev/null 2>&1; then
  echo "vantage: bun is required (https://bun.sh)" >&2
  exit 1
fi
if [ ! -d node_modules ]; then
  bun install --frozen-lockfile >&2
fi
if [ ! -f packages/viewer/dist/viewer.js ] || [ ! -f packages/viewer/dist/engine.js ]; then
  bun run build >&2
fi
# A session is one run for the life of its Claude process (VAN-3167): a bridge that starts again later keeps the run the session's first hook kept.
. "$root/scripts/session-lib.sh"
if pid="$(vantage_pid)" && dir="$(vantage_claim "$pid")" && [ -s "$dir/run" ]; then
  VANTAGE_SESSION_RUN="$(cat "$dir/run")"
  export VANTAGE_SESSION_RUN
fi
exec bun packages/cli/src/main.ts mcp
