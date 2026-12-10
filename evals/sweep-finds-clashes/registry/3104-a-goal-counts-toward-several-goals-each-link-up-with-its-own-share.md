---
record: VAN-3104
id: adr:01M8WBE6BA310M3DS793VPZB94
url: https://hub.example.com/w/vantage/decisions/VAN-3104
title: A goal counts toward several goals, each link up with its own share
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T21:44:13.400Z
related:
  - VAN-3006
  - VAN-3007
  - VAN-3015
  - VAN-5001
  - VAN-5016
amends:
  - VAN-3085
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3108
---

## Context

A department head sets a few weighted goals. A lead's goals each serve one or more of them. A lead's goal can serve four parent goals at once, with a share of each. Weights for a review portal are worked out that way: each parent's weight is split among the goals that serve it, and a goal adds up its shares.

VAN-3085 gave a goal one parent and one weight. A goal that serves several parents could not say so. Linked under each, its one weight would count in full under every parent, so each parent's progress would be wrong and each would warn that its weights miss 100.

## Decision

- **A goal may be `part-of` several goals.** A goal linked `part-of` another goal keeps the parents it has; a new parent is added, not swapped. Its first parent is its place in the tree: where a goals view nests it and what `parent` names. Work and every kind that is not a goal keep one parent, as before.
- **Each link up may carry a share,** a number from 0 to 100: the goal's share of that parent. The `linked` event carries it (VAN-3006), through the one gate (VAN-3007), and linking the same parent again with another share changes it. `vantage_item` link takes `share`; so does `POST /items/:item/links`.
- **A parent rolls up by shares.** A child counts under a parent at its link's share, and at its own `weight` when the link has none. The siblings that should sum to 100 are the shares under one parent.
- **`weight` stays the goal's share of its workspace's year** (or of its one parent, when its link has no share). A goal's card names each parent with its share.
- **No new tools (VAN-5001).** The share is a field of an existing link, not a new relation.

## Consequences

### Benefits

- Goals cascade the way people really plan them: one team goal can serve several department goals.
- Every parent's progress is right, and its weights warn only when its shares truly miss 100.
- The math matches the way review weights are worked out, so a team's goals and a department's agree without a spreadsheet.

### Costs

- A new column on item links and a new field on the `linked` event.
- The item route contract and the `vantage_item` write pin move once, which resets each person's approval of that tool.
- A goal with several parents nests under one of them in a goals view; the others are named beside it.

## Alternatives considered

### Link each goal under its primary parent only

No engine change. Each parent would roll up only part of what serves it, and the review math could not be read from the hub.

### Link under every parent with one weight

No engine change. A goal's full weight would count in every parent, so every rollup would be wrong.

### A new relation for contribution, beside part-of

Two relations would mean the same thing to a reader, and every reader of a goal's parents would have to read both.
