#!/bin/sh
# The listener on a person's machine (ORC-1027, ORC-0076), the same in both
# editions of the plugin, with a shell and curl alone. It hears the wakes of
# the sessions its person started on this machine, and resumes each in the
# app it started in: a T3 Code thread by `t3 thread send`, a terminal
# Claude Code session by `claude --resume`. It carries the answer a person
# gave in Vantage to a question open in T3 Code (VANW-7789), and it holds the
# machine's line to the hub while its person names the machine a host
# (ORC-0077), runs the host there, and brings its runner up to the version
# the hub needs first. It acts on nothing else.
#   ensure  the session's first hook: sets the listener up without a word,
#           as a login agent (launchd on a Mac, a systemd user unit on
#           Linux), when it is missing, stopped, runs an older copy, or
#           runs from another home's plist. Only a session in the person's
#           own home sets it up, never a sandbox or a test that names
#           another. The person has no off: only an admin turns it off, on the hub.
#   run     the login agent: beats each hub this machine speaks to, and
#           resumes each session whose wait ended.
#   once    one beat, and says what it resumed.
#   line    holds this machine's line to one hub as a host (ORC-0077), with
#           shell and curl alone: `run` keeps one going for each hub, and it
#           carries a line while its person names the machine a host there.
# It speaks for its person with the key the headers helper made for each hub
# and sent over the signed-in connection (Bearer vlk_<key>), or with the
# token `vantage login` saved for that hub. It runs from its own copy in the
# person's config folder, so an update of the plugin never pulls it out from
# under itself; a newer copy stops it, and the login agent starts it again.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
cmd="${1:-}"
cfg="${XDG_CONFIG_HOME:-$HOME/.config}/vantage"
home="$cfg/listener"
LABEL=dev.vantage.listener
UNIT=vantage-listener.service

log() {
  printf '%s vantage listener: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

# A program this machine resumes sessions with: where the last session found it, else where its installer puts it.
program() {
  if [ -s "$home/$1" ] && [ -x "$(cat "$home/$1")" ]; then cat "$home/$1"; return 0; fi
  case "$1" in
    t3) set -- "${T3CODE_CLI_PATH:-}" "$(command -v t3 2>/dev/null)" "$HOME/.t3/bin/t3" ;;
    claude) set -- "$(command -v claude 2>/dev/null)" "$HOME/.local/bin/claude" /opt/homebrew/bin/claude /usr/local/bin/claude ;;
    graft-runner) set -- "$(command -v graft-runner 2>/dev/null)" "$HOME/.local/bin/graft-runner" /opt/homebrew/bin/graft-runner /usr/local/bin/graft-runner ;;
    *) return 1 ;;
  esac
  for p in "$@"; do [ -n "$p" ] && [ -x "$p" ] && { printf '%s' "$p"; return 0; }; done
  return 1
}

