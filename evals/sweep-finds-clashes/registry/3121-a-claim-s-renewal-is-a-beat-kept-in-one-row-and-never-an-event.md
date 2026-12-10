---
record: VAN-3121
id: adr:01M922BDD839J3D2GDAV6BRAH1
url: https://hub.example.com/w/vantage/decisions/VAN-3121
title: A claim's renewal is a beat kept in one row, and never an event
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-12-05T03:11:50.157Z
related:
  - VAN-3006
  - VAN-2009
amends:
  - VAN-3010
governs:
  - vantage/vantage box item-write
---

## Context

VAN-3010 says a renewal is an event on the item like any other change. Today each running agent renews its claim by appending a `renewed` event, through the same write path as a real change (`packages/hub/src/tracking/liveness.ts`).

A beat says nothing new. The history already folds renewals into the claim's own line when it shows them. But each beat is a row in the log, a write on the item, and a position in the feed that every reader must pass.

The forces:

- Agents run many at once, and each beats for as long as it works. The count of beats grows with agents and with time, and not with work done.
- VAN-3006 says the events are the truth and the item's state is rebuilt from them.
- A claim must still run out when its run stops.

This record changes one line of VAN-3010, so it waits for its owner.

## Decision

1. **A claim is an event. Its renewal is not.** Taking an item, letting it go, and losing it are events, as now.
2. **A live claim's end time lives in one row, updated in place.** A beat moves that time and writes nothing else.
3. **A lapse is an event.** When a claim has run out, the next reader that offers the item again writes that it lapsed, with the last time it was renewed.
4. **The history reads the same.** A claim's line still says how long it was held and whether it was renewed.
5. **Old `renewed` events stay.** The kind is never removed, and a reader may still meet one.

In VAN-3010, "A claim, a renewal, a release, a run record, and a question are events on the item like any other change" becomes "A claim, a release, a lapse, a run record, and a question are events on the item like any other change. A renewal moves the claim's end time in its own row."

### What this means for the code

- `packages/hub/src/tracking/liveness.ts` and the claim path: a beat updates the row.
- The fold reads a live claim's end from the row, and a rebuild keeps it.
- Work: VANR-296.

## Consequences

### Benefits

- The log and the feed carry only what changed.
- A thousand agents at work write no more events than their work does.

### Costs

- One value of an item's state, the end of a live claim, no longer comes from the events alone.
- The lapse is written when someone looks, so its time is the last renewal and not the moment it ran out.

## Alternatives considered

### Keep renewals as events, but fewer of them

Small change. Rejected: it is a knob on a write that should not happen.

### Keep it as it is

The log explains everything. Rejected: the log then grows with time spent, and every feed reader pays for beats.
