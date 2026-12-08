---
record: VAN-3023
id: adr:01M8F2QPQEREFEM4AC4W16NGG3
url: https://hub.example.com/w/vantage/decisions/VAN-3023
title: A record that nothing points to can be discarded by its writer, and its number is freed
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-11-27
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T18:02:00.299Z
related:
  - VAN-3001
  - VAN-3002
governs:
  - vantage/vantage box decisions
---

## Context

A record is never deleted and its number is never reused (VAN-3001), so a citation written anywhere, even outside the hub, never lands on a different record. That protects a record people have used. It also means a record written by mistake can only be deprecated or superseded, which leaves a retired record behind for every slip and reads as churn. An agent that writes a record and learns at once that it should not exist has no clean way back.

## Decision

- **The writer may discard a record while nothing points to it.** Nothing points to it when no document or record cites it, no record names it in related or in a supersede link, no tracked item links it, no alias redirects to it, and no one but its writer has changed it. Its own outward links (what it governs, what it relates to) go with it.
- **A discard removes the record and frees its number.** The next record in that category may take the number. The audit log keeps an entry with the record's full text, who discarded it, and when, so the trail survives.
- **Once anything points to it, it is real.** The discard is refused with the list of what points to it, and the record is retired as before: deprecated or superseded, never deleted, its number never reused.
- **It is a record tool, called through the record group** with a dry run that answers what points to it, like a move.

## Consequences

### Benefits

- A mistake made and caught in the same sitting leaves no retired record behind.
- Registries stay a list of real decisions.

### Costs

- A citation the hub cannot see (a commit message, a chat) may later name a number that a different record took. The window is small: only a record nothing in the hub pointed to, discarded by the one who wrote it.

## Alternatives considered

### Deprecate every mistake

It keeps the number safe and fills registries with records that were never decisions.

### Delete in the database by hand

It skips the audit trail and gives the next mistake no clean fix.

### Discard and keep the number reserved

It still leaves a hole in the registry for a record that was never real.
