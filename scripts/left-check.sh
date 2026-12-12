#!/bin/sh
# Runs when an agent ends its turn. A session works all it was handed
# (VAN-3131): while an open piece of its run's hand-out is still the run's
# own turn, the turn does not end, and the hub's answer names the next
# pieces. It runs at every stop, not once: the way out is to finish the
# work, or to ask a person on the item, which makes the turn theirs. A
# stop while the session is paused on its own background work passes.
# When nothing left is the agent's, the session's turn is its person's,
# for the Agents page (VANW-1354). Silent without bun, when the plugin has no CLI beside it, and when this
# machine is signed in to no hub.
set -u
input="$(tr -d '\n\r')"
# A session paused on its own background work or wake-up is not ending.
printf '%s' "$input" | sh "$(dirname "$0")/paused.sh" && exit 0
session="$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
[ -n "$session" ] || exit 0
command -v bun >/dev/null 2>&1 || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
[ -f "$here/../packages/cli/src/main.ts" ] && [ -d "$here/../node_modules" ] || exit 0
# The check hands the turn to the person when nothing left is the agent's; the next tool call or prompt takes it back (turn.sh).
mkdir -p "${TMPDIR:-/tmp}/vantage-turn" && printf person > "${TMPDIR:-/tmp}/vantage-turn/$session"
exec bun "$here/../packages/cli/src/main.ts" left --session "$session" 2>/dev/null
