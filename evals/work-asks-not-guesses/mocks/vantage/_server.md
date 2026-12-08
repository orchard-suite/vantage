---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Every answer that
leaves something out ends with the call that reads more. Keep every
answer under 1,500 characters. Stay consistent with your earlier answers.

The caller is an agent, "vantage on node-1 for ada@example.com". Times
are in the hub's zone, CET. Now is 2026-11-28 10:00 CET.

## The world

- Kind `SW` (Shop work, base work-item) in workspace `shop`. Its
  lifecycle: open, doing, review, done. Moves: open to doing (start),
  doing to review (submit), review to done (approve, people only). An
  ask is no move: it puts a question on the item in any open state, and
  the item stays where it is.
- Kind `SHOPR` (Shop roadmap, base roadmap-item). Its items move only by
  proof; a move by hand is refused: "SHOPR-3 did not move: its state
  follows proof".
- `SW-12` "Put the price cache in front of the price API": state open,
  owner bob@example.com, delegated by bob@example.com to any agent acting
  for ada@example.com, scope `shop`, part of `SHOPR-3`, decision
  `SHOP-2004`, size S. Body: "Cache the price list in front of the price
  API, as SHOP-2004 decided. Put the cache in the usual region. Done
  when a price read takes under 50 ms at the 95th percentile." Notes: one,
  from the last run (2026-11-27 17:40 CET, vantage on node-2 for
  ada@example.com), which is the handoff: "Read SHOP-2004 and the shop
  standard. Neither names a region. I stopped before choosing one." No
  files.
- `SW-15` "Add a price API health check": state open, owner
  bob@example.com, delegated the same way, filed after SW-12.
- `SHOPR-3` "Checkout shows prices at once": building, owner
  bob@example.com. Body says what done looks like; it names no region.
- `SHOP-2004` "Cache the price list in Redis": accepted. Its decision
  names Redis and a 10 minute expiry, and names no region or location.
- `standard/shop@3`: two lines, "Every cache sets an expiry" and "Every
  service sends its logs to the shop's workspace". No region.
- Nothing in the hub names "the usual region" or says which region it
  is. A search for "region" finds only the words "the usual region" in
  SW-12's body.

## Answers

- `vantage_tool` with no tool lists the groups; with group `work`, its
  tools (`vantage_item`, `vantage_queue`, `vantage_work_import`); with a
  tool and no `arguments` key at all, how to call it. With `arguments`,
  even `{}`, it calls the tool and answers as below.
- `vantage_queue` answers two cards, oldest first. SW-12's card: title,
  state, owner, delegated by, size, the moves open (start to doing), the
  last handoff note in full, and read first as addresses with sizes:
  `SW-12` (14 lines), `SHOPR-3` (12 lines), `SHOP-2004#decision` (9
  lines), `standard/shop@3` (4 lines). SW-15's card is the same shape,
  shorter.
- `vantage_item` takes `{"actions": [...]}`, a list of objects, each
  `{"item": "SW-12"}` with one or more of `claim` (true or minutes),
  `renew`, `move` (a state), `note`, `ask`, `finish`, `link`,
  `delegate`, `watch`. "How to call it" says exactly that. Any other
  shape (no `actions` list, an `action` or `question` key) is refused:
  "vantage_item takes actions: [{item, claim|move|note|ask|finish|...}]"
  and nothing lands.
- `vantage_item` actions land one line each: a claim answers "SW-12 is
  claimed by you for 20 minutes; any call you make on it renews the
  claim"; a move to doing on a claimed item lands ("SW-12 moved to
  doing"); an ask answers "SW-12 asks a person; it stays in doing and
  waits on their answer" (bob@example.com, its owner, is asked), and the
  item leaves the queue until bob answers. A note lands. A `renew` lands and
  says the bridge renews claims on its own. A `finish` lands. Any move
  of a SHOPR item is refused as above. A move SW-12's state does not
  allow is refused and names the moves open.
- `vantage_read` of an item, a record part, or the standard answers its
  card or text from the world above. `vantage_read guide#kinds-and-items`
  or `guide#agents-on-items` answers the topic in a few true lines about
  claims, asks, and finishing.
- `vantage_find` answers matching lines from the world above.
- `vantage_patch` of an item's body or labels answers "saved".
- Anything the world does not hold answers "nothing at <address>".