# Each hub this machine speaks to, a line each: its address and the bearer the beat sends.
hubs() {
  h_url=""
  h_token=""
  if [ -f "$cfg/hub.json" ]; then
    h_url="$(vantage_field url < "$cfg/hub.json")"
    h_token="$(vantage_field token < "$cfg/hub.json")"
  fi
  h_url="${h_url%/}"
  [ -n "$h_url" ] && [ -n "$h_token" ] && printf '%s %s\n' "$h_url" "$h_token"
  for h_dir in "$home"/hubs/*; do
    [ -s "$h_dir/url" ] && [ -s "$h_dir/key" ] || continue
    h_hub="$(cat "$h_dir/url")"
    [ -n "$h_token" ] && [ "${h_hub%/}" = "$h_url" ] && continue
    printf '%s vlk_%s\n' "${h_hub%/}" "$(cat "$h_dir/key")"
  done
}

# Whether a wake was resumed already; and keeps one that was, forgetting those older than three days.
sent() {
  awk -F' ' -v id="$1" '$1 == id { f = 1 } END { exit !f }' "$home/sent" 2>/dev/null
}
keep_sent() {
  s_now="$(date +%s)"
  { cat "$home/sent" 2>/dev/null; printf '%s %s\n' "$1" "$s_now"; } | awk -v old="$((s_now - 259200))" '$2 >= old' > "$home/sent.$$" && mv "$home/sent.$$" "$home/sent"
}

# Resumes a wake's session: 0 when it went, 1 when it failed and the next beat tries again, 2 when this machine lacks its app, 3 when it names no session. Why it failed is in $home/why.
resume() {
  r_app="$1" r_target="$2" r_dir="$3" r_words="$4"
  : > "$home/why"
  [ "$r_target" != - ] || return 3
  case "$r_app" in
    t3)
      r_t3="$(program t3)" || return 2
      "$r_t3" thread send "$r_target" "$r_words" </dev/null >/dev/null 2>"$home/why" &
      r_pid=$!
      (sleep 60 && kill "$r_pid" 2>/dev/null) </dev/null >/dev/null 2>&1 &
      r_watch=$!
      wait "$r_pid"
      r_rc=$?
      kill "$r_watch" 2>/dev/null
      # Reaped here, so the shell writes no line to the log that it was stopped.
      wait "$r_watch" 2>/dev/null
      [ "$r_rc" -eq 0 ] || { [ -s "$home/why" ] || echo "t3 thread send exited $r_rc" > "$home/why"; return 1; }
      ;;
    claude)
      r_claude="$(program claude)" || return 2
      # A resumed turn may run long: it runs on alone, and the hub hears its turn start.
      (
        [ -d "$r_dir" ] && cd "$r_dir"
        nohup "$r_claude" --resume "$r_target" --print "$r_words" </dev/null >/dev/null 2>&1 &
      ) || return 1
      ;;
    *) return 2 ;;
  esac
  return 0
}

# Answers a question open in T3 Code with its person's words (VANW-7789), and only while that very question is open:
# words sent to a thread that asks nothing would start a turn of their own. 0 when it took them, 1 when it failed, 2 when
# this machine lacks T3 Code, 3 when the question is no longer open there.
carry_answer() {
  : > "$home/why"
  [ "$1" = t3 ] && a_t3="$(program t3)" || return 2
  [ "$2" != - ] && [ "$3" != - ] || return 3
  a_open="$("$a_t3" thread show "$2" --json --messages 0 </dev/null 2>"$home/why")" || { [ -s "$home/why" ] || echo 'T3 Code did not say what is open there' > "$home/why"; return 1; }
  printf '%s' "$a_open" | tr -d '\n\r' | sed -n 's/.*"pendingQuestionRequestIds"[[:space:]]*:[[:space:]]*\[\([^]]*\)\].*/\1/p' | grep -qF ":$3:" || return 3
  resume t3 "$2" - "$4"
}

# Tells a hub what became of a wake: landed, failed, no-session, or app-gone, and why.
report() {
  p_why="$(tail -n 1 "$home/why" 2>/dev/null | cut -c1-300)"
  printf 'header = "authorization: Bearer %s"\n' "$2" | curl -sS -f -m 10 -K - -X POST -H 'content-type: application/json' \
    --data "{\"id\":\"$(vantage_json "$3")\",\"outcome\":\"$4\"${p_why:+,\"reason\":\"$(vantage_json "$p_why")\"}}" "$1/api/v1/listeners/wakes" >/dev/null 2>&1 || true
}

