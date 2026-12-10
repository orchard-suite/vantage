---
record: VAN-3128
id: adr:01M96XWG9YYE9G24XEM6TVP04B
url: https://hub.example.com/w/vantage/decisions/VAN-3128
title: An item is done when every line of its Done when is met, and the hub closes it
status: accepted
category: 3
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T00:19:01.049Z
related:
  - VAN-3079
  - VAN-3071
  - VAN-3117
  - VAN-3118
amends:
  - VAN-0007
  - VAN-3057
governs:
  - vantage/vantage box hub
amended_by:
  - VAN-2032
  - VAN-3136
  - VAN-3138
---

## Context

Vantage exists so that what people and agents see is true now. On 2026-12-06 the hub held 38 items in progress whose every commit had shipped. 13 of them were done and never closed. 21 were part done and parked with nobody on them.

Done was a word someone had to say at the end: a closing word in the last commit, or a finish that moves the item. Of 509 commits that named an item since October, 73 used a closing word. No commit on the 38 did. Sessions ended (17 claims on those items ended because the session closed) before anyone said it.

Criteria were not ticked while the work happened. 12 of the 13 done items showed no line met, so neither a person nor the close-shipped job (VAN-3118) could tell them from half-done work. Its first working run could prove one of the 13.

## Decision

- **Done is worked out from the item's Done when, not said at the end.** Every line under `## Done when` is met by a tick with its evidence (VAN-0007): a commit, a check, or a note. When an item stands in a state its kind's report-done move leaves, every line is met, and a release carries every commit that names it, the hub makes that move itself. The move is graded attested by the ticks, and the release then ships it, proven (VAN-3079). On a kind whose report-done move leads to a check (Verifying on `agentic-work`), that is where it goes: no gate is skipped.
- **A commit says which lines it meets.** A `Meets:` trailer names each line as the item key and the line's place, from 1: `Meets: SW-12#2, SW-12#3`. The git connector reads it beside the keys the commit names. When the batch lands, the hub ticks each named line with the commit as evidence. A line number the item does not have is a warning on the connector's run. `Meets: none` says the commit meets no line.
- **A line says how it is met.** A line with no mark is met by a commit. A line that starts `(live)` is met by a check against a running system: a measurement, a look at a page, a run of a job. The agent that built the item runs that check itself and ticks the line with it. A line that starts `(person)` is met only by a named person's tick, `(person: ada@example.com)`, or the owner when it names nobody. A line is `(person)` only when no check can show it.
- **An item with no Done when is never closed by the hub.** It closes as it does today, by a move with a note.
- **Closing words keep working.** `Fixes SW-12` still reports the item done on the committer's word, attested (VAN-3057).

This amends VAN-3057: a release ships an item whose every line is met, as well as one reported done. A commit alone still never ships an item. It amends VAN-0007: criteria are how an item closes, and a line carries how it is met.

### What this means for the code

- `packages/connectors/src/connectors/git/keys.ts`: `Meets:` read into the commit's `meets`.
- `packages/hub/src/tracking/commits.ts`, `criteria.ts`: a landed commit ticks the lines it names; the line's mark parsed from its text.
- `packages/hub/src/tracking/worked.ts`: the hub's report-done move when every line is met and released.
- `docs/agent-guide.md` and the `vantage-work` skill: the trailer and the marks.
- Work: VANR-370, VANR-371.

### Verification

Tests beside the code: a landed commit with `Meets:` ticks its lines; a release carrying every commit of an item whose lines are all met ships it, attested then proven; one open line keeps it in progress; an `agentic-work` item goes to Verifying, not past it; a `(person)` line ticked by an agent is refused; an item with no Done when never moves on its own.

## Consequences

### Benefits

- Nobody has to remember a last step. The evidence collected during the work closes it.
- Half-done work reads as half done: its open lines are named.
- The close-shipped job can prove what the agent proved, because the proof is on the item.

### Costs

- Every commit that names an item carries one more line.
- A Done when list written loosely closes loosely. The list is the contract, so a vague line is a vague close.

## Alternatives considered

### Close on release alone

Close every item when a release carries all its commits. A commit that names an item says only that it is part of it, so this closes the 21 part-done items as done. Rejected.

### Keep closing as a word, and enforce it harder

Refuse the end of a session until the agent says done. It still rests on one word at the end, and the evidence for each line stays in the agent's head. Kept as the session gate in VAN-5035, rejected as the way an item closes.

### A model judges done from the code

A model reads the diff against the list. Costs a run per item and judges work the builder already knew the answer to (VAN-0007: the one who makes the change judges it first). Rejected.
