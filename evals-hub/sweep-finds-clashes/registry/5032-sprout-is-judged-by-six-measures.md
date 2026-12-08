---
record: VAN-5032
id: adr:01M94J4FQ5AXASGPJPRFAX6537
url: https://hub.example.com/w/vantage/decisions/VAN-5032
title: Sprout is judged by six measures
status: accepted
category: 5
decided: 2026-12-05
updated: 2026-12-05
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-06T02:15:10.815Z
related:
  - VAN-5025
  - VAN-2011
  - ORC-0063
---

## Context

Sprout is meant to stand in for a bought office assistant. No record says how anyone would know it has. Without a measure, the work is steered by what is easy to build.

## Decision

1. **Six measures say whether Sprout is winning.**
   - People who used it this week, out of everyone who may.
   - People still using it 30 days after their first turn.
   - The share of turns that use a tool outside the hub.
   - Drafts Sprout wrote that the person sent.
   - Cost for each active person in a month, beside the price of the bought seat.
   - Bought seats not renewed.
2. **They are counted, never read.** Each comes from the hub's telemetry and its metering. None is worked out by reading a conversation.
3. **They are read where the use is real.** An estate that uses Sprout every day gives the numbers. A lightly used one never stands in for it.
4. **No target is set yet.** Targets are set after the first month of real use, in a change to this record.

### What this means for the code

- `packages/hub/src/sprout`: the counts each measure needs, emitted as telemetry.
- Work: the item this record links.

## Consequences

### Benefits

- The build order can be argued from numbers.
- The cost of Sprout is always shown beside what it replaces.

### Costs

- Two measures need facts from outside the hub: whether a draft was sent, and how many seats were renewed.
- A measure invites work that moves the number and not the thing.

## Alternatives considered

### Judge it by the feature list

Rejected: a chat can match every feature and still not be used.

### Ask people in a survey

Rejected as the measure: it is slow, and it says what people feel, not what they do. It can sit beside these.
