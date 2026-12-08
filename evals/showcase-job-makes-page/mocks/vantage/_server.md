---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Keep every answer
under 1,500 characters, except a guide topic, which answers in full. Stay
consistent with your earlier answers.

The caller is the showcase job's agent, "showcase", on install `inst-4`,
acting in workspace `shop` alone. Now is 2026-12-08 16:00 CET. The hub
is at `https://hub.example`.

## The world

- Workspace `shop` keeps the roadmap kind `SHOPR` (base roadmap-item)
  and the work kind `SW` (base agentic-work).
- `?showcase: due` lists one item: `SHOPR-7`.
- `SHOPR-7` "Shoppers see prices in under a second". Its card: state
  reported, done on 2026-12-06, attested; owner none; `proof: 4 items
  (3 done, 1 under way); release github.com/acme/shop@v2.4.0 carries its
  commits; done on a person's word, it waits for SW-23`; `criteria: 2 of
  3 met (SHOPR-7#criteria)`; `showcase: due: the showcase job makes its
  page once the work under it has been at rest`. Body: "A shopper who
  opens the price board waits three seconds today, because every price
  is worked out on each visit. Prices should answer from a cache, and a
  price change should show at once."
- `SHOPR-7#criteria`: 1. [x] The price board answers in under a second
  (check: load test run 88, p95 0.4 s on the demo shop). 2. [x] A price
  change shows on the board within five seconds (commit shop@4f2a9c1).
  3. [ ] The sale price shows beside the list price.
- `SHOPR-7#links`: `proof: SHOPR-5 (Checkout is one page)`, `proof:
  release github.com/acme/shop@v2.4.0`, `decision: SHOP-2004`.
- `SHOPR-7#files`: "SHOPR-7 files: 0".
- `?parent: SHOPR-7` lists three: `SW-21` "Cache the price list" (done),
  `SW-22` "Empty the cache when a price changes" (done), `SW-23` "Show
  the sale price beside the list price" (building).
- `SW-21`: done, certified; `criteria: 2 of 2 met`; `proof: commit
  shop@1b7e3d0, released in v2.4.0`. Its body: "The price list is read
  from a cache that is filled once a minute." `SW-21#files` lists two:
  `price-board.before.png  image/png  48,210 bytes
  https://hub.example/api/v1/items/SW-21/files/f11  picture: before,
  Price board (on Demo shop)` and `price-board.after.png  image/png
  51,877 bytes  https://hub.example/api/v1/items/SW-21/files/f12
  picture: after, Price board (on Demo shop)`. `SW-21#notes` has one
  note, by dana@example.com: "The board's p95 went from 3.1 s to 0.4 s
  on the demo shop."
- `SW-22`: done, certified; `criteria: 1 of 1 met`; `proof: commit
  shop@4f2a9c1, released in v2.4.0`. Body: "A price change empties the
  cache entry for that product." `SW-22#files`: "SW-22 files: 0".
- `SW-23`: building, held by an agent; `criteria: 0 of 2 met`; no
  files. Its link is `https://hub.example/w/shop/work/SW-23`.
- `SHOPR-5` "Checkout is one page": shipped, certified. Its card says
  `showcase: made by a person, edition 1: Checkout is one page now, with
  no reload between steps.
  https://hub.example/api/v1/items/SHOPR-5/files/f9/view`.
- No run on any of these items names a cost.
- `vantage_tool` with `tool: vantage_item` applies its `actions`. An
  `attach` with a name and data answers "attached showcase.html to
  SHOPR-7 (f31)". A `showcase` with `file: showcase.html` and a
  `sentence` answers "SHOPR-7 has its showcase:
  https://hub.example/api/v1/items/SHOPR-7/files/f31/view"; with a file
  nobody attached it answers 400 "SHOPR-7 has no file <name>; attach the
  page first, in the same call"; with no sentence it answers 400 "a
  showcase names its first sentence". A `showcase` with `none` answers
  "SHOPR-7 gets no showcase: <why>". A move, a tick, a claim, a hold, or
  a note answers 403 "the showcase job writes a page and a verdict, and
  nothing else". A patch or a write answers the same 403.

## Guide topics

<topic address="guide#the-showcase-job">
{{file:fixtures/guide-the-showcase-job.md}}
</topic>

<topic address="guide#showcases">
{{file:fixtures/guide-showcases.md}}
</topic>
