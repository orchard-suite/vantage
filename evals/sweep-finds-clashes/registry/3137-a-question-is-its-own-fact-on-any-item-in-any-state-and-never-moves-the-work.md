---
record: VAN-3137
id: adr:01M99RK5SP5WHEPH6P4WCSX65Z
url: https://hub.example.com/w/vantage/decisions/VAN-3137
title: A question is its own fact on any item, in any state, and never moves the work
status: accepted
category: 3
decided: 2026-12-07
updated: 2026-12-08
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-08T02:44:15.790Z
related:
  - VAN-3006
  - VAN-3007
  - VAN-3015
  - VAN-3135
  - VAN-5039
amends:
  - VAN-3065
  - VAN-3071
---

## Context

Today a question is a state. A work item moves from doing to waiting, and an answer moves it back. So only a kind whose lifecycle draws a waiting state can ask.

- The agentic base draws none (VAN-3071), so an ask on it is refused, and the ask goes into a note.
- A roadmap item's state comes from its proof. A waiting state there would fight proof that lands while it waits.
- A work item that has not started cannot ask either. But a choice the owner must make before work starts is the common case.

On 2026-12-06, ten conversations put what waited on the owner onto its item. Three could not ask and left the ask in a note (VANR-327, ORCR-222, SHR-49), and asks on SHW-46, SHW-67, and SHW-68 were refused. A note never reaches the Desk. So a person who plans from the roadmap cannot see what it waits on them for. VANR-380 wants a failed outside run to come back to its owner as a question, on any kind, in any state.

## Decision

A question is a fact on the item, not a state.

- **Two events.** `asked` holds the question, its options, who it asks, and who asked. `answered` holds the pick or the words and files, and who answered. One fold in `state.ts` turns them into the item's open questions (VAN-3006).
- **Every kind and every state can ask.** A roadmap item, a work item not started, and an item on the agentic base ask the same way. The item keeps its state, its place in the order, and its proof moves while a question is open.
- **It reads as waiting on a person.** An open question shows on the Desk of the person it asks, and on the item's page as the reader's move. The roadmap, the Map, and a query read the item as waiting on a person. That is a fact the hub works out, like blocked, never a state.
- **An answer tells the holder.** It clears the question and tells the item's holder, or starts the next round of its run (VAN-3065).
- **The waiting state retires.** Kinds that draw `waiting` lose it. An item in it moves to the state it came from, and keeps its question open. The move is a `restated` event, so its history says why.
- **A question no longer needed is withdrawn, never answered for the person.** The one who asked it, an agent acting for the same person, or the hub's own pass may withdraw an open question with a note that says why: the fact that settled it, or that it was asked in error. A `withdrawn` event clears it from the Desk and the waiting fact, and tells the item's holder. Only the person it asks answers it. A withdrawal is not an answer and picks no option.
- **A failed outside run asks.** When a run an item waits on fails, is declined, or expires, the hub asks the item's owner with the reason and the run's link, in place of a note (VANR-380).

This amends VAN-3065: "An agent asks with choices" no longer moves the item; the question is the item's own fact. It amends VAN-3071 and VAN-3135: the base takes questions, though it still draws no waiting state.

### What this means for the code

- `packages/hub/src/tracking/state.ts`: the `asked`, `answered`, and `withdrawn` events and their fold.
- `packages/hub/src/tracking/`: the ask verb for every kind and state through the one gate; the waiting fact beside blocked and stale; a restate that retires `waiting`.
- `packages/hub/src/desk/`: the open question on the Desk of the person it asks.
- `packages/hub/src/catalog/runs.ts`: a failed run asks in place of a note.
- `docs/agent-guide.md`: one way to ask.
- Work: VANR-378, then VANR-380's line 4.

## Consequences

### Benefits

- One way to ask, on everything. No kind needs a state to ask.
- The work never moves for a question. Proof still moves a roadmap item while it waits.
- Everything that waits on a person reaches the Desk, so a build conversation can close and its asks stay visible.

### Costs

- Every kind that draws `waiting` changes, and its items move once.
- Each read that shows waiting must read the fact, not the state.
- About 1 h 40 m of agent time (size L).

## Alternatives considered

### A waiting state in each lifecycle

Planned, building, and open each get a move to waiting, and the answer must remember where the item came from. It is smaller (S to M). Rejected: every lifecycle grows, proof and waiting collide on roadmap items, and the agentic base still cannot ask.

### Keep asks in notes

Nothing changes. Rejected: a note never reaches the Desk, so a roadmap's asks stay unseen.
