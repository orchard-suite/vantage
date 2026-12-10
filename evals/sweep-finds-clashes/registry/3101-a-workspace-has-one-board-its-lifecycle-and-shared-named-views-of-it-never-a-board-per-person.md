---
record: VAN-3101
id: adr:01M8W2N6N5Z6ZTMBDH6EZKWEJW
url: https://hub.example.com/w/vantage/decisions/VAN-3101
title: A workspace has one board, its lifecycle, and shared named views of it, never a board per person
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
  at: 2026-12-02T19:10:45.922Z
related:
  - VAN-3043
  - VAN-5017
  - VAN-3015
  - VAN-3042
  - VAN-3052
  - VAN-3076
  - VAN-3090
amends:
  - VAN-3043
  - VAN-5017
governs:
  - vantage/vantage box item-read
  - vantage/vantage box kinds
  - vantage/vantage box pages
---

## Context

VAN-3043 made a team's board a saved view, each team keeping its own, with columns by any field. VAN-5017 lets each person keep their own display of a list, with an author setting the default for everyone. Together they allow what Jira does: a board per person over the same work.

Jira shows where that goes. A mirrored project, PM, has seven personal kanban boards. Their columns are nearly the same and differ only in their filter: each is one person's items. One has already drifted, with a column no other board has. People were filtering, not running different processes, and two people looking at "the board" saw different columns, so there was no shared picture of how the work flows.

## Decision

- **A workspace's board is its lifecycle.** A board's columns are the kind's states, in the kind's order. Only the lifecycle changes them, and only those who may change the kind change the lifecycle (VAN-3015). Everyone who opens the board sees the same columns.
- **Views are shared and named.** A board carries named views that belong to the workspace, not to a person. A view sets the slice and the look: its query (VAN-3042), its lanes, the fields a card shows, its order and density, and it may fold several states into one column with a name of its own. It never adds a column the lifecycle lacks, splits a state, or hides that a state exists. Anyone who may write in the workspace adds a view; each shows who made it. Everyone picks from the same list.
- **What stays personal is small.** The view a person last opened, and their density. A person's display (VAN-5017) still sets lanes, order, and card fields on a board for themselves, but never its columns.
- **"Mine" needs no board.** Every board has a filter for the reader's own items, so a person's own slice is a click, not a copy.
- **A tracker's boards come across as views.** When a mirror brings a tracker's setup (VAN-3052), its workflow becomes the lifecycle, so the board is right on the first day. Each tracker board becomes a shared view only when its filter is more than one person's own items, or its columns fold states differently from the others; one that is only "mine" brings nothing, and the parity report says so.

## Consequences

### Benefits

- Everyone in a workspace talks about the same board, and the board cannot misstate how work flows.
- A view made for one person helps the next one, instead of drifting in a corner.
- Importing a tracker gets simpler: the workflow is the board, and most personal boards need no import.

### Costs

- A team that wants different columns changes its lifecycle, which everyone sees, rather than keeping a private board.
- A workspace can collect views nobody uses; a view's maker and when it was last opened show, so its owner can prune.

## Alternatives considered

### A board per person, as Jira does

Everyone gets the columns they like, and nobody sees the same board. The PM project's seven boards are this, and they had already drifted apart.

### One board with no views

Consistent, but every other slice (a client's work, swimlanes by owner, a lean card) would become a separate filter people retype, or a request to change the one board.

### Views that may define their own columns

Makes a view a private board again under a shared name, and lets a board show a flow the lifecycle does not have.
