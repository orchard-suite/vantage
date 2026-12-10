---
record: VAN-3068
id: adr:01M8MEGSWN9MS75NY5438382HH
url: https://hub.example.com/w/vantage/decisions/VAN-3068
title: Every workspace with work has its roadmap, drawn from its kinds, and a kind's definition is setup, not a roadmap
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
  at: 2026-11-29T20:04:09.231Z
related:
  - VAN-3036
  - VAN-3041
  - VAN-3015
  - VAN-3016
  - VAN-3042
  - VAN-3043
  - VAN-3062
  - VAN-0003
  - VAN-0004
amends:
  - VAN-3036
  - VAN-3041
governs:
  - vantage/vantage box item-read
  - vantage/vantage box kinds
  - vantage/vantage box viewer
amended_by:
  - VAN-3086
  - VAN-3126
---

## Context

A roadmap kind is defined in a document with a `kind` block, and that document is listed as a Roadmap in its workspace (VAN-3041) and draws a default roadmap view (VAN-3036). So the setup file looks like the thing a person curates, and a workspace with work but no such document seems to have no roadmap. The picture is never stored; it is drawn from the items (VAN-3036). Linear has no roadmap object: planning is initiatives over projects, which nest and roll up, and views that gather work from filters.

## Decision

- **A workspace that has or had work has a roadmap, always.** Its Work tab and its program's read (`program/<scope>`, VAN-0003) draw every kind in the workspace, levels joined by `part-of` (VAN-3016), with no document to make or keep. It exists from the first item.
- **A kind's definition is setup.** Its prefix, lifecycle, labels, and delivery path are set in the flow editor (VAN-3062) and kept as data (VAN-3015). It is listed under the workspace's settings, never under Roadmaps.
- **Outcomes are items.** The levels above the work are items with parts, as Linear's initiatives are; no document holds them.
- **Every other roadmap is a perspective.** A saved query shown as a board or a timeline (VAN-3042, VAN-3043), or a roadmap view placed in any page, deck, or document with its own query, for one team or one audience. Each is drawn live from the same items.
- **VAN-3041's form "roadmap" now means a document that holds roadmap views**, a perspective someone made; a kind's definition alone is not a roadmap form.

### What this means for the code

- `packages/hub/src/web/`: the Work tab draws the workspace's roadmap across its kinds and levels by default.
- `packages/hub/src/documents/form.ts`: a kind definition is setup, listed under settings.
- `packages/viewer`: a roadmap view takes a query as well as a kind.
- Work: VANR-98, part of VANR-91, after VANR-61.

## Consequences

### Benefits

- Nobody curates a roadmap; every roadmap is the work, seen from somewhere.
- A team gets a roadmap the day it files its first item.

### Costs

- The workspace page and the form check change, and existing kind documents move to settings in the listing.

## Alternatives considered

### A separate document attached as the program's default roadmap

It keeps a thing to make and keep in step with the work. The work already says everything the roadmap shows.

### Keep kind documents as roadmaps

It keeps the confusion this record removes.
