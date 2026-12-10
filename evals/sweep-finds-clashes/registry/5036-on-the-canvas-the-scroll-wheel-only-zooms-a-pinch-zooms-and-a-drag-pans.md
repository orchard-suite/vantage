---
record: VAN-5036
id: adr:01M971Y3C3RD31B0NP707R6WY4
url: https://hub.example.com/w/vantage/decisions/VAN-5036
title: On the canvas the scroll wheel only zooms, a pinch zooms, and a drag pans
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
  at: 2026-12-07T01:29:47.643Z
related:
  - VAN-3036
---

## Context

A diagram canvas can treat a scroll wheel as a pan, as a zoom, or as one
or the other by a modifier key. Mouse and trackpad send the same wheel
events, so a rule that tries to tell them apart guesses wrong on one of
them.

## Decision

1. **The scroll wheel only zooms.** Every vertical wheel event zooms by its
   size, so a mouse notch, a trackpad swipe, and a pinch all glide the way
   the zoom buttons do. Sideways deltas do nothing.
2. **A pinch zooms,** faster per pixel than a scroll.
3. **A drag pans.** The wheel never pans.

The viewer's `wheel.ts` holds it.

## Consequences

### Benefits

- One gesture, one meaning, on a mouse and a trackpad alike.
- No modifier key to learn.

### Costs

- A trackpad user used to two-finger panning has to drag instead.

## Alternatives considered

### The wheel pans and a modifier zooms

Works on a trackpad, but a mouse wheel then needs a key held to zoom.
Rejected.

### Tell mouse from trackpad

Browsers send the same shape for both, so any guess is wrong for someone.
Rejected.
