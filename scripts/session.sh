#!/bin/sh
# A session reports its own run to the hub (VAN-3167), the same in both
# editions of the plugin, with a shell and curl alone:
#   start   SessionStart: keeps the session's run and key for its Claude
#           process, starts its beat where no bridge beats for it, and
#           sets up this machine's listener (listen.sh).
#   loop    the beat: every 15 seconds while the process lives, with where
#           the session sits and stands in git; then it ends the run.
#   prompt  UserPromptSubmit: keeps the session where no first hook did,
#           as turn does; the turn is the agent's, said for every prompt
#           so the hub counts each turn a wake starts; the first prompt's
#           first line names the run, the session says when it opened,
#           and it hears its news.
#   turn    PreToolUse: keeps the session where no first hook did, and
#           reports before the tool runs; the turn is the agent's, or its person's while a
#           tool asks them something and waits for the answer. What it asks
#           goes to the hub too, so the same question opens in Vantage for
#           its person alone (VANW-7789): the question or the plan as the
#           tool draws it, and of a secret its label, never a value.
#   heard   PostToolUse: what people said and did to the run since; the
#           turn is the agent's again once a question is answered, and the
#           question closes in Vantage; and
#           the commits a shell call made, which the hub claims items
#           for (VANW-1426), with the files each changed, so the end of
#           the turn can ask for the picture of a changed screen (VAN-3135).
#   failed  PostToolUseFailure: a question its person turned down closes in Vantage.
#   stop    Stop: while a piece of its hand-out is the run's own, the turn
#           goes on (VAN-3131), and so it does once for a screen it
#           changed and has not shown (VAN-3135); a finish that keeps the conversation open
#           while no card holds its person's step goes back once to give
#           the step a card; otherwise the turn is its person's.
#   spend   Stop: what the run spent so far, each of its sessions once, totals only (VAN-3065),
#           and how often it changed files in each repository, so the hub knows building from talking.
#   end     SessionEnd: the run ends as its process closes.
#   ship    the pulse's shipper (VANW-1378): each prompt, tool call, and
#           reply is one line in a spool, the second it came, and nothing
#           of what it said; once a second this sends what gathered, as
#           counts. A hook only writes its line and never waits on the
#           network; the shipper goes once the spool stays quiet a minute.
# A call's bearer is the token `vantage login` saved when it names this
# hub, else the run's key (vrk_), which the session registered over its
# signed-in connection; a front door lets either through as it does any
# bearer. Silent wherever it cannot find its process, a hub, or curl.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/session-lib.sh"
cmd="${1:-}"

# Posts a JSON body to a session route and prints the answer. The token or
# key reaches curl on its input, never in its arguments.
post() {
  command -v curl >/dev/null 2>&1 || return 1
  p_run="$(cat "$dir/run" 2>/dev/null)"
  [ -n "$p_run" ] || return 1
  p_hub="$(cat "$dir/hub" 2>/dev/null)"
  p_link="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
  p_linked=""
  p_token=""
  if [ -f "$p_link" ]; then
    p_linked="$(vantage_field url < "$p_link")"
    p_token="$(vantage_field token < "$p_link")"
  fi
  [ -n "$p_hub" ] || p_hub="$p_linked"
  [ -n "$p_hub" ] || return 1
  p_key="$(cat "$dir/key" 2>/dev/null)"
  if [ -n "$p_token" ] && [ "${p_linked%/}" = "${p_hub%/}" ]; then
    p_secret="header = \"authorization: Bearer $p_token\""
    # The key rides beside the token, so the hub ties the session's connection to this run.
    [ -z "$p_key" ] || p_secret="$p_secret
header = \"x-vantage-run-key: $p_key\""
  else
    # A key the connection never sent opens nothing: the helper writes the hub as it sends the key.
    [ -n "$p_key" ] && [ -s "$dir/hub" ] || return 1
    p_secret="header = \"authorization: Bearer vrk_$p_key\""
  fi
  printf '%s\n' "$p_secret" | curl -sS -f -m "${3:-5}" -K - -X POST -H 'content-type: application/json' -H "x-vantage-run: $p_run" -H 'x-vantage-agent: claude-code' --data "$2" "${p_hub%/}/api/v1/session/$1" 2>/dev/null
}

