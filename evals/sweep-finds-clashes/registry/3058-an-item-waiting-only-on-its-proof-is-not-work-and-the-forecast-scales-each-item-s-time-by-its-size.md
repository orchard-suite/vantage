---
record: VAN-3058
id: adr:01M8M2XMG1B4FY05100PCX8M51
url: https://hub.example.com/w/vantage/decisions/VAN-3058
title: An item waiting only on its proof is not work, and the forecast scales each item's time by its size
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
  at: 2026-11-29T16:41:26.782Z
related:
  - VAN-3030
  - VAN-3057
  - VAN-3009
amends:
  - VAN-3030
governs:
  - vantage/vantage box item-read
---

## Context

The forecast (VAN-3030) runs every open item through its owner's lane, drawing a cycle time from finished work. On Vantage's own roadmap two things made it wrong. Items reported done, whose work was finished and only waited on proof, were forecast and held the lane, so every planned item queued behind them. And every item drew from the same cycle times whatever its size, so an XL epic was given the time of an XS fix.

## Decision

- **An item in a state that waits on proof is not work.** A state waits on proof when every move out of it is a proof move to done (VAN-3057). Such an item is left out of the forecast: it takes no lane, gets no forecast, and an item that waits on it may start now. Its forecast read says it waits on its proof.
- **Size scales the draw.** A kind's `size` label is a choice; its choices, in order, weigh 1, 2, 3, 5, 8, 13. An item with a size draws from finished items of the same size when its basis has at least five of them. Otherwise it draws from its basis with each cycle time scaled by its size's weight over the weight of the item that took it. A cycle time with no size, and an item with none, are drawn as they are.
- **The basis says so**: "12 cycle times of size L", or "54 cycle times, scaled to size XL".

### What this means for the code

- `packages/hub/src/forecast/plan.ts`: the plan leaves out items waiting on proof, and reads each item's size weight; `flow.ts` keeps each cycle time's weight.
- `packages/hub/src/forecast/simulate.ts`: the basis by size.
- Work: VANR-81.

## Consequences

### Benefits

- Planned work is forecast behind open work only.
- A large item is forecast as large.

### Costs

- Scaling assumes time grows with size by the same weights for every kind.

## Alternatives considered

### Forecast by stated estimates

Estimates drift from what teams do. Measured flow stays the basis (VAN-3030); size only weighs it.

### Group by size only

With few finished items of a size, there would be no forecast at all.
