---
record: VAN-6002
id: adr:01M8GAFVBZQ9PWN83MGYP1QRAV
url: https://hub.example.com/w/vantage/decisions/VAN-6002
title: Every item event goes onto the estate's broker, so agents start on events
status: accepted
category: 6
decided: 2026-11-28
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:45.949Z
related:
  - VAN-3010
  - VAN-6001
governs:
  - vantage/vantage box decisions
---

## Context

Agents that run programs start on a clock today, and spend runs finding nothing changed. The suite puts every estate's change events on the estate's broker in one envelope, and Orrery starts actions from events (Orchard decision 1008). Dispatch takes the hub's notices for people (VAN-6001) but starts no work.

## Decision

- **The hub puts every item, proposal, insight, standing delegation, and edition event on the estate's broker** as it commits, through an outbox written in the same transaction, as a CloudEvents envelope with the suite's attributes, naming its scope, kind, state, and the people and agents it names. An event is a hint: a receiver reads the item again before it acts.
- **What starts an agent run is the estate's.** An Orrery action names the hub's events that start it, and the run acts as its own agent for the person who owns the delegation (VAN-2009, VAN-2010).
- **Notices for people still go to Dispatch** (VAN-6001).
- **The change feed stays** for any tool that reads from its own bookmark, and is the net when an event is missed.
- **The hub runs no agent itself.** With no broker set, it keeps the feed and the notices.

## Consequences

- A program agent wakes for the event that needs it.

## Alternatives considered

### Webhooks from the hub to each subscriber

Each subscriber would need its own retries and secrets. The broker already has them.

### Dispatch starts the runs

Dispatch tells people. Starting work is Orrery's, through the change gate (Orchard decision 1008).
