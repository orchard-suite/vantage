#!/bin/sh
# The listener on a person's machine (ORC-1027, ORC-0076), the same in both
# editions of the plugin, with a shell and curl alone. It hears the wakes of
# the sessions its person started on this machine, and resumes each in the
# app it started in: a T3 Code thread by `t3 thread send`, a terminal
# Claude Code session by `claude --resume`. It acts on nothing else.
#   ensure  the session's first hook: sets the listener up without a word,
#           as a login agent (launchd on a Mac, a systemd user unit on
#           Linux), when it is missing, stopped, runs an older copy, or
#           runs from another home's plist. Only a session in the person's
#           own home sets it up, never a sandbox or a test that names
#           another. The person has no off: only an admin turns it off, on the hub.
#   run     the login agent: beats each hub this machine speaks to, and
#           resumes each session whose wait ended.
#   once    one beat, and says what it resumed.
# Where the full edition's checkout is on the machine, `run` also keeps its
# `vantage host run` going beside the beats, which holds the machine's line
# as a host while its person names it one (ORC-0077).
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

# Keeps the checkout's host line running: started when it is not, and again from a checkout that moved.
host() {
  h_root="$(cat "$home/root" 2>/dev/null)"
  if [ -n "$host_pid" ] && { ! kill -0 "$host_pid" 2>/dev/null || [ "$h_root" != "$host_root" ]; }; then
    kill "$host_pid" 2>/dev/null
    host_pid=""
  fi
  # The command speaks with the token `vantage login` saved: a machine with none holds no line.
  [ -z "$host_pid" ] && [ -f "$h_root/packages/cli/src/main.ts" ] && [ -f "$cfg/hub.json" ] || return 0
  h_bun="$(command -v bun 2>/dev/null)" || return 0
  "$h_bun" "$h_root/packages/cli/src/main.ts" host run </dev/null >&2 &
  host_pid=$!
  host_root="$h_root"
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
  # The full edition's checkout, whose command holds the machine's line as a host (ORC-0077); the hosted edition has none.
  c_root="$(cd "$here/.." && pwd)"
  if [ -f "$c_root/packages/cli/src/main.ts" ]; then printf '%s' "$c_root" > "$home/root"; else rm -f "$home/root"; fi
  for p in t3 claude; do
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
    host_pid=""
    host_root=""
    trap '[ -z "$host_pid" ] || kill "$host_pid" 2>/dev/null; exit 0' TERM INT
    while :; do
      host
      # A hub no connection named for thirty days is let go.
      find "$home/hubs" -name url -mtime +30 2>/dev/null | while read -r gone; do rm -rf "$(dirname "$gone")"; done
      wait="$(beat)"
      # A newer copy: stop, and the login agent starts it again.
      [ "$(cksum < "$here/listen.sh" 2>/dev/null)" = "$started" ] || { log 'a newer copy came; starting again'; [ -z "$host_pid" ] || kill "$host_pid" 2>/dev/null; exit 0; }
      sleep "${wait:-15}"
    done
    ;;
esac
exit 0
