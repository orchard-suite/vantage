---
record: VAN-3053
id: adr:01M8KYV3MZWZGJYBH4J60J004Q
url: https://hub.example.com/w/vantage/decisions/VAN-3053
title: The timeline shades a parent's window, keeps undated work in a tray, draws many milestones and live wait lines, and has a navigator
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
  at: 2026-11-29T15:30:09.690Z
related:
  - VAN-3036
  - VAN-3009
  - VAN-3030
  - VAN-3050
  - VAN-3051
amends:
  - VAN-3036
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
---

## Context

The timeline look (VAN-3036) places items on dates read from proof and forecasts, with a person's plan as a thin track. Targetprocess, Aha!, Linear, and Jira plans show more of the plan in one picture: the parent's window behind its parts, a tray of work not yet placed, many milestones, lines between dependent items that warn when the upstream slips, and a navigator over the whole range.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the seventh gap. Planning across teams (VAN-3050) and walking the levels (VAN-3051) build on it.

## Decision

- **The parent's window is shaded** behind its parts: its plan, and its forecast band, so a part outside its parent's window shows at a glance.
- **Undated work waits in a tray** beside the timeline. Dragging an item onto a date sets its plan `start` and `end`. A plan is never proof and never a status (VAN-3009).
- **Many milestones**, each a line across the timeline, each red when the 85 percent date of its critical path passes it (VAN-3030).
- **Wait lines are live.** A `waits-on` link is drawn from the upstream's end to the downstream's start, and turns red when the upstream's forecast passes the downstream's planned start.
- **A navigator** under the timeline shows the whole range, shaded by how much work falls in each stretch, and the reader drags it to move and zoom. Its scale stays a week, a month, or a quarter (VAN-3036).
- **Lanes by any field or scope** come from the view (VAN-3043, VAN-3050).

### What this means for the code

- `packages/viewer/src/roadmap/timeline.ts`: the parent window, the tray, milestones, live wait lines, and the navigator.
- `packages/hub`: the roadmap read answers each item's parent window and its waits with their forecasts.
- `packages/layout` and `packages/render`: the same in the exported picture.
- Work: VANR-75; VANR-72 and VANR-73 wait on it.

## Consequences

### Benefits

- A plan's shape, slips, and gaps read in one picture.
- Placing work is a drag, and stays honest as a plan.

### Costs

- More drawn per row, which must stay readable on a phone (VAN-3036).

## Alternatives considered

### A Gantt chart with typed dates as truth

Typed dates drift from the work. Vantage keeps plans apart from proof and forecasts.
