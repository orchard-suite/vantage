---
record: VAN-3129
id: adr:01M96XX68G0W19RW4SRWBDAMJA
url: https://hub.example.com/w/vantage/decisions/VAN-3129
title: Every open item has a next turn, and the sweep works an item the moment it has none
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
  at: 2026-12-07T00:19:23.532Z
related:
  - VAN-3128
  - VAN-3117
  - VAN-3024
  - VAN-3061
amends:
  - VAN-3010
  - VAN-3071
  - VAN-3118
governs:
  - vantage/vantage box hub
amended_by:
  - ORC-1019
  - VAN-3136
  - VAN-3138
---

## Context

An item in progress that nobody works is stale, and staleness is what Vantage is for removing. VAN-3071 named one such case, `unreported`: under way, nobody holds it, a release carries every commit. It made the miss visible and left it there. On 2026-12-06 the fact held 38 items, and its sweep, the close-shipped job (VAN-3118), was installed weekly, had never run, and could only file proposals for a person to accept.

21 of the 38 were part done. Most waited on a step an agent can do: a measurement, a look at a running hub, a check in another repository. Nothing named whose step it was.

## Decision

- **Every open item has a next turn.** Its holder or claimer; the person a question waits on; the item it waits on; the person an open `(person)` line names (VAN-3128); or, for an item under way with an open line that a commit or a check meets, the agents acting for its owner. Work someone started is already work the owner's agents may finish: such an item is in their queue without a separate delegation, with its open lines as the handout. An owner who wants it held back says `delegate: false`.
- **An item with no next turn is an orphan.** Under way, nobody holds it, a release carries every commit that names it, and no line or link names whose turn it is. In practice, released work with no Done when. `orphan` replaces `unreported` as the fact, the chip, the outline part, and the program read's part; `is: unreported` still answers, as the same set.
- **The sweep runs on change.** The close-shipped job fires when an item's last open commit releases with lines still open, and when an item becomes an orphan, never on a calendar. It ticks a line only with evidence the hub holds (a run's evidence, a ticked check, a note with a link that shows it, a done proof item) and notes, on each line it leaves open, what would show it. It never moves an item: when its ticks meet every line, the hub closes the item (VAN-3128), and the owner undoes the run's ticks in one act from the Desk. An orphan with no Done when goes to its owner as a proposal: the Done when the job would write, or a report with its note.
- **Closing lag is measured.** The program read shows the orphan count and the closing lag: from the release that carried an item's last commit to its done move, by kind.

This amends VAN-3071: `unreported` becomes `orphan`, and a fact about stale work names the next turn. It amends VAN-3010: the queue also offers started work to the agents acting for its owner. The order stays VAN-3061's. It amends VAN-3118: the job ticks with evidence and fires on change; the hub, not the owner's acceptance, closes what its ticks meet.

### What this means for the code

- `packages/hub/src/tracking/facts.ts`, `where.ts`, `queue.ts`: the next turn, the `orphan` fact, and started work in the owner's agents' queue.
- `packages/hub/src/jobs/rules.ts`, `fire.ts`: the `orphan` and `released-open` triggers.
- `docs/agent-guide.md#the-close-shipped-job`: ticks with evidence; the estate's Graft config: the template's trigger and its tick tool.
- `packages/hub/src/program/`: the orphan count and the closing lag.
- Work: VANR-370, VANR-372, VANR-373, VANR-376.

### Verification

Tests beside the code: a started item with open code lines is in its owner's agents' queue; one marked `delegate: false` is not; released work with no Done when is an orphan and one with an open `(person)` line is not; the job fires on the release and on the orphan; its ticks close an item and its undo reopens it. Live: an item released with open lines fires the job within a minute.

## Consequences

### Benefits

- No item sits in progress with nobody named. Its turn is on someone's list.
- The person's Desk gets only what no check can do.
- The sweep works the moment there is work, not a week later.

### Costs

- Agents pick up finishing work from the queue, which spends runs. The budget on the owner's agents bounds it.
- A job's ticks close items without a person's click. The tick evidence and one-act undo are the guard.

## Alternatives considered

### A Verifying state on every roadmap kind

A state for "code shipped, a check remains". It names the stage but not whose turn it is, and every kind would need it. Rejected.

### Keep the job proposing, accepted by the owner

The first working run proposed one close and left the rest for a person. With two build threads shipping all day, the pile moves from the roadmap to the owner's Desk. Rejected.

### Run the sweep nightly

Cheaper to run, and it leaves a day of staleness each time. Rejected.
