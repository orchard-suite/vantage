#!/bin/sh
# Runs when an agent ends its turn. A key named to a person carries its
# title at every mention (VAN-0005). The reply is already on screen and a
# hook cannot change it, so the turn is sent back for one short line that
# titles each key as [SW-12 (Title)](url), never the reply again. It goes
# back when the reply holds a link to a hub thing whose text is the key
# alone, [SW-12](https://hub/w/shop/work/SW-12), or
# a bare key of a kind the same reply links, so the key is surely a hub's
# and not a look-alike such as UTF-8. A second stop passes, so a reply is
# sent back at most once. It reads the hook's input on stdin only: no
# network, no model, no jq. A session whose words the hub's chat draws
# (its host says so in VANTAGE_CHAT_DRAWN) is never sent back: that chat
# titles every key itself, so the line would only repeat the answer.
#
# The same line mends the hub's own words (VAN-0010): a reply about a hub
# thing that names a link between items, a "wait link" or `waits-on`
# outside code, is asked to say it as a person would, blocked by.
set -u
[ -z "${VANTAGE_CHAT_DRAWN:-}" ] || exit 0
input="$(tr -d '\n\r')"
case "$input" in
  *'"stop_hook_active": true'* | *'"stop_hook_active":true'*) exit 0 ;;
esac
KEY='[A-Z][A-Z0-9]{1,11}-[0-9]{1,9}'
HUB='\(https?://[^)[:space:]"]*/w/[^)[:space:]"]*\)'
links="$(printf '%s' "$input" | grep -oE "\[$KEY( \([^]\"]*\))?\]$HUB")"
untitled="$(printf '%s\n' "$links" | grep -oE "^\[$KEY\]" | tr -d '[]')"
prefixes="$(printf '%s\n' "$links" | grep -oE "^\[$KEY" | tr -d '[' | sed -E 's/-[0-9]+$//' | sort -u)"
bare=""
if [ -n "$prefixes" ]; then
  # Every Markdown link and code span out, then the keys left are bare.
  rest="$(printf '%s' "$input" | sed -E 's/\[[^]]*\]\([^)]*\)//g; s/`[^`]*`//g')"
  for k in $(printf '%s' "$rest" | grep -oE "(^|[^A-Za-z0-9./#:@_-])$KEY" | grep -oE "$KEY"); do
    printf '%s\n' "$prefixes" | grep -qx "${k%-*}" && bare="$bare $k"
  done
fi
keys="$(printf '%s\n' $untitled $bare | grep . | sort -u | tr '\n' ' ' | sed 's/ $//')"
# The hub's names for a link between items, in a reply that links a hub thing: code spans and links out, then whole words.
inside=""
if [ -n "$links" ]; then
  said="$(printf '%s' "$input" | sed -E 's/\\n/ /g; s/\[[^]]*\]\([^)]*\)//g; s/`[^`]*`//g')"
  inside="$(printf '%s' "$said" | grep -oiE "(^|[^A-Za-z0-9_-])(wait[- ]links?|waits-on|part-of|came-from)($|[^A-Za-z0-9_-])" | grep -oiE "wait[- ]links?|waits-on|part-of|came-from" | tr 'A-Z' 'a-z' | sort -u | tr '\n' ',' | sed 's/,$//; s/,/, /g')"
fi
[ -n "$keys" ] || [ -n "$inside" ] || exit 0
reason=""
[ -z "$keys" ] || reason="Your reply names $keys without a titled link. It is already on screen, so never send it again. Send one short line that titles each one as [KEY (Title)](url), with the title and URL the hub's answer gave (vantage_read the key if you do not have them), and title every mention of a key from now on."
if [ -n "$inside" ]; then
  [ -z "$reason" ] || reason="$reason "
  reason="${reason}Your reply says $inside, the hub's own words for a link between items, and a person does not know them. It is already on screen, so never send it again. Send one short line that says it as a person would: one item is blocked by another, is part of another, or came from a request. Never name a link to a person from now on."
fi
printf '{"decision":"block","reason":"%s"}\n' "$reason"
