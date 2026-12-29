#!/bin/sh
# What a run spent so far (VAN-3065), read from the transcript of each
# session it has had (a cleared conversation goes on in the same run) and
# their helper agents' transcripts beside them: tokens by kind for each
# model, in the one shape every runtime sends (ORC-4007), and the peak, the
# most context one of its own turns read since the report before. Each
# session counts only the turns it ran: a resumed session's transcript
# starts with copies of the turns before it, still stamped with the session
# that ran them, and a forked one's copies are marked with the session they
# came from. Totals only: no words of a session leave this file. It
# prints the report's body on one line, the newest message it counted on
# the next, and then a line for each folder whose files the run's tools
# changed: how many times, a tab, and the folder, notes and docs left out;
# nothing when the run used no tokens. A shell and awk alone, as
# the rest of the session hook, so every machine the plugin runs on reports.
#   sh spend.sh <since> <transcript>...
#
# Each transcript line is one JSON object. A key outside a string is never
# escaped and one inside a string always is, so a plain search for `"key":`
# finds only real keys. A model message's line holds `message` with its
# id, role, and model before its content, and its usage after it; a tool's
# input inside the content is real JSON too, so the model is the first one
# after `message`, and the usage the last in the line.
set -u
since="${1:-}"
[ "$#" -gt 1 ] || exit 0
shift
# grep hands awk only the lines that carry a usage, each file after a line
# no JSON line can be that names its session and whether it is a helper's,
# since a slow awk pays for every byte it reads.
for transcript in "$@"; do
  [ -f "$transcript" ] || continue
  session="$(basename "$transcript" .jsonl)"
  echo "-- file $session main"
  grep -F '"usage":{' "$transcript"
  helpers="${transcript%.jsonl}/subagents"
  [ -d "$helpers" ] || continue
  for f in "$helpers"/*.jsonl; do
    [ -f "$f" ] || continue
    echo "-- file $session helper"
    grep -F '"usage":{' "$f"
  done
done | awk -v since="$since" '
function at(s, key) { return index(s, "\"" key "\":") }
function num(s, key,   i, rest) {
  i = at(s, key)
  if (!i) return 0
  rest = substr(s, i + length(key) + 3)
  return match(rest, /^[0-9]+/) ? substr(rest, 1, RLENGTH) + 0 : 0
}
function str(s, key,   i, rest) {
  i = index(s, "\"" key "\":\"")
  if (!i) return ""
  rest = substr(s, i + length(key) + 4)
  return substr(rest, 1, index(rest, "\"") - 1)
}
# Counts each file a tool of the message changed, on its folder, once a call.
function edits(s,   i, n, id, path) {
  while ((i = index(s, "\"type\":\"tool_use\"")) > 0) {
    s = substr(s, i + 17)
    n = str(s, "name")
    if (n != "Edit" && n != "Write" && n != "MultiEdit" && n != "NotebookEdit") continue
    id = str(s, "id")
    if (id != "" && (id in called)) continue
    called[id] = 1
    path = str(s, n == "NotebookEdit" ? "notebook_path" : "file_path")
    # A path with an escape in it names no folder a plain read can open.
    if (path !~ /^\/.*\// || index(path, "\\") || path ~ /\.(md|mdx|txt)$/) continue
    sub(/\/[^\/]*$/, "", path)
    changed[path]++
  }
}
function last(s, key,   i, j) {
  j = 0
  while ((i = index(substr(s, j + 1), "\"" key "\":")) > 0) j += i
  return j
}
substr($0, 1, 8) == "-- file " { file++; split($0, w, " "); session = w[3]; main = w[4] == "main"; next }
{
  m = at($0, "message")
  if (!m) next
  msg = substr($0, m)
  # A resumed session copies the turns before it, each still stamped with the session that ran it, which counted them.
  sid = str(substr($0, 1, m), "sessionId")
  if (sid == "") sid = str(substr($0, last($0, "usage")), "sessionId")
  if (sid != "" && sid != session) next
  # A forked session copies the turns before it under its own session, each marked with the session it came from.
  if (index(substr($0, last($0, "usage")), "\"forkedFrom\":")) next
  if (str(msg, "role") == "user") next
  edits(msg)
  model = str(msg, "model")
  if (model == "" || substr(model, 1, 1) == "<") next
  id = str(msg, "id")
  key = file ":" (id == "" ? $0 : id)
  u = substr($0, last($0, "usage"))
  input = num(u, "input_tokens"); write = num(u, "cache_creation_input_tokens"); read = num(u, "cache_read_input_tokens")
  # A message written over several lines carries its usage on each: its tokens count once, its times on every line.
  if (!(key in seen)) {
    seen[key] = 1
    hour = num(u, "ephemeral_1h_input_tokens"); if (hour > write) hour = write
    if (!(model in tin)) names[++count] = model
    tin[model] += input; twrite[model] += write; thour[model] += hour; tread[model] += read; tout[model] += num(u, "output_tokens")
  }
  if (main && !index($0, "\"isSidechain\":true")) {
    ts = substr($0, last($0, "timestamp"))
    ts = str(ts, "timestamp")
    if (ts != "") {
      if (through == "" || ts > through) through = ts
      if ((since == "" || ts > since) && input + read + write > peak) peak = input + read + write
    }
  }
}
END {
  if (!count) exit
  for (i = 2; i <= count; i++) for (j = i; j > 1 && names[j - 1] > names[j]; j--) { t = names[j]; names[j] = names[j - 1]; names[j - 1] = t }
  out = "{\"usage\":["
  for (i = 1; i <= count; i++) {
    n = names[i]
    out = out (i > 1 ? "," : "") sprintf("{\"model\":\"%s\",\"input\":%.0f,\"cacheWrite\":%.0f,\"cacheWrite1h\":%.0f,\"cacheRead\":%.0f,\"output\":%.0f}", n, tin[n], twrite[n], thour[n], tread[n], tout[n])
  }
  out = out "]" (peak > 0 ? sprintf(",\"peak\":%.0f", peak) : "") "}"
  print out
  print through
  for (n in changed) print changed[n] "\t" n
}
'
