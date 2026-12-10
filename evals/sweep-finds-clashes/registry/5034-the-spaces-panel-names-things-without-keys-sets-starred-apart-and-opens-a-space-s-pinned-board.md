---
record: VAN-5034
id: adr:01M96VAG41JNCRZBMNEGYTS9HK
url: https://hub.example.com/w/vantage/decisions/VAN-5034
title: The Spaces panel names things without keys, sets Starred apart, and opens a space's pinned board
status: accepted
category: 5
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
  at: 2026-12-06T23:34:13.882Z
related:
  - VAN-5012
  - VAN-5018
  - VAN-3103
  - VAN-3126
amends:
  - VAN-5017
governs:
  - vantage/vantage box pages
---

## Context

The Spaces panel (VAN-5017) put a star on the reader's own space, which always sits first, so the star did nothing. Starred had a small label, and the spaces under it had no heading or rule, so the starred list ran into the full list. A starred document showed its space's name beside it even when the two names were the same.

Every board and registry line led with its key prefix (`PEI Insights`, `ADF Follow-ups`, `ADA ...`, `Records PE`). A reader names a board by its name. The prefix is worth having on an item, where people say the key; in the panel it is noise that pushes the name aside.

Clicking Boards only folded the list open. A space had no board it opens on, so reaching the board a team lives in took two clicks every time.

## Decision

- **Your own space has no star.** It always sits first.
- **Starred is set apart.** A rule and an **All spaces** heading follow Starred, before the scope headings. A starred document shows its space's name only when it differs from the document's.
- **The panel names boards and registries without their key prefix.** The prefix shows on hover. Items keep their key chips (VAN-5017's one object grammar).
- **A space may pin the board its Boards line opens.** An author of the space picks one of its boards in the space's settings. With a pin, Boards is a link to that board, and the space's boards list under it while the reader is on any of them. With none, Boards folds open as before.

### What this means for the code

- `packages/app/src/frame/spaces.tsx` and `starred.tsx`: the panel.
- `packages/hub/src/api/workspaces.ts`: the space's `board` setting, a kind prefix of the space.
- `packages/hub/src/web/shell-data.ts`: the space's pinned board in the frame.
- `packages/app/src/views/space-settings.tsx`: the picker.

## Consequences

### Benefits

- The panel reads as names, and the important word comes first.
- Starred and the full list are easy to tell apart.
- A team's daily board is one click away.

### Costs

- The panel filter no longer matches a board by its prefix.
- One more space setting.

## Alternatives considered

### A per-person default board

Each reader picks their own. Rejected for now: the ask is the space's own default, the board its team lives in; a person's choice can come later on top of it without changing this one.

### Keep prefixes, dim them

Rejected: dimmed, they still push the names right and take room in a narrow panel.
