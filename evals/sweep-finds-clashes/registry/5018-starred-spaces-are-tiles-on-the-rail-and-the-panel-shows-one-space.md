---
record: VAN-5018
id: adr:01M8Z72FQ3CP6HCDVQP0N423MP
url: https://hub.example.com/w/vantage/decisions/VAN-5018
title: Starred spaces are tiles on the rail, and the panel shows one space
status: accepted
category: 5
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T00:25:38.777Z
related:
  - VAN-5012
amends:
  - VAN-5017
governs:
  - vantage/vantage box pages
---

## Context

VAN-5017 made the Spaces panel a flat list of every space the reader may open, because three clicks to a daily space was too many. Only the open space shows its lines. With a few dozen spaces, the open space's own lines sit far down the list, and its Docs tree would sit under all of it.

## Decision

- **The rail holds the reader's starred spaces as tiles**, in the order they drag them (VAN-5012), with the organization's pins. One click opens a space.
- **The panel shows one space**: its name, which opens its Room, then its Boards, Goals, Records, Standard, and its Docs tree. The Room line goes, since the name opens it.
- **Every other space is one step away.** A tile at the foot of the rail's spaces opens the whole list, grouped by scope as VAN-5017 says, with a filter. Search and the palette reach any space too.
- A reader with no stars sees their most recent spaces as tiles.

### What this means for the code

- `packages/hub/src/web/`: `shell-rail.ts`, `shell-panel.ts`, `shell-groups.ts`, and the phone's bottom bar.
- Work: the VANR item this record links.

## Consequences

### Benefits

- A daily space is one click with no scrolling.
- The panel has room for a space's whole map.

### Costs

- A space that is not starred or recent takes two clicks, where it took one.
- The rail grows with a reader's stars and needs a limit before it scrolls.

## Alternatives considered

### Keep the flat list

The open space's tree stays buried.

### Pin the open space above the flat list

One click to every space, but the long list is on screen at all times for a job done a few times a day.

### A switcher at the top of the panel

Two clicks to every space, starred or not.
