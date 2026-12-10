---
record: VAN-3020
id: adr:01M8F1HWEX2C4K69JYHBHBP4BH
url: https://hub.example.com/w/vantage/decisions/VAN-3020
title: An exception is the hub's record, granted by the steward of the line it departs from
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-02
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:20.987Z
related:
  - VAN-3001
  - ORC-4008
  - VAN-3018
governs:
  - vantage/vantage box decisions
---

## Context

Exceptions live today wherever the mechanism that enforces a rule keeps them: a cloud policy engine's exemptions, a waiver file in git, a catalog list. A judge can weigh them from any store, but no one store says who allowed an exception, why, under what safeguard, and until when. Exceptions without an end pile up and become the real policy.

## Decision

- **An exception is a record in the hub.** It names the line, the thing or scope it covers, the reason, the safeguard that stands in for the rule, who granted it, when, and when it ends or is next reviewed.
- **Only the line's steward grants it.** Who else may grant one, the longest it may run, whether it renews, and whether the approver must differ from the one who asked are settings for each kind of scope.
- **It ends on its date.** At its end the hub reopens it as a steward item. The count of exceptions on each line is shown as pressure on that line.
- **Mechanisms take their exemptions from it.** An exemption in a policy engine is created from a Vantage exception by the code that deploys the policy, with the same end. A judge names Vantage as its authoritative store and treats an exemption with no Vantage exception behind it, or with a different end, as not counting.
- **Existing exceptions are imported.** Each one comes in from its store with its owner, reason, and end. One that lacks them arrives as a steward item to complete.
- **An edition carries the exceptions in force** (VAN-3018), so a judge and an agent read them with the lines they bend.

### How the hub keeps it

- **An exception is a hub object at `exceptions/<n>`**, numbered per estate, with a lasting id (`exception:<ULID>`) that another store carries as the name of what it writes. Its header holds `line` (the record whose line it bends), `covers` (`scope`: the scope, owner and program, or `estate` where it stands, with every scope below; `records`: the departing records it lets stand, none meaning any record there; `things`: the resources an engine exempts, as the catalog or the engine names them), `rules` (the rules it bends, each an entry of its line's `checked_by`; none meaning every rule that checks the line), `safeguard`, `ends` (the last day it is in force), who asked and when, who granted it and when, its `state`, and, for an import, its `source` store and that store's own key. Its body is the reason.
- **It moves through states.** A write to `exceptions` asks for one (`requested`). The line's steward, the steward of the line's own scope, grants it by setting `state: granted`; an admin acts for any steward. An import that lacks an owner, a reason, or an end arrives `incomplete`. The steward may set `revoked` at any time. At the start of the day after `ends` the hub sets `ended` and files a steward item, from a job queued for that moment when it is granted. In force means granted and not past its end.
- **The settings are `exceptions` at `standard`**, per kind of the line's scope with `default` for the rest: `longest_days` (365), `renews` (true: the steward may move `ends` later, from today, within the longest), `separate` (true: the one who grants is not the one who asked), and `grantors` (people, or `scope:<id>` for that scope's steward, who may grant beside the line's steward). `locked_by` names the one scope whose steward may grant on a locked line; with none, a locked line takes no exception.
- **An exception covers a departure** when it is in force, bends the departed line, stands at the record's binding scope or above it (for a workspace that serves a program, the owner's chain or the program), and names that record or no record. Only then may the record be accepted, and only then does the machine gate pass the edition.
- **An exception may name the rules it bends.** A line can be checked by several rules, and an exception on it bends all of them unless it names some in `rules`. The hub refuses a rule its line's `checked_by` does not list, at the ask, the change of terms, and the import. When the line later drops a rule an exception names, the hub keeps the name, shows it as stale on the exception, its text, and its JSON, and files the line's steward an item; a judge sets the exception aside on that rule nowhere, and never widens it to the line's other rules.
- **Pressure is a count.** Each line of `standard/<scope>` names how many exceptions bend it, and `vantage_outline exceptions` counts them per line.
- **An import is an action**, `vantage_exceptions_import`, taking what an agent read from another store (a waiver file, a policy engine's exemptions, a catalog list) as entries with the store, its key, the line, the scope, and what the store knows. An entry seen before is skipped, except that its `rules` are brought up to what the store says now.
- **Deploy code reads JSON**: `GET /api/v1/exceptions` lists them with the line's `enforced_by` and `checked_by`, the covered things, and the end, so an engine's exemption is written from one with the same end and named by its id. A conflict ruled `exception` names one in force that bends one of its two lines.

## Consequences

### Benefits

- One place answers who allowed what, why, and until when.
- Expired and unexplained exemptions are found by the judge, not by an audit.

### Costs

- The code that deploys policy must read exceptions from Vantage.
- Every estate migrates the exceptions it keeps elsewhere.

## Alternatives considered

### Exceptions stay in each mechanism

The judge already weighs them there, but no single place holds the reason, the safeguard, and the grant, and each store keeps its own rules.

### Exceptions live in the catalog

The catalog is an inventory and owns none of a member's records. It shows exceptions; the hub keeps them.
