---
record: VAN-3019
id: adr:01M8F1HWBNTEEKGWF0BVBG61WC
url: https://hub.example.com/w/vantage/decisions/VAN-3019
title: Every line that reaches a scope applies, a scope refines freely and departs only by an exception, and a clash goes to the nearest shared scope
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:20.883Z
related:
  - VAN-3001
  - ORC-4008
governs:
  - vantage/vantage box decisions
  - vantage/vantage box tracking
amended_by:
  - VAN-3072
  - VAN-3092
---

## Context

A program inherits rules from every scope above it, and often from a department that does not own it: a finance department's rule binds any program that moves money. Tools that rank one parent's rules above another's let a local rule silently override a wider one, and nobody knows until an audit. A program decision that agrees with its development department but breaks a finance rule must be caught, held, and settled by someone with the authority to settle it.

## Decision

1. **Everything that reaches a scope applies at once.** Its own lines, every ancestor's lines, and every line from elsewhere whose facets match it. No chain outranks another. Combining only adds: musts only grow, reach only narrows, approvals only get stricter, and there is no last writer wins.
2. **A scope may refine a line freely.** A stricter or narrower line names the line it refines. No one's permission is needed.
3. **A scope departs from a line only by an exception** granted by that line's steward (VAN-3020), never by the scope's own steward. A locked line takes no exception, or only one from the scope the estate names.
4. **A clash between two chains goes to the nearest shared scope.** When two lines that reach the same scope cannot both hold, the hub records a conflict naming both lines, the scope, and the steward of the nearest scope they share, who rules: change a line, narrow one, or grant a standing exception. What happens until the ruling is a setting: both lines hold and the work that needs the ruling waits (the default), the stricter line holds, or a ranked order of named chains decides.
5. **Each record says how it stands against what it inherits.** Its writer marks each inherited line it touches as built to, refined, or departed from, with the edition it read. The hub refuses to accept a record that departs from a line with no exception granted.
6. **The hub files the checking; agents do it.** When a line changes, the hub files a tracked item for each record that marked it. When a line is accepted, it files an item to check it against the lines that reach the same facets. Agents take the items from the queue (VAN-3010) and close them or flag a conflict. The hub calls no model.
7. **Relations have types.** `supersedes`, `amends`, `refines`, `departs`, and `related`, each kept by id and shown on both records.

### How the hub keeps it

- **A record's map is `inherits:` in its header**, one entry per inherited line it touches: `line` (the record that sets it), `stance` (`builds`, `refines`, or `departs`), and `edition` (`<scope>@<n>`, the edition of the record's own scope it read). The line must be in that edition. A record's scope is its registry's workspace's, or the estate.
- **A refinement is at least as strict.** A record that refines carries a position whose binding word stands no later in the estate's list than the line it refines; a weaker one is a departure. Both lines stay in force, so musts only grow.
- **A departure waits for its exception.** A proposed record may depart. The hub refuses to accept a record, or to keep one accepted, that departs from a line no exception in force covers. The machine gate refuses an edition whose line departs from another line in it with no exception, so an exception that ends cannot leave a departure in force.
- **Typed relations live where their writer keeps them.** `related` and `amends` are lists in the header; `refines` and `departs` are the map's stances; `supersedes` and `superseded_by` stay as they are. The other record shows each as `amended_by`, `refined_by`, or `departed_by`, which only the writing record changes; a write that changes one is refused with the record that keeps it.
- **A conflict is a hub object at `conflicts/<n>`.** Anyone who may author flags one with a write to `conflicts`: the two lines, the scope both reach, and why they cannot both hold. The hub checks both are in that scope's edition, names the nearest scope at or above both lines' own scopes, and routes the conflict to its steward, or to an admin for the whole estate. That steward or an admin rules: `change`, `narrow`, or `exception` (naming the exception), with a note; a ruled conflict closes.
- **The clash rule is the setting `clash`** at `standard`: `hold` (the default), `stricter`, or `ranked` with `ranked:` naming scopes in order. It acts in the conflict's scope and every scope below it that both lines reach. Under `hold` both lines stay in force, and a record of that scope whose map marks either line cannot be accepted until the ruling. Under `stricter` the line with the earlier binding word holds and the other shows as held by the conflict; equal words fall back to `hold`. Under `ranked` the line whose own scope or an ancestor of it ranks first holds; neither ranked falls back to `hold`. An edition lists its open conflicts; the hash covers them only when there are any, so an edition with none keeps its hash.
- **A workspace that serves a program is bound by its own edition, `standard/<owner>+<program>`.** The hub builds one for each owner and program that some workspace pairs, after the scopes: every line of the owner's edition, through the owner, and the program edition's own lines and the lines that reach the program by facet, through the program. The program's ancestors add nothing through it. It carries the owner's packs and the packs the program adopts itself, and it is published at once, since it holds no line of its own. A record in such a workspace marks its lines against that edition; its own line still belongs to its owner scope. The tree's text names the link: `slug: { owner: <scope>, program: <scope> }`, and `slug: <scope>` still names an owner alone.
- **A clash across the two axes goes to both stewards.** A conflict flagged in an owner and program edition between a line that came through the program and one that came through the owner is routed to the steward of each line's own scope; either of them, or an admin, rules. A clash inside one tree keeps the nearest shared scope's steward.
- **The hub files its checking into the kind the setting `checks` names**, as itself, linked to the records: one item per record whose map marks a line that a published edition of its scope changed or removed, one per line newly accepted, to check it against the lines that reach the same scopes and facets, and one per conflict, held by its steward when the steward is a member. An open item for the same record and line is not filed twice. With no `checks` named the hub files nothing, and `standard` says so.

## Consequences

### Benefits

- No rule is overridden quietly.
- A program shared by two departments is held to both, and a clash reaches someone who can settle it.
- People never search for conflicts: they get a queue with the agent's draft.

### Costs

- Every record carries a map of what it inherits, which agents must keep current.
- Re-check items grow with the number of records that cite a changed line.

## Alternatives considered

### The closest scope wins

Simple, and the industry's way to lose a rule without anyone noticing.

### A ranked order of parents

It decides clashes nobody looked at. It remains available as a setting for an estate that wants it.
