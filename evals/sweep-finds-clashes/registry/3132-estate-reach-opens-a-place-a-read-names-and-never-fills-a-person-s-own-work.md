---
record: VAN-3132
id: adr:01M98N9JEYHHJPDGJ9C9QXB7SH
url: https://hub.example.com/w/vantage/decisions/VAN-3132
title: Estate reach opens a place a read names, and never fills a person's own work
status: accepted
category: 3
decided: 2026-12-07
updated: 2026-12-07
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T16:27:20.916Z
related:
  - VAN-2023
  - VAN-3081
  - VAN-3126
amends:
  - VAN-5008
---

## Context

An org admin reaches every workspace, and an org reader reads every workspace (VAN-3081). The hub used that reach for every read of items, so a list that blends many workspaces held all of them. An admin's Map, under Mine, drew lanes for spaces they never joined, a colleague's personal space among them. The Floor listed every agent in the organization for an admin. A query across the hub, with no space named, read the whole estate.

The hub already said what its lists should be. Its own library is the same for an admin as for anyone. A search across the hub leaves other people's personal workspaces out unless it names one (VAN-5008). The item reads had not followed.

## Decision

- **Estate reach opens a place the read names.** A read that names a space, a scope, a kind, or items by key or by place in a tree reads with the caller's full reach. An admin or org reader opens any of them, as today.
- **A read that names no place is the person's own.** A list across the hub, the Map, the Desk, the Floor, and a query with no place read with the reach a person without estate reach would have: their own grants, their teams', the organization's, and the items that name them.
- **A person's Mine reads only the spaces they belong to.** Work that names them in a space they do not belong to is not their plan.
- **An admin opens any agent by its id.** The Floor's list of agents is theirs as anyone's.
- **It holds for every door.** The browser, the API, and an agent acting for the person read alike. A token's scope still bounds a token's reads (VAN-2014).

### What this means for the code

- `packages/hub/src/authz.ts`: `ownWorkspaces`, the workspaces a person opens without estate reach.
- `packages/hub/src/tracking/access.ts`: `Reach.own` and `blended`.
- `packages/hub/src/tracking/where.ts`: a query that names no place reads with the own reach.
- `packages/hub/src/tracking/scope-map.ts`: Mine reads the person's member workspaces.
- `packages/hub/src/floor/` and `packages/hub/src/desk/weight.ts`: the Floor and the Desk read the own reach.
- Guide and spec.

## Consequences

### Benefits

- An admin and an org reader see their own work in their own views, as anyone does.
- The rule sits in one place, the query's place, so a new list follows it without a check of its own.
- Estate reach stays whole where it is meant: opening a space, a scope, a kind, or an item by name.

### Costs

- An admin who wants a view across every space names the scope or the spaces, or uses the admin console.
- A query by state or words alone no longer finds work in a space the caller does not belong to. They name the space to find it.

## Alternatives considered

### Patch each personal view

Rejected: every new list would need the same patch, and one missed would leak the estate again.

### Turn estate reach off outside the admin console

Rejected: an admin and an org reader open spaces they are not in by link and by name, and that must keep working.

### Leave the lists whole and filter them in the page

Rejected: an agent reads through the same doors, and the counts and limits would still be the estate's.
