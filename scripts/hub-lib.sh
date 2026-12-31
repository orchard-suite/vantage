# Sourced by the session-start hooks (stack-check.sh, standard-check.sh)
# after session-lib.sh. They ask the hub with a shell and curl alone, so a
# laptop with nothing installed hears its instructions (VAN-3167): the hub
# does the work and answers plain text in named pieces (packages/mcp/src/
# frames.ts), which these helpers read.

# The person's own token from their machine's sign-in broker (ORC-0018),
# through Tender, when the estate's Tender names this hub's origin as a
# service; nothing otherwise, so a token never goes to a hub it was not
# made for.
vantage_tender() {
  for v_tender in "$(command -v tender 2>/dev/null || true)" /usr/local/bin/tender "$HOME/.local/bin/tender"; do
    [ -n "$v_tender" ] && [ -x "$v_tender" ] || continue
    v_got="$("$v_tender" token "$1" 2>/dev/null)" || v_got=""
    case "$v_got" in *[!A-Za-z0-9._-]*) v_got="" ;; esac
    printf '%s' "$v_got"
    return 0
  done
}

# The person's own token for the hub at $1, and the one place its order is
# kept: the machine's sign-in broker first, which needs nothing of the person
# and holds no secret on disk, else the login `vantage login` saved
# (~/.config/vantage/hub.json, or under XDG_CONFIG_HOME) when that file names
# this hub. With no hub named, only the saved login can answer.
vantage_own_token() {
  v_own=""
  [ -z "$1" ] || v_own="$(vantage_tender "$1")"
  v_link="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
  if [ -z "$v_own" ] && [ -f "$v_link" ]; then
    v_lurl="$(vantage_field url < "$v_link")"
    if [ -z "$1" ] || [ "${v_lurl%/}" = "${1%/}" ]; then v_own="$(vantage_field token < "$v_link")"; fi
  fi
  printf '%s' "$v_own"
}

# The hub this machine's sessions reach, into h_url, and how a hook signs
# in there, into h_auth (curl config lines; empty when it has no way). The
# hub is the one the plugin's settings name (VANTAGE_HUB_URL), else the one
# `vantage login` saved, else the one this session's connection reached.
# Its sign-in is the token for that hub (VANTAGE_HUB_TOKEN, else the
# person's own, above), else the session's run key with its run ($1), the key the
# session's connection sends as it signs in (mcp-headers.sh), kept in the
# session's folder ($2). Fails when no hub is named at all.
vantage_hub() {
  h_url=""
  h_auth=""
  h_keyed=""
  v_link="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
  v_lurl=""
  [ ! -f "$v_link" ] || v_lurl="$(vantage_field url < "$v_link")"
  if [ -n "${VANTAGE_HUB_URL:-}" ]; then
    h_url="$VANTAGE_HUB_URL"
  elif [ -n "$v_lurl" ]; then
    h_url="$v_lurl"
  elif [ -n "${2:-}" ] && [ -s "$2/hub" ]; then
    h_url="$(cat "$2/hub")"
  fi
  h_url="${h_url%/}"
  case "$h_url" in http://?* | https://?*) ;; *) h_url=""; return 1 ;; esac
  v_token=""
  if [ -n "${VANTAGE_HUB_TOKEN:-}" ] && [ "${VANTAGE_HUB_URL:-}" != "" ] && [ "${VANTAGE_HUB_URL%/}" = "$h_url" ]; then
    v_token="$VANTAGE_HUB_TOKEN"
  else
    v_token="$(vantage_own_token "$h_url")"
  fi
  case "$v_token" in *[!A-Za-z0-9._-]*) v_token="" ;; esac
  v_run=""
  case "${1:-}" in '' | *[!A-Za-z0-9._:-]*) ;; *) v_run="$1" ;; esac
  # The run goes with a token too, so the hub knows which session its instructions reached.
  if [ -n "$v_token" ]; then
    h_auth="header = \"authorization: Bearer $v_token\""
    [ -z "$v_run" ] || h_auth="$h_auth
header = \"x-vantage-run: $v_run\""
    return 0
  fi
  [ -n "$v_run" ] || return 0
  [ -n "${2:-}" ] && vantage_key "$2" || return 0
  v_key="$(cat "$2/key")"
  case "$v_key" in *[!A-Za-z0-9._:-]*) return 0 ;; esac
  h_auth="header = \"authorization: Bearer vrk_$v_key\"
header = \"x-vantage-run: $1\""
  h_keyed=1
}

# Every byte of a value percent-encoded, for a query.
vantage_uri() {
  printf '%s' "$1" | od -An -tx1 -v | tr -d ' \n' | sed 's/../%&/g'
}

