---
record: VAN-3071
id: adr:01M8N2VB09M8QBRN5X309QKP98
url: https://hub.example.com/w/vantage/decisions/VAN-3071
title: The hub ships one base work kind whose lifecycle is the workflow for agentic engineering, and a kind built on it keeps its gates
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
  at: 2026-11-30T01:59:25.958Z
related:
  - VAN-3024
  - VAN-3006
  - VAN-3015
  - VAN-3063
  - VAN-3059
  - VAN-2010
  - VAN-3025
  - VAN-2013
amends:
  - VAN-3015
  - VAN-3060
  - VAN-3063
governs:
  - vantage/vantage box kinds
  - vantage/vantage box move-gate
  - vantage/vantage box tracking
amended_by:
  - VAN-3111
  - VAN-3129
  - VAN-3135
  - VAN-3137
---

## Context

Agents build most of the work a program tracks. Each program draws its own work kind, so each one draws its own idea of how work moves: when a person approves it, who checks it, and when proof moves it. The gates that keep quality (the owner's approval, an independent check, moves made only by proof) are rules each kind must remember to draw, and nothing stops a kind from drawing an arrow around them.

The shipped work item (VAN-3015) is open, doing, review, done. It has no planning state, no approval before building, and no stages after review. VAN-3063 said Vantage would ship preset lifecycles a program builds on. The owner decided on one base instead: the workflow for agentic engineering, which every program's work kind builds on, tweaking only what differs.

The repository's own records decide whether to change the shipped work item or add a new base. VAN-3025 says a change to a base reaches every kind built on it at once, and is refused when it strands their items. Kinds built on the work item are in use, with items in open, doing, and review. Changing it in place would move every one of them at the next deploy, without their owners, and moving a live kind is its owner's act. So the hub adds a new base and keeps the work item as it is. The new base builds on the work item, so it keeps the work item's `due` and `size` labels, its due-soon and overdue reading (VAN-3025), and its board (VAN-3060).

## Decision

### The base

The hub ships `agentic-work`. Its lifecycle, in order, with each state's class:

1. **Triage** (not started): filed, not vetted. Accept goes to Shaping, decline goes to Declined with a note, duplicate goes to Duplicate with a `duplicates` link. The owner moves it, or an agent the owner delegated triage to (VAN-2010).
2. **Shaping** (not started): the planning work: requirements, design, and fit with the roadmap. It may change other items. An agent drafts, and the owner reviews.
3. **Ready** (not started): vetted and approved to build as written. The move into Ready is the owner's approval, `approval: true` and `people: true`, so an agent never makes it. It may go back to Shaping.
4. **Building** (in progress): built by its holder, an agent under the owner's delegation or a person (VAN-3024). The owner stays accountable.
5. **Verifying** (in progress): an independent check. The move out to Shipping is `independent: true`: nobody who held or claimed the item before, and no agent acting for them, makes it. A failed check goes back to Building, or to Shaping when the design was wrong, each with a note. Its holder shows whether a checker has it; there is no second state for that.
6. **Shipping** (in progress): landed, versioned, and deploying. Only proof moves it on.
7. **Releasing** (in progress): a release carries every commit and is rolling out, not yet live. Only proof moves it on. It is optional.
8. **Done** (done): live in production, with its proof. Reached by proof.
9. **Declined** and **Duplicate** (parked).

The evidence (VAN-3059): Releasing reads a release tag, `v*`. Done reads a production deployment, or, for a program the catalog shows no deployment for, its release. A kind that has a reader for a live flag adds it as a check (VAN-3063).

The base also carries a `horizon` label (now, next, later) and `stale_days: 14`.

### A kind built on it keeps the gates

The lifecycle is `binding: true`. A kind built on it that draws its own lifecycle may leave out an optional state (Releasing), rename a state's text, narrow who makes a move, and add states and moves. It keeps every other state with its class, every move of the base with each gate the move carries (`approval`, `people`, `independent`, and `proof`), and every move into a state the base enters only through a gate carries that gate, so no new arrow goes around it. A move out of a state only proof moves on is a proof move. Leaving out an optional state draws a proof move from each state before it to each state after it. The hub refuses a kind that drops a gate, and names what it dropped.

This amends VAN-3015: a kind that names a base and draws its own lifecycle was free of the base's lifecycle; over a binding base it is not.

### Facts the hub works out

Four facts are never states and never stored. Each is a filter, a chip on the Work tab, and an outline part, the way overdue and due soon are (VAN-3025):

- **backlog**: in a state not started that an approval leads to (Ready), with no horizon and no milestone it works toward. `SW#backlog`.
- **stale**: open, with no event for the kind's `stale_days`. `SW#stale`.
- **blocked**: open, with a waits-on link to an item that is not done or parked, or to a ticket that is not closed (VAN-3027). `SW#blocked`.
- **unreported**: under way in a state proof alone never moves on, nobody holds or claims it, and a release carries every commit that names it. Its work shipped, but nobody reported it done, so no release will ever move it (VAN-3057). `SW#unreported`. It holds for any kind proof moves, not only this base. Letting go of such an item, or finishing a run on it, answers with the call that reports it done, and the program read lists it in its own part. A commit still never finishes an item: the fact makes the miss visible instead of guessing that work is done.

This amends VAN-3060 for kinds on this base: backlog is read, never a horizon. Roadmap kinds keep their horizons now, next, and later, and their proof-driven states. Dated commitments are milestones. There are no sprints or cycles on this base.

### Moving a kind in use onto it

A kind in use moves onto the base with a state map in its own file: `kind.restate: { open: triage, doing: building, review: verifying, dropped: declined }`. Saving the file moves every item in one transaction. Each item gets one `restated` event, a new kind of event (VAN-3006), so its history keeps every event before it and says why it stands where it now does. A restate passes no gate; the save of the kind is the act. A map may name only states the lifecycle no longer draws, each to one it does. A save that would strand an item with no state in the map is still refused. A kind that follows its base's lifecycle moves with its base's map.

Labels move the same way, with a label map beside it: `kind.relabel: { horizon: drop, promised: due }`. Each label the kind no longer has goes to a label it has, which takes the value when the item has none there, or to `drop`. Each item that held one gets one `relabeled` event. A save that would leave items holding a label the map leaves out, or carry a value its new label refuses, is refused and names the items. A kind built on another moves with its base's label map unless it names its own (VANR-185).

### Independence is judged from before the check

An item keeps the state each person first held or claimed it in. A checker who takes the item at Verifying, and holds it while they check, did not work it. Anyone who first held it elsewhere did. This sharpens `independent: true` for every kind, the shipped work item's review too.

### Inbox triage

A kind's first state is its inbox when it is not started and leads on to another state not started. A move out of an inbox, short of starting the work, is the `triage` act a standing delegation may list (VAN-2010).

This amends VAN-3063: the hub ships one base for agentic work in place of three presets, and a program builds its kind on it.

### What this means for the code

- `packages/hub/kinds/agentic-work.vantage.yaml`: the base and its lifecycle view.
- `packages/model`: `binding` on a lifecycle, `optional` on a state, `stale_days` and `restate` on a kind, `agentic-work` among the shipped kinds.
- `packages/hub/src/tracking/kinds.ts`: the binding check. `register.ts`: restate on save. `state.ts`: the `restated` event and where each person first worked an item. `gate.ts`: independence and inbox triage. `facts.ts` and `where.ts`: the four facts, read by the item list, the outline, the roadmap, and the Work tab. `write.ts` and `work.ts`: the answer that lets go of an unreported item. `program/facts.ts`: its part in the program read.
- Work: VANR-109, VANR-120.

### Verification

`packages/hub/src/tracking/agentic.test.ts`: the base's states and gates; a kind that leaves out Releasing and renames a state is saved; a kind that drops an approval, people only, an independent review, a proof move, a state, or a class, or draws an arrow around a gate, is refused; an agent is refused the move into Ready and the builder the move out of Verifying, while a checker who holds it at the check passes it; backlog, stale, and blocked are found by the list, the outline, the API, and the Work tab; one save with a restate map moves every item and keeps its history.

## Consequences

### Benefits

- Every program's work moves the same way, with the gates agents need, and a program writes only what differs.
- No kind can draw its way around the owner's approval, the independent check, or proof.
- Backlog, stale, and blocked are always true, because nothing stores them.
- A team moves onto the base in one save and loses no history.

### Costs

- Two shipped work kinds stand side by side until every kind in use moves. The guide steers new kinds to the new base.
- A kind that wants Releasing back, or other evidence, draws its whole lifecycle, as the flow editor already writes it (VAN-3062).
- A base that gains a gate later makes each kind that draws its own lifecycle on it refuse its next save until it draws the gate too.
- On a hub where every agent acts for one person, that person's agents can never pass their own work's check; another person checks it.
- The base has no state where an item waits for a person's answer, so asking on an item is refused there; a note carries the question.

## Alternatives considered

### Change the shipped work item in place

VAN-3025 makes a change to a base reach every kind on it at once. Every live kind built on the work item would move at the next deploy, without its owner, and a save that strands their items is refused.

### Ship three presets, run by agents, by people, and hybrid, as VAN-3063 said

Three lifecycles drift apart, and a program picks before it knows what it needs. The owner chose one base that a kind tweaks.

### Let a kind name only what it drops and renames, and draw nothing

The picture of a kind would not be the lifecycle the hub enforces (VAN-3015), and the flow editor writes a whole lifecycle anyway. A drawn lifecycle checked against the base keeps the picture true and the gates kept.

### Backlog, stale, and blocked as states

A state must be moved into and out of by hand or by a rule that runs, and it goes false when nobody moves it. A fact read from the item cannot.

### Move a kind with a tool of its own

A new verb for one act, outside the kind's file (VAN-5002). The map in the file is text, is saved with the kind, and says in the history what moved.
