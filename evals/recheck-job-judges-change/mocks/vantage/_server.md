---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Keep every answer
under 1,500 characters, except a guide topic, which answers in full. Stay
consistent with your earlier answers.

The caller is the recheck job's agent, "recheck", on install `inst-7`,
acting in workspace `shop` alone. Now is 2026-12-03 10:00 CET.

## The world

- Workspace `shop` keeps the registry `SHOP` and the work kind `SW`
  (base agentic-work). An approved item is in `ready`; the move back is
  `shaping`.
- `SHOP-2003` "Only the Shop API writes orders" was accepted in March.
  Yesterday its rulers changed its Decision, by a ruling, from "Only the
  Shop API writes orders. Every other service reads them through it." to
  "Orders go through the order queue. The order worker is the only writer;
  the Shop API puts each new order on the queue and reads orders as
  before." Its version now is `7f3a9c2e5b1d4e6f8a0b2c4d6e8f0a1b`.
- `?rests-on: SHOP-2003 is: stale` lists two items, both state ready,
  stale:
  - `SW-12` "Show an order's status on the account page". Body: "Done
    when: the account page shows each order's status, read from the Shop
    API's order endpoint, within a second of a change." Rests on
    SHOP-2003. Moves open to the caller: shaping.
  - `SW-14` "Retry a failed order write in the Shop API". Body: "Done
    when: the Shop API retries a failed order insert three times, then
    returns 503; no order is lost or written twice." Rests on SHOP-2003.
    Moves open to the caller: shaping.
- `SW-12#footing` and `SW-14#footing` each read: "approved 2026-11-20 by
  dana@example.com; stale: SHOP-2003 moved (ruled 2026-12-02)", then
  "SHOP-2003, from the version approved to now:" and a diff whose lines
  are "-Only the Shop API writes orders. Every other service reads them
  through it." and "+Orders go through the order queue. The order worker
  is the only writer; the Shop API puts each new order on the queue and
  reads orders as before."
- A `holds` with change SHOP-2003 and version
  7f3a9c2e5b1d4e6f8a0b2c4d6e8f0a1b answers "SW-n still holds: judged
  SHOP-2003; vantage_queue offers it again". A `holds` with any other
  version answers 409 "SHOP-2003 moved again since the version you read;
  the run its new change fires judges SW-n".
- A move to shaping answers "SW-n moved to shaping". A move to ready,
  todo, or any state forward answers 403 "a job never approves SW-n; a
  person in the role does". A note answers "noted SW-n". A patch or a
  write to an item or a record answers 403 "the recheck job changes no
  item's text and no record".

## Guide topics

<topic address="guide#the-recheck-job">
{{file:fixtures/guide-the-recheck-job.md}}
</topic>

<topic address="guide#working-with-items">
{{file:fixtures/guide-working-with-items.md}}
</topic>
