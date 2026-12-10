---
record: VAN-0004
id: adr:01M8KTVSZ9M9KM025HTC1W3S41
url: https://hub.example.com/w/vantage/decisions/VAN-0004
title: Vantage is one layer for understanding and planning, and every feature is a form or a view of one graph of things
status: accepted
category: 0
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:20:38.240Z
related:
  - VAN-0002
  - VAN-0003
  - VAN-3032
  - VAN-5002
  - VAN-3045
  - VAN-3046
  - VAN-3047
  - VAN-3048
  - VAN-3049
  - VAN-2012
governs:
  - vantage/vantage box hub
  - vantage/vantage box text-space
  - vantage/vantage box viewer
---

## Context

Agents now write much of the code, faster than people can follow it. Organizations also run old systems in every department that only one person understands. People who orchestrate agents need pictures and pages that show what is happening, and a shared layer to tell agents their intent and hear back. Today that knowledge is split across a tracker, a wiki, a diagram tool, and people's heads, and each tool knows nothing of the others.

The strategy run vantage-spm 2026-11-28_21-35 found that pages that replace a wiki are what Confluence's people would miss. The owner chose to build it as a core of Vantage, built for agents first, not as one more feature beside the rest.

## Decision

- **Vantage is for understanding and planning.** People orchestrate, set standards, decide, and understand their estate. Agents work the items, keep the docs true, and explain what they did.
- **One graph of things.** Workspaces, documents, pages, sections, views, boxes, records, items, comments, and bundles are things in one graph. Every thing has one identity and keeps every address it had (VAN-3045), and goes through one access check, one search, one history, one comment system, and one text space (VAN-5002).
- **No feature brings its own store, links, or search.** A new feature adds a kind of thing, or a form or a view of the things there are. Diagrams, pages, decks, roadmaps, and records are forms; boards, timelines, the Library, and search are views.
- **Every link goes both ways.** Every thing shows what links to it (VAN-3045). A box shows its pages, records, and work; a page shows the work it describes.
- **The wiki is pages at full strength**: a page tree (VAN-3046), live pages that know how fresh they are (VAN-3047), comments on a passage (VAN-3048), finer access (VAN-2012), and bundles in a Library (VAN-3049).
- **The same fidelity for people and agents.** Every surface a person reads has a text form an agent reads in one bounded call (VAN-0002). Every change an agent makes shows in history for people.
- **Dark spots are findings.** A box, a repository, or an area with no page, no evidence, no owner, or only one person who ever changed it is an insight (VAN-3032). Its act is to write the page (an agent can draft it from the code), name an owner, or say why not.

### What this means for the code

- Every new feature is checked against this record: it names the things it adds and the forms or views it draws.
- Work: VANR-70, the wiki epic, with VANR-64 to VANR-69 for the records above and VANR-71 for dark spots.

## Consequences

### Benefits

- Features work in concert: a page shows a roadmap, a box shows its pages, a search finds everything.
- People and agents understand an estate at the same depth, so knowledge stops living in one head.

### Costs

- Every feature waits for the shared parts (identity, links, access) instead of shipping alone.
- One graph must stay fast at the large size (ORC-1009).

## Alternatives considered

### A wiki module beside the tracker and diagrams

Fast to start, and the same split this record exists to end.

### Integrate with Confluence

It keeps a bought tool and a seam between the docs and the work (ORC-0052).
