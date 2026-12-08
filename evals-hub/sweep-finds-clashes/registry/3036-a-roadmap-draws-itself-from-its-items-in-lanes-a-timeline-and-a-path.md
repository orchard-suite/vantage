---
record: VAN-3036
id: adr:01M8HV7FDVF1HKNWPF9SRX42KS
url: https://hub.example.com/w/vantage/decisions/VAN-3036
title: A Roadmap Draws Itself From Its Items, in Lanes, a Timeline, and a Path
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T19:48:31.796Z
related:
  - VAN-0002
  - VAN-3030
  - VAN-3009
  - VAN-3015
amends:
  - VAN-3009
governs:
  - vantage/vantage box item-read
  - vantage/vantage box layout
  - vantage/vantage box model
  - vantage/vantage box render
  - vantage/vantage box viewer
amended_by:
  - VAN-3043
  - VAN-3053
  - VAN-3068
  - VAN-3125
---

## Context

A document that defines a roadmap kind holds the kind and no views. Opened, its canvas says the items are on the Work board and draws nothing. The Work tab has a board and a plain timeline, but no picture shows the plan as a whole: what waits on what, what is late against a promise, what has gone quiet, and the path to a milestone. The hub already knows all of it: horizon and place, parts, waits-on links, proof and its age, forecasts, and the critical path (ADR-3030). A roadmap kept by hand on a page goes stale the day it is drawn.

## Decision

- **A view kind `roadmap` draws a kind's items.** It names the kind with `of` (by default the document's own kind), its default look with `look` (`lanes`, `timeline`, or `path`; `lanes` by default), and may name a milestone with `toward`. The three looks are one view over the same items. A reader flips between them, and the document's `look` is only where the view opens.
- **A kind's document draws by default.** A document that defines a kind and has no views is given one roadmap view, `look: lanes`. No such document opens on an empty canvas. Its lanes are the kind's horizons, or its state classes when it has no horizon.
- **The picture is never stored.** The view holds no item. Each time it is read, the hub answers the kind's items as rows the reader may see. An open roadmap redraws when an item of its kind changes.
- **On screen, a roadmap is a page of its own, never a picture on the diagram canvas.** It scrolls natively and never shrinks to fit: its look switch, filters, and freshness stay pinned on top; in the timeline the item names stay pinned at the left and the dates on top, and the scale is a week, a month, or a quarter, never a pinch. On a phone, lanes show one horizon at a time, swiped between, and the path reads as numbered steps. Tapping an item opens a sheet with its parts, proof, and forecast. One roadmap surface serves the document and the workspace's Work tab alike, and replaces the Work tab's own board and timeline; the list stays. A person who writes the workspace drags a card to its place or its horizon there, as the board did. An export draws the same rows as an SVG or a PNG of the items its reader may see; a PDF, draw.io, or Visio file leaves the roadmap out, and so does a scheduled publication, which has no reader.
- **Lanes** are the horizons, in their place order. Done and dropped items fold into a shelf. A card shows the item's state, its parts done, the age of its proof, and its forecast; a card opens its parts in place.
- **Timeline** places each item on dates it did not take from a person's word: before today, from when it began building to when its proof landed; after today, a band from its 50% to its 85% forecast. The `start` and `end` a person set draw as a thin plan track apart from both. A milestone turns red when the 85% date of its critical path passes it. An attested date (ADR-3038) is drawn hollow.
- **Path** lays the open items out by what they wait on, to the milestone named by `toward`, with the critical path drawn bright and every other item's slack beside it.
- **Staleness is drawn.** An item in `now` with no proof for seven days fades and says how long it has been quiet. A reported item says it waits on its owner. An item past its `promised` date at its 85% forecast is marked.
- **An agent still reads rows.** No tool answers a roadmap as a picture (ADR-3009); the view is for people.

### What this means for the code

- `packages/model`: the `roadmap` view schema and the default view for a roadmap kind's document.
- `packages/layout`: the three looks as pure layouts of item rows, every size in `style.ts`. `packages/render`: their SVG, every color in `theme.ts`.
- `packages/hub`: `GET /api/v1/kinds/:prefix/roadmap` answers a kind's items for the reader, and every item event notifies the kind's live channel, which a page's live stream joins for the kinds its roadmaps draw. The signal says only that the kind moved; the page reads again as its reader.
- `packages/viewer`: one roadmap surface (`src/roadmap/`), mounted in place of the canvas for a roadmap view and on the Work tab as its own bundle, with the look switch, the time scale, drag to place, the item sheet, and live redraw. `packages/layout` and `packages/render` keep the three looks as a picture for exports.
- Work: VANR, "A roadmap draws itself in lanes, a timeline, and a path".

## Consequences

### Benefits

- Every roadmap kind gets a living picture the day it is defined, with no hand work.
- The plan, its dependencies, its forecast, and its staleness read in one place, and can never disagree with the items.
- Exports and presentations show the plan as it stands at that moment.

### Costs

- The roadmap view is the first view drawn from live data rather than from the document's text. Its layouts sit outside the golden examples and are held by fixture tests instead.
- Each read of the view costs a query of the kind's items and their links.
- Three looks to keep in step with the item model as it grows.

## Alternatives considered

### Keep the roadmap on the Work tab only

The board and the plain timeline cannot show dependencies, the path to a milestone, or staleness, and the document's canvas stays empty.

### Three separate view kinds

The same items would be read three times, and a reader could not flip between looks of one view. One view with a default look is simpler and matches how people use it.

### Store the drawn roadmap in the bundle

A stored picture is stale the moment an item moves. Drawing from live rows is the whole point.

### Draw the roadmap on the diagram canvas

Tried first. The canvas fits a picture to the screen and zooms by pinching, so a wide timeline shrank to unreadable text on a phone, and no name or date could stay pinned while the reader scrolled. A roadmap is read like a table, not looked at like a diagram.

### Keep the Work tab's own board and timeline beside the roadmap

Two drawings of the same items drift apart in what they show and how. One surface keeps them the same everywhere.

### Lay the roadmap out in the viewer alone

An export or a presentation would then have no roadmap. Pure layout and render functions serve the browser and the hub alike.
