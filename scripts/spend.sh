#!/bin/sh
# Runs when an agent ends its turn. A session reports what it has spent so
# far to its run (VAN-3065): tokens by kind for each model, and the most
# context a turn read, in the one shape every runtime sends (ORC-4007).
# Totals only; no words of the session leave the machine. It runs at every
# stop, and the hub keeps the newest. Silent without bun, when the plugin
# has no CLI beside it, and when this machine is signed in to no hub.
set -u
input="$(tr -d '\n\r')"
session="$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
transcript="$(printf '%s' "$input" | sed -n 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
[ -n "$session" ] && [ -n "$transcript" ] && [ -f "$transcript" ] || exit 0
command -v bun >/dev/null 2>&1 || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
[ -f "$here/../packages/cli/src/main.ts" ] && [ -d "$here/../node_modules" ] || exit 0
exec bun "$here/../packages/cli/src/main.ts" spend --session "$session" --transcript "$transcript" >/dev/null 2>&1
