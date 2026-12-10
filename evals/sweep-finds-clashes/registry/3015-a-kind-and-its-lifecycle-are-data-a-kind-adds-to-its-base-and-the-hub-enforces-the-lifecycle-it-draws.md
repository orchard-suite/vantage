---
record: VAN-3015
id: adr:01M84ARKJP06995EM0R7EQ0A1B
url: https://hub.example.com/w/vantage/decisions/VAN-3015
title: A Kind and Its Lifecycle Are Data, a Kind Adds to Its Base, and the Hub Enforces the Lifecycle It Draws
status: accepted
category: 3
decided: 2026-11-23
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T13:50:39.698Z
related:
  - VAN-0002
  - VAN-3007
  - VAN-2004
  - VAN-3005
governs:
  - vantage/vantage box kinds
  - vantage/vantage box move-gate
supersedes: VAN-3008
amended_by:
  - VAN-2013
  - VAN-3071
---

## Context

[[decision:VAN-3008]] settled that a kind is a file, its lifecycle is a view, and the hub enforces what the view draws. One line of it is wrong. It said a kind that names `base: work-item` takes the base's labels, roles, and lifecycle unless it names its own, so a kind that names one label of its own would lose every label of its base.

The code, the guide, and a test have always merged instead: a kind's labels and roles add to its base's, and one it names again takes the base's place. The merge is the right rule, for three reasons.

- A kind that keeps its base's lifecycle keeps its moves. A move names roles and needs labels (`needs: [label:horizon]`). Replacing the base's roles or labels would leave those moves naming things the kind no longer declares, and the save would refuse the kind.
- The roadmap views read the `horizon` and `promised` labels of every roadmap kind. A roadmap kind that adds one label of its own would drop off the board.
- A kind usually builds on a base to add a field or a role, never to start over. Restating the base to add one label is a copy that drifts from the shipped file.

Everything else in VAN-3008 stands and is restated here whole, so this record reads alone.

Standard: follows name-an-approval-s-approvers-where-it-is-asked-and-never-let: Approvers are named on the move that asks; the base merge keeps them when a kind builds on a shipped lifecycle..

## Decision

A kind is a file. Its lifecycle is a view. The hub enforces what the view draws and does nothing else when an item moves.

- **A kind declares** its key prefix, its labels, the roles people and agents can hold on it, the kinds its parts may be, and the lifecycle it follows. An estate adds a kind by saving a file. The hub ships two: work item and roadmap item.
- **A kind adds to its base.** A kind that names `base: work-item` or `base: roadmap-item` adds its labels and roles to the base's. A label or a role it names again takes the base's place. It follows the base's lifecycle unless it names its own.
- **A lifecycle is a view of kind `lifecycle`.** States are boxes. Moves are arrows. It is written once, in the file that draws it.
- **Every state is one of four classes**: not started, in progress, done, parked. A roadmap, a list, or a report reads any kind the same way.
- **A move names who may make it and what it needs**: a role, a note, a label that must be set, a content revision to pin.
- **The hub refuses any move the picture does not draw.** So the picture of a process cannot go stale.
- **An approval is a move a named role may make.** Whoever submitted the work never makes it, and the agent that asked for the item never does; the person who asked may approve an agent's submission, and their own only where the lane or the workspace allows it ([[decision:VAN-2013]]). A lifecycle can draw approve, decline, and send back with a note.
- **A parent's state can be worked out from its parts**, such as done when every part is done. A worked-out state is never typed.
- **Each state can have a page** that says how to do the work there. It has a size limit. The queue names its address and version.
- **A refusal names the way forward.** A refused move answers the moves that caller may make from that state and what each needs.
- **Describe answers for one caller.** Asked about an item, it gives the moves open to that caller now.
- **A kind's prefix is a name in the hub's one address space** ([[decision:VAN-5002]]). It never equals a registry's prefix.
- **What follows a move is never in the hub.** No script, no mail, no call to another system. The hub writes the event, and whoever cares reads the feed.

### What this means for the code

- The lifecycle check is one gate every move passes (`packages/hub/src/tracking/gate.ts`). The refusal's list of open moves comes from the same gate that refused.
- A kind's file is a Vantage document with a `kind` block (prefix, name, labels, roles, parts, the lifecycle view's id, and an optional `base`). Saving the document registers the kind in the same transaction as the version, so a save that would break a kind saves nothing. A kind with items keeps its prefix and every state an item is in.
- The shipped kinds are files in `packages/hub/kinds/`. `kindOf` in `packages/hub/src/tracking/kinds.ts` lays the base under the kind: labels and roles merged, the kind's own winning by name.
- A kind saved with another roster or other moves names its items again, so who sees them follows the file.

### Verification

`packages/hub/src/tracking/kinds.test.ts` builds a kind on `roadmap-item` that adds a label and names one of the base's again, and one that names none; the first has both sets with its own winning, the second has the base's. `tracking.test.ts` and `proof.test.ts` hold the gate: every move the lifecycle does not draw is refused, an approval follows VAN-2013, and a move a refusal names goes through. `agents.test.ts` saves a kind with another roster and finds its open item offered to the new role and not the old.

## Consequences

### Benefits

- A kind that adds one field is one line on top of its base, and keeps every move, label, and role the base's lifecycle needs.
- Roadmap kinds always carry the labels the roadmap views read.
- The record, the guide, and the code now say the same thing.

### Costs

- A kind cannot drop a base label or role. A kind that needs a different set builds its own lifecycle and names no base.
- A lifecycle file's format, base merging included, is a contract versioned like the diagram language.

## Alternatives considered

### Replace the base's labels and roles when a kind names its own, as VAN-3008 said

A kind that keeps its base's lifecycle would lose the roles and labels that lifecycle's moves name, and the save would refuse it. A roadmap kind that adds a label would lose the horizon its board reads.

### Let a kind remove a base label by naming it with `remove: true`

No kind has needed it. It adds a field to the format for a case nobody has. A kind that needs a different set names no base.
