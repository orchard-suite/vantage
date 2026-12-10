---
record: VAN-3073
id: adr:01M8PKDRM1M6DPDSRWBMADB4HX
url: https://hub.example.com/w/vantage/decisions/VAN-3073
title: A record has an author and an owner, belongs to the scope whose authority it needs, and is promoted up the tree with the new owner's approval
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:08:21.362Z
related:
  - VAN-3023
  - VAN-3022
  - VAN-3019
  - VAN-3018
  - VAN-3017
amends:
  - VAN-3069
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3100
---

## Context

A record names its people in one list, `deciders`, and a proposed record waits on whoever in that list is a person on the hub (VAN-3069). That list mixes two jobs. The person who drafts a record is often not the person whose authority it needs. A platform lead drafts a rule that binds every employee; the department head above them owns it, and only that head's yes makes it policy.

The hub already knows where authority sits. Scopes (VAN-3017) are the organization's tree of owners, each with a steward. A workspace names its scope, so a registry's records belong to that scope, and an accepted record's line binds that scope and everything under it (VAN-3018, VAN-3019). A record can already move to another registry, keeping its id, with its old citation an alias that still resolves (Moves, in the spec).

What is missing is small: the record does not say who wrote it and who owns it, the owner does not follow the scope, and a move that hands a record to a higher scope asks nobody in that scope. So a rule that needs a department head's authority either sits in a team's registry, or moves upward and keeps its old status with nobody above saying yes.

## Decision

- **A record has authors and an owner.** `authors` are the people who drafted it, by email or by the name the hub shows for them; a new record names its writer when the write names none. `owner` is one person who holds the authority the record needs. They can be different people.
- **The owner is its scope's authority.** A record belongs to the scope of its registry's workspace (VAN-3017). A new record that names no owner takes that scope's steward: a person steward directly, or the steward of the scope a scope steward names. A record in a workspace with no scope, or whose steward is no person, has no owner until a write names one, and waits as VAN-3069 says.
- **A proposed record waits on its owner.** When it has an owner, the owner alone accepts or declines it, in the one act of VAN-3069. The owner need not be on the hub yet: the record waits for them to sign in. The owner may open the record wherever it sits, also in a workspace they cannot open. Where the estate keeps who rules apart from who wrote it, an owner who wrote it falls back as VAN-3069 does. `deciders` stays as the names of the people who took part, and rules only for a record with no owner. This amends VAN-3069.
- **Promotion is a move to another scope.** A move to a registry whose workspace sits in another scope makes that scope's steward the record's owner, or the person the move names. A proposed record moves at once and waits on its new owner. An accepted record keeps standing where it is, with its line, and the promotion waits on the new owner as a pending promotion: their accept moves it, makes them its accepter, and its line then binds from the new scope; their decline leaves it where it was, with the note. A declined, deprecated, or superseded record carries no line and moves at once. A scope whose steward is no person, such as an organization with nobody named, needs the move to name the owner. A record whose map marks inherited lines (VAN-3019) is moved only with an empty map, because those lines were read for its old scope; it marks them again against the new scope's edition.
- **A promoted record is the same record.** It keeps its id, its revisions, its comments, and its links. Its old citation stays an alias that resolves. Its line comes into the new scope's standard on the next build, and every scope under the new one inherits it as VAN-3019 says. There is no second mechanism.
- **An admin acts for an owner at any layer.** When an owner cannot act or needs help, an admin may move or promote the record, set its owner, and accept or decline for the person it waits on, the ruling only with `forOwner: true` and never through an agent. Each such act ends its revision's message with `(by an admin, for <owner>)`. This departs on purpose from the guide's advice that being an admin is not enough to approve: the history names every such act, and the owner's own approval stays the normal path.
- **An owner is found the way the hub finds every person.** A record's owner is matched by the same lookup a steward and an item's owner use, so a person named by any address the hub knows for them is that person.
- **The organization and department layers hold policy.** An organization or department keeps its records and its standard in a workspace that names its scope, with a registry there. Each layer's lines apply to every scope under it.
- Every surface shows it: the text form (`authors:`, `owner:`, and a read-only `promotion:`), the outline, the REST read, the record page, Waits on you, and the move tool's `owner`.

### What this means for the code

- `packages/hub/migrations`: `decisions.authors`, `decisions.owner`, `decisions.promotion`; authors filled from each record's creator.
- `packages/hub/src/decisions/owner.ts`: a scope's owning person.
- `packages/hub/src/decisions/rule.ts`: the owner first; a pending promotion waits on its owner and its ruling moves the record.
- `packages/hub/src/decisions/move.ts`: a move to another scope sets the owner, and holds an accepted record's move for the owner.
- `packages/hub/src/text/record-text.ts`, `packages/hub/src/web/decisions-page.ts`, `packages/hub/src/mcp/decision-tools.ts`: the fields on every surface.
- Roadmap: VANR-121.

## Consequences

### Benefits

- Who drafted a rule and who answers for it are both on the record, and only the one with authority accepts it.
- A rule climbs to the layer that owns it without losing its history, its links, or its number's old citation.
- A policy accepted at the organization or a department binds everything below it through the standards that already exist.

### Costs

- Two more fields on every record, beside `deciders`, which now means only who took part.
- A pending promotion is a second thing an accepted record can wait on.
- An owner who has never signed in holds the record until they do.

## Alternatives considered

### Keep deciders as the only list

It cannot tell the drafter from the authority, so a record written by a team lead would wait on the team lead.

### A promoted record becomes proposed again at once

Its line would leave every standard until the new owner said yes, so a policy in force would stop binding while it climbs.

### Copy the record to the higher registry and supersede the old one

Two numbers and two histories for one decision, and a supersede says the decision changed when only its owner did.

### Derive the owner at read time from the scope

A record's owner would change whenever the tree changed, with no write and no approval. The owner is set by a write, and a promotion changes it on purpose.
