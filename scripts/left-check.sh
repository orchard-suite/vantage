#!/bin/sh
# Runs when an agent ends its turn. A session works all it was handed
# (VAN-3131): while an open piece of its run's hand-out is still the run's
# own turn, the turn does not end, and the hub's answer names the next
# pieces. It runs at every stop, not once: the way out is to finish the
# work, or to ask a person on the item, which makes the turn theirs.
# Silent without bun, when the plugin has no CLI beside it, and when this
# machine is signed in to no hub.
set -u
input="$(tr -d '\n\r')"
session="$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
[ -n "$session" ] || exit 0
command -v bun >/dev/null 2>&1 || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
[ -f "$here/../packages/cli/src/main.ts" ] && [ -d "$here/../node_modules" ] || exit 0
exec bun "$here/../packages/cli/src/main.ts" left --session "$session" 2>/dev/null
