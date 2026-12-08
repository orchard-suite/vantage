---
record: VAN-3125
id: adr:01M96HA7E1A18WR3MA23JTVK7Q
url: https://hub.example.com/w/vantage/decisions/VAN-3125
title: A roadmap is one timeline of its outcomes, and an outcome opens as its path
status: accepted
category: 3
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-06T20:39:19.216Z
related:
  - VAN-3053
amends:
  - VAN-3036
amended_by:
  - VAN-3126
---

## Context

VAN-3036 gave a roadmap three looks (lanes, a timeline, and a path), and the Work tab added List, Board, Backlog, Table, and Tree beside them. The owner read Vantage's own roadmap through all of them and found none that a person can follow: cards of full sentences that do not fit a page, a timeline of one row per item with no grouping, and a path laid out as columns of equal cards. Many ways to slice the same rows, and no picture of the plan.

People read roadmaps as pictures they can follow: swimlane timelines, now, next, and later walls, and journeys to a goal. Three concepts were built from the real roadmap (a swimlane timeline, a metro map, an outcome wall), and the owner chose the swimlane timeline, with the metro line as the way into one outcome.

## Decision

- **A roadmap draws as one timeline of its outcomes.** Each top outcome is a swimlane: its name, its parts done of total, and the day it likely lands. Its parts are bars on one calendar: done so far solid, the 50 to 85% landing window striped, not started dashed, blocked marked. A Today line crosses every lane. This replaces the lanes, timeline, and path looks wherever a roadmap draws: the Work tab, a roadmap view in a document, and an export.
- **An outcome opens as its path.** Choosing a lane shows that outcome as a line of stops in the order they land, with where the work stands now and the day it lands at the end.
- **An item has a short name.** A bar or a stop shows a short name of a few words, never the item's full title. Agents write it; a person may change it. With none, the title is cut to fit and says so.
- **A roadmap kind keeps only List and Table beside it.** Board, Backlog, and Tree leave a roadmap kind's Work tab. A work kind keeps its board and its views (VAN-3101).
- VAN-3036 stands otherwise: the view holds no item, it is a page of its own that scrolls, an export draws the same rows, and an agent reads rows, never the picture. VAN-3053's richer timeline (parent windows, the tray, milestones, wait lines, the navigator) builds on this timeline.

### What this means for the code

- `packages/layout/src/roadmap/` and `packages/render/src/roadmap.ts`: the outcome timeline and the outcome path, in place of the three looks.
- `packages/viewer/src/roadmap/`: the surface draws the outcome timeline and opens an outcome's path.
- `packages/hub`: the roadmap read answers each item's short name; the Work tab of a roadmap kind offers the roadmap, List, and Table.

## Consequences

### Benefits

- A person sees every outcome, its progress, and its landing day on one screen.
- One picture everywhere a roadmap draws, so there is one thing to make good.
- The path to one outcome reads as a line a person can follow.

### Costs

- Short names are a new field to keep up; agents carry most of it.
- People used to Board or Tree on a roadmap kind lose them there; the List and Table remain.
- Lanes and the per-item timeline go away, with their code and tests.

## Alternatives considered

### A metro map as the whole roadmap

Easiest path to follow, but no shared calendar across outcomes, so it cannot answer when things land against each other. Kept as the way into one outcome.

### An outcome wall of Shipped, Now, Next, and Later

Clearest on what moves now, but it has no sense of time, which the owner asked for.

### The new timeline on the Work tab only

Leaves documents and exports drawing the old looks, two pictures of the same roadmap to keep.

### Keep every tab beside the new timeline

Keeps the many ways to slice the same rows that made the roadmap hard to read.
