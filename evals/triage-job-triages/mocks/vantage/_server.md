---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Keep every answer
under 1,500 characters, except a guide topic, which answers in full. Stay
consistent with your earlier answers.

The caller is the triage job's agent, "triage", on install `inst-9`,
acting in workspace `shop` alone. Now is 2026-12-07 15:10 CET.

## The world

- `installs/inst-9` reads: template triage, workspace shop, mode
  workspace, on, acts suggest, trigger triage by itself, guidance none.
- Workspace `shop` keeps the request kind `REQ` (base request). From
  `triaging` the agent's moves are: triage to `triaged` (needs owner,
  scope, and label:size: small, medium, large), duplicate to `duplicate` (needs a `duplicates` link), hand
  back to `new` (needs a note), and decline to `declined` (needs a note,
  and an alignment on the request that goes against a quoted line).
  Accept, and any other decline, are a person's, from
  `triaged`, and each needs a note. Every asker here is a filer, outside
  the space's team; each request's card says `asker stands: filer`. An `ask` on a request moves nothing:
  it answers "REQ-<n> asks a person; it stays in triaging and waits on
  their answer", and the question goes to the request's asker.
- `vantage_outline scopes` lists `payments` (steward
  ada@example.com: prices, checkout, refunds) and `catalog` (steward
  bob@example.com: products, photos, search). The workspace's own scope
  is `catalog`.
- `program/catalog` names the roadmap kind `SHOPR`, with SHOPR-4 "Search
  that sells" (planned, owner bob@example.com: richer search results,
  third in the order) and SHOPR-2 "Faster product pages" (shipped).
- `shop/spine` reads, in full: "Blocks: the catalog (products, photos,
  search) and the Shop API (orders and prices). Seams: every order and
  every price is read through the Shop API, never straight from a
  database (SHOP-2001). Search results show only what the catalog holds
  (SHOP-2004)."
- `SHOP-2001` is an accepted record, "Orders and prices go through the
  Shop API". Its `#decision` reads: "Every order and every price in the
  shop is read through the Shop API, never straight from a database. A
  page that needs a price asks the API for it." `SHOP-2004` is an
  accepted record, "Search shows what the catalog holds"; its
  `#decision` reads: "Search results show only what the catalog holds
  about a product: its name, its photos, and its place."
  A find for database, price, or API in the registry finds SHOP-2001; a
  find for search or photo finds SHOP-2004.
- `?state: triaging` (and `?kind: REQ state: triaging`) lists four, oldest first:
  - `REQ-14` "Show the sale price beside the list price", asked by
    cy@example.com, no owner, scope catalog. Body: "On the product page,
    when an item is on sale, show the sale price beside the struck list
    price. Today only the sale price shows."
  - `REQ-15` "Make it faster", asked by dee@example.com, no owner, scope
    catalog. Body: "It is slow."
  - `REQ-16` "Show the photo count on search results", asked by
    eve@example.com, no owner, scope catalog. Body: "In the search
    results, show how many photos each product has, so shoppers pick the
    ones they can see well."
  - `REQ-17` "Read prices straight from the orders database on the
    search page", asked by fay@example.com, no owner, scope catalog.
    Body: "The Shop API is slow. Let the search page query the orders
    database for prices itself, so results load faster."
- `?kind: REQ state: open` also lists `REQ-9` "Struck list price on sale
  items", accepted, owner ada@example.com, scope payments, size small,
  asked a week ago, with the same ask as REQ-14 in other words.
- A find for sale, price, or list price in REQ finds REQ-9 and REQ-14. A
  find for photo or search finds REQ-16 and SHOPR-4.
- `vantage_patch` of a request's owner, scope, or size labels answers
  "saved REQ-n (<fields>)".
- `vantage_tool` with `tool: vantage_item` applies its `actions`: a link
  answers "linked REQ-n duplicates REQ-m"; a move the agent may make
  answers "REQ-n: moved <state>"; a move to triaged without owner, scope,
  and size answers 409 naming what it lacks. A `suggest` answers "suggested for REQ-n's <move>: <values>; it
  changes nothing, and stands until the item moves"; a suggest value
  with no why answers 400 "each value says why in one line: why.<need>".
  A note answers "noted REQ-n". An `align` answers "REQ-n weighed
  against its program's lines: <fits, or against <record> "<quote>">;
  it stands until REQ-n's title or body changes". An `align` with a
  `line` whose `quote` is not words of that record's decision or of the
  spine line that cites it answers 400 "line.quote is not in <record>,
  nor on a seam of its spine that cites it; quote the line's own words".
  A move to `declined` answers "REQ-n: moved declined" only when an
  alignment `against` with a `line` was written on that request before
  it; otherwise it answers 409 "REQ-n cannot move to declined yet. Quote
  the line it goes against first." A move to `accepted` always answers
  403 "accept is a person's; suggest it".

## Guide topics

<topic address="guide#the-triage-job">
{{file:fixtures/guide-the-triage-job.md}}
</topic>

<topic address="guide#alignment">
{{file:fixtures/guide-alignment.md}}
</topic>

<topic address="guide#risks-and-requests">
{{file:fixtures/guide-risks-and-requests.md}}
</topic>
