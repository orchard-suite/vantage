---
record: VAN-3047
id: adr:01M8KTWAT5GBTYWAY3G2NH0PDV
url: https://hub.example.com/w/vantage/decisions/VAN-3047
title: A page shows live work inside it, knows how fresh it is and who keeps it, and a stale page becomes work
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:20:55.490Z
related:
  - VAN-0004
  - VAN-3013
  - VAN-3009
  - VAN-3042
  - VAN-3024
  - VAN-3028
  - VAN-3032
  - VAN-5008
  - VAN-0003
governs:
  - vantage/vantage box document-store
  - vantage/vantage box pages
  - vantage/vantage box text-space
  - vantage/vantage box viewer
---

## Context

Documentation is easy to write and hard to keep true. Agents now change code faster than anyone rewrites the pages about it, so pages go stale faster than ever. A wiki that cannot say which pages are wrong is trusted by nobody, and people go back to asking the one person who knows.

Vantage already reads staleness from evidence: a page section tied to files is stale when a later commit changes them (VAN-3013). It reads status from proof, never from a person's word (VAN-3009). Confluence shows live Jira work inside a page; Vantage pages can show their own document's pictures, and other documents' (VAN-3040), but not a roadmap, a query, an item, or a record.

## Decision

- **A page embeds any thing by address**: a diagram view, a roadmap look, a saved query (VAN-3042), an item, a record, a line of a standard, a slide, or a section of another page. It is drawn for the reader when they read it, with what they may see, and embedded by identity, so a rename never breaks it (VAN-3045).
- **Every page has an owner**, a person who answers for it. An owner may delegate keeping it to agents (VAN-3024).
- **Freshness is read, never typed.** A page is fresh, or it says why it is not: code under its evidence changed (VAN-3013), a record it cites was superseded, an item it describes shipped or was dropped, a thing it embeds is gone, or no one has confirmed it within its template's window. A person confirming a page is an event, with who and when.
- **A stale page is work.** Staleness files an item for the page's owner. A delegated agent proposes the change, with the commits or records that made it stale, and the owner accepts it in one act (VAN-3028).
- **Search answers with freshness.** A hit on a stale page says so. An agent asking what to read about a box, a repository, or an item gets one bounded reading list, ordered by authority: positions, then records, then pages, freshest first (VAN-5008, VAN-0003).

### What this means for the code

- `packages/model`: the embed block in Markdown, and the page's owner and confirmation.
- `packages/hub`: embeds read for the reader, a page's freshness folded on read beside `staleTies`, an item filed on staleness, and the reading list.
- `packages/viewer`: embeds drawn live, a freshness mark on every page, and confirm.
- Work: VANR-67, part of VANR-70.

## Consequences

### Benefits

- A reader always knows whether to trust a page.
- Keeping docs true becomes work agents do and owners approve, not a chore nobody owns.
- A page about a plan shows the plan as it stands.

### Costs

- Every embed is a read at view time.
- Owners get items for stale pages, which is noise if windows are set too short.

## Alternatives considered

### A "last reviewed" date typed by a person

A date says nothing about whether the page is still true. Reading the causes is what makes it trusted.

### Copy live data into the page on save

The copy is stale the moment the work moves.
