---
record: VAN-3117
id: adr:01M91CAQKM8N3KDK41GETGBBE9
url: https://hub.example.com/w/vantage/decisions/VAN-3117
title: An item's owner closes it when nobody holds it, and says why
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
  via: vantage on node-1
  at: 2026-12-04T20:36:00.747Z
related:
  - VAN-3079
  - VAN-3071
  - VAN-3057
  - VAN-0007
governs:
  - vantage/vantage box hub
---

## Context

An agent session builds an item, lands it, and stops without reporting it done. The release carries every commit, so the hub shows the item as unreported: shipped, nobody holds it, still in progress. The Desk asks its owner "It shipped. Is it done?"

The owner cannot answer. On a work kind like the shipped `work-item`, the move into done is the holder's (`finish`, `who: [holder]`). An unreported item has no holder by definition, so the Desk offers no done act, and the item page offers only drop. The only way out is to ask an agent to claim the item and finish it, which spends tokens on a decision the owner already made, and records the agent as having worked it.

The owner answers for the item (VAN-3071). Closing must still not be a bare dropdown: when work is closed on someone's word, the history must say why.

## Decision

- **The owner stands in for a holder nobody is.** When nobody holds or claims an item, a move its lifecycle gives the holder is open to the item's owner, and to an agent acting for the owner in their session.
- **A close made that way says why.** A move into done made by standing in for the holder needs a note that says why the work is done. Proof links are welcome and work as VAN-3079 says: the item is attested until the proof it names certifies it.
- **Nothing else opens.** An approval, an independent review, a people-only move, and a move for a named role keep their own rules. Standing in never makes the owner a worker of the item, so it never bars them from a later independent review.
- **The Desk answers its own question.** The unreported card offers Report done to its owner, with the note box required.

### What this means for the code

- `packages/hub/src/tracking/gate.ts`: the holder role is the owner's on an item nobody holds or claims; a move into done made that way needs a note.
- `packages/hub/src/desk/stage.ts`: the unreported card's Report done needs a note.
- `docs/agent-guide.md`: the rule, where the guide says who makes a move.

### Verification

Tests beside the code: an owner finishes an unheld `work-item` with a note and is refused without one; a holder's own finish needs no note; a held item stays the holder's; an approval stays closed to the owner who worked it; the Desk's unreported card offers Report done to its owner.

## Consequences

### Benefits

- The Desk's "Is it done?" card closes the item in one act, with no agent and no tokens.
- Every close on the owner's word carries the owner's reason in the history.

### Costs

- The owner can close work they did not check. The note and the attested grade make that visible; it does not stop it.

## Alternatives considered

### Claim, then finish

Two acts, and the claim records the owner as a worker of the item, which later bars them from an independent review. Rejected.

### A done dropdown with no note

Closes work with no reason, which is what the owner asked to prevent. Rejected.

### Change every kind's lifecycle

Kinds are each estate's data. Every work kind would need an owner's move into done, and a new kind would miss it. Rejected.

### Close only through an agent

Works today, but every close costs a model run, and the agent's claim muddies who worked the item. Kept for questions ("why isn't this done?"), rejected as the way to close.
