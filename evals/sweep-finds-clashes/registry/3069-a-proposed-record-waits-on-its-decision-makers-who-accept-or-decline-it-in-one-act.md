---
record: VAN-3069
id: adr:01M8N0EY7519ENXDVKT671824N
url: https://hub.example.com/w/vantage/decisions/VAN-3069
title: A proposed record waits on its decision makers, who accept or decline it in one act
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T01:17:42.494Z
related:
  - VAN-3028
  - VAN-2010
  - VAN-3024
  - ORC-0048
amends:
  - VAN-3022
governs:
  - vantage/vantage box decisions
  - vantage/vantage box tracking
amended_by:
  - VAN-3073
---

## Context

A suite keeps no inbox (ORC-0048). A decision that changes an accepted record is written as a proposed record, and its owner accepts or turns it down in the hub. An agent is refused accepting a decision under any delegation (VAN-2010), so a person must see each one.

My work (VAN-3024) lists what waits on a person: reviews, questions, role moves, and proposal items (VAN-3028). It never reads decision records, so a proposed record waits nowhere. A record has no act that turns it down either: its statuses are Proposed, Accepted, Deprecated, and Superseded, and Deprecated says a decision that applied no longer does. And a proposed successor marks the record it supersedes Superseded at once, so a proposal that is turned down would leave a live decision marked replaced.

VAN-3022 said a proposed record waits for its scope's steward. Records already name their decision makers, so they are the people who rule on it.

## Decision

- **A proposed record waits on its decision makers.** Each name in `deciders` that matches a person on the hub, by email or by the name the hub shows for them, ignoring case, is someone it waits on. When no name matches, it waits on the owner of its registry's workspace.
- **It shows under Waits on you** on My work, in the text form of `@me`, and in `GET /api/v1/items?list=mine` as `waiting.records`. Each row links to the record and names what it amends or supersedes. A person it waits on accepts it, or declines it with a note, right on the row: under Waits on you, and in a workspace's list of its records. The record page carries the same two controls. Each is the same one act.
- **A person rules in one act.** `POST /api/v1/decisions/:ref/rule` with `accept: true`, or `decline` with a note, and the same two buttons on the record's page. Only a person it waits on rules; an agent never does, under any policy.
- **Declined is a status.** A declined record keeps its body, its number, and the note as its revision's message. It sets no line in a standard. It can be proposed again.
- **A proposed successor supersedes only when accepted.** Until then the old record stands as it was. Accepting it marks the old record Superseded by it; declining it leaves the old record alone.
- This amends VAN-3022: the people a proposed record waits on are its decision makers, not its scope's steward.

### What this means for the code

- `packages/hub/src/decisions/rule.ts`: who a record waits on, and the rule act.
- `packages/hub/src/tracking/mine.ts` and `packages/hub/src/web/mine-page.ts`: the rows.
- `packages/hub/src/decisions/write.ts`: a proposed successor waits for its acceptance.

## Consequences

### Benefits

- The owner rules on every proposed record in one place, on any surface.
- A turned-down proposal stays as history of what was not chosen.
- No record is marked replaced by a proposal nobody accepted.

### Costs

- A fifth status every reader of a status must know.
- A decision maker written by a name the hub does not show for anyone falls back to the workspace owner.

## Alternatives considered

### Discard a turned-down proposal

Discard is for a record written by mistake, and it is refused once anything cites the record. A real proposal is cited by the thing that asked for it.

### Mark a turned-down proposal deprecated

Deprecated says a decision applied and no longer does. A declined proposal never applied.

### A proposal item for every proposed record

Two things would say the same decision waits, and they could disagree. The record already holds its status.
