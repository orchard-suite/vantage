---
record: VAN-3025
id: adr:01M8G2GTK5NWCTR139X49X2JTM
url: https://hub.example.com/w/vantage/decisions/VAN-3025
title: A kind may build on another kind, and the hub reads the dates a base declares
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-11-27
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:29.312Z
related:
  - VAN-3005
  - VAN-3015
  - VAN-3016
governs:
  - vantage/vantage box decisions
---

## Context

A kind builds only on a kind the hub ships (VAN-3015). An estate that wants every team to track work the same way copies one kind file into each workspace, and the copies drift. The shipped work item also has a `due` date that nothing reads: no list says what is overdue, and nobody is told. The roadmap item's `start` and `end` already mean something to the hub, so a base's own dates are not a module's labels (VAN-3005).

## Decision

- **`base` may name another kind,** by its prefix, in any workspace the writer can read. The kind adds to its base as it adds to a shipped one: labels, roles, parts, and the lifecycle unless it draws its own. A chain ends at a shipped kind. A loop is refused.
- **A change to a base reaches every kind built on it.** A change that drops a state an item is in, or a label a kind relies on, is refused with the kinds and items it would strand.
- **The hub reads the dates a shipped base declares.** A work item's `due` is when it is owed. The hub answers due soon and overdue in lists, on the board, and to notices. A module's own labels stay unread, as VAN-3005 says.

## Consequences

- An estate keeps one work kind for many teams, and each team adds what it needs.
- Overdue work shows itself.

## Alternatives considered

### Copy the kind file into each workspace

Copies drift, and a change has to be made many times.
