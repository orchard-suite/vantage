#!/bin/sh
# Selects the command: web (default), worker, migrate, or scenario for the
# hub, or connector run <id> for a connector runner outside the hub.
set -eu
[ $# -gt 0 ] || set -- web
cmd="$1"
case "$cmd" in
  web|worker|migrate|scenario) exec bun packages/hub/src/main.ts "$@" ;;
  connector) exec bun packages/cli/src/main.ts "$@" ;;
  *) echo "unknown command: $cmd (expected web, worker, migrate, scenario, or connector)" >&2; exit 1 ;;
esac
