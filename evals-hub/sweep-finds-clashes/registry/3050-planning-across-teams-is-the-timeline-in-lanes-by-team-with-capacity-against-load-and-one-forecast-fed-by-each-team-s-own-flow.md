---
record: VAN-3050
id: adr:01M8KVHM1CADM3RRACRJENFMXR
url: https://hub.example.com/w/vantage/decisions/VAN-3050
title: Planning across teams is the timeline in lanes by team, with capacity against load and one forecast fed by each team's own flow
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:32:33.064Z
related:
  - VAN-3030
  - VAN-3036
  - VAN-3017
  - VAN-3042
  - VAN-3043
  - VAN-0004
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
---

## Context

An organization with several teams plans work that crosses them: one piece of work needs parts from three teams, and each team has its own load. Jira Premium plans, Jira Align's program board, Targetprocess's planning board, and Aha!'s capacity views show every team's work over time, the lines between teams, and each team's capacity against its load.

Vantage forecasts each item from measured flow, finds the critical path, and reads per owner and per agent flow (VAN-3030). It links work across programs. It has no view of teams over time, and a forecast does not yet draw each part from the flow of the team that owns it. VANR-5 owes capacity.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the fifth gap.

## Decision

- **A team is a scope** (VAN-3017). Planning across teams is a view, never a new kind of thing (VAN-0004).
- **The timeline lanes by team.** A roadmap view's timeline takes lanes by scope, or by any field (VAN-3043), over items named by a query (VAN-3042). Waits-on lines between lanes are drawn, and turn red when the upstream's forecast passes the downstream's need.
- **Capacity against load.** Each team lane shows its load over time, read from the forecasts of its items, against the capacity its scope states (VANR-5). A lane over capacity is marked.
- **One forecast, many teams.** A parent's forecast folds its parts, each drawn from the measured flow of the scope that owns it, through the critical path (VAN-3030). A team with no flow history yet says so, and uses its stated capacity.
- **Allocation is a share per team on a parent**, a plan, never a status. The view shows a team's share against what it actually spent, read from events.
- **No ritual.** Vantage builds no planning event. A planning session is people and agents using this view and proposals (VAN-3028).

### What this means for the code

- `packages/hub/src/forecast/`: a parent's forecast from each part's owning scope's flow; load over time per scope.
- `packages/viewer/src/roadmap/timeline.ts`: lanes by scope, cross-lane lines, capacity bands.
- Work: VANR-72, waiting on VANR-5, VANR-61, and VANR-75.

## Consequences

### Benefits

- An organization sees where teams collide before they do.
- A big piece of work gets one honest date from the teams that build it.

### Costs

- Forecasting per scope multiplies the flow reads, and must hold at the large size (ORC-1009).
- Teams with little history get wide ranges at first.

## Alternatives considered

### A program board as its own view

It would draw the same items as the timeline a second time. One look with lanes by team keeps one surface (VAN-3036).

### Forecast from estimates teams type

Estimates drift from what teams actually do. Measured flow stays the one forecast (VAN-3030).
