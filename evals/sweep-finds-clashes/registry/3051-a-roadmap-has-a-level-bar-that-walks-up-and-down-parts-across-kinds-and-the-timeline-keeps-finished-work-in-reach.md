---
record: VAN-3051
id: adr:01M8KWV2NX5KER2PBPZS5BXP4F
url: https://hub.example.com/w/vantage/decisions/VAN-3051
title: A roadmap has a level bar that walks up and down parts across kinds, and the timeline keeps finished work in reach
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
  at: 2026-11-29T14:55:11.527Z
related:
  - VAN-3036
  - VAN-3016
  - VAN-0003
  - VAN-3045
governs:
  - vantage/vantage box item-read
  - vantage/vantage box viewer
---

## Context

A roadmap is a ladder of kinds (VAN-3016): an initiative, the programs under it, the projects under those. An agent reads a program at any level in one bounded read (VAN-0003). A person on the roadmap page sees one kind at a time, with no way up to what a piece of work serves or down into its parts, and the timeline shows little of the past. Jira Align's work tree, Aha!'s workspace lines, and Linear's initiatives all let a person walk the levels.

The strategy run vantage-spm 2026-11-28_21-35 ranked this the sixth gap.

## Decision

- **A level bar on every roadmap view** shows where the reader stands: the parents above, followed through `part-of` across kinds, and the kinds below. Choosing one opens that level's roadmap, scoped to the item chosen.
- **The address keeps the place.** A level and its scope are in the link, so a person shares exactly what they see.
- **Finished work stays in reach.** The timeline scrolls into the past as far as the items go, and done items stay on it, faded. Lanes keep their shelf of done work, and the shelf opens to the full history.
- **An agent reads the same levels** through the program read it already has (VAN-0003). No new tool.

### What this means for the code

- `packages/viewer/src/roadmap/`: the level bar and its link state; the timeline's past.
- `packages/hub`: the roadmap read scoped to a parent item across kinds.
- Work: VANR-73.

## Consequences

### Benefits

- A person sees how their work serves the level above, and what a big item is made of.
- Years of finished work answer what was done, with no report.

### Costs

- A long past means more rows per read, which must stay fast at the large size (ORC-1009).

## Alternatives considered

### A separate tree view

A second drawing of the same items. The roadmap view already draws them; a bar to move between levels is enough.
