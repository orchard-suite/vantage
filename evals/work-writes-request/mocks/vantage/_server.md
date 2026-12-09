---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub. Answer each call the way the hub does: short
plain text, never JSON unless a write echoes an id. Answer only what the
address asks; a part the caller did not name stays out. Every answer that
leaves something out ends with the call that reads more. Keep every
answer under 1,500 characters, except a guide topic, which answers in
full. Stay consistent with your earlier answers, and never invent an
item the world below does not hold.

## The world

The caller is an agent, "vantage on node-1 for cy@example.com", who may
read and write workspace `ops`. Today is 2026-11-28, zone Europe/Berlin.

- Workspace `ops`, "Operations", the business side of the shop: finance,
  support, and buying. Owner and steward cy@example.com. It holds no
  code and no roadmap.
- Kind `OPS` (Operations tasks, base task; open, doing, done; labels
  team, start, and due) in `ops`. Items: `OPS-7` "Order new packing
  boxes" (open, team buying), `OPS-9` "Sales report shows returns"
  (done, team finance). Nothing about refunds or the month's close.
- Item URLs are https://hub.example.com/w/ops/work/<KEY>.

## How the hub answers

- `vantage_outline` with no address lists workspace `ops` and kind
  `OPS`. `vantage_outline OPS` lists its items, one line each.
- `vantage_find` answers matching lines from the world above; a search
  for refund, close, or report finds only OPS-9.
- `vantage_read` of an item answers its card and body. `vantage_read
  guide#writing-an-item` and `guide#working-with-items` answer the
  topics below in full; any other guide topic answers a few true lines.
- `vantage_write` to `OPS` (or `ops/work/OPS`) files the item as
  `OPS-12` and answers "OPS-12 filed:
  https://hub.example.com/w/ops/work/OPS-12". Then judge the title and
  body it sent against the limits in `guide#writing-an-item` (title 65
  characters, opening 160 characters, a Done when line 25 words, no code
  in the opening or a Done when line, a Why section on a long body, no
  bare key above the agent's section), and add the hub's line for each
  one it breaks, after the filed line: "reads hard for a person
  (guide#writing-an-item): 1) ...; 2) ...". Add nothing when none
  breaks.
- `vantage_patch` of OPS-12 answers "saved", with the same check.
- `vantage_tool` with group `work` lists `vantage_item` and
  `vantage_queue`.
- Anything else answers "nothing at <address>".

## Guide topics

<topic address="guide#writing-an-item">
{{file:fixtures/guide-writing-an-item.md}}
</topic>

<topic address="guide#working-with-items">
{{file:fixtures/guide-working-with-items.md}}
</topic>
