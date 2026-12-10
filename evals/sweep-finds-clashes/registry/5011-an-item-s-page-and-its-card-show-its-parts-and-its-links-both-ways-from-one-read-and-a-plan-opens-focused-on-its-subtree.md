---
record: VAN-5011
id: adr:01M8PCXDGCC3N3PG98JPNT01A2
url: https://hub.example.com/w/vantage/decisions/VAN-5011
title: An item's page and its card show its parts and its links both ways from one read, and a plan opens focused on its subtree
status: accepted
category: 5
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T14:14:34.245Z
related:
  - VAN-5010
  - VAN-3005
  - VAN-5002
  - VAN-3036
  - VAN-3042
  - VAN-3050
  - VAN-0005
governs:
  - vantage/vantage box pages
---

## Context

An outcome with four parts, some in another workspace's kind, one waiting on another, reads right to an agent: its card says "proof: 4 items (4 not started)" and its forecast comes "from the last of 4 open parts". Its page shows none of that. It counts the open parts and lists no part, names no parent in the breadcrumb, shows only the links the item makes itself (never the ones made to it), and has no way into the roadmap with the item in view. The card for agents says counts too, so neither people nor agents can follow the tree from the item.

The tools Vantage measures itself against all put the item's place in the tree on its page:

- **Linear** lists sub-issues under the parent, with their properties, and a sub-issue names its parent and can drop it. Relations (blocks, blocked by, related, duplicate) sit on the issue. Projects carry a timeline.
- **Jira** shows the parent in the breadcrumb, a child work item table with progress, and a Linked work items section by link type; plans draw dependency arrows on a timeline.
- **GitHub** shows sub-issues with their progress and the parent on the issue, and Projects group and filter by parent and draw a roadmap layout.
- **Azure DevOps** has a Related Work section on the form and a Links tab grouped by link type with a count per group (parent, child, predecessor, successor, related, duplicate); Delivery Plans draw dependency lines across teams.

## Decision

- **One read of an item's relations.** The hub reads an item's parts (the items whose parent it is, in any workspace the reader may see), its parent chain to the top, and its links in both directions, grouped by relation: waits on and blocks, relates, duplicates and duplicated by, toward and worked toward by, came from and led to, decisions, boxes and views, and proof. A key the reader may not see is counted, never named. The page and the agent's card read the same answer.
- **The page shows the tree.** The breadcrumb is the workspace, the kind, then each parent's key down to this one. A Parts section lists each part with its key as a link, its title, its state, its owner, its forecast, and its workspace when it differs, under a bar of done of total; a person who writes the item adds a part by key or detaches one. A Links section lists every group, each target a link. The forecast's "open parts" line links to the Parts section and names the part that sets the date: the open part with the latest 85% date.
- **The card lists, not counts.** `vantage_read` of an item lists its parts and its links, each with its URL, up to a page of each, and names the read for the rest (`<key>#parts`, `<key>#links`).
- **A plan focuses on an item.** The query language takes `under: <key>`: the item and every item below it. An item's page opens its plan, the roadmap surface (lanes, timeline, path) over `under: <key>`, at `/w/<workspace>/work/<key>/plan`; a card there opens the item's page, and the plan links up to its parent's plan and back to the item.

### What this means for the code

- `packages/hub/src/tracking/related.ts`: the one read of parts, parent chain, and links both ways.
- `packages/hub/src/tracking/where.ts` and `query-compile.ts`: `under:`.
- `packages/hub/src/web/item-related.ts` and `item-page.ts`: the breadcrumb, Parts, Links, and the plan page.
- `packages/hub/src/text/item-text.ts` and `items.ts`: the card's parts and links, and the `#parts` read.

## Consequences

### Benefits

- People and agents follow one truth: what the card says is what the page shows.
- An outcome's parts in other programs are one click away, and a part finds its outcome from the breadcrumb.
- The plan for one outcome is a link, with no query to type.

### Costs

- Each item read does a few more queries: its parts, its incoming links, and its parent chain.
- The card grows by a page of parts and links at most; past that it names the read.

## Alternatives considered

### Counts on the card, lists only on the page

Rejected: people and agents would see different truths, and an agent would need a second read for what a person sees at once.

### Focus the Work tab with a query of keys

Rejected: a list of keys goes stale when a part is added, and a deep tree makes a long address. `under:` is worked out on each read.

### A separate dependency page per item

Rejected: the roadmap surface already draws lanes, a timeline, and the waits path; a second surface would drift from it.
