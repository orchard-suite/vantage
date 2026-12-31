#!/bin/sh
# Runs after a tool call. When the call reached into a git repository the
# session did not start in, and the estate maps that repository to another
# space of this machine's hub, it says once what binds the work there: that
# space's instructions, and its area's (POST /session/where), and its
# standard (standard-check.sh). So one conversation carries a job across
# every repository it touches (VAN-0022), and hears each one's rules as it
# enters. The hub says a space's instructions once in a conversation,
# whether a repository or one of its own tools brought them, and again after
# a compaction, when stack-check.sh clears what this keeps. A subagent is a
# context of its own, and hears each for itself. The repository's own
# AGENTS.md the runtime loads itself. Silent for the session's own
# repository and space, for one already said, outside a repository, and
# where the hub and the standard are silent. A shell and its standard tools
# are all it needs (VAN-3167).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
. "$here/hub-lib.sh"
input="$(tr -d '\n\r')"
# What was asked, never what a tool answered: its words may name any path.
call="${input%%\"tool_response\"*}"
agent="$(printf '%s' "$call" | vantage_first agent_id)"
case "$agent" in *[!A-Za-z0-9._-]*) agent="" ;; esac
own="$(git -C "${CLAUDE_PROJECT_DIR:-$PWD}" rev-parse --show-toplevel 2>/dev/null || true)"

# The paths the call names: a tool's own argument, the folders a shell command moves to, else the folder it ran in.
paths() {
  for key in file_path notebook_path path; do
    p_at="$(printf '%s' "$call" | vantage_field "$key")"
    [ -z "$p_at" ] || { printf '%s\n' "$p_at"; return; }
  done
  printf '%s' "$call" | grep -oE '(^|[^A-Za-z0-9_-])(cd|-C) +[\\"'"'"']*[~/][^ ;&|)"'"'"'\\]*' | sed -E 's/^.*(cd|-C) +[^~\/]*//' | head -5
  printf '%s' "$call" | vantage_first cwd
}
roots="$(paths | awk 'NF && !seen[$0]++' | while IFS= read -r at; do
  at="$(vantage_path "$at")"
  # The nearest folder that is there: a file, or a path a call is about to make.
  while [ ! -d "$at" ] && [ "$at" != "/" ] && [ "$at" != "." ]; do at="$(dirname "$at")"; done
  git -C "$at" rev-parse --show-toplevel 2>/dev/null
done | awk '!seen[$0]++')"
[ -n "$roots" ] && [ "$roots" != "$own" ] || exit 0
pid="$(vantage_pid)" || exit 0
state="$(vantage_claim "$pid")" || exit 0
entered="$state/entered${agent:+.$agent}"
run="$(printf '%s' "$call" | vantage_first session_id)"
[ -n "$run" ] || run="$(cat "$state/run" 2>/dev/null || true)"

own_place=""
# A repository's space, as the map names it, else by the registry its vantage.yaml names.
place() { vantage_place "$1"; if [ -n "$at_space" ]; then p_place="$at_space"; elif [ -n "$at_registry" ]; then p_place="registry $at_registry"; else p_place=""; fi; }

# What binds the work in one repository, or nothing where it was said.
enter() {
  [ "$1" != "$own" ] || return 0
  grep -qxF "$1" "$entered" 2>/dev/null && return 0
  printf '%s\n' "$1" >> "$entered"
  if [ -n "$own" ] && [ -z "$own_place" ]; then place "$own"; own_place="${p_place:-none}"; fi
  place "$1"
  # The session's own space was said when it started.
  [ -n "$p_place" ] && [ "$p_place" != "$own_place" ] || return 0
  grep -qxF "space:$p_place" "$entered" 2>/dev/null && return 0
  printf 'space:%s\n' "$p_place" >> "$entered"
  vantage_hub "$run" "$state" || return 0
  [ -z "$at_hub" ] || [ "${at_hub%/}" = "$h_url" ] || return 0
  if [ -n "$at_space" ]; then q="space=$(vantage_uri "$at_space")"; inside="the space $at_space"
  else q="registry=$(vantage_uri "$at_registry")"; inside="the space that holds the decision registry $at_registry"; fi
  [ -z "$agent" ] || q="$q&agent=$(vantage_uri "$agent")"
  copy="$(vantage_copy "$p_place")"
  tmp="$(mktemp -d 2>/dev/null || mktemp -d -t vantage)" || return 0
  if vantage_post "/session/where?$q" "$tmp/answer"; then
    vantage_frame where "$tmp/answer" > "$tmp/where"
    if [ -s "$tmp/where" ]; then
      mkdir -p "$(dirname "$copy")"
      cat "$tmp/where" > "$copy"
      words="$(vantage_handed "$copy")"
    else
      words=""
    fi
  elif [ -s "$copy" ]; then
    words="$(vantage_handed "$copy")
Those are this machine's copy, from $(vantage_age "$copy"): $h_url did not answer ($(vantage_why))."
  else
    words="The instructions of $inside could not be read from $h_url ($(vantage_why)), and this machine holds no copy."
  fi
  rm -rf "$tmp"
  bound="$(printf '{"session_id":"%s"}' "$(vantage_json "$run")" | sh "$here/standard-check.sh" "$1")"
  [ -n "$words$bound" ] || return 0
  printf 'You are now working in %s, in %s. What binds your work there:\n\n' "$1" "$inside"
  [ -z "$words" ] || printf '%s\n\n' "$words"
  [ -z "$bound" ] || printf '%s\n\n' "$bound"
}
said="$(printf '%s\n' "$roots" | while IFS= read -r root; do enter "$root"; done)"
[ -n "$said" ] || exit 0
vantage_adds PostToolUse "$said"
