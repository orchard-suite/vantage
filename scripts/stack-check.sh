#!/bin/sh
# Runs when a session starts, in any folder, and for a repository the
# session enters later (repo-enter.sh), which names it as its one argument. It refreshes the person's
# stack of instructions from the hub this machine's sessions reach (ORC-0080
# point 7), the layers every conversation the hub opens for them reads, with
# a shell and curl alone (VAN-3167), so a laptop with nothing installed
# hears them. The estate's and the person's go into the user memory file,
# alike for every session: written whole (~/.claude/CLAUDE.md, or the file
# VANTAGE_STACK_INTO names once VANTAGE_MACHINE_FACTS hands the machine's
# facts over, which go on top), else between the hub's marker lines in the
# file another tool still writes. The first time, what the person wrote in
# that file goes to the hub as their own instructions (VAN-5081), and a
# file whose words the hub did not take is left as it is. This session's
# own, its domains and its program, it says here, so they reach this
# session alone. In a repository its estate maps to a workspace of that
# hub, those are the space's (where no map places it, the space that holds
# the registry its vantage.yaml names); elsewhere, every domain the person
# holds and each team space's. Then one line: the version, or how old the
# copy is when the hub does not answer. The hub works it out
# (POST /session/stack). Silent when this machine's sessions reach no hub,
# or the repository maps to another hub.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
. "$here/hub-lib.sh"
input=""
[ -t 0 ] || input="$(tr -d '\n\r')"
dir="${1:-${CLAUDE_PROJECT_DIR:-$PWD}}"
wanted=""
space=""
registry=""
if root="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)"; then
  resolved="$(sh "$here/pointer.sh" "$root")"
  field() { printf '%s\n' "$resolved" | sed -n "s/^$1: //p" | head -1; }
  if [ "$(field pointer)" = "present" ]; then
    if [ -n "$(field hub)" ] && [ -n "$(field workspace)" ]; then
      wanted="$(field hub)"
      space="$(field workspace)"
    elif [ -z "$(field hub)" ] && [ -z "$(field workspace)" ] && [ -n "$(field decisions)" ]; then
      # No map places it, as in a sandbox: its space holds the registry it names.
      registry="$(field decisions)"
    fi
  fi
fi
run="$(printf '%s' "$input" | vantage_field session_id)"
state=""
if pid="$(vantage_pid)" && state="$(vantage_claim "$pid")"; then
  [ -n "$run" ] || run="$(cat "$state/run" 2>/dev/null || true)"
else
  state=""
fi
vantage_hub "$run" "$state" || exit 0
# Another hub's stack is not this machine's to write.
[ -z "$wanted" ] || [ "${wanted%/}" = "$h_url" ] || exit 0

home_path() { case "$1" in '~') printf '%s' "$HOME" ;; '~/'*) printf '%s/%s' "$HOME" "${1#\~/}" ;; *) printf '%s' "$1" ;; esac; }
into="$(home_path "${VANTAGE_STACK_INTO:-$HOME/.claude/CLAUDE.md}")"
facts="$(home_path "${VANTAGE_MACHINE_FACTS:-}")"
whole=1
[ -n "${VANTAGE_STACK_INTO:-}" ] && [ -z "$facts" ] && whole=0
tmp="$(mktemp -d 2>/dev/null || mktemp -d -t vantage)" || exit 0
trap 'rm -rf "$tmp"' EXIT
safe() { printf '%s' "$1" | sed 's/[^a-zA-Z0-9._-]/_/g'; }
cache_of() { printf '%s/vantage/stack/%s/%s.md' "${XDG_CACHE_HOME:-$HOME/.cache}" "$(safe "$(vantage_host "$h_url")")" "$(if [ -n "$1" ]; then safe "$1"; else printf _; fi)"; }

# What the session is handed of its own layers: whole when it fits a hook's words, else where to read it.
handed() {
  [ -s "$1" ] || return 0
  if [ "$(wc -c < "$1" | tr -d ' ')" -le 9001 ]; then
    printf '%s\n\n' "$(cat "$1")"
  else
    printf "This session's own layers of instructions (its domains and its program) are %s characters, more than a session-start hook may hand over. Read %s now, whole: it is part of your instructions, between the organization's and the person's.\n\n" "$(($(wc -c < "$1" | tr -d ' ') - 1))" "$1"
  fi
}

