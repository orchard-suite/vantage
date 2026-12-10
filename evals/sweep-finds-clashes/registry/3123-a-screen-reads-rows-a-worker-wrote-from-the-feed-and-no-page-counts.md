---
record: VAN-3123
id: adr:01M922BE0FTXB64HJJTPR4PE1J
url: https://hub.example.com/w/vantage/decisions/VAN-3123
title: A screen reads rows a worker wrote from the feed, and no page counts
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
  at: 2026-12-05T03:00:52.364Z
related:
  - VAN-3006
  - VAN-0002
  - ORC-1009
  - ORC-1013
governs:
  - vantage/vantage box item-read
---

## Context

A page of the hub asks the database 60 to 100 questions, and the Desk asks about 200. Counts scan items. The slow ones were fixed one at a time, with an index or with a cache held in one web process's memory and cleared by any write in the organization.

The forces:

- Each of those costs grows with the data or with the write rate. Agents write almost as often as they read, so a cache that any write clears rarely holds.
- A hub runs more than one web process. What one holds in memory, the other does not.
- Each new screen adds a slow read that someone must find and patch.
- Some background work starts again from everything on any change: a redraw of every picture, a job that reads all history.

Against the questions a platform design answers: people and agents read through the same doors and get the same answers, sooner. What is here is the feed, the item rows, and the worker. It ships model by model. Each model's lag is a number the hub reports. A model that is wrong is thrown away and built again.

## Decision

1. **A read model is a table a worker keeps from the feed.** It holds what one screen or one answer shows: counts by space and kind, a Desk row for each person, open work for each person. It names what it reads, and it can be thrown away and built again.
2. **A page reads its rows. It never counts.**
3. **Many changes make one rebuild.** A burst of writes to one thing is folded before the work is done.
4. **Nothing a page needs lives only in one process's memory.**
5. **You see your own write.** A read that follows your write waits until its model has reached your write's position.
6. **One loader for each request.** Code asks for a thing by its id, or asks whether the reader may open a space. The loader gathers the asks, drops repeats, and sends one statement for each kind. A page has a statement budget, and a test holds it.
7. **Work that follows every change reads the feed from its own bookmark.** It is never one job for each change, and it never starts again from everything.

The item's own row is still written with its event (VAN-3006). A read model is beside it, and behind it by a moment.

### What this means for the code

- One small framework: the bookmark, the fold of many changes into one, the rebuild, and the lag it reports.
- First on it: the Desk, the rail's counts, and open work. Then insight facts and redraw as bookmark readers.
- The per-process caches keyed by a change mark go as their screens move.
- Work: VANR-299 (the framework and the first three models), VANR-300 (the loader), and VANR-301 (bookmark readers).

## Consequences

### Benefits

- A page costs the same at any size and any write rate.
- A new screen is a new model, with no slow read to find later.
- Every web process answers the same.

### Costs

- A list can be a moment behind, except for the reader's own write.
- Each model is a table to keep and to rebuild when its shape changes.

## Alternatives considered

### Indexes and per-process caches, one slow page at a time

What the hub did. Rejected: each fix holds until the data or the write rate grows, and the list of fixes never ends.

### Materialized views

No worker to write. Rejected: a refresh costs the whole view, so it grows with the data.

### A search cluster as the second copy

Built for lists and counts. Rejected: tables in the hub's own database hold at the large size, and the smallest estate would have to run it.
