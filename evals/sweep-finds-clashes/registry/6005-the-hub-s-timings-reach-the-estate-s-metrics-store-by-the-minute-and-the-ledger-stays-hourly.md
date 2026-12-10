---
record: VAN-6005
id: adr:01M922BEGJP9AA14HN2RSKJJNX
url: https://hub.example.com/w/vantage/decisions/VAN-6005
title: The hub's timings reach the estate's metrics store by the minute, and the ledger stays hourly
status: accepted
category: 6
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
  at: 2026-12-05T03:00:52.880Z
related:
  - VAN-3107
---

## Context

The load ledger counts the hub's work by the hour and answers windows of a day, a week, or a month (VAN-3107). On 2026-12-04 a hub's file store was moved, and the ledger could not show whether file writes got faster: the change sat inside one hourly total.

The hub sends a metrics store only its job counts and run times, its render times, and its agent calls. It sends nothing for each route, each file operation, or each outbound host.

The forces:

- A change to a hub is judged in minutes, not hours.
- The ledger is a Postgres table. Minute rows there would add writes to the database the other scaling work is unloading.
- The ledger answers who called. That many names does not belong in a metrics store.

Against the questions a platform design answers: an admin and an agent still read load at the same address. What is here is the ledger's own timing of every route, tool, job, file call, and outbound call. It costs no new service where an estate already scrapes the hub.

## Decision

1. **What the ledger times, the hub also emits as metrics.** Each route, each agent tool, each job kind with its wait, each file store operation, each outbound host, and the split of a piece of work by part.
2. **The names are few and fixed.** A metric never carries a person, an agent, a token, or a workspace.
3. **The ledger stays hourly.** It keeps who called, the budgets, the census, and the slowest calls.
4. **A release and a settings change are marked.** A chart shows where the hub changed.

### What this means for the code

- `packages/hub/src/load/` notes each timing once, to the ledger and to the metrics.
- `packages/hub/src/metrics.ts` holds the names.
- Work: VANR-304.

## Consequences

### Benefits

- A change shows on a chart within a minute or two.
- No new writes to the hub's database.

### Costs

- Two places hold timings, at two grains.
- An estate with no metrics store sees only the hourly ledger.

## Alternatives considered

### Minute rows in the ledger

One place for everything. Rejected: it adds writes to the database, and the Load page does not need them.

### Traces only

The finest detail. Rejected: a trace explains one call, and the question here is how every call moved.
