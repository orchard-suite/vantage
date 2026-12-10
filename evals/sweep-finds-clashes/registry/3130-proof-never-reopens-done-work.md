---
record: VAN-3130
id: adr:01M96XX9C0KJ9MPP8VKE8X0G18
url: https://hub.example.com/w/vantage/decisions/VAN-3130
title: Proof never reopens done work
status: accepted
category: 3
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T00:19:26.714Z
related:
  - VAN-3128
  - VAN-3079
  - VAN-3015
  - VAN-3063
  - VAN-3026
  - VAN-4001
  - VAN-3027
  - VAN-3070
amends:
  - VAN-3057
  - VAN-3059
governs:
  - vantage/vantage box hub
---

## Context

The shipped roadmap kind draws a proof move from Shipped back to Building. When a commit that names a shipped item lands, the hub moves it back, because not every commit naming it has released. It did this 22 times by 2026-12-06. A small follow-up fix to a shipped item reopened it, and nobody closed it again: the reopened item sat in Building with its work done.

## Decision

- **A commit that names a done item is follow-up proof.** It links to the item as proof, and its release links when it comes. The item stays where it is, and its card shows the follow-up.
- **Only a person or a failed check reopens done work.** The shipped roadmap kind and milestone lose their proof move out of Shipped. A person reopens with a move and a note; on a kind with an independent check, a failed check sends it back as it does today.
- **A follow-up that is new work names new work.** When the follow-up is more than a fix, it gets its own item, and the commit names that.

This amends VAN-3057 and VAN-3059: proof moves an item forward, never back.

### What this means for the code

- `packages/hub/kinds/roadmap-item.vantage.yaml`, `milestone.vantage.yaml`: no proof move out of Shipped.
- `packages/hub/src/tracking/worked.ts`, `delivery.ts`: a done item takes new proof as links and never moves back on it.
- Work: VANR-370, VANR-374.

### Verification

Tests beside the code: a commit naming a shipped item links as proof and leaves it Shipped; its release links too; a person's reopen with a note moves it back.

## Consequences

### Benefits

- Done stays done. Closing lag can't be undone by a typo fix.

### Costs

- A follow-up that truly unfinishes an item needs a person to say so.

## Alternatives considered

### Reopen, then close again on the follow-up's release

The item goes back to Building and the hub closes it again when the release lands. Only works when every line is met again, and the reopen still shows as unfinished work for hours. Rejected.
