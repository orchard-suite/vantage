---
record: VAN-5008
id: adr:01M8F1HWSH5Y4PF6EEDV0ATTB2
url: https://hub.example.com/w/vantage/decisions/VAN-5008
title: Search across the hub answers inside the disk budget
status: accepted
category: 5
decided: 2026-11-27
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:21.326Z
related:
  - ORC-4008
  - VAN-0002
  - VAN-5002
governs:
  - vantage/vantage box hub-mcp
  - vantage/vantage box text-space
amended_by:
  - VAN-3132
---

## Context

Measured on a real hub, Vantage's exact reads cost what a disk costs. Its searches do not. A plain question across the hub ("how do apps sign in") answered 5,000 to 8,000 characters and none of it was the answer: when no line held every word, it returned loose lines, a personal scratch document led the results, records ranked below pages, and no hit carried a link.

## Decision

- **A miss answers counts, never loose lines.** When no line holds every word, the answer says how many lines in each thing hold some of them, and the call that reads more.
- **Positions first, then records, then pages.**
- **Other people's personal workspaces are left out** of a search across the hub unless the search names one. The caller's own personal workspace is in it, so a person's own agent finds their own pages without naming it (changed 2026-12-01 by ada@example.com).
- **Every hit carries its link.**
- **The benchmark holds it.** The agent-cost benchmark gains tasks for a plain question across the hub and for the standard that binds a repository, each held to its disk cost.

## Consequences

### Benefits

- A search costs no more than grep on a disk, and lands on decisions before chatter.

### Costs

- A miss needs a second call to read lines.

## Alternatives considered

### Semantic search

Heavier to run, and the ranking and the miss rule fix the failures measured.
