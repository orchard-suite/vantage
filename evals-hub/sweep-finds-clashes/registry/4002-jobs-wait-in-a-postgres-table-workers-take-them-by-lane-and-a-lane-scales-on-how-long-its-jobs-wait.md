---
record: VAN-4002
id: adr:01M922BE8E9FDMJVC9V591CBS5
url: https://hub.example.com/w/vantage/decisions/VAN-4002
title: Jobs wait in a Postgres table, workers take them by lane, and a lane scales on how long its jobs wait
status: accepted
category: 4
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
  at: 2026-12-05T03:00:52.618Z
related:
  - VAN-4001
  - VAN-3107
  - ORC-1013
  - ORC-1009
governs:
  - vantage/vantage box hub-worker
---

## Context

The hub's jobs wait in one Postgres table. Workers are their own deployment and take jobs with `FOR UPDATE SKIP LOCKED`. Every hub job shares one line, and each worker runs a fixed number at once. The chart can scale workers on CPU.

Measured on a hub in daily use, over the week to 2026-12-04:

- 74,123 jobs ran, under one a second on the busiest day. Nine workers took jobs.
- 95 in 100 renders and overlays waited up to 5 minutes for a slot, behind 17,169 bulk redraws in one day. One nightly job held a slot for 62 minutes.
- Workers used 22,368 seconds of CPU and waited 83,336 seconds on the file store and 71,055 on an outside search index. A worker that waits uses no CPU, so scaling on CPU does not fire.
- The table held 114,765 finished jobs beside 85 live ones.

The question was whether a broker should hold the queue. The facts checked:

- A database and a broker cannot save together. To never lose a job, the job is written with its change in Postgres first. So a broker adds a hop and removes none.
- The queue allows one waiting job for each key, and runs once more after the next change. A broker that drops repeats by id inside a time window cannot say that.
- Azure Service Bus Standard gives a namespace 1,000 credits a second for everything in it. A job costs three: send, receive, complete.
- The Postgres team at Microsoft writes that this pattern is fine under 100 workers at once, and names its trouble at thousands of jobs a second.

Against the questions a platform design answers: no door changes. What is here is the job table, the worker, and the chart. The lanes are settings. Each lane's wait is a number the hub reports. The smallest estate runs one lane and pays nothing more.

## Decision

1. **The queue is the Postgres job table.** No other broker holds it, and no port lets one be swapped in.
2. **A lane is a named list of job kinds with its own slots.** Lanes are settings. With none set, one lane holds every kind, as before. Each lane is a deployment of the same image.
3. **Lanes follow who is waiting.** One for jobs a person or an agent waits on. One for bulk work. One for work that waits on an outside service, kept narrow.
4. **A lane scales on how long its oldest job has waited.** The hub reports that number for each lane. The chart offers three ways to scale: a fixed count, CPU, or KEDA on that number. Each lane has a floor and a ceiling, and the lane people wait on never scales to none.
5. **Finished jobs leave the live table.** They are kept as history elsewhere, so the table workers claim from stays small at any size.
6. **Workers are woken after the commit.** Many new jobs make one signal.
7. **The queue's health is watched.** Dead rows in the job table and the time to claim a job go to the estate's metrics store.
8. **When to look again.** More than about 100 workers taking jobs at once, a steady 1,000 jobs a second, or those two health numbers climbing with the rest in place. Then the choice is RabbitMQ in the cluster or a dedicated tier of the estate's broker.

### What this means for the code

- `packages/hub/src/worker/`: lanes from settings, the history table, the wake after commit.
- `deploy/helm/vantage/`: a deployment for each lane, and the three ways to scale.
- Work: VANR-302 (lanes and scaling) and VANR-303 (the table, the wake, and its health).

## Consequences

### Benefits

- A person's picture never waits behind bulk work.
- Workers grow when jobs wait and shrink when they do not.
- Nothing new to run for an estate that does not scale.

### Costs

- More deployments to watch on an estate that sets lanes.
- Each worker holds database connections, so a lane's ceiling is bounded by the database.
- The queue's limit is the database's, and it must be watched.

## Alternatives considered

### Azure Service Bus Standard

Queues, topics, sessions, and scheduled messages. Rejected: its ceiling is near 330 jobs a second for the whole namespace, on shared hardware, with a 256 KB message. That is below what the Postgres table holds.

### RabbitMQ in the cluster

Fast and built for queues. Rejected for now: three more pods with disks to run and back up on every estate, for a queue that runs under one job a second.

### Redis in the cluster

The fastest. Rejected: the weakest promise to keep a job through a crash.

### A deployment for each job kind

The finest scaling. Rejected: seventeen deployments, most of them idle, on every estate.

### A port, so an estate can bring its own queue

Rejected: the Postgres table is the best choice at every size the suite names, so the port would be a part nobody uses.
