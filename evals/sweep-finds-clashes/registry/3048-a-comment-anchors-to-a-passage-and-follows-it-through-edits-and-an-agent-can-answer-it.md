---
record: VAN-3048
id: adr:01M8KTWGD6STJ9NSCV46Y58B22
url: https://hub.example.com/w/vantage/decisions/VAN-3048
title: A comment anchors to a passage and follows it through edits, and an agent can answer it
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
  at: 2026-11-29T14:21:01.219Z
related:
  - VAN-0004
  - VAN-3022
  - VAN-3045
  - VAN-3028
amends:
  - VAN-3022
governs:
  - vantage/vantage box collab
  - vantage/vantage box viewer
---

## Context

Review happens on a line, not on a whole page. Confluence's inline comments, resolved when done, are how teams review docs. Vantage comments attach to a document, a view, a box, or a record (VAN-3022), never to a passage of text.

## Decision

- **A comment anchors to a passage**: a span of a page or a section, a line of a record, a box, or a slide. It keeps the quoted text and its place.
- **It follows the passage through edits.** After a save, the hub finds the quoted text again. When the text is gone, the comment says its passage changed and shows what it was.
- **A comment thread resolves**, and a resolved thread folds away and stays in history.
- **An agent can be asked in a comment.** It answers in the thread, or proposes an edit to the passage that the page's owner accepts in one act (VAN-3028).
- **Comments are things** (VAN-3045): searchable, linked, and read through the same verbs.

### What this means for the code

- `packages/hub/src/comments.ts`: the anchor, re-anchoring on save, and resolve.
- `packages/viewer`: select text to comment, threads in the margin.
- Work: VANR-68, part of VANR-70.

## Consequences

### Benefits

- Review on the exact words, the way people expect.
- Agents join review as peers.

### Costs

- Re-anchoring on every save costs a little, and can lose a passage that was rewritten.

## Alternatives considered

### Anchor by character offset

Offsets break on the first edit above them. Quoted text survives edits.
