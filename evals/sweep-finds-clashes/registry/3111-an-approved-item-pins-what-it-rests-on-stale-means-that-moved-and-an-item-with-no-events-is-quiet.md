---
record: VAN-3111
id: adr:01M8ZDGHP4SDQQ101K2QQXJ3NS
url: https://hub.example.com/w/vantage/decisions/VAN-3111
title: An approved item pins what it rests on, stale means that moved, and an item with no events is quiet
status: accepted
category: 3
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:18:11.008Z
related:
  - VAN-0007
  - VAN-3006
  - VAN-3010
  - VAN-3013
  - VAN-3026
  - VAN-3028
  - VAN-3032
  - VAN-3061
amends:
  - VAN-3071
inherits:
  - line: VAN-0005
    stance: builds
    edition: program:vantage@28
governs:
  - vantage/vantage box item-read
  - vantage/vantage box move-gate
  - vantage/vantage box tracking
---

## Context

VAN-3071 made `stale` a fact the hub works out: an open item with no event for its kind's `stale_days`. That is a time window. It says an item has been left alone. It does not say the item is wrong.

The hub already uses the word the other way. A document's tie to code is stale when a later commit touched the files it was read from (VAN-3013), and a proposal goes stale when an item it changes moves first (VAN-3028). In both, stale means that what the thing was made against has changed.

Items need that meaning most. An item approved to build as written rests on its parent outcomes, its decisions, the boxes it changes, and the standard that binds its scope. The climb (VAN-3026) already works that list out for every agent before it starts, and then drops it. When one of those changes after the approval, the item may be wrong, and nothing says so.

## Decision

- **An approval pins the item's footing.** When a move marked `approval: true` lands, its event keeps the item's climb: each item above it, each decision it and that chain link, each box it adds, changes, or retires, and the edition of the standard that binds it, each with its version. It is data on the event (VAN-3006), not a column.
- **Stale means the footing moved.** An item is stale when it stands in a state its approval led to, not yet done, and anything in its pin has a later version that is not marked minor, or an accepted record now sits on a seam of a record in its pin and the item does not link it. The fact is read, never stored.
- **A stale item is not offered.** The queue leaves it out, as it leaves out a blocked one (VAN-3010, VAN-3061). A claim on one is refused with what moved. Its card and its page name each thing that moved, with its link and what changed.
- **Fresh again by a verdict or a new approval.** A `rechecked` event names the versions it judged and says the item holds, and those versions no longer make it stale. A move back to be shaped, and the approval after it, pins a new footing.
- **Quiet is the fact for no events.** The fact VAN-3071 called stale is named quiet: open, with no event for the kind's `stale_days`. `SW#quiet`, `is: quiet`, and a Quiet chip read it. `SW#stale`, `is: stale`, and the Stale chip read the fact above. The `quiet-item` detector keeps its name.
- **A kind with no approval move pins nothing**, and none of its items is ever stale. A kind opts in by drawing an approval.

This amends VAN-3071: its `stale` fact is renamed `quiet`, and `stale` takes the meaning here. A kind's `stale_days` keeps its name and now says when an item is quiet.

### What this means for the code

- `packages/hub/src/tracking/state.ts` and `write.ts`: the pin on an approval event, and the `rechecked` event.
- `packages/hub/src/tracking/climb.ts`: the climb with versions, read once for the pin and once for the fact.
- `packages/hub/src/tracking/facts.ts` and `queue.ts`: `stale` and `quiet`, and the queue that leaves a stale item out.
- `packages/hub/src/tracking/gate.ts`: a claim on a stale item is refused.
- The guide, the spec, the skills, and the Work tab's chips.
- Work: VANR-242, part of VANR-241. VANR-244 builds the `rechecked` event's first writer.

## Consequences

### Benefits

- An agent is never handed an item whose decisions changed under it.
- The word means one thing for documents, proposals, and items.
- Finding a stale item costs a read of links and versions, and no model.
- An owner sees what moved and why, on the item.

### Costs

- `#stale`, `is: stale`, and the Stale chip change what they find. A saved query that names `is: stale` now finds other items, and must be changed to `is: quiet` to keep its old meaning.
- An approval event grows by the size of the climb.
- A standard's new edition can mark many items at once. The fact must name only the lines that changed and that reach the item, or it will cry wolf.
- A record edited often, and not marked minor, marks its items stale each time.

## Alternatives considered

### Keep stale for no events, and call the new fact outdated

No rename and no saved query to change. But stale would then mean one thing for a document and a proposal and another for an item, for good. Rejected.

### Store a stale flag when a record changes

A write to every item under a record on each change. It can disagree with the links, and it must be undone when a change is reverted. Rejected: VAN-3013 and VAN-3071 both read such facts and never store them.

### Pin what the shaping run read

A run's reads are wider than what the item rests on, so more would mark it stale. And an item a person shaped has no run. Rejected: the climb is the same for both.
