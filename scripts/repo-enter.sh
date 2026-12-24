#!/bin/sh
# Runs after a tool call. When the call reached into a git repository the
# session did not start in, and the estate maps that repository to another
# space of this machine's hub, it says once what binds the work there, as
# a session's start says for its own: that space's domains and program
# (stack-check.sh) and its standard (standard-check.sh). So one
# conversation carries a job across every repository it touches
# (VAN-0022), and hears each one's rules as it enters, as a new session
# there would. The repository's own AGENTS.md the runtime loads itself.
# Silent for the session's own repository and space, for one already
# said, outside a repository, and wherever the two checks are silent. A
# shell and its standard tools are all it needs (VAN-3167).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
input="$(tr -d '\n\r')"
at=""
for key in file_path notebook_path path cwd; do
  at="$(printf '%s' "$input" | vantage_field "$key")"
  [ -n "$at" ] && break
done
[ -n "$at" ] || exit 0
# The nearest folder that is there: a file, or a path a call is about to make.
while [ ! -d "$at" ] && [ "$at" != "/" ] && [ "$at" != "." ]; do at="$(dirname "$at")"; done
root="$(git -C "$at" rev-parse --show-toplevel 2>/dev/null)" || exit 0
own="$(git -C "${CLAUDE_PROJECT_DIR:-$PWD}" rev-parse --show-toplevel 2>/dev/null || true)"
[ "$root" = "$own" ] && exit 0
pid="$(vantage_pid)" || exit 0
state="$(vantage_claim "$pid")" || exit 0
grep -qxF "$root" "$state/entered" 2>/dev/null && exit 0
printf '%s\n' "$root" >> "$state/entered"
field() { printf '%s\n' "$1" | sed -n "s/^$2: //p" | head -1; }
# A repository's space, as the map names it, else the registry its
# vantage.yaml names, whose space the hub answers (as in a sandbox).
place() { p="$(sh "$here/pointer.sh" "$1")"; [ "$(field "$p" pointer)" = "present" ] || return 0; w="$(field "$p" workspace)"; r="$(field "$p" decisions)"; if [ -n "$w" ]; then printf '%s' "$w"; elif [ -n "$r" ]; then printf 'registry %s' "$r"; fi; }
space="$(place "$root")"
[ -n "$space" ] || exit 0
# The session's own space was said when it started.
if [ -n "$own" ]; then
  [ "$(place "$own")" = "$space" ] && exit 0
fi
grep -qxF "space:$space" "$state/entered" 2>/dev/null && exit 0
printf 'space:%s\n' "$space" >> "$state/entered"
said="$(sh "$here/stack-check.sh" "$root"; sh "$here/standard-check.sh" "$root")"
[ -n "$said" ] || exit 0
case "$space" in registry\ *) inside="the space that holds the decision ${space}" ;; *) inside="the space $space" ;; esac
said="You are now working in $root, in $inside. What binds your work there, as a session started there would hear it:

$said"
# The words as one JSON string: backslashes, quotes, tabs, and returns escaped, lines joined by \n, other control characters dropped.
json="$(printf '%s' "$said" | tr -d '\000-\010\013\014\016-\037' | awk 'BEGIN { ORS = "" } { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\t/, "\\t"); gsub(/\r/, "\\r"); if (NR > 1) printf "\\n"; printf "%s", $0 }')"
printf '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"%s"}}' "$json"
