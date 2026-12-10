---
record: VAN-3122
id: adr:01M922BDQKCK72W7AN2W8QGARC
url: https://hub.example.com/w/vantage/decisions/VAN-3122
title: The event log is read by item or by position, and is split by month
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
  at: 2026-12-05T03:00:52.080Z
related:
  - VAN-3006
  - ORC-1009
governs:
  - vantage/vantage box event-fold
---

## Context

VAN-3006 says the feed is for systems, not for questions. The code does not hold to it. About 67 places read inside the stored data of events, and some of them search across items. The log also carries three rules that must be unique across the whole table.

The forces:

- A search inside event data across a growing log is a scan that gets slower every day.
- The whole-table rules block splitting the log into pieces, which is what keeps a large log healthy.
- On a hub in daily use the log held 1,083,085 events on 2026-12-04, and about a million of them came in three days.
- The split is an afternoon at a million rows and a risky migration at five hundred million.

Against the questions a platform design answers: no door changes for a person or an agent. What is here is the log and its fold. It ships as a migration with the rebuild that proves the item rows still come from the events. Nothing new runs.

## Decision

1. **The log is read two ways only.** By item, for its history and its fold. By position, for the feed. Never by content across items.
2. **A question across items is answered from a table a worker keeps.** Each such read becomes a column there.
3. **The log is split by the month of the event.** It is done now, while the log is small.
4. **A rule that must hold across the whole log moves to its own small table.** The key that makes a write safe to send twice is one.
5. **Old months stay.** They may move to cheaper storage as whole pieces. The log is the truth, and no age deletes it.

### What this means for the code

- A migration splits `item_events` and moves its whole-table rules.
- A test fails on a read of event data that names no item and no position.
- Work: VANR-297 (the split) and VANR-298 (no read by content).

## Consequences

### Benefits

- A read of the log costs the same at any size.
- An old month is a piece that can be moved, backed up, or checked alone.

### Costs

- Every read that searched the log needs its column built first.
- A read of one item's whole history may touch many months.

## Alternatives considered

### Split by workspace

A read of one space touches one piece. Rejected: one busy space still grows without end, and history is read by time.

### Wait until the log is large

No work now. Rejected: the cost of the split grows with every row.

### Delete or thin old events

The log stays small. Rejected: the events are the truth (VAN-3006).
