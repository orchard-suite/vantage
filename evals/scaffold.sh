#!/bin/sh
# Asks the eval hub (scripts/eval-hub.ts) for a hub of this run's own, seeded
# for the case named, and signs the run in to it: the plugin's MCP server
# reads the hub link from this file. The eval hub keeps the run's calls in
# .hub/calls.md here, for a grader to read.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
dir="${XDG_CONFIG_HOME:-$HOME/.config}/vantage"
mkdir -p "$dir"
curl -sf -X POST --data-binary "$PWD" "http://127.0.0.1:$(cat "$here/.port")/seed/$1" > "$dir/hub.json"
