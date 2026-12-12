#!/bin/sh
# Runs as a prompt arrives and before each tool call (VANW-1354): the
# session's turn is its agent's, so the Agents page counts it at work. The
# Stop hook's left check hands the turn to the person when it ends. A file
# per session keeps the last turn sent, so only a change reaches the hub,
# in the background, and a tool call costs no wait.
set -u
input="$(tr -d '\n\r')"
session="$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
[ -n "$session" ] || exit 0
dir="${TMPDIR:-/tmp}/vantage-turn"
[ "$(cat "$dir/$session" 2>/dev/null)" = agent ] && exit 0
mkdir -p "$dir" && printf agent > "$dir/$session"
command -v bun >/dev/null 2>&1 || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
[ -f "$here/../packages/cli/src/main.ts" ] && [ -d "$here/../node_modules" ] || exit 0
nohup bun "$here/../packages/cli/src/main.ts" turn agent --session "$session" >/dev/null 2>&1 &
exit 0
