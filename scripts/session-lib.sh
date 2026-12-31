# Sourced by the session script and the headers helper (VAN-3167). A
# session's state sits in a folder kept for its Claude process, readable by
# the person alone: the run (the session id the process started with), the
# key its hooks speak with, the hub its connection reaches, and what the
# hooks last sent. The hook is told its session; the headers helper is not,
# so it reads the run from here when the hook came first, and sends the key
# alone when it did not: the hub ties the two by the key.

# The Claude process this script runs under: the one the host names, else
# the first parent that is not a shell.
vantage_pid() {
  case "${CLAUDE_CODE_MESSAGING_SOCKET:-}" in
    */[0-9]*.sock)
      v_name="${CLAUDE_CODE_MESSAGING_SOCKET##*/}"
      v_name="${v_name%.sock}"
      case "$v_name" in *[!0-9]*) ;; *) printf '%s' "$v_name"; return 0 ;; esac
      ;;
  esac
  case "${CLAUDE_PID:-}" in '' | *[!0-9]*) ;; *) printf '%s' "$CLAUDE_PID"; return 0 ;; esac
  v_pid=$PPID
  v_i=0
  while [ "$v_i" -lt 4 ] && [ "${v_pid:-0}" -gt 1 ]; do
    v_row="$(ps -o ppid=,comm= -p "$v_pid" 2>/dev/null)" || return 1
    # shellcheck disable=SC2086
    set -- $v_row
    [ $# -ge 2 ] || return 1
    case "${2##*/}" in
      sh | bash | zsh | dash | -sh | -bash | -zsh) v_pid=$1 ;;
      *) printf '%s' "$v_pid"; return 0 ;;
    esac
    v_i=$((v_i + 1))
  done
  return 1
}

# Where a Claude process keeps its session's state.
vantage_dir() {
  printf '%s/vantage/sessions/%s' "${XDG_STATE_HOME:-$HOME/.local/state}" "$1"
}

# When a process started, as its process table says; empty where it does not.
vantage_born() {
  ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//'
}

# Makes the folder this process's own: what a dead process with the same
# id left there is removed. The headers helper and the session's first
# hook may start at the same moment, so one waits for the other here.
vantage_claim() {
  v_dir="$(vantage_dir "$1")"
  (umask 077 && mkdir -p "$v_dir") || return 1
  v_i=0
  until mkdir "$v_dir/.lock" 2>/dev/null; do
    v_i=$((v_i + 1))
    [ "$v_i" -lt 20 ] || break
    sleep 0.1 2>/dev/null || sleep 1
  done
  v_born="$(vantage_born "$1")"
  if [ ! -e "$v_dir/born" ] || [ "$(cat "$v_dir/born" 2>/dev/null)" != "$v_born" ]; then
    rm -f "${v_dir:?}"/* 2>/dev/null
    (umask 077 && printf '%s' "$v_born" > "$v_dir/born")
  fi
  rmdir "$v_dir/.lock" 2>/dev/null
  printf '%s' "$v_dir"
}

# Makes the session's key in its folder, once: the headers helper and the
# session's first hook may both come first, and the first to make it wins.
vantage_key() {
  [ -s "$1/key" ] && return 0
  (umask 077 && od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$1/key.$$") || return 1
  ln "$1/key.$$" "$1/key" 2>/dev/null
  rm -f "$1/key.$$"
  [ -s "$1/key" ]
}

# A value as the inside of a JSON string.
vantage_json() {
  printf '%s' "$1" | tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'
}

# One string field of a flat JSON text on stdin.
vantage_field() {
  sed -n 's/.*"'"$1"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1
}

# The first string field of that name in a hook's input ($1 is the name), where a later one may be a tool's own words.
vantage_first() {
  grep -o "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -1 | vantage_field "$1"
}

# Words a hook adds to the context ($2), in the host's shape for its event
# ($1): one JSON string, with backslashes, quotes, tabs, and returns
# escaped, lines joined by \n, and other control characters dropped.
vantage_adds() {
  v_words="$(printf '%s' "$2" | tr -d '\000-\010\013\014\016-\037' | awk 'BEGIN { ORS = "" } { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\t/, "\\t"); gsub(/\r/, "\\r"); if (NR > 1) printf "\\n"; printf "%s", $0 }')"
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}' "$1" "$v_words"
}

# This machine's name, as a session's seat and the listener say it: its
# host name, lower case, without a local suffix.
vantage_machine() {
  hostname 2>/dev/null | tr 'A-Z' 'a-z' | sed -E 's/\.(local|lan|home)$//'
}

# The desktop app's thread the session of agent process $1 is, or nothing.
vantage_thread() {
  v_thread="${T3CODE_THREAD_ID:-}"
  [ -n "$v_thread" ] || return 0
  # A session an agent started from its own shell inherits the outer session's thread; it is not its own.
  v_up="$(ps -o ppid= -p "$1" 2>/dev/null | tr -d ' ')"
  v_i=0
  while [ "$v_i" -lt 32 ] && [ "${v_up:-0}" -gt 1 ]; do
    # shellcheck disable=SC2046
    set -- $(ps -o ppid=,comm= -p "$v_up" 2>/dev/null)
    [ $# -ge 2 ] || break
    [ "${2##*/}" = claude ] && return 0
    v_up=$1
    v_i=$((v_i + 1))
  done
  printf '%s' "$v_thread"
}

# The listener's key for a hub (ORC-1027), made once in the person's own
# config folder, and printed. The headers helper sends it over the signed-in
# connection, so the hub ties it to the person; the listener then beats with
# it. Each call marks the hub as still in use, and the listener lets go of a
# hub no connection named for thirty days.
vantage_listener_key() {
  v_hub="${1%/}"
  case "$v_hub" in http://?* | https://?*) ;; *) return 1 ;; esac
  v_lh="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/listener/hubs/$(printf '%s' "$v_hub" | sed -E 's#^[a-z]+://##; s#[^A-Za-z0-9._-]+#_#g')"
  (umask 077 && mkdir -p "$v_lh") || return 1
  if [ "$(cat "$v_lh/url" 2>/dev/null)" = "$v_hub" ]; then touch "$v_lh/url"; else (umask 077 && printf '%s' "$v_hub" > "$v_lh/url"); fi
  if [ ! -s "$v_lh/key" ]; then
    (umask 077 && od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$v_lh/key.$$") || return 1
    ln "$v_lh/key.$$" "$v_lh/key" 2>/dev/null
    rm -f "$v_lh/key.$$"
  fi
  [ -s "$v_lh/key" ] && cat "$v_lh/key"
}
