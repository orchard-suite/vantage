#!/bin/sh
# Runs when a session starts, in any folder, and for a repository the
# session enters later (repo-enter.sh), which names it as its one argument. It refreshes the person's
# stack of instructions from the hub this machine is signed in to (ORC-0080
# point 7), the layers every conversation the hub opens for them reads. The
# estate's and the person's go into the user memory file, alike for every
# session; this session's own, its domains and its program, it says here,
# so they reach this session alone. In a repository its estate maps to a
# workspace of that hub, those are the space's (where no map places it,
# the space that holds the registry its vantage.yaml names); elsewhere, every domain the
# person holds and each team space's. Then one line: the version, or how
# old the copy is when the hub does not answer. An install from the
# published zip runs the same command bundled beside this script
# (vantage-hooks.js); a checkout runs its CLI. Silent without bun, when the
# install fails, and when this machine is signed in to no hub.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
command -v bun >/dev/null 2>&1 || exit 0
if [ -f "$here/vantage-hooks.js" ]; then
  run() { bun "$here/vantage-hooks.js" "$@"; }
else
  [ -f "$here/../packages/cli/src/main.ts" ] || exit 0
  [ -d "$here/../node_modules" ] || (cd "$here/.." && bun install --frozen-lockfile >/dev/null 2>&1) || exit 0
  run() { bun "$here/../packages/cli/src/main.ts" "$@"; }
fi
dir="${1:-${CLAUDE_PROJECT_DIR:-$PWD}}"
set --
if root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)"; then
  resolved="$(sh "$here/pointer.sh" "$root")"
  field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
  if [ "$(field pointer)" = "present" ]; then
    if [ -n "$(field hub)" ] && [ -n "$(field workspace)" ]; then
      set -- --hub "$(field hub)" --space "$(field workspace)"
    elif [ -z "$(field hub)" ] && [ -z "$(field workspace)" ] && [ -n "$(field decisions)" ]; then
      # No map places it, as in a sandbox: its space holds the registry it names.
      set -- --registry "$(field decisions)"
    fi
  fi
fi
run stack "$@" 2>/dev/null
