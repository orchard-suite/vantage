#!/bin/sh
# Runs when an agent ends its turn, and does nothing outside an eval run.
# A hook here can send a turn back, and then the person reads two replies,
# while an eval's grader of the last message reads only the second. When
# the eval judge names a file in EVAL_REPLY, every reply of the run is kept
# there, in order, so a grader reads what the person read. Silent without
# bun.
[ -n "${EVAL_REPLY:-}" ] || exit 0
command -v bun >/dev/null 2>&1 || exit 0
here="$(cd "$(dirname "$0")" && pwd)"
exec bun "$here/eval-reply.ts"
