---
record: VAN-3039
id: adr:01M8JNPV56WTB5B9DQ2NY6BD98
url: https://hub.example.com/w/vantage/decisions/VAN-3039
title: A picture reaches the viewer by its content address, and only a copy that stands alone inlines it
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
  at: 2026-11-29T03:31:18.304Z
related:
  - VAN-3033
  - VAN-0002
amends:
  - VAN-3003
governs:
  - vantage/vantage box document-store
  - vantage/vantage box pages
  - vantage/vantage box render
  - vantage/vantage box viewer
---

## Context

VAN-3003 inlined every picture a page embeds into the view's bundle entry
as a data URL. A file route was weighed and not taken, because it would
need access rules of its own. Decks then took the same path: a drawn slide
is a picture, and its PNG went into the deck's entry as base64.

On the home hub the Orchard document showed the cost. Its deck holds 35
drawn slides. The deck's entry was 14.1 MB of the 15.4 MB a reader
downloads to open the document, 9.8 MB after compression, because base64
of a PNG barely compresses. The viewer fetches every view's entry on open,
so a reader who wanted the map took the deck too. And the deck's entry
changed on every save anywhere in the document, so the browser's cache of
it never held.

The access worry no longer holds. Every view entry is already read through
a route that resolves the reader the way the bundle does, guests and
single-view links included. A file route can take the same resolver.

## Decision

A picture a document carries reaches a reader in the hub by its content
address, read through the same reader resolution as the view entries. Only
a copy made to stand alone inlines it.

- **The stored entry names no place.** A render in the hub writes a file
  it draws (a page's picture, a box's picture, a drawn slide, an HTML
  slide's picture) as `vantage-file:<sha256>`, never as bytes. The same
  file has the same address in every version, so a reader's browser keeps
  it across saves.
- **The viewer turns the address into a route.** Beside the bundle it
  reads `/api/bundle/file/<sha256>`, with the same `file` the bundle was
  read with. The hub answers only a hash that a version of that document
  carries, and answers it as immutable.
- **A copy that stands alone inlines.** The embed page, the interactive
  HTML export, a publication, and a self-refreshing copy turn each
  address back into a data URL as they are built. The command line and
  every export outside the hub inline as before.
- **A deck's entry reads what its slides read.** Its digest takes the
  views its slides embed, the boxes they name, its Markdown, its rows, and
  its slide pictures, never the whole document. A save that changes no
  part of a deck leaves its entry as it was.

### Audience

Anyone changing how the hub renders, stores, or serves pictures, pages,
and decks, and anyone building a copy of a document meant to stand alone.

### Purpose

Settles how a picture reaches a reader without riding inside a view's
entry, and what a deck's entry depends on.

### What this means for the code

- `AssetSource` and `SlideSource` in `packages/render/src/hrefs.ts` may
  name an href for a file; `assetHref` takes it before it inlines. The
  hub's render thread names `vantage-file:<sha256>`.
- `packages/hub/src/web/bundle-serve.ts` serves `/api/bundle/file/<hash>`
  and the `/w/:workspace/:doc` form beside it; the standalone paths call
  one function that inlines.
- `packages/viewer/src/main.ts` resolves the addresses as it reads each
  entry.
- The `deck` case of `packages/hub/src/render/view-digest.ts` reads the
  views and boxes the slides name.

### Verification

Tests cover an entry that holds an address and no bytes, the file route
for a member, a guest, a hash the document does not carry, a standalone
copy that inlines, and a save outside a deck that keeps its digest. On the
home hub, the Orchard document opens in under 1 MB.

## Consequences

### Benefits

- Opening a document downloads its views, not its pictures. The Orchard
  document drops from 15.4 MB to under 1 MB on open.
- A picture is downloaded once per reader and kept across saves.
- A save that does not touch a deck no longer redraws it.

### Costs

- A reader with many pictures makes more requests: one per picture shown,
  each cached for good.
- Two forms of an entry exist: stored with addresses, and inlined for
  copies that stand alone. Every standalone path must go through the one
  function that inlines.

## Alternatives considered

### Keep inlining, and fetch entries only when a view opens

It fixes the open, not the size. A reader who opens the deck still takes
14 MB of base64 again after every save.

### A public file URL by hash, with no reader check

Simple, and the hash is hard to guess. But a shared URL would keep
working after access is taken away, which is the worry VAN-3003 named.
