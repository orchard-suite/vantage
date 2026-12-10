---
record: VAN-5009
id: adr:01M8HC6ZJQE9HJ3X2WG0SP868N
url: https://hub.example.com/w/vantage/decisions/VAN-5009
title: PowerPoint is a format of export and import, and an exported slide is real text in real layouts
status: accepted
category: 5
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T15:26:06.931Z
related:
  - VAN-3033
  - VAN-3034
  - VAN-5002
  - VAN-0002
governs:
  - vantage/vantage box export
  - vantage/vantage box import
---

## Context

People still open and send PowerPoint files. A deck in Vantage must leave
as one and come back from one. The only route so far was a picture of
each slide in a `.pptx`, which nobody can edit. Vantage already writes
Visio and draw.io files as real shapes, and Visio's format is the same
kind of file: zipped Office XML.

## Decision

1. **PowerPoint is a format, not a tool.** `vantage_export` takes `format:
   pptx` for a deck, and `vantage_import` reads `.pptx` into a deck and
   `.potx` into a style. Moving a file is an action and stays typed
   (VAN-5002). The file never passes through the model (VAN-0002).
2. **An exported slide is real.** The deck's style becomes the slide
   master's theme: its colors are the color scheme and its face both theme
   fonts. Each slide sits on a layout named for its own, its title in the
   title placeholder, its bullets as bulleted paragraphs, and its other
   words as text boxes where the hub placed them, a table as a PowerPoint
   table, the footer words and the number in footer placeholders, and the
   logo on the slide master, so a person can edit all of it in
   PowerPoint. Speaker notes go to the notes. A view of boxes
   and lines becomes native shapes and lines; a view with lifelines,
   lanes, or notes goes in as a picture. The face itself is not embedded
   in a PowerPoint file: PowerPoint draws the face where it is installed,
   and the style's fallbacks elsewhere. Bound blocks carry their rows as
   of the export (VAN-3035).
3. **An import keeps what it can and says what it dropped.** Titles,
   bullets at their levels, other text, notes, a table, and the first
   picture come in, and each slide takes the layout its content asks for.
   Charts, groups of shapes, connectors, and a second picture do not; the
   answer lists them slide by slide, as the Visio import does. A template
   brings its theme colors, the master's picture as the logo, and its
   footer words; its face's files are added by a steward.
4. **PDF exports a deck too**, one 960 by 540 point page per slide,
   through the same renderer, its words selectable. The style's face is
   embedded only where its licence is `web-and-embed`.

### What this means for the code

- `packages/export/src/pptx/`: the package parts, the shapes, the
  writer, and the slides PDF.
- `packages/import/src/pptx.ts`, with a test that round-trips a deck
  through PowerPoint and back (`packages/server/src/pptx-roundtrip.test.ts`).
- Roadmap: VANR-48.

## Consequences

### Benefits

- A PowerPoint file from Vantage is editable and opens on the
  organization's own template.
- A deck someone made in PowerPoint can move into Vantage and stay there.
- No new tool: two new formats on two existing ones.

### Costs

- PowerPoint's layout differs from ours in small ways; a slide can wrap a
  line differently when opened there.
- An import is lossy for free-form slides. The report says how.

## Alternatives considered

### One picture per slide

Simple and exact to look at. Nothing can be edited, and a picture of a
diagram goes stale.

### Write PowerPoint through a library at export time from HTML

Works for text. It cannot place a diagram's shapes, and it ties export to
a browser.

### A separate PowerPoint tool for agents

It would duplicate the export and import tools and add standing cost to
every agent (VAN-0002).
