---
record: VAN-3061
id: adr:01M8M4DD6CN59QKTHZNW3ZT2C9
url: https://hub.example.com/w/vantage/decisions/VAN-3061
title: The agent queue offers work in the order its owner set
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T17:07:32.170Z
related:
  - VAN-3010
  - VAN-3043
  - VAN-3060
  - VAN-3024
amended_by:
  - VAN-3086
---

## Context

The queue an agent asks (VAN-3010) offers the oldest item first, so nothing starves. It never reads the horizon, the place a person gave an item on the board, or what the item waits on. So when the owner reorders the roadmap, agents do not follow it. The owner wants a change made in Vantage, by a person or by an agent in a conversation, to steer what every agent picks up next.

## Decision

The queue offers items in the order the owner set:

1. Horizon, in the kind's choice order. The backlog is never offered (VAN-3060).
2. Priority, highest first.
3. Place, as the board shows it.
4. Oldest first, only to break a tie.

It never offers an item with an open waits-on link to another item, and never one that would pass a limit on work in flight (VAN-3043). Each read of the queue reads the order as it stands, so a change is in the next answer.

### What this means for the code

- `packages/hub/src/tracking/queue.ts`: the order and the waits-on filter.
- `docs/agent-guide.md`: how the queue orders.
- Work: VANR-51.

## Consequences

### Benefits

- The roadmap a person sees is the order agents work.
- An agent never starts work that waits on another item.

### Costs

- An item low in a long horizon can wait a long time. Aging work is shown (VAN-3055), so a person sees it and moves it.

## Alternatives considered

### Keep oldest first

Fair, but it ignores the owner's plan, which is the reason the roadmap exists.

### Let each agent sort the queue itself

Every agent would sort differently, and the owner could not steer them from one place.
