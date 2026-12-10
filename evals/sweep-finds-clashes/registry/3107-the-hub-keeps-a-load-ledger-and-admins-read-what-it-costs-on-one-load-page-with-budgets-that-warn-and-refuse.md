---
record: VAN-3107
id: adr:01M8Y3082T4VQ9R7A7E0AP6FRA
url: https://hub.example.com/w/vantage/decisions/VAN-3107
title: The hub keeps a load ledger, and admins read what it costs on one Load page, with budgets that warn and refuse
status: accepted
category: 3
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-03T13:55:16.692Z
related:
  - VAN-0002
  - VAN-5002
  - VAN-5004
  - VAN-3084
  - VAN-3088
---

## Context

An admin cannot see what the hub spends its time on, who makes it spend it, or what the database and the file store hold. The only view of a production hub came from raw container logs, cloud metrics, and hand-written SQL, and even those could not say where the time went inside a slow request. The OpenTelemetry metrics the hub exports carry fixed label sets, so they cannot name a caller, a workspace, or a source, and they leave the hub. Orrery already answers the same question for its own hub with a load ledger, budgets, and a Load page, and the suite should read as one product.

## Decision

- **One ledger counts the hub's work by the hour.** Each process adds what it did to counts in memory and stores them once a minute, added to what every other process stored, in `load_hours` (hour, kind, name). A note is a map update: it never waits and never throws. Counts are calls, time, rows, bytes, errors, an extra count, the largest single value, and a fixed set of time buckets that give p50, p95, and p99.
- **What is counted:** each route, each agent tool, each caller (a person, an agent, a connector client, the connector pool, a mirror, anonymous), each job kind (run time, queue wait, failures, retries), lost leases and reclaimed jobs, each outbound host (with throttled answers), each file store operation, item events written by each source, and the area of each piece of work: serving people, serving agents, taking in, and background jobs.
- **Inside a piece of work, the time is split by part.** A request, a tool call, or a job carries its parts through the async context: database, file store, rendering, search, and outbound calls; the rest is the hub's own. The split is noted by the work's name. The slowest single calls are kept with their split, their caller, and when.
- **What the hub holds is counted once a day.** A census job stores the database's size, each table's rows, bytes, and dead rows, items, events, documents, versions, and files by workspace, events by type, the file store's bytes by workspace and kind, and what cleanup would free. Growth is read from the census days.
- **Each process says how it is.** Memory, its container's limit where the process can read it, and CPU time, sampled each minute into the same ledger. The connector pool sends its own with each lease.
- **Budgets warn and refuse, as Orrery's do.** An admin sets a budget of warn and limit, either or both, by name or for every name (`*`): API calls a caller makes in an hour, item events a source writes in an hour, and items a workspace holds. Past warn the Load page raises it. Past limit the hub refuses with the reason and when to try again: a token's or a connector client's calls and a source's writes until the hour turns, a workspace's new items until it holds fewer. A person's own session is never refused.
- **Needs a look** lists what we see, why it costs, and what you can do, worst first: budgets passed or neared, and patterns no budget counts.
- **Admins read it on /admin/load, and agents at the address `load`** (VAN-5002): an outline of its parts, each part as text, and the budgets as YAML at `load/budgets` that a patch changes. No tool of its own.
- **Kept 90 days**, the census 400 days, the slowest calls 30 days.

### What this means for the code

- `packages/hub/src/load/`: the ledger, the work context and its parts, the census, the budgets, the signals, the view model, and the text forms. The Load page is `packages/hub/src/web/admin-load*.ts`.
- The database, the file store, the render pool, and outbound fetch are wrapped once where the hub builds its context, so no caller notes its own time.

### Verification

Tests note work through a real request, a tool call, and a job, store it, and read it back with its split; budgets refuse past limit and warn past warn; the census counts a seeded hub; the page and the text form draw from one view.

## Consequences


