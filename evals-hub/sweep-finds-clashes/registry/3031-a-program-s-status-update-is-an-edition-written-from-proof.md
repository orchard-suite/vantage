---
record: VAN-3031
id: adr:01M8GAFPQDSBR559P922F5J4AH
url: https://hub.example.com/w/vantage/decisions/VAN-3031
title: A program's status update is an edition written from proof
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
  at: 2026-11-28T05:36:41.194Z
related:
  - VAN-3009
  - VAN-3018
  - VAN-6001
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3089
---

## Context

Status reports are written by hand from memory, and read by people who cannot check them. The hub knows what shipped, what slipped, and what is at risk.

## Decision

- **A status update is an edition for one scope,** numbered and kept, like a standard's edition.
- **The hub fills its facts** since the last edition: what shipped with its proof, what started, what slipped against plan and forecast, milestones at risk, new and realized risks, decisions made, and open asks of people.
- **An agent writes the words** around those facts, under its delegation, and the owner may edit before it is published. A fact the hub filled cannot be changed in the words.
- **Publishing hands it to the event desk** for the scope's readers. A workspace has no publish targets of its own (a publication belongs to a document and carries its drawn views), so an edition reaches publish targets only once the publishing package can carry one.

## Consequences

- A status update cannot say what the proof does not show.

## Alternatives considered

### A page an agent writes freely

Nothing would stop it saying what is not true.
