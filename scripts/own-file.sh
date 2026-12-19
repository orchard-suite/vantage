#!/bin/sh
# Runs before a call that can write a file. A session's instructions come
# from the hub: on a machine, the plugin writes the instruction file whole at
# each session start; where the hub hands a session its stack itself (a
# sandbox, VANTAGE_STACK_HANDED naming the hub), the runtime's own
# instruction files are read by nothing that counts. Either way an edit is
# lost and the hub never sees it. This refuses an agent's write to those
# files, by path or through a symlink, and says where the person's
# instructions are changed instead. Every other file is left alone, and so
# is an instruction file the plugin does not write whole. It reads the call
# on stdin only: no network, no model, no jq.
set -u
call="$(tr -d '\n\r' | tr -s ' \t' ' ')"

real() {
  if [ -e "$1" ]; then realpath "$1" 2>/dev/null || printf '%s' "$1"
  else d="$(realpath "$(dirname "$1")" 2>/dev/null)" && printf '%s/%s' "$d" "$(basename "$1")" || printf '%s' "$1"; fi
}
home_of() { case "$1" in "$HOME"/*) printf '~/%s' "${1#"$HOME"/}" ;; *) printf '%s' "$1" ;; esac; }
nl='
'
into="${VANTAGE_STACK_INTO:-$HOME/.claude/CLAUDE.md}"
case "$into" in "~/"*) into="$HOME/${into#\~/}" ;; esac
# The files this session's instructions must not come from: the one the
# plugin writes whole, and, where the hub hands the session its whole stack
# (VANTAGE_STACK_HANDED), the runtime's own instruction files, written or not.
owned=""
hub=""
if [ -f "$into" ] && head -c 64 "$into" | grep -q '^<!-- Written whole by the Vantage plugin'; then
  owned="$(real "$into")"
  hub="$(head -c 400 "$into" | sed -n 's/^<!-- Written whole by the Vantage plugin from \([^ ]*\) .*/\1/p' | head -n 1)"
fi
if [ -n "${VANTAGE_STACK_HANDED:-}" ]; then
  for dir in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}" "$HOME/.claude"; do
    owned="$owned$nl$(real "$dir/CLAUDE.md")$nl$(real "$dir/AGENTS.md")"
  done
  case "$VANTAGE_STACK_HANDED" in http*) hub="$VANTAGE_STACK_HANDED" ;; esac
fi
owned="$(printf '%s\n' "$owned" | sed '/^$/d' | sort -u)"
[ -n "$owned" ] || exit 0
is_owned() { printf '%s\n' "$owned" | grep -qxF -- "$(real "$1")"; }

tool="$(printf '%s' "$call" | sed -n 's/.*"tool_name" *: *"\([^"]*\)".*/\1/p')"
hit=""
case "$tool" in
  Write | Edit | MultiEdit | NotebookEdit)
    path="$(printf '%s' "$call" | sed -n 's/.*"file_path" *: *"\([^"]*\)".*/\1/p')"
    [ -n "$path" ] || path="$(printf '%s' "$call" | sed -n 's/.*"notebook_path" *: *"\([^"]*\)".*/\1/p')"
    case "$path" in "~/"*) path="$HOME/${path#\~/}" ;; esac
    [ -n "$path" ] && is_owned "$path" && hit=1
    ;;
  Bash)
    # Every name the files go by: where they live, and the runtime's own names that point to them.
    names="$owned$nl$into"
    for alias in "$HOME/.claude/CLAUDE.md" "$HOME/.claude/AGENTS.md" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/CLAUDE.md" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/AGENTS.md"; do
      is_owned "$alias" && names="$names$nl$alias"
    done
    IFS="$nl"
    for name in $(printf '%s\n' "$names" | sort -u); do
      for form in "$name" "$(home_of "$name")"; do
        printf '%s' "$call" | grep -qF -- "$form" || continue
        re="$(printf '%s' "$form" | sed 's,[].*^$[],\\&,g')"
        q="[\"'\\\\]*"
        if printf '%s' "$call" | grep -Eq -- ">>? *$q$re|tee( +-[a-z]+)* +$q$re|of=$q$re|(^|[^a-z])(sed|perl|ruby)( [^|;&]*)? -[a-zA-Z]*i|(^|[^a-z])(rm|mv|chmod|chown|truncate|unlink|ln|touch)( [^|;&]*)? $q$re|(^|[^a-z])(cp|install|rsync)( [^|;&]*)? $q$re$q *($|[;&|),}])"; then
          hit=1
          break 2
        fi
      done
    done
    ;;
  *) exit 0 ;;
esac
[ -n "$hit" ] || exit 0

where="${hub:+ at $hub/settings/preferences}"
reason="Your instructions come from the Vantage hub, which writes them whole at each session start: an edit to this file is replaced or never read, and the hub never sees it. Do not change it, and do not work around this. To change the person's instructions, they change them on their Vantage settings page, Preferences, For you$where; a layer above theirs is changed by whoever keeps that layer. Tell the person what you would change, and where."
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}\n' "$reason"
