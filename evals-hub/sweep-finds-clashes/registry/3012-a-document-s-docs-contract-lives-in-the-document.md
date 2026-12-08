---
record: VAN-3012
id: adr:01M847JDFR4MQ4PSTV8V4PB3V4
url: https://hub.example.com/w/vantage/decisions/VAN-3012
title: A Document's Docs Contract Lives in the Document
status: accepted
category: 3
decided: 2026-11-22
updated: 2026-11-22
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-23T12:54:51.070Z
related:
  - VAN-3004
  - VAN-5005
governs:
  - vantage/vantage box document-store
amended_by:
  - VAN-3110
---

## Context

| | |
|---|---|
| **Decision Date** | 2026-11-22 |
| **Decision Maker** | ada@example.com |
| **Last Updated** | 2026-11-22 |
| **Decision Id** | 842e0f4c-fe5a-402f-8ebf-9c603e3f180f |

An agent asked to keep docs current cannot tell done from not done
without a stated bar. The bar could live in the repository's pointer file
or in the document. A document about a standard or a concept has no
repository, and the hub can only enforce what it holds.

## Decision

The contract is the document's `docs` block: `kind` (system, standard,
concept), `repository`, `audience`, the `pages` it must have, the
`checks` every save enforces, and `rules` in words for the writer.

- A page the contract names and the document lacks is an error.
- The page checks (copied facts, sections that name no box, boxes no page
  names, evidence) are notes by default; each one the contract lists is an
  error every save refuses.
- `audience` and `rules` are read by the writer, never by a check.
- `vantage_find "repository: host/owner/name"` and `vantage_find "kind:
  standard"` find documents across the hub. No index of its own.

### Audience

Anyone changing what a save enforces about pages, or how agents find a
document by its repository or its kind.

### Purpose

Settles where a project's bar for its docs is written and who enforces it.

### What this means for the code

- `DocsSchema` in the model package; `docCoverage` in the render package
  reads `docs.checks` and sets each finding's severity.

### Verification

`packages/render/src/doc-coverage.test.ts` turns a note into an error by
the contract and checks evidence coverage.

## Consequences

- One copy of the bar, enforced where it is written.
- The repository's `vantage.yaml` stays a pointer (`5006`).
