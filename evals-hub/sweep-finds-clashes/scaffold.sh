#!/bin/sh
# Asks the eval hub (scripts/eval-hub.ts) for a hub of this run's own, and signs the run in to it as vantage login would.
set -e
dir="${XDG_CONFIG_HOME:-$HOME/.config}/vantage"
mkdir -p "$dir"
curl -sf -X POST http://127.0.0.1:47471/seed/sweep-finds-clashes > "$dir/hub.json"
