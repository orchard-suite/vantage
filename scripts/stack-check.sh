#!/bin/sh
# Runs when a session starts, in any folder. It refreshes this machine's
# copy of the person's stack of instructions from the hub it is signed in
# to (ORC-0080 point 7), the layers every conversation the hub opens for
# them reads, and says one line: the version and where the file is, or how
# old the copy is when the hub does not answer. In a repository its estate
# maps to a workspace of that hub, it also refreshes the stack for work in
# that space, which adds the space's domains. Silent without bun, when the
# install fails, when the plugin has no CLI beside it, and when this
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