# Sends whose turn it is, once per change; a send that fails is sent again.
turn() {
  printf '%s' "$1" > "$dir/turn"
  [ "$(cat "$dir/sent-turn" 2>/dev/null)" = "$1" ] && return 0
  post turn "{\"turn\":\"$1\"}" "${2:-5}" >/dev/null && printf '%s' "$1" > "$dir/sent-turn"
}

# Keeps the session the hook was told as this process's run, with its key,
# and starts its beat. The first hook does it as the session starts; a
# later hook does it when the folder lost its run or never had one: a
# process that outlived the plugin it started with, or a hook that ran out
# of time. The headers helper then names the run on its next connection,
# and the session's next report ties the connection it made meanwhile.
keep_session() {
  k_session="$(printf '%s' "$1" | vantage_field session_id)"
  case "$k_session" in '' | *[!A-Za-z0-9._:-]*) return 1 ;; esac
  dir="$(vantage_claim "$pid")" || return 1
  umask 077
  keep_opened "$1"
  # The run is written whole: the headers helper reads it when it comes after this hook.
  vantage_key "$dir" || return 1
  [ -s "$dir/dir" ] || printf '%s' "${CLAUDE_PROJECT_DIR:-$PWD}" > "$dir/dir"
  [ -s "$dir/run" ] || { printf '%s' "$k_session" > "$dir/run.$$" && mv "$dir/run.$$" "$dir/run"; }
  [ -s "$dir/seat" ] || seat
  # What a process that is gone left behind.
  for old in "$(dirname "$dir")"/*; do
    case "${old##*/}" in *[!0-9]*) continue ;; esac
    kill -0 "${old##*/}" 2>/dev/null || rm -rf "${old:?}"
  done
  # In a checkout the bridge beats for the session; everywhere else this loop does.
  if [ ! -f "$here/../packages/cli/src/main.ts" ]; then
    nohup sh "$0" loop "$pid" </dev/null >/dev/null 2>&1 &
  fi
}

# A hook's session is this process's run: kept already, or kept now, when
# adopted says so.
adopted=""
adopt() {
  [ -s "$dir/run" ] && return 0
  keep_session "$1" || return 1
  adopted=1
}

# Names the run by its first prompt, once the hub knows the run.
name() {
  [ -s "$dir/title" ] && [ ! -e "$dir/named" ] || return 0
  post name "{\"title\":\"$(cat "$dir/title")\"}" >/dev/null && : > "$dir/named"
}

# Whether a hook's input is a call to a tool that waits on the person: a question, a plan to approve, a secret to give.
asks() {
  case "$(printf '%s' "$1" | vantage_field tool_name)" in
    AskUserQuestion | ExitPlanMode | *__request_secret) return 0 ;;
  esac
  return 1
}

# One value of a call's tool_input on stdin, as the JSON it stands as; nothing where it has none.
input_value() {
  LC_ALL=C grep -aoE '"(\\.|[^"\\])*"|[][{}:,]|[^][{}:,"[:space:]]+' | LC_ALL=C awk -v want="\"$1\"" '
    { t = $0 }
    on { out = out t }
    t == "{" || t == "[" { depth++; if (depth == 2 && prev == ":" && key == "\"tool_input\"") inside = 1; prev = t; next }
    t == "}" || t == "]" {
      depth--
      if (on && depth < 2) { out = substr(out, 1, length(out) - 1); exit }
      if (depth < 2) inside = 0
      prev = t
      if (on && depth == 2) exit
      next
    }
    on && depth == 2 { if (t == ",") out = substr(out, 1, length(out) - 1); exit }
    t == ":" && inside && depth == 2 && key == want { on = 1 }
    t != ":" && t != "," && (prev == "{" || prev == ",") { key = t }
    { prev = t }
    END { printf "%s", out }'
}

# Where an ask is kept while it is open in its app, by the id the host gives the call.
ask_file() {
  k_id="$(printf '%s' "$1" | vantage_field tool_use_id)"
  case "$k_id" in '' | *[!A-Za-z0-9_-]*) return 1 ;; esac
  printf '%s/ask-%s' "$dir" "$k_id"
}

