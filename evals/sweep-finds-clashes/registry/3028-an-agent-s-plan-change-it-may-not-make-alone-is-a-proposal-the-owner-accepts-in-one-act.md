---
record: VAN-3028
id: adr:01M8GAFPDGDHVX2ZAP1QPR721Z
url: https://hub.example.com/w/vantage/decisions/VAN-3028
title: An agent's plan change it may not make alone is a proposal the owner accepts in one act
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-11-27
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:40.877Z
related:
  - VAN-3009
  - VAN-3016
  - VAN-2009
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-2020
  - VAN-3118
---

## Context

An agent that replans a program, by changing dates, reordering, adding or dropping outcomes, must not do it silently when its delegation does not allow it. A person reviewing a replan needs to see it whole, as a change to the plan, not as twenty separate events.

## Decision

- **A proposal is a set of changes to items:** create, change a label or date, move a horizon, reorder, link, drop. It carries a reason and the evidence for it (insights, forecasts, proof).
- **The hub shows it as a diff** against the plan now, with the forecast and milestones before and after.
- **The owner accepts it whole, accepts some of it, or declines it with a note.** Accepted changes land as ordinary events naming the proposal. A proposal goes stale when an item it changes moves first, and then it must be made again.
- **A proposal is an item of a shipped kind,** so it has a state, a holder, notes, and a notice like any other item.

## Consequences

- Agents replan freely and people decide.

## Alternatives considered

### Let the agent change the plan and let people undo it

A plan nobody approved is not a plan an owner answers for.
