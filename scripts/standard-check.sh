#!/bin/sh
# Runs when a session starts, and for a repository the session enters
# later (repo-enter.sh), which names it as its one argument. In a repository its estate maps to a hub and
# workspace, it refreshes this machine's copy of the standard that binds
# the workspace, in the user's cache, and says one line: how many lines
# bind here and where the file is, or, when the hub does not answer, how
# old the copy is (VAN-5007), then what is claimed in the repository's
# roadmap and work kinds, so a session plans knowing what is in flight
# (VAN-5023). The plugin's packages are installed first
# when they are not yet, as the MCP server's start does, so the first
# session after an update says its line too. Silent outside a mapped
# repository, without bun, when the install fails, and when this machine
# is signed in to another hub or to none. A repository no map places, whose
# vantage.yaml names a registry, is in the space that holds that registry
# on the hub the session is signed in to, as in a sandbox. An install from the published
# zip runs the same command bundled beside this script (vantage-hooks.js).
set -u
dir="${1:-${CLAUDE_PROJECT_DIR:-$PWD}}"
root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)" || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
resolved="$(sh "$here/pointer.sh" "$root")"
field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
[ "$(field pointer)" = "present" ] || exit 0
hub="$(field hub)"
workspace="$(field workspace)"
registry="$(field decisions)"
# Where no map names the repository's space, as in a sandbox, the space is
# the one that holds the registry its vantage.yaml names, on the session's hub.
if [ -n "$hub" ] && [ -n "$workspace" ]; then
  set -- --hub "$hub" --workspace "$workspace"
elif [ -z "$hub" ] && [ -z "$workspace" ] && [ -n "$registry" ]; then
  set -- --registry "$registry"
else
  exit 0
fi
command -v bun >/dev/null 2>&1 || exit 0
kinds="$(printf '%s,%s' "$(field roadmap)" "$(field work)")"
if [ -f "$here/vantage-hooks.js" ]; then
  exec bun "$here/vantage-hooks.js" standard "$@" --kinds "$kinds" 2>/dev/null
fi
[ -f "$here/../packages/cli/src/main.ts" ] || exit 0
[ -d "$here/../node_modules" ] || (cd "$here/.." && bun install --frozen-lockfile >/dev/null 2>&1) || exit 0
exec bun "$here/../packages/cli/src/main.ts" standard "$@" --kinds "$kinds" 2>/dev/null
