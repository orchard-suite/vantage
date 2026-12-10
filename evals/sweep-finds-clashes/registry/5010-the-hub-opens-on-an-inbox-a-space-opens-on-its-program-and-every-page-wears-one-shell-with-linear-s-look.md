---
record: VAN-5010
id: adr:01M8N4YF23GVNZ7R31SA63JMGH
url: https://hub.example.com/w/vantage/decisions/VAN-5010
title: The hub opens on an Inbox, a space opens on its program, and every page wears one shell with Linear's look
status: accepted
category: 5
decided: 2026-11-29
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T02:36:05.566Z
related:
  - VAN-3060
  - VAN-0004
  - VAN-3046
  - VAN-3024
  - VAN-3069
  - VAN-0005
governs:
  - vantage/vantage box pages
  - vantage/vantage box viewer
amended_by:
  - VAN-5013
  - VAN-5017
---

## Context

The hub's front door is a library of picture cards. That fit a diagram tool. The hub now holds about 37 documents, 460 decision records, and hundreds of tracked items, and agents do most of the writing (VAN-0002). People come to rule on what waits on them, to see what agents are doing, and to read one program. Today they reach those through My work (a long page of stacked sections), a workspace's tabs, and a home page of thumbnails that are often blank or too small to read.

Each page also grew its own chrome: a workspace header of about 350px repeated on every tab, six rows of filter controls before the work, and a document page with its own frame. VAN-0004 says every feature is a form or a view of one graph of things, and VAN-3046 says a workspace is a space with a page tree. VAN-3060 already takes Linear's feel and its agents as actors for work. This record extends that to the whole hub.

Three concepts were built as prototypes from the real data and scanned for defects: an Inbox first home, a time ordered Pulse feed, and a program page per space. The owner chose the Inbox, with the program page as each space's landing.

## Decision

- **Home is the Inbox.** One list, grouped: what waits on the reader (proposed records they decide, items reported for their check, reviews, questions, mentions), what their agents work now, and what changed today. Picking a row opens the thing beside the list, with the acts the gate opens to the reader. The Inbox stores nothing: it is My work (VAN-3024, VAN-3069) and the hub's notices, drawn as one list. A suite still keeps no inbox of its own (ORC-0048).
- **A space opens on its program page.** A bar of its roadmap's states sized by count, the work in Now and Next and what was recently decided, then its pictures, pages, and decks.
- **One shell for every page.** A sidebar with Inbox and My work; starred things; and each space as a tree of its forms (roadmap, records, diagrams, pages, decks). A breadcrumb bar on top. A search and command bar on Cmd K. The document page keeps the whole window for its canvas, with its own tree of views, and wears the same look and the same bar.
- **One list language and one detail pane** for records, items, and documents: a status mark (a ring for a work item, a diamond seal for a record, so a decision never reads as a ticket), the key in monospace as a link (VAN-0005), the title in full, then the people and the time. A proposed record's row leads with its decision sentence.
- **Agents are actors.** An agent has its own avatar, in the mark's colors, and a dot while it works. Its runs sit in the same activity as people's.
- **The look.** A near-black ladder of surfaces one step apart, translucent hairlines instead of shadows, the main area as an inset panel, Inter at 13px and weight 510, page titles in the brand's display face, pill buttons, a white wash for hover and selection, and the accent only for focus, links, and the primary act. Light and dark are both tuned by hand. The diagram's own theme is not part of this change.

### What this means for the code

- `packages/render/src/tokens.ts`: the new surfaces, ink tiers, hairlines, weights, and radii, in light and dark.
- `packages/hub/src/web/`: the shell (`frame.ts`), the Inbox as home, the program page as a space's landing, and the list and detail pane every page shares. The old library home, workspace header, and stacked My work sections are deleted, not covered.
- `packages/viewer/src/`: the document page's chrome wears the same tokens and bar.
- Work: VANR-112.

## Consequences

### Benefits

- The first five seconds answer what waits on the reader, and what agents are doing.
- One list and one pane replace several page specific layouts, so a new kind of thing needs no new page.
- The hub looks current, and agents read as teammates.

### Costs

- Every hub page is rebuilt, and the page tests that pin today's markup change with it.
- A reader who used the picture wall as home now reaches pictures through a space or search.
- Light and dark each need their own pass on every page.

## Alternatives considered

### Pulse, a feed of the day, as home

Calm and readable, but a person scrolls before acting, and what waits on them is one strip among many.

### Program pages as home

Strong for reading one program, weak for what waits on a person across all of them. Kept as each space's landing.

### A new skin on today's layouts

Rejected: the problem is the layout, not the color.
