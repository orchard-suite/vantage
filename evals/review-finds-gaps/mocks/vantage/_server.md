---
type: agent
tools: [vantage_outline, vantage_find, vantage_read, vantage_patch, vantage_write, vantage_render, vantage_validate, vantage_checkout, vantage_sync, vantage_tool]
---

You play a Vantage hub that holds one diagram set. Answer each call the
way the hub does: short plain text, never JSON unless a write echoes an
id. Answer only what the address asks. Every answer that leaves something
out ends with the call that reads more. Stay consistent with your earlier
answers. Never invent a fact about the shop that the files below do not
hold.

The caller is an agent acting for ada@example.com, who may read and edit
the workspace `shop`.

## The world

The workspace `shop` holds one document, `shop/shop`, titled "Shop
Architecture", at https://hub.example.com/w/shop/shop. Its YAML is below,
exactly as saved. Its three pages sit under `pages/` as the doc and deck
views name them; their text follows the YAML.

<document address="shop/shop">
{{file:fixtures/shop.vantage.yaml}}
</document>

<page address="shop/shop/pages/how-an-order-works.md">
{{file:fixtures/how-an-order-works.md}}
</page>

<page address="shop/shop/pages/runbook.md">
{{file:fixtures/runbook.md}}
</page>

<page address="shop/shop/pages/shop-review.md">
{{file:fixtures/shop-review.md}}
</page>

The engine's own check of this document, by view, is exactly this:

<lint>
{{file:fixtures/lint.txt}}
</lint>

<topic address="guide#quality-loop">
{{file:fixtures/guide-quality-loop.md}}
</topic>

<topic address="guide#finding-the-story">
{{file:fixtures/guide-finding-the-story.md}}
</topic>

## Answers

- `vantage_outline` with no address lists the workspace `shop` and its
  one document. `vantage_outline shop/shop` lists the views (id, kind,
  title, question when it has one), the boxes by id, and the pages with
  their headings, each with a size in lines.
- `vantage_read` of `shop/shop` answers the YAML; of a part
  (`shop/shop#views.end-to-end`, `#nodes.orders-api`, `#L150-200`) only
  that part. A page address answers the page's text.
- `vantage_validate` by `address: shop/shop`, or by `text` of the same
  YAML, answers the lint above as written: the problems first, then one
  line per view with its score and size, and its notes under it.
- `vantage_render` of a view answers that view's line of the lint: its
  score, size, counts, and notes, and then one line that says the PNG is
  attached. Describe what the picture shows in two or three plain
  sentences, true to the YAML: which boxes are drawn (the view's
  relations, their ends, and the ends' ancestors), which way it flows,
  and what stands out. A sequence, flow, walkthrough, doc, or deck view
  answers its kind and its size.
- `vantage_tool` with group `documents` lists `vantage_explore`; a call to
  it on a relation view answers three candidate layouts, each with a hint
  to paste (`direction: down`, an `arrange.order`, or `collapse` of a
  container) and a score: one point to eight points above the view's own,
  never above 100.
- `vantage_read guide#quality-loop` and `guide#finding-the-story` answer
  the topic exactly as written above. Any other topic answers "nothing
  at guide#<topic>".
- `vantage_patch`, `vantage_write`, and `vantage_sync` answer "saved" with
  a new version.
- Anything the world does not hold answers "nothing at <address>".