# Posts to a hub route ($1, with its query) and keeps the answer in a file
# ($2), sending a file as the body when one is named ($3). The answer's
# status goes to h_code: 000 when the hub did not answer. A run key the
# session's connection has not sent yet is tied the moment it does, so a
# refusal with one is asked again for a few seconds.
vantage_post() {
  h_code=000
  command -v curl >/dev/null 2>&1 || return 1
  v_try=0
  while :; do
    if [ -n "${3:-}" ]; then
      h_code="$(printf '%s\n' "$h_auth" | curl -sS -m 4 -K - -X POST -H 'content-type: text/plain; charset=utf-8' --data-binary "@$3" -o "$2" -w '%{http_code}' "$h_url/api/v1$1" 2>/dev/null)" || true
    else
      h_code="$(printf '%s\n' "$h_auth" | curl -sS -m 4 -K - -X POST -H 'content-type: text/plain; charset=utf-8' --data-binary '' -o "$2" -w '%{http_code}' "$h_url/api/v1$1" 2>/dev/null)" || true
    fi
    case "$h_code" in '' | *[!0-9]*) h_code=000 ;; esac
    [ "$h_code" = 200 ] && return 0
    [ "$h_code" = 401 ] && [ -n "$h_keyed" ] && [ "$v_try" -lt 5 ] || return 1
    v_try=$((v_try + 1))
    sleep 1
  done
}

# Why a post failed, in a few words.
vantage_why() {
  if [ "$h_code" = 000 ]; then printf 'no answer'; else printf 'HTTP %s' "$h_code"; fi
}

# One named piece of an answer ($2), byte for byte.
vantage_frame() {
  awk -v want="$1" 'NR == 1 { b = $0; next } index($0, b " ") == 1 { on = (substr($0, length(b) + 2) == want); next } on { print }' "$2"
}

# The names of an answer's pieces, one to a line.
vantage_frames() {
  awk 'NR == 1 { b = $0; next } index($0, b " ") == 1 { print substr($0, length(b) + 2) }' "$1"
}

# A hub's host, for a folder of its copies: its address without the scheme or a path.
vantage_host() {
  printf '%s' "$1" | sed -E 's#^[a-z]+://##; s#/.*$##'
}

# How long ago a file was written, in the largest whole unit.
vantage_age() {
  # GNU stat first: on Linux, BSD's -f asks for the file system and still succeeds.
  v_at="$(stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null)"
  case "$v_at" in '' | *[!0-9]*) v_at="$(date +%s)" ;; esac
  v_min=$((($(date +%s) - v_at) / 60))
  [ "$v_min" -ge 0 ] || v_min=0
  if [ "$v_min" -lt 1 ]; then printf 'just now'; return; fi
  if [ "$v_min" -lt 60 ]; then v_n=$v_min; v_u=minute
  elif [ "$v_min" -lt 2880 ]; then v_n=$((v_min / 60)); v_u=hour
  else v_n=$((v_min / 1440)); v_u=day; fi
  if [ "$v_n" = 1 ]; then printf '1 %s ago' "$v_u"; else printf '%s %ss ago' "$v_n" "$v_u"; fi
}

# Where a repository's work belongs ($1 is its root), as its pointer says:
# at_hub and at_space where the estate maps it, with a vantage.yaml of its
# own or none, else at_registry, the registry its vantage.yaml names, whose
# space the hub answers (as in a sandbox, which no map reaches). All three
# are empty for any other folder, and for a repository that declined.
# at_say answers any other key the pointer holds.
vantage_place() {
  at_hub=""
  at_space=""
  at_registry=""
  v_at="$(sh "$here/pointer.sh" "$1")"
  at_say() { printf '%s\n' "$v_at" | sed -n "s/^$1: //p" | head -1; }
  [ "$(at_say pointer)" != "declined" ] || return 0
  at_hub="$(at_say hub)"
  at_space="$(at_say workspace)"
  if [ -n "$at_hub" ] && [ -n "$at_space" ]; then return 0; fi
  [ -n "$at_hub" ] || [ -n "$at_space" ] || at_registry="$(at_say decisions)"
  at_hub=""
  at_space=""
}

# This machine's copy of the instructions of a space ($1; none for the ones read in no space).
vantage_copy() {
  v_safe() { printf '%s' "$1" | sed 's/[^a-zA-Z0-9._-]/_/g'; }
  printf '%s/vantage/stack/%s/%s.md' "${XDG_CACHE_HOME:-$HOME/.cache}" "$(v_safe "$(vantage_host "$h_url")")" "$(if [ -n "$1" ]; then v_safe "$1"; else printf _; fi)"
}

# What a context is handed of a file of instructions ($1): whole when it
# fits a hook's words, else where to read it. Claude Code cuts one hook's
# words at 10,000 characters, and no setting raises it.
vantage_handed() {
  [ -s "$1" ] || return 0
  v_long="$(wc -c < "$1" | tr -d ' ')"
  if [ "$v_long" -le 9001 ]; then
    printf '%s\n\n' "$(cat "$1")"
  else
    printf "The instructions of where you work are %s characters, more than a hook may hand over. Read %s now, whole, before your next step: they come after the organization's and the ones handed out with your tools, and before the person's.\n\n" "$((v_long - 1))" "$1"
  fi
}

# The user memory file the runtime loads in every folder, and the file the plugin writes the person's stack into.
vantage_memory() { printf '%s/CLAUDE.md' "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; }
vantage_path() { case "$1" in '~') printf '%s' "$HOME" ;; '~/'*) printf '%s/%s' "$HOME" "${1#\~/}" ;; *) printf '%s' "$1" ;; esac; }
vantage_into() { vantage_path "${VANTAGE_STACK_INTO:-$(vantage_memory)}"; }
