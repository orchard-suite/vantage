---
record: VAN-3100
id: adr:01M8W2271TZFKFVQGGJVK1E14K
url: https://hub.example.com/w/vantage/decisions/VAN-3100
title: A scope with no steward holds its own standard for an admin, and only an admin promotes into it
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T19:00:23.735Z
related:
  - VAN-3019
  - VAN-3024
  - VAN-3032
amends:
  - VAN-3018
  - VAN-3073
governs:
  - vantage/vantage box decisions
---

## Context

A scope's steward is its authority: they publish its standard when the steward gate is on (VAN-3018), and they own what is promoted into it (VAN-3073). Some scopes have nobody. An estate may leave its top layer, the organization, with no steward on purpose while nothing is worked or decided there yet. A team's lead may also leave, or never be named in the catalog.

Today such a scope is open. With the steward gate off, any accepted record in its registry publishes into its standard at once. A promotion into it needs only that the mover name an owner, and a mover who names themselves moves an accepted record at once. Nobody answers for what lands there.

Freezing the scope outright would stop work. A team whose lead left still has items to move, documents to keep, and proposals to write. Only what binds others should wait.

The steward-unresolved insight (VAN-3024) also raised a card for an organization with no steward named. With this rule that is a state the admins hold on purpose, not a gap: there is no scope above it whose steward could fix it.

## Decision

- **A scope whose steward resolves to nobody holds its own standard.** Its own lines and packs wait as a pending edition, as if the steward gate were on for it alone, and only an admin publishes it. What reaches it from above still publishes at once (VAN-3019). The whole estate, which has no steward, holds the same way.
- **Only an admin promotes into it.** A move of a record to a registry in a scope whose steward resolves to nobody is refused for anyone else. The admin names the record's owner, and the record's `deciders` name the people who decided, so the history credits them, not the admin.
- **Work goes on.** Items, documents, pages, and proposed records in such a scope are unchanged. Records accepted there are kept, and their lines wait for an admin to publish them.
- **A top scope with no steward named is not a finding.** The steward-unresolved insight skips a scope with no parent whose tree names no steward: the admins hold it. A top scope that names someone the hub does not know is still a finding.
- **One finding per missing steward.** A scope whose steward is another scope of the tree that is itself a finding is folded into that scope's card, which names it.
- This amends VAN-3018 (the steward gate is on for every scope with no steward) and VAN-3073 (a promotion into a scope with no steward is an admin's, who names the owner).

### What this means for the code

- `packages/hub/src/standards/publish.ts`: the gate holds each scope with no steward, and the estate.
- `packages/hub/src/decisions/move.ts`: a promotion into a scope with no steward is refused unless an admin makes it.
- `packages/hub/src/insights/facts.ts`, `packages/hub/src/insights/detectors/steward-unresolved.ts`: skip a top scope that names no steward, and fold a scope into the scope it names.
- Roadmap: VANR-215.

## Consequences

### Benefits

- Nothing binds a layer that nobody answers for until an admin says so.
- A team whose lead leaves keeps working. Only its standard's own changes wait.
- An estate may leave its top layer without a steward and get no card for it.

### Costs

- An admin must publish the pending edition of a scope with no steward by hand.
- A team whose lead leaves sees its new lines wait until a lead is named or an admin publishes.

## Alternatives considered

### Freeze the whole scope

Refuse items, documents, and proposals in a scope with no steward. It would stop a team whose lead left from working, which is the opposite of what a missing lead should cost.

### Inherit the steward of the scope above

Let a scope with no steward take its parent's. It hides the gap: the department head would silently own a program's work and publish its lines, and the top scope would still have nobody.

### Limit who may author in the top workspace

Grants already keep most people out of an organization's workspace. They are set by hand, per estate, and say nothing about promotion from below. The rule belongs in the hub, where it holds everywhere.
