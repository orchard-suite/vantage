---
record: VAN-5020
id: adr:01M8Z72VGDWN1V1R02S7QABPSZ
url: https://hub.example.com/w/vantage/decisions/VAN-5020
title: A space's docs are one tree beside the content, and a click lands on content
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
  at: 2026-12-04T00:25:50.858Z
related:
  - VAN-5012
  - VAN-3045
  - VAN-0005
  - VAN-5002
amends:
  - VAN-3041
  - VAN-5017
governs:
  - vantage/vantage box pages
  - vantage/vantage box viewer
---

## Context

To reach a slide a reader went through the Spaces panel, a space, the Docs line, the Library grid with type tabs and folder chips, a document card, the document's overview grid, a view, and then the slide. Three navigators took part: the panel, the Library, and the tab strip inside the document. VAN-3041 shows a space's documents in sections by form. VAN-5017 made Docs one line that opens the Library, and kept the Library on the rail.

Notion, Confluence, Google Docs, Figma, and Lucidchart were compared. Each has one map on the left, opens on content, and uses one noun per thing.

## Decision

- **Docs is a tree in the space's panel.** It holds folders, pages, decks, diagrams, and roadmaps, in the order the space's authors give them. A diagram with more than one picture folds open to its pictures, in its own groups. A deck is one line however many slides it has.
- **Folders order the tree, and form is the icon.** No sections by form and no type tabs.
- **A click lands on content.** A page opens on its text, a deck on its first slide, a diagram on the picture the reader last had open, else its first. The overview grid is no longer a stop on the way: a document's description is an About line the reader may open.
- **Left is the map, right is what is inside.** One slot on the right shows the open thing's own parts: a page's headings, a picture's steps, a deck's slides. When another panel takes the right, the slot shrinks to a strip of ticks that opens on hover.
- **The title is a switcher.** The open thing's name in the top bar lists its neighbours, so a reader moves with the panel shut. The tab strip inside a document goes.
- **The word Docs opens the same tree as cards.** Same order and folds, drawn large. No filters of its own; search covers the rest.
- **The Library leaves the rail.** Looking across spaces is search narrowed to docs.
- **New is made where the reader stands.** The tree's plus offers Page, Diagram, Deck, Folder, and Import. A thing is filed by dragging it.
- **A reader's words are page, deck, diagram, slide, and folder.** The hub's pages never say view or document to a reader. Agents keep their addresses.
- **A style is setup**, listed under the space's settings, as a kind's definition is (VAN-3068).

### What this means for the code

- `packages/hub/src/web/`: the panel's Docs tree, the cards page, the top bar's switcher, the rail without Library, and the Library's routes sent to search.
- `packages/viewer`: opening on content, the right slot and its ticks, About, and no tab strip.
- `docs/spec.md` and the hub's telemetry for the new routes.
- Work: the VANR item this record links.

## Consequences

### Benefits

- Two clicks from a space to any slide, where it was four or more.
- One map to learn, in one place.
- The Library's filters, the type tabs, and the overview stop are gone.

### Costs

- The panel carries more lines for a space with many docs; folders must do real work.
- Readers who browsed by form lose that grouping.
- Old Library addresses must lead somewhere true.

## Alternatives considered

### Keep the grid and open on content

Smaller. It removes one stop and keeps two maps.

### Keep sections by form inside the tree

Form is not how people file things, and the icon already says it.