# Where the conversation opens in T3 Code, asked of its own command line once.
t3_link() {
  if [ ! -s "$dir/t3-link" ]; then
    l_thread="$(vantage_field thread < "$dir/seat" 2>/dev/null)"
    [ -n "$l_thread" ] || return 1
    l_t3="${T3CODE_CLI_PATH:-}"
    [ -x "$l_t3" ] || l_t3="$(command -v t3 2>/dev/null)" || l_t3="$HOME/.t3/bin/t3"
    [ -x "$l_t3" ] || return 1
    l_at="$("$l_t3" thread show "$l_thread" --json --messages 0 </dev/null 2>/dev/null | vantage_field link)"
    case "$l_at" in https://*) printf '%s' "$l_at" > "$dir/t3-link" ;; *) return 1 ;; esac
  fi
  cat "$dir/t3-link"
}

# Sends what a call asks, while it is open: $1 the hook's input, $2 where it is kept. It closes itself when the question closed on the way.
ask_open() {
  a_call="${2##*/ask-}"
  case "$(printf '%s' "$1" | vantage_field tool_name)" in
    AskUserQuestion) a_kind=question a_name=questions ;;
    ExitPlanMode) a_kind=plan a_name=plan ;;
    *) a_kind=secret a_name=label ;;
  esac
  a_value="$(printf '%s' "$1" | input_value "$a_name")"
  # One that would not fit a call is asked in its app alone.
  [ -n "$a_value" ] && [ "${#a_value}" -le 60000 ] || return 0
  a_try=0
  until [ ! -e "$2" ] || post ask "{\"call\":\"$a_call\",\"kind\":\"$a_kind\",\"$a_name\":$a_value}" >/dev/null; do
    a_try=$((a_try + 1))
    [ "$a_try" -lt 5 ] || return 0
    sleep 3
  done
  a_link="$([ -e "$2" ] && t3_link)" && [ -e "$2" ] && post ask "{\"call\":\"$a_call\",\"link\":\"$(vantage_json "$a_link")\"}" >/dev/null
  [ -e "$2" ] || post ask-end "{\"call\":\"$a_call\"}" >/dev/null
}

# An ask closed in its app: it closes in Vantage.
ask_closed() {
  rm -f "$1"
  post ask-end "{\"call\":\"${1##*/ask-}\"}" >/dev/null
}

# A turn that goes on or ends has nothing open: whatever no hook closed is let go of.
asks_over() {
  o_any=""
  for o_ask in "$dir"/ask-*; do [ -e "$o_ask" ] && o_any=1 && rm -f "$o_ask"; done
  [ -z "$o_any" ] || post ask-end '{}' >/dev/null
}

# Whether a hook's input is a shell call that commits.
commits_in() {
  [ "$(printf '%s' "$1" | vantage_field tool_name)" = Bash ] || return 1
  printf '%s' "$1" | grep -q '"command"[[:space:]]*:[[:space:]]*"[^"]*\(\\"[^"]*\)*commit'
}

# Where a call that commits is kept until it is reported, by the id the host gives it.
call_file() {
  c_id="$(printf '%s' "$1" | vantage_field tool_use_id)"
  case "$c_id" in '' | *[!A-Za-z0-9_-]*) return 1 ;; esac
  printf '%s/call-%s' "$dir" "$c_id"
}

# What is kept of it: when it began, then the folders it may commit in, which are the one it runs in and each it names.
call_kept() {
  date +%s
  {
    printf '%s\n' "$(printf '%s' "$1" | vantage_field cwd)" "$(cat "$dir/dir" 2>/dev/null)"
    printf '%s' "$1" | grep -oE '(~|/)[^][:space:]"'"'"'\;|&()<>$`*]*' | head -80
  } | sed "s#^~#$HOME#" | awk 'NF && !seen[$0]++'
}

# Lines on stdin as the inside of one JSON string.
json_text() {
  LC_ALL=C tr '\t' ' ' | LC_ALL=C tr -d '\000-\010\013-\037' | LC_ALL=C sed 's/\\/\\\\/g; s/"/\\"/g' | LC_ALL=C awk '{ printf "%s%s", (NR > 1 ? "\\n" : ""), $0 }'
}

