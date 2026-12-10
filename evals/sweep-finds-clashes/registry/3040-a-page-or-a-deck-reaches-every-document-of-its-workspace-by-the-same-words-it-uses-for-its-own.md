---
record: VAN-3040
id: adr:01M8JNPY264A6BABXYMBFRVWYN
url: https://hub.example.com/w/vantage/decisions/VAN-3040
title: A page or a deck reaches every document of its workspace, by the same words it uses for its own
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
  at: 2026-11-29T03:31:21.281Z
related:
  - VAN-0002
  - VAN-5002
  - VAN-3004
  - VAN-3002
amends:
  - VAN-3003
  - VAN-3033
governs:
  - vantage/vantage box document-store
  - vantage/vantage box model
  - vantage/vantage box render
  - vantage/vantage box text-space
  - vantage/vantage box viewer
---

## Context

A page names a box with `[[id]]` and embeds a view with `view:id`, and
the check refuses a name that points at nothing. That is what keeps a
page true when the model changes. But a page could only reach boxes and
views of its own document (VAN-3003), and a slide only views of its own
document (VAN-3033, point 4). VAN-3033 turned down a deck outside its
document "until a deck truly needs views from two".

The limit shaped every workspace. An agent that wanted live links had one
move: put the page in the diagram's document. The Orchard workspace ended
as one document of 20 views: the map and ten pictures, eight topic pages,
and a 35-slide deck. A reader opening it sees one diagram with everything
folded inside. Of its nine pages and decks, only one names more than one
box. The deck names none. They live there because the rule left no other
place where a link could work, not because they belong to the map.

The workspace is already the unit of ownership and sharing. Every reader
of one document in it may read the others.

## Decision

A page or a deck names a box, a view, or a heading in any document of
its own workspace, with the words it uses for its own document and the
other document's slug in front.

- **The form.** `document>ref`, where `document` is the slug of a
  document in the same workspace and `ref` is what the page would write
  in that document: `[[map>p-catalog]]`, `[words](node:map>p-catalog)`,
  `[words](view:map>seam)`, `[words](view:map>seam/p-catalog)`,
  `[words](view:map>page-quality#scale)`, and `![caption](view:map>seam)`
  to embed. A reference with no `>` is its own document, as before.
- **The workspace is the edge.** A reference never leaves its workspace.
  Another workspace has other readers, and a page must not show what its
  reader may not read.
- **The check reads the other head.** A save checks each reference
  against the head of the document it names, and refuses one that points
  at nothing, as it does inside a document (VAN-3004).
- **The hub keeps an index of references.** Every save writes the
  references its head makes into another document. A save that removes or
  renames a box, a view, or a heading another document names still saves,
  and answers a warning that names each page that now points at nothing.
  That page shows the reference as plain words marked broken, and its
  document lists it until it is fixed. A document's outline lists the
  documents that link into it.
- **What a reader sees.** A box named across documents shows its name and
  its description, and opens the other document on a picture that draws
  it. An embedded view from another document is drawn from that
  document's head. A page or a slide that reads another document draws
  again when that document's save changes what it reads.
- **A guest sees what the page shows.** A guest link to one document
  shows the names and the embedded pictures its pages take from other
  documents of the workspace, as the author chose to show them, and
  nothing more of those documents.

### Audience

Anyone writing pages or decks in a hub, person or agent, and anyone
changing how the model resolves references, how a save checks them, or
how the hub draws and invalidates pages.

### Purpose

Settles how far a page's and a slide's references reach, how they stay
true when the document they name changes, and what a reader sees.

### What this means for the code

- `packages/render/src/doc.ts` parses `document>ref` in every reference
  form; `docDiagnostics` checks it against the other documents a render
  is given.
- A render's input carries the head models of the documents its pages
  and decks name. A view's digest reads what it takes from them.
- `packages/hub/src/documents/` writes the reference index on save and
  answers the warning; a save of a document queues a draw of every
  document whose pages read what it changed.
- The viewer opens a reference into another document at
  `/w/<workspace>/<document>`.
- `docs/agent-guide.md` teaches the form, and when a page belongs in its
  own document.

### Verification

Tests cover each reference form across documents, a save refused for a
reference to nothing, a save that breaks another page and answers its
warning, the index after a rename, a page drawn again when the box it
names is renamed, a reference to another workspace refused, and a guest
reading an embedded view from another document.

## Consequences

### Benefits

- A page, a deck, and a diagram can each be their own document and still
  link as tightly as before. Nothing forces them into one.
- A page stays true across documents: the check and the index catch a
  link that breaks.
- Agents keep the same five verbs and the same reference words (VAN-5002).

### Costs

- A save reads the heads of the documents its pages name.
- A save in one document can leave a broken link in another. It warns,
  and does not refuse, so one document never holds another hostage.
- A draw can fan out: a save of a much-linked document redraws the pages
  that read what changed.

## Alternatives considered

### Keep references inside one document, and split documents by habit

The Roadmap page in Orchard names 160 boxes. Moved out, it loses every
link. And agents keep their reason to pile everything into one document.

### References across workspaces

A page in one workspace would show boxes a reader of it may not read.

### Refuse a save that breaks a page in another document

One document's owner could not change their own boxes until every page
that names them changed first.
