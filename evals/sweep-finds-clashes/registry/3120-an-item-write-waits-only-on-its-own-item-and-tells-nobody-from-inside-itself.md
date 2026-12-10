---
record: VAN-3120
id: adr:01M922BD2WBNJ4TB4TFJ5MEEGW
url: https://hub.example.com/w/vantage/decisions/VAN-3120
title: An item write waits only on its own item, and tells nobody from inside itself
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-05T03:00:51.406Z
related:
  - VAN-3006
  - VAN-3007
  - VAN-0001
  - ORC-1009
  - ORC-1013
governs:
  - vantage/vantage box item-write
---

## Context

Every item write in an organization takes one lock, so that feed positions commit in order (VAN-3006). Every writer in the organization waits in that one line. A review on 2026-12-04 put its ceiling near 20 writes a second. Four more lines of the same shape exist: facts, delegations, routines, and standards.

A write also tells the hub's other processes from inside its own transaction, with a Postgres `NOTIFY`. The hub does this from 27 places. Postgres takes one lock across the whole server when such a transaction commits, and the server may be shared with another member of the suite.

The forces:

- Decision ORC-1009 sets the large size at 7,000 changes a second. One line per organization is far below it.
- On a hub in daily use, agents made 1,243 item changes in a week and people made 3. Writers are agents, many at once.
- The same hub took in about a million events in three days from an import. An import writes through the same line as everyone else.
- Decision ORC-1013, point 5, already says a write never tells other processes from inside its transaction.

Against the questions a platform design answers: people and agents write through the same doors as before. What is here already is the event log, the fold, and the key that makes a write safe to send twice. It ships as one release with its benchmark. It ends nothing and adds no service.

## Decision

1. **Each item carries a version.** A write names the version it changes. When another write got there first, it reads the item again and tries again. No write takes a lock wider than its item.
2. **Positions still only move forward.** A feed reader reads up to the oldest write still open, and no further. So it never finds an event before a position it has seen. The promise of VAN-3006 stands. The lock that kept it goes.
3. **Nothing is told from inside a write.** A worker reads the feed and tells the hub's processes, many changes as one notice.
4. **The other organization-wide lines go the same way.** Facts, delegations, routines, and standards each wait on their own thing.
5. **An import is a writer like any other.** It never holds up a person or an agent.

### What this means for the code

- `packages/hub/src/tracking/store.ts`: the feed lock goes, and the append checks the item's version.
- Every feed reader takes the open-write bound from one place.
- Each `notify` inside a transaction moves to the worker that reads the feed.
- Work: VANR-294 (the write line) and VANR-295 (notices after the commit).

### Verification

The proof of VAN-3006 runs with no feed lock: eight writers on their own connections append while a reader pages the feed, and the reader sees every position in order. The tracking benchmark of VAN-0001 runs at the three sizes of ORC-1009.

## Consequences

### Benefits

- Two writers meet only when they change the same item.
- A burst of imports or agents no longer slows every other writer.
- Commits on a shared server stop taking turns.

### Costs

- A write can lose a race and must try again.
- A feed reader can be behind by the length of the oldest open write.
- Every place that tells from inside a write must move.

## Alternatives considered

### Keep the lock, one per workspace

Less waiting, small change. Rejected: it is still a line, a busy workspace still queues, and it tunes a limit that should not exist.

### One writer process hands out positions

Order is simple. Rejected: every write then depends on one process.

### Read order from the database's replication stream

No lock and true commit order. Rejected: it adds machinery the smallest estate must run, for an order the open-write bound already gives.
