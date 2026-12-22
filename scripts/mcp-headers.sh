#!/bin/sh
# Prints the headers Claude Code adds for a hub's /mcp.
#
# The machine's listener key (ORC-1027): made once for each hub in the
# person's config folder, and sent on every connection so the hub ties it
# to the person who signed in. The listener beats with it.
#
# The session's run and its key (VAN-3167): Claude Code tells a hook its
# session and tells this helper nothing, so the session's first hook keeps
# the run in a folder for its Claude process and this helper reads it
# there. The key is made by whichever comes first, and this helper always
# sends it. On a new or resumed session the helper comes first, by a time
# no wait can bound, so it never waits: it sends the key alone, and the hub
# ties this connection to the session once the session's hooks report with
# the same key. The key also lets those hooks report with no token. With no
# process it can find, it sends neither, and the hub names the connection.
#
# The token `vantage login` saved in the hub link file
# (~/.config/vantage/hub.json, or under XDG_CONFIG_HOME), when that file
# names this server's hub, else the person's token from Tender (below).
# Otherwise it prints no Authorization, so Claude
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
# The person's own token from their machine's sign-in broker (ORC-0018),
# through Tender, when the estate's Tender names this hub's origin as a
# service. A hub the estate does not name gets nothing, so a token never
# goes to a hub it was not made for.
if [ -z "$token" ] && [ -n "$server" ]; then
  origin="${server%/}"
  origin="${origin%/mcp}"
  for tender in "$(command -v tender 2>/dev/null || true)" /usr/local/bin/tender "$HOME/.local/bin/tender"; do
    [ -n "$tender" ] && [ -x "$tender" ] || continue
    token=$("$tender" token "$origin" 2>/dev/null) || token=""
    break
  done
  case "$token" in *[!A-Za-z0-9._-]*) token="" ;; esac
fi
run=""
key=""
if pid="$(vantage_pid)" && dir="$(vantage_claim "$pid")" && vantage_key "$dir"; then
  key="$(cat "$dir/key")"
  run="$(cat "$dir/run" 2>/dev/null || true)"
  case "$key" in *[!A-Za-z0-9._:-]*) key="" ;; esac
  case "$run" in *[!A-Za-z0-9._:-]*) run="" ;; esac
  # Where the session's hooks send their report: the hub this connection reaches.
  [ -z "$key" ] || [ -z "$server" ] || (umask 077 && printf '%s' "${server%/mcp}" > "$dir/hub")
fi
# The machine's listener key for this hub (ORC-1027): the hub ties it to the person this connection signs in as.
hub="${server%/}"
listener="$(vantage_listener_key "${hub%/mcp}" 2>/dev/null)" || listener=""
case "$listener" in *[!A-Za-z0-9_-]*) listener="" ;; esac
out=""
[ -z "$token" ] || out="\"Authorization\":\"Bearer $token\""
[ -z "$key" ] || [ -z "$run" ] || out="${out:+$out,}\"x-vantage-run\":\"$run\""
[ -z "$key" ] || out="${out:+$out,}\"x-vantage-run-key\":\"$key\""
[ -z "$listener" ] || out="${out:+$out,}\"x-vantage-listener-key\":\"$listener\""
printf '{%s}\n' "$out"
