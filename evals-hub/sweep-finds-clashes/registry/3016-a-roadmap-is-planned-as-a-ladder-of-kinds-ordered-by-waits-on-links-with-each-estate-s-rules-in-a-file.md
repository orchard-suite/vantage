---
record: VAN-3016
id: adr:01M84K7E8Q8RQM7HMYS3PK9TKP
url: https://hub.example.com/w/vantage/decisions/VAN-3016
title: A Roadmap Is Planned as a Ladder of Kinds, Ordered by Waits-On Links, With Each Estate's Rules in a File
status: accepted
category: 3
decided: 2026-11-23
updated: 2026-11-23
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T16:18:34.386Z
related:
  - VAN-3009
  - VAN-3015
  - VAN-5006
---

## Context

A suite plans at three levels: what the suite owes, what each program
delivers, and the work an agent picks up. Each level is a kind in its own
workspace (VAN-3009). An estate also had a planning command of its own
that kept roadmaps in local files and wrote them to an outside tracker,
with its estate's rules typed into the command. Planning the suite in the
hub showed three things it could not hold: a program could not find the
roadmap above it without searching every kind, an item could not say what
it waits on (the spec promised it), and the planning rules lived in one
estate's copy of a command.

## Decision

1. **The ladder is the kinds' `parts`.** A kind's outline names the kinds
   it takes as parts and the kinds that take it as a part (`part of`), so
   a planner climbs up and down from any program.
2. **Order is a link.** An item links `waits-on` another item. Build order
   is these links, never prose.
3. **One planning skill ships in the plugin.** `roadmap` plans at the
   level it stands on and the levels above and below, writes only after
   the person agrees, never sets a roadmap item's state, and reviews a
   roadmap read only with `--review`.
4. **An estate's rules live in a file the skill reads.** `VANTAGE_ROADMAP_CONFIG`,
   else `~/.config/vantage/roadmap.md`: who owns what, the levels and who
   may add to each, the sizing calibration, capacity, and floors. Where it
   has a rule, it wins.
5. **The hub is the ledger.** No local copy of a roadmap is kept, and the
   skill writes no outside tracker. A tracker's ticket is proof through a
   connector.

## Consequences

- A migration lets `item_links` hold `waits-on`.
- An estate's planning command that wrote a tracker is retired; its rules
  move into the estate's file.
- What the ladder still lacks is on the roadmap `VANR`: an order inside a
  horizon, a start and an end, capacity, milestones, and a YouTrack
  connector.
- Captured for the platform standard as
  `00c4d49f-b9cc-4585-b6f5-baed4ac891c2`.

## Alternatives considered

### A parent pointer on each kind

A child kind naming its parent would say the same thing twice, once in
the parent's `parts` and once in the child, and the two could disagree.
The outline works the inverse out from `parts` instead.

### Keep planning in the repository and sync to the hub

A local copy is a second source of truth, and a sync pass is where
duplicates are born. The hub is the ledger, and an agent reads it as rows.
