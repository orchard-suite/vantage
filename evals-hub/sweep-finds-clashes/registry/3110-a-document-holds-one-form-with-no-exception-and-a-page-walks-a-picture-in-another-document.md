---
record: VAN-3110
id: adr:01M8Z72V72A4WT5WVBXTCJ454J
url: https://hub.example.com/w/vantage/decisions/VAN-3110
title: A document holds one form with no exception, and a page walks a picture in another document
status: accepted
category: 3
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
  at: 2026-12-04T00:25:50.558Z
related:
  - VAN-3040
  - VAN-3045
  - VAN-0002
  - VAN-5015
amends:
  - VAN-3012
  - VAN-3041
  - VAN-3083
governs:
  - vantage/vantage box document-store
  - vantage/vantage box guide
  - vantage/vantage box viewer
---

## Context

VAN-3041 says a document holds one subject in one form. It kept one exception: a page that walks a diagram's pictures (`beside`) stays inside that diagram's document, because `beside` can only name a view of its own document.

That exception is the only reason a diagram holds pages. A reader opens a thing called a diagram and finds pages inside it, then views inside those. Two readers new to the hub could not say what a document was. Every other reference already crosses documents: a page names a box, links a view, or embeds a view of any document in its workspace (VAN-3040). A split leaves the old address as an alias (VAN-3045).

## Decision

- **A document holds one form. No exception.** A diagram holds a model and its picture views, and nothing else. A page and a deck are each a document of their own.
- **One page, one document.** A document that holds many pages is split the same way: each page becomes a document of its own, the old document becomes a folder of its name, and each `group` of its pages becomes a folder inside that one. Folders nest, and they are the only way to group pages. A save warns on a document that holds more than one page or deck, and names the move.
- **The journal's pages follow.** A page the journal contract names by a path (`projects/alpha.md`) is a document of its own in the folder its path names (this changes VAN-3083, where the path's first folder named a pages document). A write to a path whose page moved lands on the document that holds it now, never on a second copy, and a new page is made as its own document.
- **`beside` names a view of any document in the same workspace**, in the form every other reference uses (`map>requests`). The reader keeps the picture beside the prose and lights the boxes a passage names, as it does today.
- **A page that walks a picture is that picture's Story.** The viewer shows one switch on the picture, Picture or Story. The walking page is not a second line beside the picture in any list or tree.
- **The docs contract follows the pages.** A diagram's `docs` block still names the pages it must have and the checks a save enforces (VAN-3012). The pages it counts are the documents of its workspace that walk its pictures or name its boxes, read from the link index, not pages inside the diagram.
- **A copy that stands alone carries both.** An export or a publication of a diagram carries the pages that walk its pictures, and one of a walking page carries the picture it walks, so a file read off the hub still reads as a Story. In the hub, the viewer reads the picture from the diagram's own drawn version, so it is never drawn twice.
- **The check refuses the old shape.** A save warns on a diagram that holds a doc view or a deck view, and names the move.
- **Every hub migrates.** One job moves each doc view and deck view out of a diagram, and out of a document of many pages, into a document of its own, rewrites `beside` and same-document references to the cross-document form, and leaves an alias for each old view address. It runs with a dry run that lists what it would move.

### What this means for the code

- `packages/model`: `beside` takes the cross-document form; the check for a mixed diagram.
- `packages/hub/src/documents/`: the link index reads `beside`; the migration job, built on the split.
- `packages/viewer`: the Story switch; the reader draws a picture from another document's bundle.
- `docs/agent-guide.md`, `docs/spec.md`, and the `vantage-author` and `vantage-brief` skills.
- Work: the VANR item this record links.

## Consequences

### Benefits

- A reader learns four words: folder, page, deck, diagram. No container of mixed things.
- A count on a card can only mean one thing.
- Nothing needs a way to bind a page into a diagram or free it.

### Costs

- A migration on every hub, and every agent instruction that taught the old shape changes.
- A set of pages is no longer one thing: it has no single version, no single export, and no single link. Its folder stands in for it.
- A workspace holds many more documents, so its lists and its outline must read by folder.
- A diagram and its walking pages now save as separate versions, so a change to both is two saves.
- The reader must load a second document's picture to show a Story.
- Exports and publications are made per document, so each must gather the other side of a Story when it is made.

## Alternatives considered

### Keep the exception and show the mixed document as a set

Drawn and liked at first. It needs a new word, a new icon, and a drag that binds a page into a set. All three exist only to explain the exception.

### Every view its own document

A diagram's pictures share one model. Splitting them would copy the model or force every picture to reference it across documents, for no gain to a reader.
