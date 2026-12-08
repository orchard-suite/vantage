---
record: VAN-2010
id: adr:01M8GAFP9QWD8JV6T0MEYX4G7P
url: https://hub.example.com/w/vantage/decisions/VAN-2010
title: An owner gives an agent a standing delegation over a scope, with a policy of what it may do alone
status: accepted
category: 2
decided: 2026-11-28
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T05:36:40.756Z
related:
  - VAN-2009
  - VAN-2005
  - VAN-3024
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-2020
---

## Context

Delegating one item at a time (VAN-3024) lets an agent work an item. Running a program means acting on many items nobody has named yet: filing what a request needs, splitting work, ordering a horizon, setting dates, closing what went stale. An owner needs to hand an agent that job once, with limits, and see everything it did.

## Decision

- **A standing delegation** is given by a scope's steward or a kind's owner to one agent, over a scope (and the scopes under it) or a kind. It is a hub record of its own, whose events are the truth (VAN-3006), revocable at once, with an end date.
- **Its policy lists the acts the agent may take alone:** file, split, link, order inside a horizon, set dates from stated capacity, move a horizon, triage a request, raise a risk, write a status update, ask, delegate an item to an agent, and close an item with no proof and no change for a stated time. Every other act it may only propose (VAN-3028).
- **Nothing in a policy lets an agent approve, accept its own proposal, grant an exception, or accept a decision.** Those stay with people (`people: true`).
- **Every act under a delegation names it** on the event, so the history and the program read show what the agent did under whose authority.

## Consequences

- An owner sets the agent's room once per program, and reads one list of what it did.

## Alternatives considered

### Delegate each item by hand

A program manager's job is mostly the items nobody has named yet.
