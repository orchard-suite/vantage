---
record: VAN-3085
id: adr:01M8S53HACRXXSP1H1G2DN08PP
url: https://hub.example.com/w/vantage/decisions/VAN-3085
title: Goals are a kind the hub ships, measured, weighted, and noted
status: accepted
category: 3
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T15:55:49.447Z
related:
  - VAN-3015
  - VAN-3025
  - VAN-3029
  - VAN-3030
  - VAN-3006
  - VAN-3007
  - VAN-3016
  - VAN-3058
  - VAN-5001
  - VAN-5002
  - VAN-5015
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3104
  - VAN-3105
  - VAN-3108
---

## Context

Teams keep yearly goals as Markdown files. Agents have nothing consistent to read. Goals cascade by hand, from a department head's goals down to each lead's and each person's. Progress is written up by hand at review time, from memory.

A goal should be a real item: roadmap work points at it, it measures itself, and a year of notes stands behind it at review time. It sits above the roadmap's ladder of kinds (VAN-3016) and is not work a lane finishes (VAN-3058).

## Decision

- **The hub ships `goal`,** a kind a workspace builds on like any shipped kind (VAN-3025): `kind: { prefix: GOAL, name: Goals, base: goal }`. A goal has an owner (a person or a team), a scope, a body, notes, and links like any other item.
- **Its lifecycle:** draft (not started), active (in progress), achieved (done), missed and dropped (parked). A person or an agent moves it; a move to achieved, missed, or dropped carries a note.
- **Its labels:** `year`, or a period with `start` and `end`; `weight`, its share of its parent, or of its workspace's year, as a percent; `baseline`, `target`, and `unit`; `due`, or a `quarter` whose last day is its due date; `measure` (manual or source); `reads`, for a source measure; and `current`, the value it stands at.
- **Weights warn and never refuse.** Siblings (the goals under one parent, or a workspace's top goals for one year) should sum to 100. The card and the goals view say when they do not.
- **A measure is an event.** `measured` holds the value, an optional note, and where it came from. Only a measure sets `current`, so every value has who, when, and why, and its history is the measure chart. A manual measure is the `measure` action of `vantage_item`, with a note. A source measure names a counted fact in `reads`, `<connector>:<entity>#<fact>`, the entity form a bound box uses; after each run of that connector the hub writes a measure when the fact changed.
- **A goal links up with `part-of` to a goal in any workspace** its writer may read: a person's goal to a department goal, a lead's to their head's. Any goal kind may be a part of any goal kind. A parent shows its children, rolled up by weight.
- **Work links `toward` a goal,** as it does a milestone. A goal shows what links toward it and how much of it is done.
- **Progress** is the measure's share of the way from baseline to target; with no measure, the weighted rollup of its children; with neither, the share of the items toward it that are done.
- **A note may name where it came from** (`from`, a link). A journal day kept in the hub notes each goal it names, with the lines that name it and a link to the day, under a key made from the goal, the day, and the lines, so a save that changes nothing notes nothing (VAN-3007). A later save that changes those lines notes again; the goal shows the newest note from each place, and its history keeps every one.
- **No new tools (VAN-5001, VAN-5002).** A goal is written to its kind's prefix, read as a card with a `goal` block and the parts `#measure` and `#toward`, its children in `#parts`, and acted on with `vantage_item`. The kind's outline reads one year: `GOAL#2027`. The hub's pages add a goals view per workspace by year, and a goal's page shows its measure chart, children, toward items, and notes.

### What this means for the code

- `packages/hub/kinds/goal.vantage.yaml` is the shipped kind; `packages/hub/src/tracking/goal.ts` works out progress, rollups, and weights.
- Work: VANR-178.

## Consequences

### Benefits

- Agents read and write goals the way they read and write every other item.
- Goals cascade across workspaces by link, and roll up without anyone adding numbers by hand.
- A year of measures and notes stands behind every goal, so a review reads from the record, not memory.

### Costs

- A new event (`measured`), a `from` on a note, and a new action on `vantage_item`, which resets each person's approval of that tool once.
- A journal kept outside the hub has no link to give, so only a journal kept in the hub notes goals.

## Alternatives considered

### Goals as a page or a document

A page cannot be linked toward, measured, or rolled up, and agents would parse prose.

### Goals as labels on a roadmap item

A goal is not work: it has no flow, and its lifecycle and its rollup by weight are its own.

### `current` as a label anyone sets with a patch

A patch carries no note and no source, so the chart could not say why a value moved.

### The journal plugin posts the notes

Each writer of a journal would need the same code. The hub keeps the day, so it notes the goals once, for every writer.
