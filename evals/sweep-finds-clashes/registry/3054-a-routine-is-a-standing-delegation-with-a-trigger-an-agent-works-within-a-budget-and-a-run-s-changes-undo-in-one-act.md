---
record: VAN-3054
id: adr:01M8KYX4MPWXDTN1Y5PE08MRAM
url: https://hub.example.com/w/vantage/decisions/VAN-3054
title: A routine is a standing delegation with a trigger, an agent works within a budget, and a run's changes undo in one act
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T15:31:16.238Z
related:
  - VAN-3024
  - VAN-2011
  - VAN-3010
  - VAN-6002
  - VAN-3006
  - VAN-2010
  - VAN-3028
  - VAN-3043
governs:
  - vantage/vantage box item-write
  - vantage/vantage box move-gate
  - vantage/vantage box notify
amended_by:
  - VAN-3082
---

## Context

Agents in Vantage take items, hold claims, log runs with their cost, and propose what they may not do alone (VAN-3010, VAN-3024, VAN-3028). An owner gives an agent a standing delegation over a scope (VAN-2010). Every item event goes onto the estate's broker so agents start on events (VAN-6002). Nothing yet says when an agent should start on its own, how much it may spend, or how to take back a whole run that went wrong. Linear's Loops, Jira's agents on a board column, Aha!'s scheduled tasks, and Productboard's revert each answer one of these.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the eighth gap. ORC-0052 says programs run on events, and a clock is only the net.

## Decision

- **A routine is a standing delegation with a trigger** (VAN-2010): an item event that matches a query, a card dropped in a board column (VAN-3043), or a schedule for work that is periodic by nature, such as a weekly status. A schedule never stands in for an event that would say the same thing.
- **The hub fires, the runtime runs.** A routine's trigger puts an event on the broker naming the routine and the items (VAN-6002). The agent's runtime starts on it. Vantage still calls no tool.
- **Every run is kept**: the trigger, the claims, the changes, the cost, and the result, readable from the routine.
- **A budget per agent and per routine**: money, tokens, runs, or items in a window. The queue gives no work past it (VAN-3010). An agent at its budget stops and asks its owner, with what it has done so far.
- **Undo a run in one act.** An owner undoes every change a run made, or a chosen part, as new events that reverse each one (VAN-3006). Nothing is erased. A change someone made since on the same field is shown, and is never undone silently.

### What this means for the code

- `packages/hub/src/tracking/`: routines on delegations, triggers, budgets in the queue, and undo as reversing events.
- `packages/hub/src/events/`: routine events on the broker, and the schedule.
- `packages/viewer`: a routine's page with its runs, a column's routine on a board, and undo on a run.
- Work: VANR-76, waiting on VANR-36.

## Consequences

### Benefits

- Agents start on their own where the owner wants, with no one asking.
- A budget caps what a runaway agent can spend.
- A bad run costs one act to take back.

### Costs

- Undo must handle changes made after the run, and show them.
- Budgets need cost reported by every runtime.

## Alternatives considered

### Agents poll on a clock

Polling wastes runs and lags events. ORC-0052 keeps the clock as the net.

### Undo by restoring a snapshot

It would erase other people's changes and the history. Reversing events keep both.
