---
record: VAN-3010
id: adr:01M847JDFKTQ8RKG2EMY6X28D0
url: https://hub.example.com/w/vantage/decisions/VAN-3010
title: Agents Work Items Through a Queue and a Claim That Expires
status: accepted
category: 3
decided: 2026-11-21
updated: 2026-12-04
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T12:54:51.070Z
related:
  - VAN-0002
  - VAN-5004
  - VAN-3008
  - VAN-3006
governs:
  - vantage/vantage box item-read
amended_by:
  - VAN-3121
  - VAN-3129
---

## Context

Agents do most of the work on the items the hub will track. A list made
for a person does not tell an agent what it may pick up, and nothing stops
two runs from taking one item. An agent run that dies holds its work
forever unless something lets go for it. What a run did is scattered
across chat logs unless the item keeps it.

## Decision

An agent holds an item the way a person does, with a claim that runs out.

- **A queue to ask.** An agent asks what it may pick up, given what it
  can do. The hub answers items whose lifecycle lets that agent's role
  hold them, and what to read first: the state's page, the roadmap items
  above it with their decisions and the standard that binds it
  ([[decision:VAN-3026]]), the item's files, the last handoff note.
- **A claim that expires.** Taking an item is a claim with an end time.
  The run renews it while it works. A run that stops renewing loses the
  item, and the queue offers it again. Two claims on one item cannot both
  hold. A claim belongs to one run, so two runs for one person never both
  hold ([[decision:VAN-2009]]).
- **The queue answers cards and addresses.** What to read first comes
  as addresses with their sizes, never as text. The last handoff note is
  short enough to come with the card.
- **Renewing never costs a turn.** Any call a run makes on its item
  renews the claim. On a laptop the bridge renews while the session
  lives. No model is asked to send a heartbeat.
- **Finishing is one call.** The move or the release, the run record, the
  proof, and the handoff note go together. Each lands as its own event
  ([[decision:VAN-3007]]).
- **A run record and a handoff note have size limits.** A longer account
  is a file on the item, sent by path.
- **One run record per run, on the item.** It says what the run did, its
  proof, how long it took, and what it cost as the runtime reported it.
  On a laptop, a finish that names no cost carries what the estate's cost
  meter says the run cost: the bridge runs the command the estate names
  (`VANTAGE_RUN_COST`) with the run id, and a meter that fails or is slow
  leaves the cost out and never holds the finish (ORC-4010).
- **A handoff note** says what the next run must know.
- **A question is a state.** An agent that needs a person asks on the
  item, and the item waits. The hub delivers no notice itself: it hands the
  event to Dispatch for the people the item names ([[decision:VAN-6001]]).
- **A person and an agent hold parts side by side.** Nothing in an item
  says a holder must be one or the other.

### Audience

Anyone building the agent tools for tracking, running agents against a
hub, or reading what an agent did on an item.

### Purpose

Settles how an agent takes work from the hub, how two agents never take
the same item, and what an agent leaves behind.

### What this means for the code

- Claims use the hub's one queue pattern: a row is taken for a set time,
  and other workers pass it over.
- A claim, a release, a lapse, a run record, and a question are events
  on the item like any other change. A renewal moves the claim's end
  time in its own row (VAN-3121).
- The agent tools answer in small pieces and name the call that reads
  more.

### Verification

Built in phase 12. On a real Postgres, eight agents on their own
connections claim one item at once and exactly one claim holds
(`proof.test.ts`, run with `VANTAGE_TEST_DATABASE_URL`). A claim that runs
out leaves the item in the queue again, and the next claim lets the lapsed
claimant go first; a claimant's own call renews a half-spent claim; the
bridge renews its session's claims while it lives and stops when the
session ends; finishing writes the run record, the move, and the release,
and the next run reads the handoff in the queue; a question takes the
item out of the queue until it is answered; an agent takes an item, reads
it, and finishes it in four calls (`agents.test.ts`). The fleet benchmark
across replicas is not run yet; it runs with the gates of
[[decision:VAN-0001]].

### Related

- [[decision:VAN-3006]]: claims and run
  records as events.
- [[decision:VAN-3008]]: the roles a
  lifecycle lets hold an item.
- [[decision:VAN-0002]] and
  [[decision:VAN-5004]]: the bar and the list
  these tools are held to.
- Platform standard 2026.1120.2003: follows
  `make-the-work-item-the-live-record-of-every-agent-run`,
  `keep-each-agent-run-s-runtime-reported-spend-on-the-work-ite`, and
  `prove-scale-out-by-benchmarking-the-deployed-shape-replicas-`.

## Consequences

- No item is stuck behind a dead run for longer than one claim.
- Anyone can read on the item what each run did, and send an agent to
  correct it.
- A long task must renew its claim. The bridge, or the run's own calls
  on the item, are that heartbeat.
- A run that loses its claim mid-task may have left partial work in the
  owner's store; the handoff note and the run record are how the next run
  finds it.
