#!/bin/sh
# Reads a Stop hook's input on stdin. Exits 0 when the session is only
# paused: the host names background work still in flight, or a wake-up it
# scheduled, and will resume the session itself when either comes due. A
# check that sends a turn back stays silent then, so a session waiting on
# its own jobs is never made to poll for them. Exits 1 otherwise.
set -u
input="$(tr -d '\n\r')"
case "$input" in
  *'"background_tasks"'*) printf '%s' "$input" | grep -Eq '"background_tasks"[[:space:]]*:[[:space:]]*\[[[:space:]]*\{' && exit 0 ;;
esac
case "$input" in
  *'"session_crons"'*) printf '%s' "$input" | grep -Eq '"session_crons"[[:space:]]*:[[:space:]]*\[[[:space:]]*\{' && exit 0 ;;
esac
exit 1
