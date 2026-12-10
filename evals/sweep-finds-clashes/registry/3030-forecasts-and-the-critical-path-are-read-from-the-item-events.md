---
record: VAN-3030
id: adr:01M8GAFPM8YYQE4XYARC0CGZWG
url: https://hub.example.com/w/vantage/decisions/VAN-3030
title: Forecasts and the critical path are read from the item events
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
  at: 2026-11-28T05:36:41.094Z
related:
  - VAN-3006
  - VAN-3016
  - VAN-3025
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3058
---

## Context

A milestone is at risk only when an item has no end or ends late (as the guide says). Nothing predicts when work will really finish. The event log already holds every start, move, and finish, by owner and kind.

## Decision

- **The hub measures flow from events:** cycle time and throughput per kind, per owner, and per agent, over a window, with their spread.
- **It forecasts** each open item's finish and each milestone's date with a range (the 50th and 85th percentile), from the measured flow, the waits, and stated capacity where the estate gives it (VANR-5). A forecast never writes an item's own dates.
- **It finds the critical path** through `waits-on` links to each milestone, and each item's slack.
- **The program read shows the forecast beside the plan,** and a milestone whose 85th percentile passes its date is at risk.

## Consequences

- An agent can say when work will land, and why, from the hub's own facts.

## Alternatives considered

### Ask people for estimates

Estimates go stale, and the events already say how fast work moves.
