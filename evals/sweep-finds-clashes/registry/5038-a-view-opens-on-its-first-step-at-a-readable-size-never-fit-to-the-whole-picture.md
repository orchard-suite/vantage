---
record: VAN-5038
id: adr:01M974YRVZSN22J36MGGX1E01C
url: https://hub.example.com/w/vantage/decisions/VAN-5038
title: A view opens on its first step at a readable size, never fit to the whole picture
status: accepted
category: 5
decided: 2026-11-08
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T02:22:35.388Z
related:
  - VAN-5036
---

## Context

A large view fit whole to the screen opens with text too small to read. One council judge asked for fit-whole on open so a reader sees the shape first. The other judges and the owner wanted the reader to start reading at once.

## Decision

A view opens framed the way its story's first step frames it, never smaller than the readable zoom, centred on that step. A view with no story opens readable at its left edge. Fit-whole is a control the reader presses, not the opening frame. The viewer's `camera.ts` holds it (`READABLE`).

## Consequences

### Benefits

- A reader reads from the first second, and the story leads them where its author meant.

### Costs

- A reader does not see the whole shape on open and must zoom out or follow the steps to get it.

## Alternatives considered

### Fit the whole view on open

Rejected. Large views open unreadable, and the reader must zoom before they can read anything.
