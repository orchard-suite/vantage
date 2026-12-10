---
record: VAN-2012
id: adr:01M8KTWRXD9HX3NNQP1KFAYR1W
url: https://hub.example.com/w/vantage/decisions/VAN-2012
title: Access narrows inside a workspace, widens only through a bundle, and nothing marked sensitive leaves its workspace
status: accepted
category: 2
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:21:09.930Z
related:
  - VAN-3049
  - VAN-0004
  - VAN-3045
  - VAN-2008
governs:
  - vantage/vantage box auth
  - vantage/vantage box document-store
  - vantage/vantage box scopes
amended_by:
  - VAN-2022
---

## Context

Access in Vantage is per workspace, plus the people named on an item (VAN-2008), plus guest links to one document. Teams need finer control both ways: a page only some members of a workspace may read, and a set of pages shared with people outside it (VAN-3049). Shared knowledge sits next to sensitive details, and a page that was safe to share can gain a sensitive line later.

## Decision

- **The workspace grant stays the base.**
- **Narrowing.** A folder, a document, a page, or a section can be restricted to named people or groups inside its workspace. A restricted thing is left out of every way out for everyone else: lists, search, counts, embeds, feeds, the text verbs, and a working copy (VAN-2008).
- **Widening happens only through a bundle** (VAN-3049), or a guest link to one document. There is no other way to show a thing outside its workspace.
- **Sensitive marks.** A workspace, folder, document, page, or section can be marked sensitive. A bundle never shows a sensitive thing. A bundle reader sees a page with its sensitive sections withheld and marked as withheld.
- **A guard for what changes.** A workspace names what counts as sensitive in text (addresses, host names, secret shapes, its own words). A save that adds a match to a thing a bundle shares holds that version from bundle readers until a steward passes it; they keep the last version passed. The steward is told what matched and where.
- **Access is judged on every read**, so a change takes effect at once.

### What this means for the code

- `packages/hub/src/authz.ts`: restrictions and bundle access in the one check every read calls.
- `packages/model`: the sensitive mark on a section, and the workspace's patterns.
- `packages/hub`: the guard on save, held versions, and the steward's pass.
- Work: VANR-65, part of VANR-70.

## Consequences

### Benefits

- Teams share what helps others and keep what is sensitive, without a second home for it.
- A sensitive line added later never leaks by accident.

### Costs

- One more layer in the access check, on every read.
- Patterns flag false matches, and stewards must pass them.

## Alternatives considered

### Per-page shares to anyone

Many small rules no one can audit. A bundle gives each share a steward and an audience.

### Trust authors to mark everything

Authors forget. The guard catches what they forget, and the mark covers what patterns cannot see.
