#!/bin/sh
# A subagent is a context of its own. A general one loads the user memory
# file, so it holds who its person is; none hears what its session's hooks
# said, and Explore and Plan load no user file at all.
#   start  SubagentStart: hands it the instructions of each space its
#          session is working in (POST /session/where), and tells one that
#          loads no user file where the rest is.
#   stop   SubagentStop: tells the hub it ended, so what it alone heard is
#          said to its session when the work comes back there.
# Silent when this machine's sessions reach no hub. A shell and curl are all
# it needs (VAN-3167).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
. "$here/hub-lib.sh"
input="$(tr -d '\n\r')"
agent="$(printf '%s' "$input" | vantage_first agent_id)"
case "$agent" in '' | *[!A-Za-z0-9._-]*) exit 0 ;; esac
pid="$(vantage_pid)" && state="$(vantage_claim "$pid")" || exit 0
run="$(printf '%s' "$input" | vantage_first session_id)"
[ -n "$run" ] || run="$(cat "$state/run" 2>/dev/null || true)"
[ -n "$run" ] && vantage_hub "$run" "$state" || exit 0
tmp="$(mktemp -d 2>/dev/null || mktemp -d -t vantage)" || exit 0
trap 'rm -rf "$tmp"' EXIT
q="agent=$(vantage_uri "$agent")"

if [ "${1:-}" = stop ]; then
  began="$(cat "$state/agent.$agent" 2>/dev/null)"
  case "$began" in '' | *[!0-9]*) began="$(date +%s)" ;; esac
  rm -f "$state/agent.$agent" "$state/agent.$agent.md" "$state/entered.$agent"
  vantage_post "/session/where?$q&left=$began" "$tmp/answer"
  exit 0
fi

date +%s > "$state/agent.$agent"
said=""
if vantage_post "/session/where?$q&holds=1" "$tmp/answer"; then
  vantage_frame where "$tmp/answer" > "$tmp/where"
  if [ -s "$tmp/where" ]; then
    cat "$tmp/where" > "$state/agent.$agent.md"
    said="$(vantage_handed "$state/agent.$agent.md")"
  fi
fi
case "$(printf '%s' "$input" | vantage_first agent_type)" in
  Explore | Plan)
    into="$(vantage_into)"
    if [ -z "${VANTAGE_STACK_HANDED:-}" ] && [ -f "$into" ]; then
      said="$said${said:+

}The rest of the instructions your session works under, the organization's and the person's, are in $into: read it before you advise, choose, or write words a person will read."
    fi
    ;;
esac
[ -n "$said" ] || exit 0
vantage_adds SubagentStart "$said"