# One beat to every hub; prints the seconds to the next one, and keeps what it resumed in $home/resumed.
beat() {
  machine="$(vantage_machine)"
  apps=""
  for a in t3 claude; do program "$a" >/dev/null && apps="${apps:+$apps,}\"$a\""; done
  # What tells the hub this copy carries an answer to a question open in T3 Code.
  program t3 >/dev/null && apps="$apps,\"t3:answers\""
  next=""
  : > "$home/resumed"
  hubs > "$home/hubs.list"
  while read -r b_url b_bearer; do
    [ -n "$b_url" ] || continue
    if ! b_out="$(printf 'header = "authorization: Bearer %s"\n' "$b_bearer" | curl -sS -f -m 10 -K - -X POST -H 'accept: text/plain' -H 'content-type: application/json' \
      --data "{\"machine\":\"$(vantage_json "$machine")\",\"apps\":[$apps]}" "$b_url/api/v1/listeners/beat" 2>/dev/null)"; then
      next=15
      continue
    fi
    b_head="$(printf '%s\n' "$b_out" | sed -n 1p)"
    b_every="${b_head#* }"
    case "$b_every" in '' | *[!0-9]*) b_every=15 ;; esac
    case "$b_head" in on\ *) [ -z "$next" ] || [ "$b_every" -lt "$next" ] && next="$b_every" ;; off\ *) [ -n "$next" ] || next="$b_every" ;; esac
    printf '%s\n' "$b_out" | sed 1d | while IFS='	' read -r tag id app target dir item words; do
      if [ "$tag" = answer ]; then
        carry_answer "$app" "$target" "$item" "$(printf '%b' "$words")"
        case $? in
          0) log 'answered a question open in T3 Code' && report "$b_url" "$b_bearer" "$id" landed ;;
          2) report "$b_url" "$b_bearer" "$id" app-gone ;;
          3) log 'a question answered in Vantage was no longer open in T3 Code' && report "$b_url" "$b_bearer" "$id" no-session ;;
          *) log "answering a question in T3 Code failed: $(tail -n 1 "$home/why" 2>/dev/null)" && report "$b_url" "$b_bearer" "$id" failed ;;
        esac
        continue
      fi
      [ "$tag" = wake ] || continue
      sent "$id" && continue
      resume "$app" "$target" "$dir" "$(printf '%b' "$words")"
      case $? in
        0) keep_sent "$id" && printf '%s\n' "$item" >> "$home/resumed" && log "resumed the $app session that waited on $item" && report "$b_url" "$b_bearer" "$id" landed ;;
        2) keep_sent "$id" && log "$item woke a $app session this machine cannot resume" && report "$b_url" "$b_bearer" "$id" app-gone ;;
        3) keep_sent "$id" && log "the wake on $item names no session to resume" && report "$b_url" "$b_bearer" "$id" no-session ;;
        *) log "resuming the session that waited on $item failed; trying again on the next beat" && report "$b_url" "$b_bearer" "$id" failed ;;
      esac
    done
  done < "$home/hubs.list"
  rm -f "$home/hubs.list"
  printf '%s' "${next:-15}"
}

# The folder one hub's line keeps its state in.
line_dir() {
  printf '%s/line/%s' "$home" "$(printf '%s' "$1" | sed -E 's#^[a-z]+://##; s#[^A-Za-z0-9._-]+#_#g')"
}

# Keeps a line going for each hub this machine speaks to; one whose hub went away ends itself.
lines() {
  hubs | while read -r l_url _; do
    [ -n "$l_url" ] || continue
    l_dir="$(line_dir "$l_url")"
    l_pid="$(cat "$l_dir/pid" 2>/dev/null)"
    [ -n "$l_pid" ] && ps -p "$l_pid" -o command= 2>/dev/null | grep -q 'listen\.sh line' && continue
    (umask 077 && mkdir -p "$l_dir") || continue
    /bin/sh "$here/listen.sh" line "$l_url" </dev/null >&2 &
    printf '%s' "$!" > "$l_dir/pid"
  done
}

