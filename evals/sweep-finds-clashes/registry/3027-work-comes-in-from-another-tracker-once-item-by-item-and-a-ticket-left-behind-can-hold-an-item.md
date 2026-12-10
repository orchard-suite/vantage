---
record: VAN-3027
id: adr:01M8G2GV7NSX9D0D8E663DM4FW
url: https://hub.example.com/w/vantage/decisions/VAN-3027
title: Work comes in from another tracker once, item by item, and a ticket left behind can hold an item
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:29.968Z
related:
  - VAN-3009
  - VAN-0001
  - VAN-3016
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3052
  - VAN-3078
---

## Context

A team that moves its work into the hub from another tracker needs its open work, its links, and a way back to the old history. Some work stays in the other tracker: another team's queue, a help desk. Work in the hub still waits on those tickets, and a roadmap item can be proven by one.

## Decision

- **An import is one time and item by item.** A tracker reader reads the tracker's API where its token is, never through the hub or a model, and hands the hub tickets in one shape. Each becomes an item: title, body, state mapped by a file the importer writes, owner, holders, labels mapped the same way, parent, links, and the old key as the item's `ref` with a link back. Running it again makes nothing twice.
- **An import is rehearsed.** A dry run answers the counts by kind, state, and owner, and every value it could not map. The real run must answer the same counts.
- **Readers are plugins,** one file each, like connectors: YouTrack first, then Jira and GitHub issues. The hub has one import verb.
- **A ticket in another tracker is a link target.** `waits-on` and `proof` take `ticket:<connector>#<key>`. A connector that reads the tracker says whether it is open. An item that waits on an open ticket is not in the queue.
- **The old tracker is the archive.** Closed work stays there, read-only; the hub keeps its link.

## Consequences

- A team leaves its old tracker without losing its open work or its history.
- Work across teams that keep different trackers still orders by its waits.

## Alternatives considered

### Keep the old tracker in sync with the hub

Two places to change one item, and the old tracker never retires.

### Bring every closed issue across

It costs the most and gives nothing a link back does not.
