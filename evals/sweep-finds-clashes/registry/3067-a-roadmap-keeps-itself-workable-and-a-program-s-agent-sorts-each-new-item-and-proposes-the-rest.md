---
record: VAN-3067
id: adr:01M8ME2RAP6CRPAXBQEGJV3DTX
url: https://hub.example.com/w/vantage/decisions/VAN-3067
title: A roadmap keeps itself workable, and a program's agent sorts each new item and proposes the rest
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
  at: 2026-11-29T19:56:28.881Z
related:
  - VAN-3054
  - VAN-3016
  - VAN-2010
  - VAN-3028
  - VAN-3031
  - VAN-0003
  - VAN-3032
  - VAN-0004
  - VAN-3057
  - VAN-3061
governs:
  - vantage/vantage box item-read
  - vantage/vantage box item-write
---

## Context

Vantage's own roadmap drifted flat: one outcome had parts, most items said nothing about what they wait on, finished work sat open, and the owner had to ask whether the roadmap reflected a decision. The parts to fix this exist: insights (VAN-3032), proposals the owner accepts in one act (VAN-3028), a program read at any level (VAN-0003), standing delegations (VAN-2010), routines (VAN-3054), status editions (VAN-3031), and the agent queue's order (VAN-3061). Nothing ties them into a loop that keeps a roadmap true without being asked.

## Decision

- **Roadmap health is a set of insights**, each with its evidence and an act (VAN-3032):
  - an accepted decision that owes work and no item links;
  - work whose commits are all released, quiet for two days, that nobody reported done;
  - an item with no outcome above it where its level has outcomes, and an XL with no parts;
  - a `now` item that waits on a `later` one, or is placed before an item it waits on;
  - a `waits-on` that loops, or points at something dropped;
  - a `now` item with no size, or with nothing moving it for a week;
  - a `now` horizon with no order set.
- **A program runs itself under its owner.** The owner gives an agent a standing delegation over the program (VAN-2010). A routine (VAN-3054) starts it on each new item and on each insight, with the nightly review only as the net. It places a new item under its outcome, sizes it, links what it waits on and its decision, and sets its place; what its policy lets it do alone it does, the rest it proposes, and the owner accepts in one act (VAN-3028). It writes the program's status from proof (VAN-3031).
- **Agents work the queue in the owner's order** (VAN-3061): horizon, then priority, then place, never an item whose waits-on is open.
- **The owner decides; the roadmap reflects.** A decision files its work in the same pass (vantage:decide), and the health insights catch what a thread missed, so asking whether the roadmap reflects a decision has an answer on the roadmap itself.

### What this means for the code

- `packages/hub/src/insights/`: the health insights above.
- The `vantage-program` skill and its evals: triage a new item, act on a health insight, within a delegation's policy.
- Vantage's own program: a standing delegation and a routine, set up once the routines ship.
- Work: VANR-96 and VANR-97, parts of VANR-91.

## Consequences

### Benefits

- A roadmap stays ordered, linked, and closed without the owner asking.
- The owner's time goes to decisions and to accepting proposals.

### Costs

- More insights to read, which the program agent turns into proposals.
- An agent's run on every new item costs model time, capped by its budget (VAN-3054).

## Alternatives considered

### A nightly report the owner reads

The owner would still do the fixing. A proposal is one act.

### Hard checks that refuse an item without links

People file items before they know what they wait on. A finding and a proposal keep filing easy and still close the gap.