# Looks each folder on stdin up once and keeps its line in "$dir/places": the
# folder, its repository, and the workspace its pointer names on this hub.
places() {
  h_hub="$(cat "$dir/hub" 2>/dev/null)"
  h_link="${XDG_CONFIG_HOME:-$HOME/.config}/vantage/hub.json"
  [ -n "$h_hub" ] || [ ! -f "$h_link" ] || h_hub="$(vantage_field url < "$h_link")"
  touch "$dir/places"
  awk -F'\t' 'FILENAME == ARGV[1] { known[$1] = 1; next } $0 != "" && !($0 in known) { known[$0] = 1; print $0 }' "$dir/places" - | while IFS= read -r h_at; do
    h_points="$([ -d "$h_at" ] && sh "$here/pointer.sh" "$h_at")"
    h_repo="$(printf '%s\n' "$h_points" | sed -n 's/^repository: //p' | head -1)"
    # One with no remote goes by its folder's name.
    [ -n "$h_repo" ] || h_repo="$(basename "$(git -C "$h_at" rev-parse --show-toplevel 2>/dev/null)")"
    h_space=""
    h_on="$(printf '%s\n' "$h_points" | sed -n 's/^hub: //p' | head -1)"
    [ "${h_on%/}" = "${h_hub%/}" ] && h_space="$(printf '%s\n' "$h_points" | sed -n 's/^workspace: //p' | head -1)"
    printf '%s\t%s\t%s\n' "$h_at" "$h_repo" "$h_space" >> "$dir/places"
  done
}

# The commits a kept call made, as the body of a report: each line the log
# a checkout keeps of its own HEAD gained in the ten minutes from the
# call's start. Git prints nothing for a quiet commit, so what it printed
# is never read.
made() {
  m_began="$(sed -n 1p "$1")"
  m_shas=""
  m_made=""
  m_plain=""
  m_seen=" "
  m_count=0
  while IFS= read -r m_dir; do
    [ -n "$m_dir" ] && [ -d "$m_dir" ] || continue
    m_git="$(git -C "$m_dir" rev-parse --absolute-git-dir 2>/dev/null)" || continue
    case "$m_seen" in *" $m_git "*) continue ;; esac
    m_seen="$m_seen$m_git "
    m_at=""
    for m_sha in $(git -C "$m_dir" log -g -n 40 --date=unix --format='%H %gd %gs' HEAD 2>/dev/null | awk -v from="$m_began" '{ at = $2; gsub(/[^0-9]/, "", at); if ($3 ~ /^commit/ && at + 0 >= from + 0 && at + 0 <= from + 600) print $1 }' | awk '!seen[$0]++' | head -20); do
      [ "$m_count" -lt 20 ] || break
      m_count=$((m_count + 1))
      m_message="$(git -C "$m_dir" show -s --format=%B "$m_sha" 2>/dev/null | head -c 8000 | json_text)"
      m_files="$(git -C "$m_dir" show --format= --name-only -z "$m_sha" 2>/dev/null | tr '\0' '\n' | head -300 | while IFS= read -r m_file; do printf '"%s",' "$(printf '%s' "$m_file" | json_text)"; done)"
      # A commit that changes more than notes and docs counts as changed files, once, for what the run spent.
      if ! grep -qF "$m_sha" "$dir/committed" 2>/dev/null && git -C "$m_dir" show --format= --name-only "$m_sha" 2>/dev/null | grep -qvE '\.(md|mdx|txt)"?$'; then printf '3\t%s\t%s\n' "$m_dir" "$m_sha" >> "$dir/committed"; fi
      if [ -z "$m_at" ]; then
        printf '%s\n' "$m_dir" | places
        # Where it was made, so the hub knows whose rule its item follows.
        m_at="$(awk -F'\t' -v d="$m_dir" '$1 == d && $2 != "" && $3 != "" && $2 !~ /["\\]/ && $3 !~ /["\\]/ { printf ",\"repository\":\"%s\",\"workspace\":\"%s\"", $2, $3; exit }' "$dir/places")"
        m_at="${m_at:- }"
      fi
      m_shas="$m_shas\"$m_sha\","
      m_plain="$m_plain{\"sha\":\"$m_sha\",\"message\":\"$m_message\",\"files\":[${m_files%,}]},"
      m_made="$m_made{\"sha\":\"$m_sha\",\"message\":\"$m_message\",\"files\":[${m_files%,}]$m_at},"
    done
  done <<EOF
$(sed 1d "$1")
EOF
  [ -n "$m_shas" ] || return 1
  shas="{\"shas\":[${m_shas%,}]}"
  body="{\"shas\":[${m_shas%,}],\"made\":[${m_made%,}]}"
  plain="{\"shas\":[${m_shas%,}],\"made\":[${m_plain%,}]}"
}

