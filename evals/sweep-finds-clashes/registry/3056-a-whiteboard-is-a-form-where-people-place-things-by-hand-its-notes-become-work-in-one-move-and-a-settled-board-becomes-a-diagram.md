---
record: VAN-3056
id: adr:01M8KZ074Q0036ZM8T83V6HGXE
url: https://hub.example.com/w/vantage/decisions/VAN-3056
title: A whiteboard is a form where people place things by hand, its notes become work in one move, and a settled board becomes a diagram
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
  at: 2026-11-29T15:32:57.105Z
related:
  - VAN-0004
  - VAN-3041
  - VAN-3045
  - VAN-3048
  - VAN-3009
  - VAN-0002
governs:
  - vantage/vantage box document-store
  - vantage/vantage box model
  - vantage/vantage box viewer
---

## Context

Teams think on a whiteboard before they write anything down. Confluence, YouTrack, and Aha! each have one, and turn notes into tickets. Every Vantage diagram is laid out by the engine from YAML, which is right for a model of a system and wrong for a sketch in the middle of a meeting. Items already add, change, or retire boxes (VAN-3009).

The strategy run vantage-spm 2026-11-28_21-35 ranked this the tenth gap.

## Decision

- **A whiteboard is a form of document** (VAN-3041, VAN-0004): notes, shapes, text, pictures, and arrows that people place by hand, saved as text an agent reads and writes (VAN-0002). It has an identity, history, comments on any note (VAN-3048), and live presence, like every document.
- **The engine lays out diagrams; people lay out boards.** A board never runs the layout engine, and a diagram never takes hand positions.
- **Notes become work in one move.** A person or an agent selects notes and files them as items of a kind, each linked back to its note, which then shows the item's live state.
- **A board can embed** any thing by address (VAN-3045): a box, a view, an item, a page section, drawn live.
- **A settled board becomes a diagram.** A person or an agent turns chosen notes and arrows into boxes and relations in a diagram, which the engine lays out; the board links to it.

### What this means for the code

- `packages/model`: the board form and its text.
- `packages/viewer`: the board canvas, selection to items, and embeds.
- `packages/hub`: notes to items, and a board to a diagram.
- Work: VANR-78, part of the wiki epic VANR-70.

## Consequences

### Benefits

- An idea goes from a sketch to work and to a diagram without leaving Vantage.
- Agents can read and add to a board like any document.

### Costs

- A freeform canvas is a large piece of the viewer, and a second way to draw.

## Alternatives considered

### Hand positions on diagrams

It would break what the engine is for: a picture that stays laid out as the model changes.

### Integrate a whiteboard tool

Its notes would live outside the graph, with no identity, links, or items.
