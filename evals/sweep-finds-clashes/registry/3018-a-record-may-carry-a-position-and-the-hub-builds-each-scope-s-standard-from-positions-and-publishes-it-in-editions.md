---
record: VAN-3018
id: adr:01M8F1HW8F47TA0DS4NEFR4F1V
url: https://hub.example.com/w/vantage/decisions/VAN-3018
title: A record may carry a position, and the hub builds each scope's standard from positions and publishes it in editions
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:20.780Z
related:
  - ORC-4008
  - VAN-3001
  - VAN-3014
  - VAN-5002
governs:
  - vantage/vantage box decisions
  - vantage/vantage box document-store
  - vantage/vantage box text-space
amended_by:
  - VAN-3093
  - VAN-3100
---

## Context

A standard today is a document someone keeps by hand, one line per position, each linked to its record. Kept by hand it drifts: one estate's standard copies every record into a line, another groups its lines by the chapters of a book instead of its own areas, and a superseded record can stay on the page. A record's `alignment` field points at rule ids of an outside standard, not at a line of the estate's own. And a person or an agent asking what is in force on a given day has no answer.

## Decision

- **A position is a field of a record.** It holds one line (the rule people follow, at most 200 characters), a binding word from the estate's list (must, should, may by default), who it binds from the estate's list (people, agents, systems by default), whether it is locked against departures, its reach (its own scope and the scopes below by default, plus any facets and repository paths it names), the mechanisms that enforce it ("enforced by", links to things in the catalog), and the judge's rules that check it ("checked by"). A one-off choice carries no position and stays a record.
- **A line's area is its record's category.** A registry's categories are its scope's areas, set by the estate, so a finance scope can have Payables and Tax and a platform scope its technical areas.
- **A scope's standard is built, never kept by hand.** It is text at the address `standard/<scope>`, read with the same verbs as everything else (VAN-5002): every accepted position of the scope and every line that reaches it (VAN-3019), grouped by area, each with its record, its binding word, and the path that brought it in.
- **The standard is published in editions.** An edition is fixed once published, with a version, a hash, a change list against the last one, and its manifest (scope, steward, version, the editions it builds on). It carries the scope's lines, the rule packs that check them, the exceptions in force (VAN-3020), and the procedure pages that cite them. A judge installs the packs of an edition by version and hash.
- **Two gates guard an edition.** A machine gate always runs: every line has a record, no line departs without an exception, every pack's fixtures pass in the judge's what-if, and nothing that may not leave the estate is in it. A steward gate, a review of the diff against the last edition, is a setting; by default an acceptance publishes at once, so no rule is decided but not in force.
- **`alignment` is retired.** A migration moves its text into the record's Context. A topic document of kind standard (VAN-3014) for a scope is replaced by that scope's built standard.

### How the hub builds and publishes it

- **A position is a `position:` block in the record's header**: `line`, `binding`, `binds`, `locked`, `reach` (`below`, true by default, `facets`, `paths`), `enforced_by`, and `checked_by`. A write whose binding word or binds are not on the estate's lists is refused. Only an accepted record in a team workspace brings its line in; a personal workspace's records and pages never reach a standard.
- **A line belongs to the scope of its registry's workspace, or to the scope that handed it its topic.** A position may name a `topic`; when the tree hands that topic to the line's workspace at a scope, the line belongs to that scope, and to each such scope, and its exceptions, conflicts, and checks follow it there (VAN-3075). A record write that names a topic its workspace holds nowhere is refused. A workspace with no scope gives the whole estate's lines, read at `standard/estate`; no scope may take the id `estate`. `standard/<scope>@<n>` reads edition n.
- **The estate's settings are text at `standard`**: the binding words, who a line may bind, the steward gate, the words that may not leave the estate (`withhold`), and the packs each scope adopts. An admin keeps the lists and the gate; a scope's steward or an admin keeps its packs.
- **A scope's build** is its own lines, every line its parent's edition passes down (all but those with `below: false`), and every line whose facets the scope carries, each with the path that brought it in. The record of a line that reaches a scope twice keeps its nearest path. Packs reach down the same way.
- **An edition carries packs as pins, never their bodies**: the pack's id, version, and hash, where it came from (`starter`, a judge's built-in set the scope adopted, or `estate`, the estate's own), its parameters, and whether it is on. A judge keeps a pack's body in its own format and installs the body that matches the pin; a pin it cannot match fails the install. A scope may not adopt a pack whose id already reaches it.
- **A pack a judge's source brings is named, not pinned.** A source that reads another engine, such as a cloud policy engine, makes its pack from that engine's rules on every pass, so no hash can pin it and the engine keeps its parameters. Its pin has origin `source`, the pack's id, the name of the judge's source that brings it, and whether it is on, and no version, hash, or parameters. A line's `checked_by` may name such a pack or its rules like any other, so the exceptions behind the engine's exemptions bend a line of the standard.
- **An edition carries procedure pages by address**, with the lines each cites. A page's text stays its document's, whose history says what it said on any day.
- **An edition's version counts up from 1 per scope; its hash** is SHA-256 over its lines, packs, exceptions, and pages, never its manifest, so an edition built again on new parents with the same content is the same edition.
- **Every write that can change a build rebuilds every scope's standard**: a record, the tree, a workspace's scope, a registry's categories, the settings, or a page that cites a line. A record write rebuilds in its own transaction, so an acceptance and its edition land together. An unchanged hash publishes nothing.
- **The machine gate runs on every build**: each binding word and binds is on the estate's lists, each line has a record and at most 200 characters, each `checked_by` names a pack the edition carries, each pack is pinned by version and hash, or named with the source that brings it, and reaches once, no line or page comes from a personal workspace, and no withheld word is in the edition. A build that fails is kept as a refused edition with its reasons, and the last edition stays in force. Running a pack's fixtures in a what-if is the judge's half of the gate: until a judge offers one, it runs them when it installs an edition and refuses one that fails. The check on departures arrives with departures (VAN-3019).
- **The steward gate holds a scope's own changes.** With it on, a build whose own lines or packs changed waits as a pending edition until the scope's steward or an admin publishes it; until then the edition in force keeps the lines as last published. A change that only comes from above publishes at once, because everything that reaches a scope applies (VAN-3019).

## Consequences

### Benefits

- The standard cannot drift from its records.
- "What was in force on this day" is one edition.
- Procedures, packs, and exceptions travel with the lines they serve.

### Costs

- New fields on records, a builder, editions, and a migration of every hand-kept standard into positions.
- Areas become the category list, so registries whose categories are wrong today need their records moved once. Aliases keep old numbers working (VAN-3002).

## Alternatives considered

### A hand-kept page with checks

No model change, but it keeps drifting, which is what both kinds of hand-kept standard show.

### Areas as a list apart from categories

No record moves, but each registry keeps two lists of areas that must agree.
