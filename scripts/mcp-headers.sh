#!/bin/sh
# Prints the headers Claude Code adds for a hub's /mcp: the token `vantage
# login` saved in the hub link file (~/.config/vantage/hub.json, or under
# XDG_CONFIG_HOME), when that file names this server's hub. Otherwise it
# prints no Authorization, so Claude Code signs the person in through the hub
# (OAuth); a static Authorization header, even an empty one, would turn that
# sign-in off. VANTAGE_HUB_TOKEN and the plugin's hub_token setting never
# reach this script: Claude Code keeps token-named variables and settings out
# of it, and sends them in the static x-vantage-token header instead.
set -eu
file="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
server="${CLAUDE_CODE_MCP_SERVER_URL:-}"
token=""
if [ -f "$file" ]; then
  hub=$(sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -1)
  if [ -z "$server" ] || [ "${hub%/}/mcp" = "${server%/}" ]; then
    token=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -1)
  fi
fi
if [ -z "$token" ]; then
  echo '{}'
  exit 0
fi
printf '{"Authorization":"Bearer %s"}\n' "$token"
