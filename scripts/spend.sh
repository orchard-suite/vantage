#!/bin/sh
# What a session spent so far (VAN-3065), read from its own transcript and
# its helper agents' transcripts beside it: tokens by kind for each model,
# in the one shape every runtime sends (ORC-4007), and the peak, the most
# context one of the session's own turns read since the report before.
# Totals only: no words of the session leave this file. It prints the
# report's body on one line and the newest message it counted on the next;
# nothing when the session used no tokens. A shell and awk alone, as the
# rest of the session hook, so every machine the plugin runs on reports.
#   sh spend.sh <transcript> [since]
#
# Each transcript line is one JSON object. A key outside a string is never
# escaped and one inside a string always is, so a plain search for `"key":`
# finds only real keys. A model message's line holds `message` with its
# id, role, and model before its content, and its usage after it; a tool's
# input inside the content is real JSON too, so the model is the first one
# after `message`, and the usage the last in the line.
set -u
transcript="${1:-}"
since="${2:-}"
[ -f "$transcript" ] || exit 0
helpers="${transcript%.jsonl}/subagents"
set -- "$transcript"
if [ -d "$helpers" ]; then
  for f in "$helpers"/*.jsonl; do
    [ -f "$f" ] && set -- "$@" "$f"
  done
fi
# grep hands awk only the lines that carry a usage, each file after a line
# no JSON line can be, since a slow awk pays for every byte it reads.
for f in "$@"; do
  echo '-- file'
  grep -F '"usage":{' "$f"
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
function last(s, key,   i, j) {
  j = 0
  while ((i = index(substr(s, j + 1), "\"" key "\":")) > 0) j += i
  return j
}
$0 == "-- file" { file++; next }
{
  m = at($0, "message")
  if (!m) next
  msg = substr($0, m)
  if (str(msg, "role") == "user") next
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
  if (file == 1 && !index($0, "\"isSidechain\":true")) {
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
}
'
