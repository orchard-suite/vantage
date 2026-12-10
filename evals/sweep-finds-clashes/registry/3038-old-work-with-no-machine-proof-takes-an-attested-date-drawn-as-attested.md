---
record: VAN-3038
id: adr:01M8HV7FV2GW6R2BXF8X1VYJ10
url: https://hub.example.com/w/vantage/decisions/VAN-3038
title: Old Work With No Machine Proof Takes an Attested Date, Drawn as Attested
status: accepted
category: 3
decided: 2026-11-28
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T19:48:32.221Z
related:
  - VAN-3009
  - VAN-3027
  - VAN-3036
amends:
  - VAN-3009
governs:
  - vantage/vantage box event-fold
  - vantage/vantage box item-read
  - vantage/vantage box move-gate
amended_by:
  - VAN-3063
---

## Context

ADR-3009 says status is read from proof and never typed, and that an item with no machine proof can only be reported done. Work finished before an estate used Vantage often has no commit, no ticket, and no part to prove it. A roadmap that wants its history then has nothing to place it on: reported done carries only the day someone said so. Separately, a ticket import (ADR-3027) keeps each ticket's opened and closed times but the item ignores them, so imported history all reads as the day of the import.

## Decision

- **The report-done move may carry the day the work was done**, `on: YYYY-MM-DD`, no later than today. It is an attestation: the person or agent who moved it says so, and the history names them.
- **An attested date never ships an item and never stands as proof.** The item stays reported done, unless its lifecycle lets people make the move to done by attestation, and then it is done and shows as attested (VAN-3063). Every surface that shows the date says it is attested: the roadmap timeline draws it hollow, a card and a row say "done on <day>, attested".
- **An imported ticket keeps its own dates.** An item a ticket import made takes the ticket's closed time as the time it reached its state, and its opened time as when it began. Its link back to the ticket keeps it tied to what the tracker said.
- Proof read by a machine always wins over an attested date: once proof lands, the timeline uses the proof's time.

### What this means for the code

- The move event carries an optional `on` date; the gate takes it only on a move whose transition needs a note and is open to an author (report done), and refuses a date in the future.
- The fold takes an imported ticket's opened and closed times.
- Work: VANR, "Old work gets real dates: imported tickets, checked commits, attested dates".

## Consequences

### Benefits

- A roadmap shows its full history, including work from before Vantage.
- Nobody confuses a person's word for proof: it is drawn and labeled apart.

### Costs

- One more field on a move, and one more style the timeline must draw.
- An attested date can be wrong; only its label warns the reader.

## Alternatives considered

### Keep typed dates refused

Old work with no commit and no ticket would never sit on a timeline.

### A typed date that ships the item

It would make a person's word into proof, which ADR-3009 forbids for good reason.
