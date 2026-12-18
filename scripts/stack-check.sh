#!/bin/sh
# Runs when a session starts, in any folder. It refreshes the person's
# stack of instructions from the hub this machine is signed in to (ORC-0080
# point 7), the layers every conversation the hub opens for them reads. The
# estate's and the person's go into the user memory file, alike for every
# session; this session's own, its domains and its program, it says here,
# so they reach this session alone. In a repository its estate maps to a
# workspace of that hub, those are the space's; elsewhere, every domain the
# person holds and each team space's. Then one line: the version, or how
# old the copy is when the hub does not answer. Silent without bun, when
# the install fails, when the plugin has no CLI beside it, and when this
# machine is signed in to no hub.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
command -v bun >/dev/null 2>&1 || exit 0
[ -f "$here/../packages/cli/src/main.ts" ] || exit 0
[ -d "$here/../node_modules" ] || (cd "$here/.." && bun install --frozen-lockfile >/dev/null 2>&1) || exit 0
dir="${CLAUDE_PROJECT_DIR:-$PWD}"
space=""
if root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)"; then
  resolved="$(sh "$here/pointer.sh" "$root")"
  field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
  [ "$(field pointer)" = "present" ] && [ -n "$(field hub)" ] && space="$(field workspace)" && hub="$(field hub)"
fi
if [ -n "$space" ]; then
  exec bun "$here/../packages/cli/src/main.ts" stack --hub "$hub" --space "$space" 2>/dev/null
fi
exec bun "$here/../packages/cli/src/main.ts" stack 2>/dev/null