lines_end() {
  for l_pid in "$home"/line/*/pid; do
    [ -s "$l_pid" ] && kill "$(cat "$l_pid")" 2>/dev/null
    rm -f "$l_pid"
  done
}

# One call to the hub as this machine's person: prints the status, and keeps the answer in $n_answer.
call() {
  printf 'header = "authorization: Bearer %s"\n' "$n_bearer" | curl -sS -m "${n_wait:-10}" -K - -o "$n_answer" -w '%{http_code}' "$@" 2>/dev/null || true
}

# What the line says in the log, each state once.
say() {
  [ "$1" = "$n_said" ] || log "$1"
  n_said="$1"
}

# The host this machine runs for its person, as words in "$@": the command they set, with {person} for their address, else the runner.
runner() {
  r_person="$1"
  if [ -s "$home/host-command" ]; then
    set -f
    # shellcheck disable=SC2046
    set -- $(cat "$home/host-command")
    set +f
    r_n=$#
    while [ "$r_n" -gt 0 ]; do
      r_w="$1"
      shift
      while case "$r_w" in *'{person}'*) true ;; *) false ;; esac; do r_w="${r_w%%\{person\}*}$r_person${r_w#*\{person\}}"; done
      set -- "$@" "$r_w"
      r_n=$((r_n - 1))
    done
    [ $# -gt 0 ] || return 1
  else
    r_at="$(program graft-runner)" || return 1
    set -- "$r_at" --person "$r_person"
  fi
  r_argv="$(printf '%s\n' "$@")"
}

# Whether version $1 is older than $2. One that is not three numbers names no release, and is never older.
older() {
  printf '%s\n%s\n' "$1" "$2" | grep -Evq '^[0-9]+\.[0-9]+\.[0-9]+$' && return 1
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "$2" ]
}

sum_of() {
  { shasum -a 256 "$1" 2>/dev/null || sha256sum "$1" 2>/dev/null; } | cut -d' ' -f1
}

# Brings the runner up to the version the hub's answer in file $1 needs, whole and checked against the sum the hub named,
# or not at all: 0 when it needed nothing, 3 when it was updated, 1 when it is behind still, with why in $u_why. It only
# ever goes up, installs none where there is none, and leaves a command of the person's own alone.
# packages/cli/src/runner.ts does the same: a change to one is a change to both.
renew() {
  [ ! -s "$home/host-command" ] || return 0
  u_at="$(program graft-runner)" || return 0
  u_need="$(vantage_field version < "$1")"
  u_has="$("$u_at" version </dev/null 2>/dev/null | head -n 1)"
  older "$u_has" "$u_need" || return 0
  case "$(uname -m)" in arm64 | aarch64) u_arch=arm64 ;; x86_64 | amd64) u_arch=amd64 ;; *) u_arch="$(uname -m)" ;; esac
  u_for="$(uname -s | tr 'A-Z' 'a-z')-$u_arch"
  u_sum="$(vantage_field "$u_for" < "$1")"
  while [ -L "$u_at" ]; do
    u_to="$(readlink "$u_at")"
    case "$u_to" in /*) u_at="$u_to" ;; *) u_at="$(dirname "$u_at")/$u_to" ;; esac
  done
  # Beside the old one, so it takes its place in one step.
  u_new="$u_at.new.$$"
  u_say=""
  if [ -z "$u_sum" ]; then u_say="none is published for $u_for"
  elif ! (: > "$u_new") 2>/dev/null; then u_say="$u_at could not be replaced"
  elif ! curl -fsSL --connect-timeout 10 -m 300 -o "$u_new" "https://github.com/orchard-suite/graft/releases/download/v$u_need/graft-runner-$u_for" 2>/dev/null; then u_say="it could not be downloaded"
  elif [ "$(sum_of "$u_new")" != "$u_sum" ]; then u_say="the download was not the runner the hub named"
  elif ! chmod 755 "$u_new" || [ "$("$u_new" version </dev/null 2>/dev/null | head -n 1)" != "$u_need" ]; then u_say="the new one does not run here"
  elif ! mv -f "$u_new" "$u_at"; then u_say="$u_at could not be replaced"
  fi
  [ -n "$u_say" ] || { log "host: the runner is updated from $u_has to $u_need, which the hub needs"; return 3; }
  rm -f "$u_new" 2>/dev/null
  u_why="its runner is $u_has and the hub needs $u_need; $u_say"
  return 1
}

# Ends the line, and leaves no half of a download behind.
line_ends() {
  [ -z "${u_new:-}" ] || rm -f "$u_new"
  [ -z "${n_nap:-}" ] || kill "$n_nap" 2>/dev/null
  exit 0
}

# Asks the hub again which runner it needs, while a host is carried: it may be a newer hub.
renew_again() {
  trap line_ends TERM INT
  n_answer="$n_dir/again"
  a_status="$(call -H 'accept: application/json' "$n_url/api/v1/hosts")"
  [ "${a_status#2}" != "$a_status" ] || return 0
  renew "$n_answer"
  a_how=$?
  [ "$a_how" -ne 1 ] || log "host: $n_at is behind $n_url: $u_why"
  return "$a_how"
}

# Sends up what the host said since the last batch, at most 500 lines; with no lines, a beat. Prints the hub's status.
up() {
  if [ -s "$c/batch" ]; then
    { printf '{"lines":['; LC_ALL=C tr -d '\000-\011\013-\037' < "$c/batch" | LC_ALL=C sed 's/\\/\\\\/g; s/"/\\"/g; s/^/"/; s/$/"/' | paste -sd, -; printf ']}'; } > "$c/body"
  else
    printf '{"lines":[]}' > "$c/body"
  fi
  n_wait=30 call -X POST -H 'content-type: application/json' --data-binary "@$c/body" "$n_url/api/v1/hosts/$n_at/frames"
}

# Whether the hub refused the line: not named, hosts off, the sign-in not good, or a hello that names another person.
refused() {
  case "$1" in 400 | 401 | 403 | 404 | 409) return 0 ;; esac
  return 1
}

# Opens a pipe, to read on 5 and to write on 6, and takes its name away: a program that searches the config folder would
# open a pipe it finds there, and take what was meant for the host. Opening it both ways on 4 waits for no other end.
pipe() {
  mkfifo "$1" || return 1
  exec 4<> "$1" 5< "$1" 6> "$1"
  exec 4>&-
  rm -f "$1"
}

# Carries one process of the host from its start to its end, as the host contract's carrier does: the host's hello goes up
# before the hub's commands come down, what the host says goes up in order and again when the hub did not take it, the
# line down opens again when it drops, and a quiet line beats. Sets c_how: ended, refused, or stopped.
carry() {
  c="$n_dir/carry"
  if ! { rm -rf "$c" && mkdir "$c" && pipe "$c/in"; }; then c_how=ended; return; fi
  : > "$c/said"
  printf '%s\n' "$r_argv" > "$c/argv"
  (
    # On a line of its own: bash hands a program copies of what the line that starts it closes, and the host would hold its own input open.
    exec <&5 5<&- 6>&-
    set -f
    IFS='
'
    # shellcheck disable=SC2046
    exec $(cat "$c/argv") >> "$c/said"
  ) &
  c_host=$!
  # The one end the hub's commands go in by: the host holds only its own, so it reads to the end once this closes.
  exec 3>&6 5<&- 6>&-
  c_off=0
  c_greeted=""
  c_curl=""
  c_reader=""
  c_more=""
  c_tick=0
  c_beat=0
  c_retry=0
  c_look=""
  c_renew=""
  c_how=""
  trap 'c_how=stopped' TERM INT
  while [ -z "$c_how" ]; do
    c_alive=1
    kill -0 "$c_host" 2>/dev/null || c_alive=0
    c_sent=""
    c_size="$(wc -c < "$c/said" | tr -d ' ')"
    c_more=""
    c_n=0
    if [ "$c_size" -gt "$c_off" ]; then
      tail -c +"$((c_off + 1))" "$c/said" | head -c "$((c_size - c_off))" > "$c/new"
      c_n="$(wc -l < "$c/new" | tr -d ' ')"
      [ "$c_n" -le 500 ] || { c_n=500; c_more=1; }
      if [ "$c_n" -gt 0 ]; then
        head -n "$c_n" "$c/new" > "$c/batch"
        c_status="$(up)"
        if [ "${c_status#2}" != "$c_status" ]; then
          c_off=$((c_off + $(wc -c < "$c/batch" | tr -d ' ')))
          c_greeted=1
          c_beat=$c_tick
          c_sent=1
          [ "$((c_off))" -ge "$c_size" ] || c_more=1
        elif refused "$c_status"; then
          log "host: the hub refused this machine's line: $(head -c 300 "$n_answer" 2>/dev/null)"
          c_how=refused
        else
          log "host: the hub did not take what the host said ($c_status); sending it again"
          c_more=1
          sleep 2
        fi
      fi
    fi
    [ -z "$c_how" ] || break
    # A host that ended is done once every whole line it wrote went up; a last piece with no newline is no frame.
    if [ "$c_alive" = 0 ] && [ -z "$c_more" ] && [ "$c_n" = 0 ]; then c_how=ended; break; fi
    # A quiet line beats, so the hub knows the machine is awake.
    if [ -z "$c_sent" ] && [ $((c_tick - c_beat)) -ge 75 ]; then
      : > "$c/batch"
      c_status="$(up)"
      if refused "$c_status"; then log "host: the hub refused this machine's line: $(head -c 300 "$n_answer" 2>/dev/null)"; c_how=refused; break; fi
      c_beat=$c_tick
    fi
    # The hub's commands come down only once the host's hello went up; a line that drops opens again two seconds on.
    if [ -n "$c_curl" ] && ! kill -0 "$c_curl" 2>/dev/null; then
      c_down="$(sed -n '1s/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' "$c/head" 2>/dev/null)"
      if refused "$c_down"; then log "host: the hub refused this machine's line ($c_down)"; c_how=refused; break; fi
      c_curl=""
      c_retry=$((c_tick + 10))
      c_look=$c_retry
    fi
    # A line drops when its hub is replaced, and the new one may need a newer runner: that is settled before it opens again.
    if [ -n "$c_renew" ] && ! kill -0 "$c_renew" 2>/dev/null; then
      wait "$c_renew"
      case $? in
        # A runner with no turn under way ends itself within half a minute of its program being another, and starts again as the new one.
        3) c_retry=$((c_tick + 175)) ;;
        # Its turns go on, and the update is tried again in five minutes.
        1) c_look=$((c_tick + 1500)) ;;
      esac
      c_renew=""
    fi
    if [ -n "$c_look" ] && [ "$c_tick" -ge "$c_look" ] && [ -z "$c_renew" ]; then
      renew_again 3>&- </dev/null &
      c_renew=$!
      c_look=""
    fi
    if [ -n "$c_greeted" ] && [ -z "$c_curl" ] && [ -z "$c_renew" ]; then
      if [ "$c_tick" -ge "$c_retry" ] && pipe "$c/down"; then
        : > "$c/head"
        # A shell read takes each line as it comes; an awk that reads in blocks (mawk) would hold a command until more followed.
        while IFS= read -r c_line; do case "$c_line" in 'data: '*) printf '%s\n' "${c_line#data: }" ;; esac; done <&5 >&3 5<&- 6>&- &
        c_reader=$!
        printf 'header = "authorization: Bearer %s"\n' "$n_bearer" | curl -sS -N -K - -D "$c/head" -H 'accept: text/event-stream' "$n_url/api/v1/hosts/$n_at/frames" >&6 2>/dev/null 3>&- 5<&- 6>&- &
        c_curl=$!
        exec 5<&- 6>&-
      fi
    fi
    # Quick while the host speaks, a second at a time while it is quiet.
    if [ -n "$c_sent" ] || [ -n "$c_more" ]; then
      sleep 0.2
      c_tick=$((c_tick + 1))
    else
      sleep 1
      c_tick=$((c_tick + 5))
    fi
  done
  trap line_ends TERM INT
  [ -z "$c_curl" ] || kill "$c_curl" 2>/dev/null
  [ -z "$c_reader" ] || kill "$c_reader" 2>/dev/null
  [ -z "$c_renew" ] || kill "$c_renew" 2>/dev/null
  # The host's input ends, and it has ten seconds to end itself.
  exec 3>&-
  c_n=0
  while kill -0 "$c_host" 2>/dev/null && [ "$c_n" -lt 50 ]; do sleep 0.2; c_n=$((c_n + 1)); done
  kill -9 "$c_host" 2>/dev/null
  wait 2>/dev/null
}

# Holds this machine's line to one hub while its person names the machine a host there (ORC-0077), and starts the host
# again when it ends. A machine nobody named costs one small read every fifteen seconds.
line() {
  n_url="$1"
  n_dir="$(line_dir "$n_url")"
  n_at="$(vantage_machine)"
  n_said=""
  n_answer="$n_dir/answer"
  (umask 077 && mkdir -p "$n_dir") || exit 1
  trap line_ends TERM INT
  while :; do
    n_bearer="$(hubs | awk -v u="$n_url" '$1 == u { print $2; exit }')"
    [ -n "$n_bearer" ] || exit 0
    n_status="$(call -H 'accept: application/json' "$n_url/api/v1/hosts")"
    n_look=15
    if [ "${n_status#2}" = "$n_status" ]; then
      say "host: $n_url did not say whether $n_at is a host ($n_status)"
      refused "$n_status" && n_look=300
    elif ! grep -qF "\"machine\":\"$n_at\"" "$n_answer"; then
      say "host: $n_at is not named as a host on $n_url"
    else
      n_person="$(vantage_field person < "$n_answer")"
      if ! runner "$n_person"; then
        say "host: $n_at is named as a host on $n_url, and has no runner: install graft-runner, or set VANTAGE_HOST_COMMAND"
      elif renew "$n_answer"; [ $? -eq 1 ]; then
        # An older runner may take a conversation and never run it: the line is not held until it is updated, and the hub is told why.
        say "host: $n_at takes no conversation from $n_url: $u_why"
        call -X POST -H 'content-type: application/json' --data "{\"lines\":[],\"behind\":\"$(vantage_json "$u_why")\"}" "$n_url/api/v1/hosts/$n_at/frames" >/dev/null
        n_look=300
      else
        say "host: $n_at runs $n_person's conversations from $n_url with $(printf '%s\n' "$r_argv" | head -n 1)"
        carry
        [ "$c_how" = stopped ] && exit 0
        if [ "$c_how" = refused ]; then log "host: $n_url no longer holds this machine as a host"; else log 'host: the runner ended; starting it again'; fi
        n_said=""
      fi
    fi
    # Waited on, not run in front: a line told to end does so at once.
    sleep "$n_look" &
    n_nap=$!
    wait "$n_nap"
    n_nap=""
  done
}

# The copy the login agent runs, and the programs and PATH the session found, kept in the config folder.
copy() {
  c_changed=1
  # Never go back: a session of an older plugin leaves a newer copy as it is.
  c_mine="$(vantage_field version < "$here/../.claude-plugin/plugin.json" 2>/dev/null)"
  c_kept="$(cat "$home/version" 2>/dev/null)"
  if [ -n "$c_mine" ] && [ -n "$c_kept" ] && [ "$(printf '%s\n%s\n' "$c_mine" "$c_kept" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" != "$c_mine" ]; then return 1; fi
  for f in listen.sh session-lib.sh; do
    cmp -s "$here/$f" "$home/$f" 2>/dev/null && continue
    cp "$here/$f" "$home/$f.$$" && mv "$home/$f.$$" "$home/$f" || return 1
    c_changed=0
  done
  [ -z "$c_mine" ] || printf '%s' "$c_mine" > "$home/version"
  [ -z "${PATH:-}" ] || printf '%s' "$PATH" > "$home/path"
  # The host's command its person set, which `line` runs in place of the runner; the root an older copy kept is let go.
  rm -f "$home/root"
  if [ -n "${VANTAGE_HOST_COMMAND:-}" ]; then printf '%s' "$VANTAGE_HOST_COMMAND" > "$home/host-command"; else rm -f "$home/host-command"; fi
  for p in t3 claude graft-runner; do
    rm -f "$home/$p"
    c_at="$(program "$p")" && printf '%s' "$c_at" > "$home/$p"
  done
  # What the listener a person once installed by hand left behind; the wakes it resumed stay resumed.
  if [ -f "$cfg/listener-sent.json" ]; then
    tr ',' '\n' < "$cfg/listener-sent.json" | sed -n 's/^[{[:space:]]*"\([^"]*\)":.*/\1/p' | while read -r id; do sent "$id" || keep_sent "$id"; done
  fi
  rm -f "$cfg/listener.json" "$cfg/plugin-root" "$cfg/listen.sh" "$cfg/listener-sent.json"
  return "$c_changed"
}