# The person's own words, sent once: a file the plugin did not write whole.
body=""
if [ "$whole" = 1 ] && [ -s "$into" ] && ! head -n 1 "$into" | grep -q '^<!-- Written whole by the Vantage plugin'; then
  b="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  { printf '%s\n%s file\n' "$b" "$b"; cat "$into"; printf '\n%s facts\n' "$b"; [ -z "$facts" ] || [ ! -f "$facts" ] || cat "$facts"; } > "$tmp/body"
  body="$tmp/body"
fi

q="into=$(vantage_uri "$into")&hub=$(vantage_uri "$h_url")"
[ -z "$space" ] || q="$q&space=$(vantage_uri "$space")"
[ -z "$registry" ] || q="$q&registry=$(vantage_uri "$registry")"
if ! vantage_post "/session/stack?$q" "$tmp/answer" "$body"; then
  why="$(vantage_why)"
  cache="$(cache_of "$space")"
  if [ ! -f "$cache" ]; then
    printf 'Your instructions from %s could not be read (%s), and this machine holds no copy.\n' "$h_url" "$why"
  else
    handed "$cache"
    printf "Your instructions from %s could not be read (%s); this session's own are the copy at %s, from %s.\n" "$h_url" "$why" "$cache" "$(vantage_age "$cache")"
  fi
  exit 0
fi

vantage_frame shared "$tmp/answer" > "$tmp/shared"
vantage_frame session "$tmp/answer" > "$tmp/session"
line="$(vantage_frame line "$tmp/answer")"
brought="$(vantage_frame brought "$tmp/answer")"
cache="$(cache_of "$(vantage_frame space "$tmp/answer")")"

# The shared part, into the user memory file.
existed=""
[ -f "$into" ] && existed=1
kept=""
if [ "$whole" = 1 ]; then
  if [ -n "$body" ] && [ "$brought" = failed ]; then
    kept=" $into holds words of yours the hub did not take yet, so it was left as it is; the next session tries again."
  else
    machine=""
    [ -z "$facts" ] || [ ! -f "$facts" ] || machine="$(sed '/[^[:space:]]/,$!d' "$facts")"
    {
      printf '<!-- Written whole by the Vantage plugin from %s at each session start. Change your instructions on your Vantage settings page: an edit here is replaced. -->\n' "$h_url"
      [ -z "$machine" ] || printf '\n%s\n' "$machine"
      if [ -s "$tmp/shared" ]; then printf '\n'; cat "$tmp/shared"; fi
    } > "$tmp/next"
  fi
else
  begin="<!-- vantage stack from $h_url: written by the Vantage plugin at each session start; edit it in the hub -->"
  end="<!-- end of the vantage stack from $h_url -->"
  # The other tool's lines stay as they are; only the hub's block is put back.
  { [ -f "$into" ] && awk -v b="$begin" -v e="$end" '$0 == b { skip = 1; next } skip && $0 == e { skip = 0; next } !skip { print }' "$into"; } | cat -s | sed '/[^[:space:]]/,$!d' > "$tmp/rest"
  {
    [ -s "$tmp/rest" ] && printf '%s\n' "$(cat "$tmp/rest")"
    if [ -s "$tmp/shared" ]; then
      [ -s "$tmp/rest" ] && printf '\n'
      printf '%s\n' "$begin"
      cat "$tmp/shared"
      printf '%s\n' "$end"
    fi
  } > "$tmp/next"
fi
changed=""
if [ -f "$tmp/next" ] && ! cmp -s "$tmp/next" "$into" 2>/dev/null; then
  mkdir -p "$(dirname "$into")"
  [ -f "$into" ] && chmod u+w "$into"
  cat "$tmp/next" > "$into"
  [ -n "$existed" ] && changed=" The estate's or yours changed since this session loaded $into: read that file now; it replaces what was loaded."
fi
# A file written whole is left read-only, so a tool or an editor that would change it is stopped and told.
[ "$whole" = 1 ] && [ -f "$tmp/next" ] && chmod 444 "$into"

mkdir -p "$(dirname "$cache")"
cat "$tmp/session" > "$cache"
handed "$cache"
printf '%s%s%s\n' "$line" "$kept" "$changed"
