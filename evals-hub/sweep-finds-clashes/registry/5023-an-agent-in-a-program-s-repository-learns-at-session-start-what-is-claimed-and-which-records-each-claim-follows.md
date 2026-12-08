---
record: VAN-5023
id: adr:01M8ZEHKQBBJ4S59KQ11J7V2G7
url: https://hub.example.com/w/vantage/decisions/VAN-5023
title: An agent in a program's repository learns at session start what is claimed and which records each claim follows
status: accepted
category: 5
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
  at: 2026-12-04T02:36:14.437Z
related:
  - VAN-5007
  - VAN-3010
  - VAN-0003
governs:
  - vantage/vantage box session-hook
---

## Context

Two sessions worked on Vantage on the same evening. One recorded five decisions, filed two roadmap items, and claimed one, all properly. The other, started half an hour later, shaped a user's requests without knowing: the session hook named only the standard that binds the repository, the rule to read items in flight lives in `vantage-work`, which runs only before building, and the `roadmap` skill has no such step. Planning saw nothing in flight.

## Decision

- **At session start, in a repository whose `vantage.yaml` names a roadmap or work kind, the hook names what is claimed:** each held item of the program's kinds, who holds it, and the records it links. It is one bounded read keyed on live claims, not on a time window.
- **The `vantage-work`, `roadmap`, and `decide` skills start from the same read**, so shaping and planning see work in flight before building does.

### What this means for the code

- `scripts/standard-check.sh` beside it: a claims check the session hook runs.
- The hub: one read answering a program's held items with their records, inside the hook's time budget.
- The three skills: a first step that reads it.
- Work: the VANR item this record links.

## Consequences

### Benefits

- No session designs against a direction another session already set.

### Costs

- One more hub read at session start.

## Alternatives considered

### Records accepted in the last day

A time window misses an older claim still in flight and shows finished work. Rejected.

### Leave it to the skills

A session that never runs a skill sees nothing. Rejected.
