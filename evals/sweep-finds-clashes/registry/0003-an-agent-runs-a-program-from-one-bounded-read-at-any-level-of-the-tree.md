---
record: VAN-0003
id: adr:01M8GAFV8V5J22EE8KCHPDJH3B
url: https://hub.example.com/w/vantage/decisions/VAN-0003
title: An agent runs a program from one bounded read, at any level of the tree
status: accepted
category: 0
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:45.848Z
related:
  - VAN-0001
  - VAN-0002
  - VAN-3017
  - VAN-3024
governs:
  - vantage/vantage box decisions
---

## Context

An agent asked "how is this program doing, and what next?" today reads the roadmap, then each item, then milestones, then the standard, one call at a time. Nothing answers for a department or the whole organization. Nothing tells an agent what changed since it last looked, so each run starts from zero.

## Decision

- **One read answers a program.** The address `program/<scope>`, which outline and read answer like any other thing (VAN-5002, so no tool of its own), answers, inside a fixed size: the scope's outcome and owner; the roadmap by horizon with each item's status; milestones on track or at risk with their forecasts; the critical path and its slack; chains held by an open wait; overdue and aging work; questions and reviews waiting on people; open risks by exposure; requests not yet triaged; proposals waiting; insights open; departures from the scope's standard; and agent load and spend. Each part names the call that reads more.
- **It works at any level.** A department or the organization rolls up the programs under it, worst first.
- **It says what changed since the caller last read.** The hub keeps a bookmark per agent and scope. The card counts the change; `program/<scope>#since` answers it and moves the bookmark. A run reads only the change.
- **Program work is proven by evals.** Triage, replan, status, risk review, and the program read each have an eval with a budget, run like the existing ones, and a release that breaks one is not released.

## Consequences

- A program agent starts from one call and spends its turns on judgment.
- A leader's question about a department has the same answer as the agents'.

## Alternatives considered

### Let each agent assemble its own view

Every agent pays for the same reads, and each answers differently.
