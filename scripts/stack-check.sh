#!/bin/sh
# Runs when a session starts, in any folder: opened, gone on with, cleared,
# or compacted. It refreshes the person's stack of instructions from the hub
# this machine's sessions reach (ORC-0080 point 7), the same layers every
# conversation the hub opens for them reads, with a shell and curl alone
# (VAN-3167), so a laptop with nothing installed hears them.
#
# All of who the person is goes into the user memory file, alike for every
# session: the organization's layer, the persona, the layers handed out with
# their tools, and their own words. Claude Code loads that file whole in
# every folder, and hands it to a subagent. It is written whole
# (~/.claude/CLAUDE.md, or the file VANTAGE_STACK_INTO names once
# VANTAGE_MACHINE_FACTS hands the machine's facts over, which go on top),
# else between the hub's marker lines in the file another tool still writes.
# The first time, what the person wrote in that file goes to the hub as
# their own instructions (VAN-5081), and a file whose words the hub did not
# take is left as it is. A session whose runtime loads another file is told.
#
# Where the session works, it says here, so it reaches this session alone:
# the instructions of the space its conversation on the hub is in (told by
# its own id, or by its desktop app's thread), else of the space its estate
# maps the repository to (where no map places it, the space that holds the
# registry its vantage.yaml names), and none in no space. A space the work goes to later is said then
# (repo-enter.sh, and the hub's own tool answers). Then one line: the
# version, or how old the copy is when the hub does not answer. The hub
# works it out (POST /session/stack).
#
# A session whose stack was handed to it whole as it opened
# (VANTAGE_STACK_HANDED) hears and writes nothing here: the hub is told what
# it holds, and that a compaction took the rest. Silent when this machine's
# sessions reach no hub, or the repository maps to another hub.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
. "$here/hub-lib.sh"
input=""
[ -t 0 ] || input="$(tr -d '\n\r')"
root="$(git -C "${CLAUDE_PROJECT_DIR:-$PWD}" rev-parse --show-toplevel 2>/dev/null)" || root=""
at_hub="" at_space="" at_registry=""
[ -z "$root" ] || vantage_place "$root"
space="$at_space"
run="$(printf '%s' "$input" | vantage_field session_id)"
source="$(printf '%s' "$input" | vantage_field source)"
case "$source" in startup | resume | clear | compact) ;; *) source="" ;; esac
state="" thread=""
if pid="$(vantage_pid)" && state="$(vantage_claim "$pid")"; then
  [ -n "$run" ] || run="$(cat "$state/run" 2>/dev/null || true)"
  # What the conversation heard of the repositories it entered went with its context.
  case "$source" in clear | compact) rm -f "$state/entered" ;; esac
  thread="$(vantage_thread "$pid")"
else
  state=""
fi
vantage_hub "$run" "$state" || exit 0
# Another hub's stack is not this machine's to write.
[ -z "$at_hub" ] || [ "${at_hub%/}" = "$h_url" ] || exit 0

tmp="$(mktemp -d 2>/dev/null || mktemp -d -t vantage)" || exit 0
trap 'rm -rf "$tmp"' EXIT
into="$(vantage_into)"
q="into=$(vantage_uri "$into")&hub=$(vantage_uri "$h_url")"
machine="$(vantage_machine)"
[ -z "$machine" ] || q="$q&machine=$(vantage_uri "$machine")"
[ -z "$source" ] || q="$q&source=$source"
[ -z "$space" ] || q="$q&space=$(vantage_uri "$space")"
[ -z "$thread" ] || q="$q&thread=$(vantage_uri "$thread")"
[ -z "$at_registry" ] || q="$q&registry=$(vantage_uri "$at_registry")"
if [ -n "${VANTAGE_STACK_HANDED:-}" ]; then
  vantage_post "/session/stack?$q" "$tmp/answer"
  exit 0
fi

facts="$(vantage_path "${VANTAGE_MACHINE_FACTS:-}")"
whole=1
[ -n "${VANTAGE_STACK_INTO:-}" ] && [ -z "$facts" ] && whole=0

# The runtime loads one file in every folder: said when that is neither the file written here nor a link to it.
memory="$(vantage_memory)"
real() { realpath "$1" 2>/dev/null || printf '%s' "$1"; }
loads() {
  [ "$into" = "$memory" ] && return 0
  [ -e "$memory" ] || return 1
  [ "$(real "$memory")" = "$(real "$into")" ] || head -n 1 "$memory" | grep -q '^<!-- Written whole by the Vantage plugin'
}
unread() {
  loads && return 0
  if [ -e "$memory" ]; then
    u_is="is another file"
    u_do="move what they keep in $memory into their Vantage instructions, then link it: ln -sf $into $memory"
  else
    u_is="is not there"
    u_do="link it: ln -s $into $memory"
  fi
  printf 'Warning: your instructions are written to %s, but %s, the one file Claude Code loads in every folder and hands to subagents, %s. A session in a repository with a CLAUDE.md of its own may open with none of them. Read %s now, and tell the person to %s\n' "$into" "$memory" "$u_is" "$into" "$u_do"
}

# The person's own words, sent once: a file the plugin did not write whole.
body=""
if [ "$whole" = 1 ] && [ -s "$into" ] && ! head -n 1 "$into" | grep -q '^<!-- Written whole by the Vantage plugin'; then
  b="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  { printf '%s\n%s file\n' "$b" "$b"; cat "$into"; printf '\n%s facts\n' "$b"; [ -z "$facts" ] || [ ! -f "$facts" ] || cat "$facts"; } > "$tmp/body"
  body="$tmp/body"
fi

if ! vantage_post "/session/stack?$q" "$tmp/answer" "$body"; then
  why="$(vantage_why)"
  cache="$(vantage_copy "$space")"
  if [ -f "$cache" ]; then
    vantage_handed "$cache"
    printf "Your instructions from %s could not be read (%s): they are this machine's copy, from %s, in %s%s.\n" "$h_url" "$why" "$(vantage_age "$cache")" "$into" "$([ ! -s "$cache" ] || printf ', and those of where you work are above')"
  else
    printf 'Your instructions from %s could not be read (%s), and this machine holds no copy.\n' "$h_url" "$why"
  fi
  unread
  exit 0
fi

vantage_frame shared "$tmp/answer" > "$tmp/shared"
vantage_frame session "$tmp/answer" > "$tmp/session"
line="$(vantage_frame line "$tmp/answer")"
brought="$(vantage_frame brought "$tmp/answer")"
# The hub sent this session its whole stack with its start, and says so where the session itself could not.
[ -n "$line" ] || exit 0
cache="$(vantage_copy "$(vantage_frame space "$tmp/answer")")"

# Who the person is, into the user memory file.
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
  if ! loads; then :
  elif [ -n "$existed" ]; then changed=" They changed since this session loaded $into: read that file now; it replaces what was loaded."
  else changed=" This session opened before $into was there: read that file now."; fi
fi
# A file written whole is left read-only, so a tool or an editor that would change it is stopped and told.
[ "$whole" = 1 ] && [ -f "$tmp/next" ] && chmod 444 "$into"

# A session gone on with holds what it heard, and the copy it left stays.
if [ -s "$tmp/session" ] || [ "$source" != resume ]; then
  mkdir -p "$(dirname "$cache")"
  cat "$tmp/session" > "$cache"
  vantage_handed "$cache"
fi
printf '%s%s%s\n' "$line" "$kept" "$changed"
unread
