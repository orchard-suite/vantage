---
record: VAN-2008
id: adr:01M84AS871226CSW11411RPK8R
url: https://hub.example.com/w/vantage/decisions/VAN-2008
title: A Person Named on an Item Sees That Item, and a Role's Person Works It
status: accepted
category: 2
decided: 2026-11-23
updated: 2026-11-23
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T13:51:00.831Z
related:
  - VAN-2005
  - VAN-3008
  - VAN-3010
  - VAN-3015
governs:
  - vantage/vantage box move-gate
supersedes: VAN-2004
amended_by:
  - VAN-3077
---

## Context

[[decision:VAN-2004]] settled that an item is seen by the people its workspace lets in and by the people named on it, and that being named grants the moves the lifecycle gives a person and no other write.

[[decision:VAN-3010]] then settled that an agent asks a queue what it may pick up, and the queue answers items whose lifecycle lets that agent's role hold them. The agent claims the item, works it, and finishes it with a run record. A claim and a run record are writes, so the two records disagreed. The code took a side for each half: the queue offered items named by role, but only a workspace author could claim one; and finishing wrote a run record without checking who the caller was, so a person named only as the one who asked could write one.

The queue is right. A lifecycle that names a role on a move is saying who does that work. A role's person who cannot claim the item cannot be offered it, and an agent working for a team that does not own the workspace is the case the queue exists for. The asker and a holder named by someone else are different: they follow the item, and their moves are what the lifecycle gives them.

A second fault sat under the first. An item's names are written with each of its events, from the roster as it resolved then. A person the roster names who first signs in after an item was made, a team made later, or a kind saved with another roster left the item naming the old set until its next event.

## Decision

An item is seen by the people its workspace lets in, and by the people named on it. A role's person also works it.

- **Named means** the person who asked for it, a person who holds it or a part of it, and a person a role on a move out of its state resolves to.
- **Being named shows that item only**: its state, labels, notes, files, history, and its links as keys. It shows nothing else in the workspace, and a linked item is seen only if the person may see that one too.
- **Being named grants the moves the lifecycle gives that person.**
- **A role's person works the item.** A person a role names on a move out of the item's state may also claim it, renew the claim, and finish the run with its record ([[decision:VAN-3010]]). The claimant may finish what it claimed after its move leaves that state.
- **No other write.** The asker and a holder named by someone else make their moves and nothing more: no claim, no run record, no note, file, link, or change to the item.
- **Names follow the roster.** When a kind's roster comes to resolve differently (the kind saved with other roles or moves, a person it names signing in for the first time, a team it names made), its items are named again in the same transaction.
- **Every way out judges the caller**: a list, a search, a count, the change feed, an agent tool, a page that shows an item's live state. A count never includes an item the caller may not see. The text verbs and a working copy are ways out too ([[decision:VAN-5002]]).
- **A page of a list is filled after the check.** Access is judged in the query.
- **A workspace grant still works as before.**

### What this means for the code

- Item access is one function every route, tool, and feed read calls (`findItem` and `visibleWhere` in `packages/hub/src/tracking/access.ts`). Writing past the moves is one check, `requireWorker` beside `requireAuthor`, and claim and finish call it.
- The queue and the claim agree because both read the same thing: a role on a move out of the item's state that names the caller (`worksBy` in `gate.ts`).
- `packages/hub/src/tracking/roster.ts` names a kind's items again; the kind's save, a first sign-in, and a new team call it.

### Verification

`packages/hub/src/tracking/agents.test.ts`: a person a role names, with no grant on the workspace, is offered the item, claims it, moves it, and finishes it; a person named only as a holder is refused a claim and a run record and no run is written; a role's person who first signs in after the item was made, and a team made later, are offered it; a kind saved with another roster offers its item to the new role and not the old. `proof.test.ts` reads two items through every read path as a role's person and as a person named nowhere.

## Consequences

### Benefits

- The queue never offers an item its taker cannot claim.
- A run record on an item always comes from someone who could do the work.
- A team that does the work of another workspace needs no grant on it.
- Who an item names follows its kind's file and the people who arrive, not the item's last event.

### Costs

- A role's person can now write to an item: its claim and its run records. A lifecycle that names a role on a move is trusting that role with the work.
- Saving a kind with another roster, a first sign-in a roster names, and a new team a roster names each rewrite the names of that kind's items in one transaction. A kind with very many items makes that save slower.
- Removing a person from a role removes their sight of the item from then on. What they already read is not taken back.

## Alternatives considered

### Keep VAN-2004 as written: only authors claim and finish

The queue of VAN-3010 offers items by role. A role's person who cannot claim is offered work they cannot take, and an agent for another team needs a workspace grant that shows it everything there.

### Stop the queue offering items named by role

It breaks the case the queue was made for: work a lifecycle hands to a role outside the workspace.

### Resolve roles at read time instead of storing names

Every list would resolve every kind's roster in its query. The stored names keep access one indexed condition, and naming again when a roster changes keeps them true.