# Reports the commits a kept call made, once. A hub that does not know where a commit was made yet takes it without, and one that does not know the whole of it takes the shas alone.
report() {
  mv "$1" "$1.$$" 2>/dev/null || return 0
  if made "$1.$$"; then post commits "$body" 5 >/dev/null || post commits "$plain" 5 >/dev/null || post commits "$shas" 5 >/dev/null; fi
  rm -f "$1.$$"
}

# What the run changed so far, as its spend report tells the hub: each
# repository, how many times, and the workspace its pointer names on this
# hub. The lines on stdin are spend.sh's folders; the commits it made ride
# beside them. A folder is looked up once, and one in no repository is left out.
changes() {
  cat - "$dir/committed" 2>/dev/null | cut -f1,2 > "$dir/changed.$$"
  cut -f2 "$dir/changed.$$" | places
  awk -F'\t' '
    FILENAME == ARGV[1] { repo[$1] = $2; if ($3 != "") space[$2] = $3; next }
    repo[$2] != "" && repo[$2] !~ /["\\]/ && space[repo[$2]] !~ /["\\]/ { r = repo[$2]; if (!(r in marks)) names[++n] = r; marks[r] += $1 }
    END { for (i = 1; i <= n && i <= 60; i++) printf "%s{\"repository\":\"%s\"%s,\"marks\":%d}", (i > 1 ? "," : ""), names[i], (space[names[i]] != "" ? ",\"workspace\":\"" space[names[i]] "\"" : ""), marks[names[i]] }
  ' "$dir/places" "$dir/changed.$$"
  rm -f "$dir/changed.$$"
}

# Keeps when the session opened, as its transcript tells it: the first
# line with a time that is the session's own. A session resumed in a new
# process was open before this process; a fork carries the lines of the
# session it left, and those are not its own.
keep_opened() {
  [ -e "$dir/opened" ] && return 0
  o_file="$(printf '%s' "$1" | vantage_field transcript_path)"
  [ -f "$o_file" ] || return 0
  o_at="$(grep -v '"forkedFrom":{"sessionId":"' "$o_file" 2>/dev/null | grep -m1 -o '"timestamp":"[0-9TZ:.-]*"' | sed 's/^"timestamp":"//; s/"$//')"
  case "$o_at" in [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*Z) printf '%s' "$o_at" > "$dir/opened" ;; esac
}

# Says when the session opened, once the hub knows the run.
opened() {
  [ -s "$dir/opened" ] && [ ! -e "$dir/opened-sent" ] || return 0
  post opened "{\"at\":\"$(cat "$dir/opened")\"}" >/dev/null && : > "$dir/opened-sent"
}

# Says what the run heard since, in the host's own shape for a hook that adds context.
heard() {
  [ -s "$dir/news" ] || return 0
  mv "$dir/news" "$dir/news.$$" 2>/dev/null || return 0
  h_said="$(cat "$dir/news.$$")"
  rm -f "$dir/news.$$"
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}\n' "$1" "$h_said"
}

# Where the session stands in git, kept for the next beat.
facts() {
  f_dir="$(cat "$dir/dir" 2>/dev/null)"
  [ -d "$f_dir" ] || return 0
  f_status="$(git -C "$f_dir" status --porcelain=v2 --branch 2>/dev/null)" || { rm -f "$dir/facts"; return 0; }
  f_commit="$(printf '%s\n' "$f_status" | sed -n 's/^# branch\.oid //p' | head -1)"
  f_branch="$(printf '%s\n' "$f_status" | sed -n 's/^# branch\.head //p' | head -1)"
  f_changed="$(printf '%s\n' "$f_status" | grep -c '^[^#]')"
  f_origin="$(git -C "$f_dir" remote get-url origin 2>/dev/null)"
  f_repo="$(printf '%s' "$f_origin" | sed -E 's#^[A-Za-z0-9._-]+@([^:]+):(.+)$#\1/\2#; s#^[A-Za-z+]+://([^@/]+@)?##; s#\.git$##; s#/+$##')"
  f_out="{"
  [ -n "$f_repo" ] && f_out="$f_out\"repository\":\"$(vantage_json "$f_repo")\","
  [ -n "$f_branch" ] && [ "$f_branch" != "(detached)" ] && f_out="$f_out\"branch\":\"$(vantage_json "$f_branch")\","
  [ -n "$f_commit" ] && [ "$f_commit" != "(initial)" ] && f_out="$f_out\"commit\":\"$(vantage_json "$f_commit")\","
  printf '%s"uncommitted":%s}' "$f_out" "${f_changed:-0}" > "$dir/facts.$$" && mv "$dir/facts.$$" "$dir/facts"
}

