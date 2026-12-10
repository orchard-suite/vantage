---
record: VAN-3115
id: adr:01M917Y60KT8BAP5WXZW7PAWFP
url: https://hub.example.com/w/vantage/decisions/VAN-3115
title: A job reads its workspace as a feed, from a cursor it moves when it finishes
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
  at: 2026-12-04T19:19:15.212Z
related:
  - VAN-2024
  - VAN-3083
amends:
  - VAN-3106
---

## Context

A job that reads a person's workspace needs to know what it has not read yet. The Secret Service had no way to know. Its instructions read only the trigger's journal day, or yesterday and today, and "each page changed since the last run", which left the model to guess when the last run was. Its first run at work on 2026-12-04 found 365 pages changed that day, screened them by title, and read only a shortlist; later runs treat the rest as unchanged. Of 197 journal days, two were ever read.

Every job that reads a workspace has the same need: the briefing, the goals job, and any later one. A job that keeps its own notes on what it read would keep books by hand that can drift, and each job would build its own.

The hub already keeps every save in order: each journal day's versions, each document's versions, and each item's events. That ordered history is a feed.

## Decision

- **A workspace's saves are a feed.** The feed of a workspace is its journal days, its documents, and its items, each at the time of its latest save. A thing saved many times shows once, at its latest save. A thing that moved out of the workspace (into a restricted area, VAN-2024) leaves its feed.
- **Each job keeps a cursor, one per install and person.** A personal job's cursor is its person's; a workspace job's is its workspace's. A cursor is a point in the feed: everything saved at or before it, the job has read.
- **A new cursor starts at the beginning.** A job's first runs read the whole workspace, oldest first, until they catch up.
- **A run pulls and commits.** A run asks the hub for the next part of its feed (`GET /api/v1/feed`): up to a page of things after its cursor, oldest first, each with its address, its kind, its latest version, its size, and a token. When the run has finished with a thing, it commits through that thing's token (`POST /api/v1/feed`), and the cursor moves there. A run that stops early commits nothing more, and the next run reads the rest again.
- **Only a job run has a feed.** The hub knows the run by the run it names, which must be a fire of an install for that person. Any other caller is refused with why.
- **Reading is never limited by the cursor.** A job may read any thing at any time; the cursor says only what it has finished.
- **The plain check counts from the cursor.** A job that has a cursor is due when its feed has anything after it, so a job behind on its feed fires at its next time until it catches up (ORC-4007's plain check, with the cursor in place of the last fire).

### What this means for the code

- `packages/hub/src/jobs/feed.ts`: the feed, the cursor, pull and commit; a migration for `job_cursors`.
- `packages/hub/src/api/feed.ts`: the two routes. `packages/hub/src/jobs/fire.ts`: the check counts from a cursor.
- `docs/agent-guide.md` Jobs topic, and `docs/spec.md`.
- Graft: the Secret Service template reads its feed in place of the trigger's day and "changed since the last run".
- Work: VANR items linked to this record.

## Consequences

### Benefits

- A job reads everything once, and each change again, with no notes of its own.
- A new job, or one turned on late, catches up on its own within its budget.
- One cursor per job and person, a row each.

### Costs

- A job's first runs read the whole workspace; for a long history that is several runs' budget.
- A job that never commits reads from the beginning on every run, so a template that reads the feed must commit.
- Each pull reads three histories.

## Alternatives considered

### A mark on every thing a job has read

Not taken. It lets a job skip around, at the cost of a row per thing per job. A job never needs to skip: it reads in order, and may read anything besides.

### The job keeps its own ledger page

Not taken. The model would keep its own books, which can drift, the page grows with the workspace, and every job would build its own.

### The fire event carries the list

Not taken. The list would be fixed when the job fires, and the hub could not know which things the run finished.
