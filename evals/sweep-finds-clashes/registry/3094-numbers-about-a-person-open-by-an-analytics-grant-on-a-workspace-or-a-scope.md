---
record: VAN-3094
id: adr:01M8VK8RWQSEVZQ5E1QF14E77B
url: https://hub.example.com/w/vantage/decisions/VAN-3094
title: Numbers about a person open by an analytics grant on a workspace or a scope
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T14:41:49.969Z
related:
  - VAN-3081
  - VAN-3088
  - VAN-2015
  - VAN-3093
amends:
  - VAN-3081
  - VAN-3088
---

## Context

Analytics shows the same view to anyone who may open a workspace (VAN-3081), and its Load table lists each person who owns open work there with their pace (VAN-3088). So every viewer of a workspace sees numbers about each person in it. Time and utilization (VAN-3095, VAN-3097) add hours by person, which are more sensitive still.

Organizations give these numbers to chosen people one workspace at a time, the way a tracker gives billing or reporting roles on one project. A finance person may own one workspace, author another, view six, and need the analytics of four of them, never the whole estate. Some departments share their numbers with project managers and finance; others keep them inside.

## Decision

- **Work numbers stay with the workspace.** Flow, throughput, burndown, forecasts, and velocity of a workspace, a program, or a team open to whoever may open the workspace, as now.
- **Numbers about a person need more.** Load, pace, time, and utilization by person open to that person, their manager (as VAN-3088 relates them), org admins, org readers, and holders of an **analytics grant** on that workspace or on a scope above it.
- **An analytics grant is its own grant.** It sits beside viewer and author, and a person may hold it with either or with neither. The workspace's owner gives it on a workspace; the scope's steward gives it on a scope, covering every workspace that scope owns.
- **A scope decides whether its numbers about people leave.** A scope's sharing setting says whether its numbers by person go into the summary tables Vantage publishes for the catalog (VAN-3081). Left unset, they do not. Totals by scope and program always go.

### What this means for the code

- `packages/hub/src/authz.ts`: the analytics grant, by workspace and by scope.
- The analytics text and view, the Load table, and My work: numbers by person behind the check.
- The dataset tables: rows by person only from scopes that share.
- Work: VANR-207.

## Consequences

### Benefits

- A person's numbers reach only the people chosen to read them.
- Finance and project managers get exactly the workspaces they serve.
- A department that runs its numbers internally keeps them internal.

### Costs

- Viewers who see the Load table today lose it until granted.
- One more grant for owners and stewards to manage.

## Alternatives considered

### One organization-wide analytics role

It gives a reader every department's numbers about people when they serve four workspaces.

### Keep numbers by person open to every viewer

The behavior today. Hours and utilization by person would reach every viewer of a workspace.
