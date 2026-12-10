---
record: VAN-3035
id: adr:01M8HC6YGBSSM9XMGJ60B4D1VG
url: https://hub.example.com/w/vantage/decisions/VAN-3035
title: A slide is static unless a block on it is bound to a source, and a deck can be made from a report
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-11-28
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T15:26:05.832Z
related:
  - VAN-3033
  - VAN-3031
  - VAN-3032
  - ORC-0053
governs:
  - vantage/vantage box render
  - vantage/vantage box sources
---

## Context

Some slides show numbers that change: a program's status, a cost, the
open work. Most slides are written once by an agent on demand and should
stay exactly as written. Orrery already keeps reports, defined once and
published in editions, whose layout is Markdown with fenced blocks
(`stats`, `chart`, `table`, `scorecard`, `narrative`) that each read a
named data set. An agent that has written a report layout already knows
that grammar.

## Decision

1. **A slide is static by default.** It shows exactly what its text says.
2. **A block on a slide may be bound to a source.** A block is a fenced
   block in the slide, in the same grammar as an Orrery report layout:
   `stats`, `chart`, and `table`, each with `data:` naming what it reads.
   A block may also hold its rows inline, which makes it static.
3. **A bound block reads through a source of the deck's own
   workspace**, as an `observe` block does, so whoever may read the deck
   may read the rows it shows and nobody sees rows they could not read
   themselves. A deck view names its data sets under `data:`: an Orrery
   saved query or a report's data set read through an Orrery source, the
   entities of one type any source observed, or a JSON file beside the
   document. The hub reads them each time it draws the deck, and a run of
   the source redraws it; it keeps the last rows, and a save's check
   measures with them. A Vantage item list is not a data set: a status
   edition carries that work, and a deck is made from it (point 5).
4. **An export freezes the values.** A PowerPoint or PDF file carries the
   rows as they were when it was made, and says when that was.
5. **Making a deck from a report is an action that writes deck text.** It
   reads an Orrery report or a program's status edition (VAN-3031) and
   writes an ordinary deck, a slide per heading, its blocks bound to the
   same data sets. An agent edits it like any deck. It is never the only
   way to make a deck.
6. **The rest of the slide stays static.** A bound block refreshes; the
   title, the words, and the other blocks do not.

### What this means for the code

- `packages/model`: the block grammar on slides, shared in shape with
  Orrery's report layout; the names and fields match, so one guide line
  teaches both.
- `packages/render/src/deck/blocks.ts`: the block grammar and what a
  block shows from its rows; `packages/layout/src/slide.ts`: the `chart`
  layout.
- `packages/hub/src/documents/deck-data.ts` and the table `deck_rows`:
  data sets read from the workspace's sources and the last rows kept;
  `deck-from.ts` and the `vantage_deck_from` tool: a deck made from an
  Orrery report or a status edition.
- Roadmap: VANR-49.

## Consequences

### Benefits

- One block grammar across the suite's reports and decks.
- A status deck stays true without anyone writing it again.
- Static decks, the common case, carry no machinery.

### Costs

- A slide with a bound block can show different numbers to different
  readers. The block says whose view it is.
- A source that is down leaves a block showing its last rows, marked
  stale.

## Alternatives considered

### Every slide live

Decks would change under people who already presented them, and a slide
an agent wrote on demand has nothing to bind to.

### A grammar of Vantage's own for blocks

Free to shape. An agent would learn two names for every block, and a
report could not become a deck without a translation.

### Decks only from reports

Simple to build. Most decks are not reports, and agents write them on
demand.