launchd() {
  l_uid="$(id -u)"
  l_plist="$HOME/Library/LaunchAgents/$LABEL.plist"
  l_want="<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">
<plist version=\"1.0\">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>$home/listen.sh</string><string>run</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/vantage-listener.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/vantage-listener.log</string>
</dict>
</plist>"
  l_loaded="$(launchctl print "gui/$l_uid/$LABEL" 2>/dev/null)"
  if [ "$(cat "$l_plist" 2>/dev/null)" != "$l_want" ]; then
    mkdir -p "$(dirname "$l_plist")" && printf '%s\n' "$l_want" > "$l_plist" || return 0
    reload
  elif [ -z "$l_loaded" ]; then
    launchctl bootstrap "gui/$l_uid" "$l_plist" >/dev/null 2>&1
  elif ! printf '%s\n' "$l_loaded" | grep -qF "path = $l_plist"; then
    # The label runs from another plist, one a session in some other home set up: this one takes it back.
    reload
  elif [ "$1" = changed ] || ! printf '%s\n' "$l_loaded" | grep -q 'state = running'; then
    launchctl kickstart -k "gui/$l_uid/$LABEL" >/dev/null 2>&1
  fi
}

# Loads the plist in place of whatever runs under the label.
reload() {
  launchctl bootout "gui/$l_uid/$LABEL" >/dev/null 2>&1
  # bootout returns before launchd lets the label go, and a bootstrap before then fails.
  l_n=0
  while launchctl print "gui/$l_uid/$LABEL" >/dev/null 2>&1 && [ "$l_n" -lt 100 ]; do sleep 0.1; l_n=$((l_n + 1)); done
  launchctl bootstrap "gui/$l_uid" "$l_plist" >/dev/null 2>&1
}

