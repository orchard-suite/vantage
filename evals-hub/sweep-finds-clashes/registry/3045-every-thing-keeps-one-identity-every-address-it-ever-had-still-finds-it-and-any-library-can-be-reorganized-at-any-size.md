---
record: VAN-3045
id: adr:01M8KTVYADEBNKSXK65DAH571J
url: https://hub.example.com/w/vantage/decisions/VAN-3045
title: Every thing keeps one identity, every address it ever had still finds it, and any library can be reorganized at any size
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:20:42.697Z
related:
  - VAN-3002
  - VAN-2008
  - VAN-3001
  - VAN-0004
amends:
  - VAN-3002
governs:
  - vantage/vantage box decisions
  - vantage/vantage box document-store
  - vantage/vantage box pages
  - vantage/vantage box text-space
---

## Context

A library of knowledge grows and changes shape. A strategy that fits fifty records stops fitting a thousand. Owners renumber records into new categories, split a registry, move documents between workspaces, and rename pages as an organization changes. A tool that makes the first layout permanent locks its owners into a choice made years ago. Orchard exists so its owners own their data and processes, so Vantage must always offer a way to clean up.

Links to Vantage things live outside the hub too: in code comments, commit messages, chats, tickets, and other tools. A link that breaks on a rename teaches people not to rename, and the library rots.

Today a record keeps its ULID when it moves, and its old citation is an alias that resolves (VAN-3002). A document moved or renamed keeps an alias too. Pages, sections, views, boxes, items, and workspaces have no such promise, and a move is one record or one document at a time.

## Decision

- **Two handles for every thing.** Every thing the hub keeps (a workspace, a document, a page, a section, a view, a box, a record, an item, a comment, a bundle) has a permanent id, minted when it is made, never reused, and carrying no meaning. Its address (`workspace/document/pages/x.md`, `VAN-3001`, `VANR-12`) is its current name, and can change.
- **Every address a thing ever had resolves, forever.** A rename, a renumber, or a move appends the old address to the thing's alias history. A link to an old address is sent to the current one; a tool's answer names where the thing is now. No old address is ever given to another thing.
- **A permanent link names the id** (`/x/<id>`) for places that must never break. The readable link resolves too. Both always work.
- **Never "not found" for a thing that exists.** Access follows the thing's current place (VAN-2008). A reader who may not see it there is told the thing exists and who can grant access. A deleted thing says it was deleted and when.
- **One link index for every thing.** The citation index (VAN-3002) grows to every link between things: a page that names a box or a page, an item that changes a box, a deck that embeds a view. It keeps the target by id, so every thing shows what links to it, and a rename rewrites every link the index knows.
- **Reorganize at any size, in one act.** A reorganization is a plan: many things, each to a new number, category, registry, workspace, or place in the page tree, or a registry's categories redefined. A dry run reports every rewrite and every source the mover cannot write. Applied, it is one act with one audit entry: links rewritten, old addresses kept as aliases, and the inverse plan kept so it can be undone. An agent may draft a plan; a person applies it.
- **Own the data.** A workspace exports whole as text (documents, pages, records, items with their events, ids and alias history kept) and imports back into any hub.

### What this means for the code

- `packages/hub`: one identity table and one alias table for every kind of thing, replacing `document_aliases` and `decision_aliases`; `resolveRef` and `movedTo` become one resolver; the citation index becomes the link index.
- `packages/hub/src/decisions/move.ts` and `documents/move.ts` become one planned move that takes many things.
- Work: VANR-64, part of VANR-70.

## Consequences

### Benefits

- Owners can reshape a library as it grows, and nothing outside the hub breaks.
- Every thing shows what links to it, which is how people and agents find context.
- Leaving Vantage is always possible, which is why staying is a choice.

### Costs

- Alias history grows forever. It is a few rows per thing.
- A large reorganization rewrites many versions at once and must stay fast at the large size (ORC-1009).
- Every surface that names a thing must go through the one resolver.

## Alternatives considered

### Keep aliases per kind, as today

Each kind would keep its own rules and its own gaps. Pages and items would still break on a rename.

### Ids only, with no readable addresses

Readable names are how people cite and navigate. Ids stay behind the scenes and in permanent links.

### Forbid renumbering once a thing is cited

That is the lock-in this record exists to remove.
