---
record: VAN-5012
id: adr:01M8PN12EK58TGG1KHGA1RQQPC
url: https://hub.example.com/w/vantage/decisions/VAN-5012
title: The sidebar shows favorite workspaces first, a person's own and the ones the organization pins
status: accepted
category: 5
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:36:22.605Z
related:
  - VAN-5010
  - VAN-5002
  - VAN-3018
governs:
  - vantage/vantage box pages
---

## Context

The sidebar's Spaces list (VAN-5010) shows every workspace a person may open, their own first, then the rest by name. A person in a large organization opens a few of them every day and scrolls past the rest. An organization also has a workspace it wants everyone to start from, such as its top workspace, and today it has no way to put it in front of people.

The hub already keeps a person's own choices (their look, the notices they hear) and the organization's settings as text an agent reads and writes (VAN-5002, the standard's settings at `standard`, VAN-3018).

## Decision

- **Favorites sit above Spaces.** The sidebar shows a Favorites list first, in the person's own order, then Spaces, every workspace they may open, by name with their own first.
- **A favorite is shown twice, never moved.** A favorite workspace is in Favorites and also in its usual place in Spaces, so a person finds it either way.
- **A person keeps their own.** They star a workspace in the sidebar to add it, star it again to take it out, and drag it (or press Alt with an arrow key) to order it.
- **An admin pins favorites for everyone.** The organization's setting names each pinned workspace and its position among the person's own favorites, from 0 (first). A pinned workspace shows for everyone who may open it, at its position, with a pin mark, and a person cannot remove it.
- **Hiding a pin is a setting, off by default.** With `hideable: true` a person may hide a pinned workspace from their own Favorites; it stays in Spaces.
- **One merge.** The person's own favorites in their order, then each pin, lowest position first, placed at its position or at the end when the list is shorter. A workspace that is both pinned and the person's own shows once, where its pin puts it.

### Where it lives

- **The organization's setting** is `favorites` in the organization's settings: `pinned` (each a `workspace` slug and its `at`) and `hideable`. An admin changes it on the admin console beside the hub's other settings, over `GET` and `PUT /api/v1/favorites`, and as text.
- **A person's own** are rows of their own (`workspace_favorites`): their favorites in order and the pins they hid. They change them in the sidebar, over `GET` and `PUT /api/v1/me/favorites`, and as text. Only a person has favorites; an automation token and a connector have none.
- **As text** (VAN-5002) the address `favorites` reads the organization's setting and the caller's own as YAML: `organization` (`pinned`, `hideable`), `mine`, and `hidden`. Its outline is the Favorites list as the sidebar draws it. A write or a patch changes the caller's own; a change to `organization` is an admin's.

### What this means for the code

- `packages/hub/src/favorites/`: the setting, the person's rows, the merge, and the text form.
- `packages/hub/src/web/frame.ts`: the Favorites list, the star, and the ordering.
- The admin console's settings section edits the organization's pins.
- Work: VANR item linked to this record.

## Consequences

### Benefits

- The workspaces a person uses daily are at the top, without hiding where they normally sit.
- An organization puts its top workspace in front of everyone, in one setting.
- Agents read and change favorites with the same verbs as everything else.

### Costs

- The sidebar grows by the length of the Favorites list.
- One more table and one more organization setting to keep.
- A pinned workspace a person cannot hide takes room they did not choose to give, unless the admin turns on `hideable`.

## Alternatives considered

### Move a favorite out of Spaces

Rejected: a person looking for a workspace in its usual place would not find it there, and the owner asked for it in both places.

### Reuse stars on documents

Stars mark documents, not workspaces, and carry no order. A star on a workspace would mean a second thing under one word and still need an order.

### Pin by the deployment's environment settings

Rejected: a change would need a redeploy, and an admin could not see or change it on the console or over the API.
