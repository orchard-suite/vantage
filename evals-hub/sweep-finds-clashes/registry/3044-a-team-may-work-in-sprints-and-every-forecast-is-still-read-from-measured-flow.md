---
record: VAN-3044
id: adr:01M8KS4Z6PDRP8VRJKF9FZZ4AD
url: https://hub.example.com/w/vantage/decisions/VAN-3044
title: A team may work in sprints, and every forecast is still read from measured flow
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
  at: 2026-11-29T13:50:41.359Z
related:
  - VAN-3030
  - VAN-3006
  - VAN-3017
  - VAN-3036
  - VAN-3043
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
---

## Context

Many teams plan in sprints: a fixed stretch of time, often two weeks, with the items the team commits to, carried forward when unfinished, read as burndown and velocity. Jira, YouTrack, Linear, Targetprocess, and Jira Align all have them. Vantage has none. Its forecasts come from measured flow (VAN-3030).

The strategy run vantage-spm 2026-11-28_21-35 ranked this the third gap: a team that plans in sprints cannot move without them. Other teams work in continuous flow, and the two must feed one roadmap.

## Decision

- **A sprint is a timebox a scope owns** (VAN-3017): a name, a start, an end, and the items placed in it. A scope that wants sprints turns them on and sets their length. A scope that does not never sees them.
- **Placing an item in a sprint is an event** (VAN-3006). Starting, closing, and carrying unfinished items into the next sprint are events too, so a sprint's history is read like any other.
- **Burndown and velocity are read from the item events**, never typed. Work left is the sprint's open items, or their sizes when the kind has sizes.
- **Forecasts stay from measured flow** (VAN-3030). A sprint is a plan, not a second forecast, and never a status. A sprint team's flow feeds the same forecasts as a flow team's.
- **A sprint is a view's value.** A board or a timeline can lane or column by sprint (VAN-3043), and a query can name one (VAN-3042).

### What this means for the code

- `packages/hub/src/tracking/`: sprints as a scope's timeboxes, their events in `store.ts`, folded in `state.ts`.
- `packages/viewer/src/roadmap/`: sprint as an axis, and a sprint page with its burndown.
- Work: VANR-63, waiting on VANR-62.

## Consequences

### Benefits

- Teams that plan in sprints can move without changing how they work.
- Sprint and flow teams share one roadmap and one forecast.
- Burndown can never disagree with the items.

### Costs

- A new kind of event and a new axis in every look.
- Two cadences to explain in the guide.

## Alternatives considered

### Flow only

It suits a person working alone and many teams, but it leaves out every team that plans in sprints, and they would stay on the tool they have.

### Forecast from sprint velocity

Velocity is a coarse average, and mixing it with flow would give two answers for one date. VAN-3030 keeps one forecast.

### A sprint as a label

A label has no start, end, or carry-over, so burndown could not be read from it.