# Where the session sits (ORC-1021): its machine, its app, its own id, a desktop app's thread, and its folder.
seat() {
  s_machine="$(vantage_machine)"
  s_thread="${T3CODE_THREAD_ID:-}"
  # A session an agent started from its own shell inherits the outer session's thread; it is not its own.
  if [ -n "$s_thread" ]; then
    s_pid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
    s_i=0
    while [ "$s_i" -lt 32 ] && [ "${s_pid:-0}" -gt 1 ]; do
      # shellcheck disable=SC2046
      set -- $(ps -o ppid=,comm= -p "$s_pid" 2>/dev/null)
      [ $# -ge 2 ] || break
      [ "${2##*/}" = claude ] && { s_thread=""; break; }
      s_pid=$1
      s_i=$((s_i + 1))
    done
  fi
  s_out="{\"machine\":\"$(vantage_json "$s_machine")\",\"app\":\"$([ -n "$s_thread" ] && printf t3 || printf claude)\",\"session\":\"$(vantage_json "$(cat "$dir/run")")\""
  [ -n "$s_thread" ] && s_out="$s_out,\"thread\":\"$(vantage_json "$s_thread")\""
  printf '%s,"dir":"%s"}' "$s_out" "$(vantage_json "$(cat "$dir/dir" 2>/dev/null)")" > "$dir/seat"
}

# One event of the agent's in the spool, the second it came: a line, no payload, no wait. Starts the shipper where none runs.
pulse() {
  [ -n "${dir:-}" ] && [ -d "$dir" ] || return 0
  date +%s >> "$dir/pulse" 2>/dev/null || return 0
  p_ship="$(cat "$dir/ship" 2>/dev/null)"
  [ -n "$p_ship" ] && kill -0 "$p_ship" 2>/dev/null && return 0
  nohup sh "$0" ship "$pid" </dev/null >/dev/null 2>&1 &
}

if [ "$cmd" = ship ]; then
  pid="${2:-}"
  case "$pid" in '' | *[!0-9]*) exit 0 ;; esac
  dir="$(vantage_dir "$pid")"
  [ -d "$dir" ] || exit 0
  other="$(cat "$dir/ship" 2>/dev/null)"
  [ -n "$other" ] && [ "$other" != "$$" ] && kill -0 "$other" 2>/dev/null && exit 0
  printf '%s' "$$" > "$dir/ship"
  quiet=0
  while [ "$quiet" -lt "${VANTAGE_PULSE_QUIET:-60}" ] && [ "$(cat "$dir/ship" 2>/dev/null)" = "$$" ]; do
    if [ -s "$dir/pulse" ] && mv "$dir/pulse" "$dir/pulse.$$" 2>/dev/null; then
      quiet=0
      # The newest seconds go when the hub has not taken them for a while: the hub passes over any older than an hour anyway.
      seconds="$(sort -n "$dir/pulse.$$" | uniq -c | tail -600 | awk '{ printf "%s[%s,%s]", (NR > 1 ? "," : ""), $2, $1 }')"
      if [ -n "$seconds" ] && ! post pulse "{\"seconds\":[$seconds]}" 5 >/dev/null; then
        # Kept to try again only while the session lives: once it is gone, a hub that never answers would hold this open forever.
        kill -0 "$pid" 2>/dev/null && tail -20000 "$dir/pulse.$$" >> "$dir/pulse"
      fi
      rm -f "$dir/pulse.$$"
    else
      quiet=$((quiet + 1))
    fi
    kill -0 "$pid" 2>/dev/null || [ -s "$dir/pulse" ] || break
    sleep 1
  done
  [ "$(cat "$dir/ship" 2>/dev/null)" = "$$" ] && rm -f "$dir/ship"
  exit 0
fi

