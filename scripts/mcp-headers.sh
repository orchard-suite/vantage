#!/bin/sh
# Prints the headers Claude Code adds for a hub's /mcp.
#
# The session's run and its key (VAN-3167): Claude Code tells a hook its
# session and tells this helper nothing, so the session's first hook keeps
# the run in a folder for its Claude process and this helper reads it
# there. On a new session the helper runs first, so it waits a moment,
# once. With a run, every call names the session as its run, and the key
# lets the session's hooks report on that run with no token. With none (a
# process it cannot find, hooks turned off), it sends neither, and the hub
# names the connection.
#
# The token `vantage login` saved in the hub link file
# (~/.config/vantage/hub.json, or under XDG_CONFIG_HOME), when that file
# names this server's hub. Otherwise it prints no Authorization, so Claude
# Code signs the person in through the hub (OAuth); a static Authorization
# header, even an empty one, would turn that sign-in off. VANTAGE_HUB_TOKEN
# and the plugin's hub_token setting never reach this script: Claude Code
# keeps token-named variables and settings out of it, and sends them in
# the static x-vantage-token header instead.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
file="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
server="${CLAUDE_CODE_MCP_SERVER_URL:-}"
token=""
if [ -f "$file" ]; then
  hub=$(sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -1)
  if [ -z "$server" ] || [ "${hub%/}/mcp" = "${server%/}" ]; then
    token=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -1)
  fi
fi
run=""
key=""
if pid="$(vantage_pid)" && dir="$(vantage_claim "$pid")"; then
  if [ ! -s "$dir/run" ] && [ ! -e "$dir/asked" ]; then
    : > "$dir/asked"
    i=0
    while [ ! -s "$dir/run" ] && [ "$i" -lt 30 ]; do
      sleep 0.1 2>/dev/null || { sleep 1; i=$((i + 9)); }
      i=$((i + 1))
    done
  fi
  if [ -s "$dir/run" ] && [ -s "$dir/key" ]; then
    run="$(cat "$dir/run")"
    key="$(cat "$dir/key")"
    case "$run$key" in *[!A-Za-z0-9._:-]*) run="" ;; esac
    # Where the session's hooks send their report: the hub this connection reaches.
    [ -z "$run" ] || [ -z "$server" ] || (umask 077 && printf '%s' "${server%/mcp}" > "$dir/hub")
  fi
fi
out=""
[ -z "$token" ] || out="\"Authorization\":\"Bearer $token\""
[ -z "$run" ] || out="${out:+$out,}\"x-vantage-run\":\"$run\",\"x-vantage-run-key\":\"$key\""
printf '{%s}\n' "$out"
