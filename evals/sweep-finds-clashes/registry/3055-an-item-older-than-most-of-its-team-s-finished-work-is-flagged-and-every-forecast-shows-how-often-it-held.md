---
record: VAN-3055
id: adr:01M8KYYH0K75JZP6Y417MFZQYG
url: https://hub.example.com/w/vantage/decisions/VAN-3055
title: An item older than most of its team's finished work is flagged, and every forecast shows how often it held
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
  at: 2026-11-29T15:32:01.677Z
related:
  - VAN-3030
  - VAN-3032
  - VAN-3006
governs:
  - vantage/vantage box item-read
---

## Context

Vantage forecasts from measured flow with a range (VAN-3030), and flags items that have gone quiet. It does not flag an item that is still moving but has been open far longer than its team usually takes, and it never checks whether its own forecasts came true. The Kanban Guide's work item age and Lighthouse's forecast checks answer both. None of the tools Vantage replaces does either.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the ninth gap.

## Decision

- **Aging work is an insight** (VAN-3032). An open item whose age passes the 85th percentile of the cycle time its scope's finished items took, for its kind, is flagged with that number, before it goes quiet.
- **Every forecast grades itself.** The hub replays its past forecasts from the events (VAN-3006): for each finished item and milestone, the 85 percent date it gave and when the work landed. Beside every forecast it shows how often that line held, over a window, for that scope and kind.
- **A forecast that holds too rarely says so**, and names why where the data shows it: work added after the forecast, or waits that came late.
- **Read, never stored as truth.** Both are folds over the events, like every forecast.

### What this means for the code

- `packages/hub/src/insights/`: the aging insight beside the quiet item.
- `packages/hub/src/forecast/`: the replay and the hit rate.
- `packages/viewer`: the hit rate beside each forecast, the age on a card.
- Work: VANR-77.

## Consequences

### Benefits

- Work that is stuck shows before it is quiet.
- People know how far to trust a date.

### Costs

- The replay reads a scope's history, and must stay fast at the large size (ORC-1009).

## Alternatives considered

### Flag age by a fixed number of days

A team's normal pace differs by kind and team. The percentile of its own finished work fits each.