if [ "$cmd" = loop ]; then
  pid="${2:-}"
  case "$pid" in '' | *[!0-9]*) exit 0 ;; esac
  dir="$(vantage_dir "$pid")"
  # A process this shell cannot see gets no loop, and its run keeps the timer.
  kill -0 "$pid" 2>/dev/null && [ -s "$dir/run" ] || exit 0
  other="$(cat "$dir/loop" 2>/dev/null)"
  [ -n "$other" ] && [ "$other" != "$$" ] && kill -0 "$other" 2>/dev/null && exit 0
  printf '%s' "$$" > "$dir/loop"
  facts
  # The connection names its hub a moment after the session starts: the first beat tries again each second.
  early=10
  while kill -0 "$pid" 2>/dev/null && [ "$(cat "$dir/loop" 2>/dev/null)" = "$$" ]; do
    # The session said it is ending: no beat brings its run back while the process closes.
    if [ -e "$dir/ended" ]; then
      gone=0
      while [ "$gone" -lt 30 ] && kill -0 "$pid" 2>/dev/null; do
        gone=$((gone + 1))
        sleep 1
      done
      rm -f "$dir/ended"
      continue
    fi
    body="{"
    [ -s "$dir/facts" ] && body="$body\"facts\":$(cat "$dir/facts"),"
    [ -s "$dir/seat" ] && body="$body\"seat\":$(cat "$dir/seat"),"
    wait="${VANTAGE_BEAT_SECONDS:-15}"
    if out="$(post beat "${body%,}}" 8)"; then
      early=0
      said="$(printf '%s' "$out" | tr -d '\n\r' | sed -nE 's/.*"said"[[:space:]]*:[[:space:]]*"((\\.|[^"\\])*)".*/\1/p')"
      [ -n "$said" ] && printf '%s\\n' "$said" >> "$dir/news"
      name
      opened
      want="$(cat "$dir/turn" 2>/dev/null)"
      [ -n "$want" ] && turn "$want"
    elif [ "$early" -gt 0 ]; then
      early=$((early - 1))
      wait=1
    fi
    facts
    sleep "$wait"
  done
  if ! kill -0 "$pid" 2>/dev/null; then
    post end '{}' 5 >/dev/null
    rm -rf "${dir:?}"
  fi
  exit 0
fi

pid="$(vantage_pid)" || exit 0
dir="$(vantage_dir "$pid")"

case "$cmd" in
  start)
    keep_session "$(tr -d '\n\r')"
    # The listener comes with the plugin and sets itself up, without a word (ORC-1027, ORC-0076).
    nohup sh "$here/listen.sh" ensure </dev/null >/dev/null 2>&1 &
    ;;
  prompt)
    input="$(tr -d '\n\r')"
    adopt "$input" || exit 0
    if [ ! -s "$dir/title" ]; then
      printf '%s' "$input" | sed -nE 's/.*"prompt"[[:space:]]*:[[:space:]]*"((\\.|[^"\\])*)".*/\1/p' |
        awk '{ s = substr($0, 1, 400); sub(/\\u[0-9a-fA-F]?[0-9a-fA-F]?[0-9a-fA-F]?$/, "", s); n = 0; while (n < length(s) && substr(s, length(s) - n, 1) == "\\") n++; if (n % 2) s = substr(s, 1, length(s) - 1); printf "%s", s }' > "$dir/title"
    fi
    keep_opened "$input"
    pulse
    heard UserPromptSubmit
    # A prompt is a new turn even where the last one ended paused on its own work, still the agent's: the hub hears each, so a wake it answers counts.
    rm -f "$dir/sent-turn"
    [ -z "$adopted" ] || turn agent 3 >/dev/null 2>&1
    (asks_over; name; opened; turn agent) </dev/null >/dev/null 2>&1 &
    ;;
  turn)
    input="$(tr -d '\n\r')"
    adopt "$input" || exit 0
    pulse
    commits_in "$input" && call="$(call_file "$input")" && call_kept "$input" > "$call"
    want=agent
    if asks "$input"; then
      want=person
      ask="$(ask_file "$input")" && : > "$ask" && { (ask_open "$input" "$ask") </dev/null >/dev/null 2>&1 & }
    fi
    [ "$(cat "$dir/sent-turn" 2>/dev/null)" = "$want" ] && exit 0
    # A session kept just now reports before the tool runs, so the hub ties its connection first.
    if [ -n "$adopted" ]; then turn "$want" 3 >/dev/null 2>&1; else (turn "$want") </dev/null >/dev/null 2>&1 & fi
    ;;
  heard)
    input="$(tr -d '\n\r')"
    heard PostToolUse
    [ -s "$dir/run" ] || exit 0
    asks "$input" && { (ask="$(ask_file "$input")" && [ -e "$ask" ] && ask_closed "$ask"; turn agent) </dev/null >/dev/null 2>&1 & }
    call="$(call_file "$input")" && [ -s "$call" ] && { (report "$call") </dev/null >/dev/null 2>&1 & }
    ;;
  failed)
    input="$(tr -d '\n\r')"
    [ -s "$dir/run" ] && asks "$input" || exit 0
    ask="$(ask_file "$input")" && [ -e "$ask" ] && { (ask_closed "$ask") </dev/null >/dev/null 2>&1 & }
    ;;
  stop)
    input="$(tr -d '\n\r')"
    pulse
    [ -s "$dir/run" ] || exit 0
    asks_over
    # A call that failed after it committed, or that still runs, had no hook of its own.
    for call in "$dir"/call-*; do
      case "${call##*/}" in *[!A-Za-z0-9_-]*) ;; *) [ -s "$call" ] && report "$call" ;; esac
    done
    # A session paused on its own background work or wake-up is not ending: the hub only lets go of what it waits on, so a wake reaches it.
    if printf '%s' "$input" | sh "$here/paused.sh"; then
      post turn '{"turn":"paused"}' 10 >/dev/null
      exit 0
    fi
    # A finish that keeps the conversation open says so, and whether a hook sent this turn back already.
    keep=false
    again=false
    printf '%s' "$input" | grep -qi 'keep this conversation open' && keep=true
    printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true' && again=true
    out="$(post stop "{\"keepOpen\":$keep,\"again\":$again}" 10)" || exit 0
    case "$out" in
      *'"decision"'*) printf '%s\n' "$out" ;;
      *) printf person > "$dir/turn" && printf person > "$dir/sent-turn" ;;
    esac
    ;;
  spend)
    input="$(tr -d '\n\r')"
    [ -s "$dir/run" ] || exit 0
    session="$(printf '%s' "$input" | vantage_field session_id)"
    transcript="$(printf '%s' "$input" | vantage_field transcript_path)"
    [ -n "$session" ] && [ -f "$transcript" ] || exit 0
    # Every session the run has had counts: a cleared conversation goes on in the same run.
    grep -qxF "$transcript" "$dir/transcripts" 2>/dev/null || printf '%s\n' "$transcript" >> "$dir/transcripts"
    since="${XDG_CACHE_HOME:-$HOME/.cache}/vantage/spend/$(tr -c 'A-Za-z0-9._-' _ < "$dir/run")"
    set -- "$(cat "$since" 2>/dev/null)"
    while IFS= read -r t; do set -- "$@" "$t"; done < "$dir/transcripts"
    out="$(sh "$here/spend.sh" "$@" 2>/dev/null)" || exit 0
    body="$(printf '%s\n' "$out" | sed -n 1p)"
    through="$(printf '%s\n' "$out" | sed -n 2p)"
    [ -n "$body" ] || exit 0
    # A model reached through a key, a cloud, or a gateway is paid by the token; a signed-in subscription meters none.
    paid=subscription
    [ -n "${CLAUDE_CODE_USE_FOUNDRY:-}${CLAUDE_CODE_USE_BEDROCK:-}${CLAUDE_CODE_USE_VERTEX:-}${ANTHROPIC_API_KEY:-}${ANTHROPIC_AUTH_TOKEN:-}${ANTHROPIC_BASE_URL:-}" ] && paid=tokens
    body="${body%\}},\"paid\":\"$paid\"}"
    changed="$(printf '%s\n' "$out" | sed 1,2d | changes)"
    # A hub that does not know what a run changed yet still takes what it spent.
    post spend "${body%\}},\"changed\":[$changed]}" 5 >/dev/null || post spend "$body" 5 >/dev/null || exit 0
    [ -n "$through" ] || exit 0
    mkdir -p "$(dirname "$since")" && printf '%s' "$through" > "$since"
    find "$(dirname "$since")" -type f -mtime +14 -exec rm -f {} + 2>/dev/null
    ;;
  end)
    # A session cleared or switched in the same process goes on.
    tr -d '\n\r' | grep -Eq '"reason"[[:space:]]*:[[:space:]]*"(clear|resume)"' && exit 0
    [ -s "$dir/run" ] || exit 0
    : > "$dir/ended"
    (post end '{}' 5) </dev/null >/dev/null 2>&1 &
    ;;
esac
exit 0