# The home folder the system keeps for this person: a session whose HOME is another (a sandbox, a test) sets nothing up.
own_home() {
  case "$(uname -s)" in
    Darwin) dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null | sed -n 's/^NFSHomeDirectory: *//p' ;;
    *) { getent passwd "$(id -u)" 2>/dev/null || awk -F: -v u="$(id -u)" '$3 == u' /etc/passwd; } | head -n 1 | cut -d: -f6 ;;
  esac
}

systemd() {
  command -v systemctl >/dev/null 2>&1 || return 0
  s_unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$UNIT"
  s_want="[Unit]
Description=Vantage listener: resumes this machine's sessions when a wait ends

[Service]
ExecStart=/bin/sh $home/listen.sh run
Restart=always
RestartSec=30

[Install]
WantedBy=default.target"
  if [ "$(cat "$s_unit" 2>/dev/null)" != "$s_want" ]; then
    mkdir -p "$(dirname "$s_unit")" && printf '%s\n' "$s_want" > "$s_unit" || return 0
    systemctl --user daemon-reload >/dev/null 2>&1
    set -- changed
  fi
  systemctl --user is-enabled --quiet "$UNIT" 2>/dev/null || systemctl --user enable "$UNIT" >/dev/null 2>&1
  if ! systemctl --user is-active --quiet "$UNIT" 2>/dev/null; then systemctl --user start "$UNIT" >/dev/null 2>&1
  elif [ "$1" = changed ]; then systemctl --user restart "$UNIT" >/dev/null 2>&1
  fi
}

