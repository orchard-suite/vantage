#!/bin/sh
# Runs when a session starts, and for a repository the session enters
# later (repo-enter.sh), which names it as its one argument. In a repository its estate maps to a hub and
# workspace, it refreshes this machine's copy of the standard that binds
# the workspace, in the user's cache, and says one line: how many lines
# bind here and where the file is, or, when the hub does not answer, how
# old the copy is (VAN-5007), then what is claimed in the repository's
# roadmap and work kinds, so a session plans knowing what is in flight
# (VAN-5023). It runs with a shell and curl alone (VAN-3167): the hub
# works out the copy and the words (POST /session/standard), and this
# writes them. Silent outside a mapped repository, and when this machine's
# sessions reach another hub or none. A repository no map places, whose
# vantage.yaml names a registry, is in the space that holds that registry
# on the hub the session reaches, as in a sandbox.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
. "$here/hub-lib.sh"
input=""
[ -t 0 ] || input="$(tr -d '\n\r')"
dir="${1:-${CLAUDE_PROJECT_DIR:-$PWD}}"
root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)" || exit 0
resolved="$(sh "$here/pointer.sh" "$root")"
field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
[ "$(field pointer)" = "present" ] || exit 0
wanted="$(field hub)"
workspace="$(field workspace)"
registry="$(field decisions)"
# Where no map names the repository's space, as in a sandbox, the space is
# the one that holds the registry its vantage.yaml names, on the session's hub.
if [ -n "$wanted" ] && [ -n "$workspace" ]; then
  registry=""
elif [ -z "$wanted" ] && [ -z "$workspace" ] && [ -n "$registry" ]; then
  :
else
  exit 0
fi
kinds="$(printf '%s,%s' "$(field roadmap)" "$(field work)")"
run="$(printf '%s' "$input" | vantage_field session_id)"
state=""
if pid="$(vantage_pid)" && state="$(vantage_claim "$pid")"; then
  [ -n "$run" ] || run="$(cat "$state/run" 2>/dev/null || true)"
else
  state=""
fi
vantage_hub "$run" "$state" || exit 0
[ -z "$wanted" ] || [ "${wanted%/}" = "$h_url" ] || exit 0
tmp="$(mktemp -d 2>/dev/null || mktemp -d -t vantage)" || exit 0
trap 'rm -rf "$tmp"' EXIT
copies="${XDG_CACHE_HOME:-$HOME/.cache}/vantage/standards/$(vantage_host "$h_url" | sed 's/[^A-Za-z0-9._@-]/-/g')"

q="dir=$(vantage_uri "$copies")&hub=$(vantage_uri "$h_url")&kinds=$(vantage_uri "$kinds")"
if [ -n "$workspace" ]; then q="$q&workspace=$(vantage_uri "$workspace")"; else q="$q&registry=$(vantage_uri "$registry")"; fi
if vantage_post "/session/standard?$q" "$tmp/answer"; then
  folder="$(vantage_frame folder "$tmp/answer")"
  case "$folder" in '' | . | .. | *[!A-Za-z0-9._@-]*) exit 0 ;; esac
  # The copy is the hub's word whole: a space bound by another scope keeps only its new standard.
  rm -rf "${copies:?}/$folder"
  mkdir -p "$copies/$folder"
  vantage_frames "$tmp/answer" | while IFS= read -r name; do
    case "$name" in
      'file '*) path="${name#file }" ;;
      *) continue ;;
    esac
    case "/$path/" in */../* | */./* | //*) continue ;; esac
    case "$path" in *[!A-Za-z0-9._@/-]*) continue ;; esac
    mkdir -p "$(dirname "$copies/$folder/$path")"
    vantage_frame "$name" "$tmp/answer" > "$copies/$folder/$path"
  done
  vantage_frame line "$tmp/answer"
  exit 0
fi

# The hub did not answer: the copy says how old it is, and never passes as current.
[ -n "$workspace" ] || exit 0
why="$(vantage_why)"
here_copy="$copies/$(printf '%s' "$workspace" | sed 's/[^A-Za-z0-9._@-]/-/g')"
copy="$(find "$here_copy" -type f ! -name .vantage.json 2>/dev/null | head -n 1)"
if [ -z "$copy" ]; then
  printf 'Vantage: the hub at %s did not answer (%s), and no copy of the standard that binds this repository is on this machine yet.\n' "$h_url" "$why"
  exit 0
fi
header() { sed -n "s/^$1: //p" "$copy" | head -n 1; }
address="$(vantage_field address < "$here_copy/.vantage.json")"
held="$(header held | tr -d '"')"
edition="$(header edition)"
lines="$(header lines)"
case "${lines:-0}" in 1) counted='1 line' ;; *) counted="${lines:-0} lines" ;; esac
printf 'Vantage: the hub at %s did not answer (%s), so the copy of %s at %s is not confirmed current: it was fetched %s (edition %s, %s). Read it as stale, and check it with vantage_read held { "%s": "%s" } before a write, a plan, or a recommendation.\n' "$h_url" "$why" "$address" "$copy" "$(vantage_age "$copy")" "${edition:-none}" "$counted" "$address" "$held"
