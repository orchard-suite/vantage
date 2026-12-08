#!/bin/sh
# Runs when an agent ends its turn. A session finishes what it landed
# (VAN-5035): when the commits this session made and landed name an item
# of the repository's kinds that is still under way with a Done when line
# open, the turn stops once and names each one with its open lines. A
# second stop passes, and an item named once in a session is named again
# only after a new commit for it lands (VAN-3136). Silent outside a mapped repository, without bun,
# when the plugin has no CLI beside it, and when this machine is signed in
# to another hub or to none.
set -u
input="$(tr -d '\n\r')"
# A session paused on its own background work or wake-up is not ending.
printf '%s' "$input" | sh "$(dirname "$0")/paused.sh" && exit 0
case "$input" in
  *'"stop_hook_active": true'* | *'"stop_hook_active":true'*) exit 0 ;;
esac
transcript="$(printf '%s' "$input" | sed -n 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
[ -n "$transcript" ] && [ -f "$transcript" ] || exit 0
dir="${CLAUDE_PROJECT_DIR:-$PWD}"
root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)" || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
resolved="$(sh "$here/pointer.sh" "$root")"
field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
[ "$(field pointer)" = "present" ] || exit 0
hub="$(field hub)"
workspace="$(field workspace)"
kinds="$(printf '%s,%s' "$(field roadmap)" "$(field work)")"
[ -n "$hub" ] && [ -n "$workspace" ] && [ "$kinds" != "," ] || exit 0
command -v bun >/dev/null 2>&1 || exit 0
[ -f "$here/../packages/cli/src/main.ts" ] && [ -d "$here/../node_modules" ] || exit 0
exec bun "$here/../packages/cli/src/main.ts" landed --hub "$hub" --workspace "$workspace" --kinds "$kinds" --repo "$root" --transcript "$transcript" 2>/dev/null
