---
record: VAN-0008
id: adr:01M8ZEHJJ2SKDFQ6R65MZNT76Z
url: https://hub.example.com/w/vantage/decisions/VAN-0008
title: A decision goes to its own scope, a person's own to their workspace, and an agent asks when it is unsure
status: accepted
category: 0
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
  at: 2026-12-04T02:36:13.244Z
related:
  - VAN-3001
  - VAN-3017
governs:
  - vantage/vantage box decisions
---

## Context

A person who runs a department makes decisions in conversation, most of them about the department. Some are about themselves: how their own agents should talk to them, or how their own work runs. The decide skill files a record in the narrowest scope it is true for, but a personal workspace has no scope, so the skill never considers it, and it never asks.

## Decision

- **A decision about a person alone goes to their own workspace's registry.** How their agents treat them, their own routines and projects.
- **A decision for a program, team, or department goes to that scope's registry**, as before.
- **When the person may write records in more than one scope and the scope is unclear, the agent asks:** "For yourself, or for <scope>?" It files to a program only when it is sure the decision is for that program.

### What this means for the code

- The `decide` skill: the personal registry as a scope, and the question.
- Work: none beyond the skill, in this record's commit.

## Consequences

### Benefits

- A department's records hold only what binds it.
- A person's own preferences are kept, and their agents read them.

### Costs

- One question in the rare unclear case.

## Alternatives considered

### Always file to the narrowest program scope

Personal preferences would bind a whole department. Rejected.
