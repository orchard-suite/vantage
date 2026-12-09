#!/bin/sh
# Asks the eval hub (scripts/eval-hub.ts) for a hub of this run's own, and signs the run in to it as vantage login would.
set -e
dir="${XDG_CONFIG_HOME:-$HOME/.config}/vantage"
mkdir -p "$dir"
port=$(cat "$(dirname "$0")/../.port")
curl -sf -X POST "http://127.0.0.1:$port/seed/sweep-finds-clashes" > "$dir/hub.json"
