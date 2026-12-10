---
record: VAN-3118
id: adr:01M91CB91KH6JA3S3WEVGP8066
url: https://hub.example.com/w/vantage/decisions/VAN-3118
title: A job proposes closing shipped work, and the owner accepts it in one act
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
  at: 2026-12-04T20:36:18.604Z
related:
  - VAN-3082
  - VAN-3106
  - VAN-3112
  - VAN-3079
  - VAN-3111
  - VAN-3117
  - VAN-3054
amends:
  - VAN-3028
governs:
  - vantage/vantage box hub
amended_by:
  - VAN-3129
---

## Context

Work ships and nobody reports it done. The hub finds it (the unreported fact) and puts each item on its owner's Desk, but someone still has to check it before it closes. A person who asks an agent "why isn't this done?" gets a good answer: the agent reads the item's Done when, its commits and runs, and its proof, and closes it with that proof. That costs a model run, and a person has to think to ask.

An operation that uses a model must be its own job: metered, with its own budget, and switched on or off per workspace (VAN-3082, VAN-3106). A person must be able to run it now, from the page, without waiting for a schedule (VAN-3112).

A proposal (VAN-3028) can create, label, move a horizon, reorder, link, and drop. It cannot report an item done, so a job has no way to put a close in front of a person.

## Decision

- **A proposal can report an item done.** A new change, `report`, names the item, a note that says why it is done, and its proof. Accepting it links the proof and makes the item's report-done move as the person who accepts, through the gate, with VAN-3117 when nobody holds the item. The item is graded by the move it makes (VAN-3079), so it stays attested until its proof certifies it.
- **The close-shipped job.** A workspace job template, `close-shipped`, reads the workspace's unreported items through the hub: each one's Done when, notes, runs, commits, and links. It judges each line against what the hub holds, and never guesses a line whose proof lives outside the hub.
- **One proposal for each owner.** A run files one proposal for each owner of an item it judged done, owned by that person: a `report` change for each item, with its note and proof. Items it could not prove are named in the reason, with what is missing. The owner sees one card on the Desk and accepts all of it, ticks some, or declines with a note.
- **It only proposes.** The job never moves an item itself, whatever the install's mode. Closing stays a person's act.
- **It is a job like every other.** Installed into a workspace by an admin, turned on by the workspace's owner, held to its budget, metered to its workspace and job, and run by hand with Run now (VAN-3082, VAN-3106, VAN-3112). It runs in the estate's runtime, as VAN-3054 and VAN-3106 say.
- **Talking to it waits for Ask.** Until Ask (VANR-52) lands, a person answers the proposal: accept, tick, or decline with a note.

This amends VAN-3028: a proposal's changes gain `report`.

### What this means for the code

- `packages/hub/src/tracking/proposal.ts`, `proposal-accept.ts`, `proposal-never.ts`: the `report` change, resolved, shown as a line, accepted as a link per proof and a move, and judged as the act `close`.
- `packages/hub/src/desk/stage.ts`: a report change on the proposal card.
- `docs/agent-guide.md`: the `report` change in the proposal block.
- The estate's Graft config: the `close-shipped` template, its sandbox, and its hub token.

### Verification

Tests beside the code: a proposal with a report change resolves, shows its line, and on accept links its proof and moves the item to done with the note, attested; a stale one is refused; a report on an item whose done move the accepter may not make is refused. The job is installed on a running hub, run by hand, and its proposal is accepted from the Desk.

## Consequences

### Benefits

- Shipped work closes with its proof attached and a person's yes, in one act for many items.
- Its cost shows on its own meter line, and a workspace turns it off when it is not worth it.

### Costs

- A model run for each pass, metered and capped by its budget.
- It judges only what the hub holds. Work proved only in a cloud portal or a live system stays on the Desk for a person.

## Alternatives considered

### Close on the release alone

Shipping is not done (VAN-3057): an alert can be live and never have fired. A machine close would grade guesses as proven. Rejected.

### One proposal for each item

Twenty items mean twenty cards. One card per owner, with a tick for each item, is one decision. Rejected.

### Let the job close items in do mode

Closes work on an agent's word with no person in the loop, which VAN-3111 and the owner both rule out. Rejected.

### Fold it into the Ask agent

Ask answers a person who asks. Nobody asks about work they forgot, and Ask is not built yet. Rejected.