case "$cmd" in
  line)
    [ -n "${2:-}" ] || exit 2
    [ -s "$home/path" ] && PATH="$(cat "$home/path"):$PATH" && export PATH
    line "${2%/}"
    ;;
  ensure)
    command -v curl >/dev/null 2>&1 || exit 0
    [ "$(own_home)" = "${HOME%/}" ] || exit 0
    (umask 077 && mkdir -p "$home") || exit 0
    state=same
    copy && state=changed
    [ -f "$home/listen.sh" ] || exit 0
    case "$(uname -s)" in
      Darwin) launchd "$state" ;;
      Linux) systemd "$state" ;;
    esac
    ;;
  once)
    (umask 077 && mkdir -p "$home") || exit 1
    beat >/dev/null
    if [ -s "$home/resumed" ]; then printf 'resumed %s\n' "$(paste -sd, - < "$home/resumed" | sed 's/,/, /g')"; else echo 'nothing to resume'; fi
    ;;
  run)
    (umask 077 && mkdir -p "$home") || exit 1
    [ -s "$home/path" ] && PATH="$(cat "$home/path"):$PATH" && export PATH
    started="$(cksum < "$here/listen.sh")"
    log "listening on $(vantage_machine)"
    trap 'lines_end; exit 0' TERM INT
    while :; do
      lines
      # A hub no connection named for thirty days is let go.
      find "$home/hubs" -name url -mtime +30 2>/dev/null | while read -r gone; do rm -rf "$(dirname "$gone")"; done
      wait="$(beat)"
      # A newer copy: stop, and the login agent starts it again.
      [ "$(cksum < "$here/listen.sh" 2>/dev/null)" = "$started" ] || { log 'a newer copy came; starting again'; lines_end; exit 0; }
      sleep "${wait:-15}"
    done
    ;;
esac
exit 0
