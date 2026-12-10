---
record: VAN-3046
id: adr:01M8KTW3REGG0R8XV7NWJP358K
url: https://hub.example.com/w/vantage/decisions/VAN-3046
title: A workspace is a space with a page tree of any depth, and a page starts from a template that says what it must hold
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
  at: 2026-11-29T14:20:48.267Z
related:
  - VAN-0004
  - VAN-3041
  - VAN-3012
  - VAN-3045
  - VAN-3040
amends:
  - VAN-3041
governs:
  - vantage/vantage box document-store
  - vantage/vantage box editor
  - vantage/vantage box viewer
---

## Context

A wiki is a tree people build to fit how they think: a space per team or subject, pages under pages, many levels deep. Vantage keeps pages inside documents, in folders one level deep, and shows documents by form (VAN-3041). That holds a system's docs well and a team's knowledge poorly.

People also start most pages the same way: meeting notes, a how-to, a runbook, a postmortem, a system overview. Confluence's template gallery is one of the things its people miss first. Vantage already has a docs contract that says what a set of pages must hold (VAN-3012), and starters for diagrams, but none for pages.

## Decision

- **A workspace is a space.** Its tree holds folders, documents, and pages, nested to any depth, in the order people give them. A document of pages is a branch; each of its pages is a node. A diagram's walking pages stay beside it (VAN-3041). Forms stay as a way to filter the tree, not a second place things live.
- **Moving in the tree is a move.** Dragging a page or a branch keeps every old address as an alias (VAN-3045).
- **A template is a page that says what a page of its kind must hold**: its sections, its audience, and the contract the check reads (VAN-3012). The hub ships templates for meeting notes, a how-to, a runbook, a postmortem, a system overview, and an onboarding guide; a decision template is the record form. Any workspace may publish its own templates to its scope, the way a style is published (VAN-3034).
- **A page made from a template keeps its template.** The check warns when a page lacks a section its template requires, and names the section.
- **An agent fills a template** from what it is given: a box, a repository, an item, or a meeting's notes, and the page names its evidence (VAN-3013).
- **People edit in place.** The browser edits a page as rich text and writes the same Markdown an agent patches. There is one text, never a second format.

### What this means for the code

- `packages/model`: the tree (parent and place for documents and pages) and the template block on a page.
- `packages/hub`: the tree read and moves, templates published to a scope, and the check for a template's sections.
- `packages/viewer`: the tree beside every page, drag to move, new page from a template, and the rich editor.
- Work: VANR-66, part of VANR-70.

## Consequences

### Benefits

- Teams build a wiki shaped like their work, and moving off Confluence keeps its tree.
- Templates make pages consistent, and the check and agents know what a good page holds.

### Costs

- The tree adds a place to every document and page, and every move must keep aliases.
- A rich editor that round-trips Markdown exactly is real work.

## Alternatives considered

### Keep one level of folders

It cannot hold a team's knowledge, and people would keep a wiki elsewhere.

### A separate wiki store beside documents

Pages would split from the diagrams and records they explain, which is the split Vantage exists to end (VAN-0004).
