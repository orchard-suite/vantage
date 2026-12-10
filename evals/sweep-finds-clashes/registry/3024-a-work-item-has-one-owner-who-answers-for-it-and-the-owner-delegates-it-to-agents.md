---
record: VAN-3024
id: adr:01M8G2GTBP812G36DWET6NCVXZ
url: https://hub.example.com/w/vantage/decisions/VAN-3024
title: A work item has one owner who answers for it, and the owner delegates it to agents
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-04
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-28T03:17:29.071Z
related:
  - VAN-2008
  - VAN-3005
  - VAN-3010
  - VAN-3017
  - VAN-3015
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-2031
  - VAN-3090
  - VAN-3135
---

## Context

An item has holders and a claim. Nothing says who answers for it. When an agent picks an item up, the person who should approve, answer its questions, and be told when it slips is not named. The queue offers an agent every open item in every workspace its person writes, so an agent can take work another person owns. A program's work also has no place in the organization's tree: a team runs many programs from one workspace, and an item cannot say which program it serves.

## Decision

- **An item has one owner.** The owner is a person or a team, and answers for the item: they approve it, answer its questions, and are told when it moves or slips. Assigning an item sets its owner. The owner is an event, like a hold.
- **Holders do the work; the owner may be one.** Holding stays as it is. An owner who works an item also holds it.
- **The owner delegates.** Delegating hands the item to agents: any agent acting for the owner, or one named agent. A delegated item is in the agent queue. An item nobody delegated never is, unless a role on a move out of its state names the agent's person (VAN-2008), so an agent never takes work a person kept.
- **The card says all three.** Owner, delegated to whom and by whom, and the live run: which agent works it, for whom, until when. A board card shows the owner and a mark for a live run.
- **Review is by someone other than the worker.** A move that says `independent: true` is refused to anyone who ever held or claimed the item, and to agents acting for them. The shipped work item's approve move says it. `approval: true` keeps its meaning: never the asker.
- **An item sits in a scope.** An item names the scope it serves, one from the scope tree (VAN-3017), checked when it is set. With none it serves its workspace's scope. A new item with no owner takes the scope's steward as its owner.
- **A person is one identity with every address they are known by.** Each address a sign-in carries (its email, preferred username, and UPN claims), the one the scope tree names them by, the ones their own catalog entry lists when the catalog names a steward by its key (the scope setting's `addresses` fields, `email` and `emails` by default), and any an admin adds belongs to one person. An owner, a steward, a role, a mention, a watcher, a hold, and a decider resolve through any of them, in one place (`auth/people.ts`), never by a user's one stored email. An address belongs to one person; one a second person signs in with stays with the first, and the log says so. The hub shows a person by one address, the one their account goes by: the UPN, else the preferred username when it is an address, else the email. A mail alias on another domain never names them on a page or a record. A record keeps every person it names (its owner, deciders, and authors) as that address, whichever address or shown name it was written with; an address nobody holds yet is kept for whoever signs in with it, and a name that is nobody on the hub, or several people, is refused with the people it may mean, so one person never reads as two. Built in VANR-286.
- **A steward who never signed in still owns.** When the scope tree names a steward by an address nobody holds, the hub makes a pending person with that address, who goes by the name the steward's catalog entry gives until they sign in. A signed-in steward whose sign-in gives no name goes by it too; a name from a sign-in wins. They own what serves their scope, are not mailed, and get no personal workspace. Their first sign-in by any of their addresses makes the row theirs, so everything that names them is theirs with no rewrite. When a person who already signed in turns out to hold a pending address (a later sign-in, or an admin adding it), the hub hands each open item the pending person owns or holds to them by its own events, and closes the pending row.
- **A steward that names a scope is that scope's steward.** A program's steward named as its team scope resolves to the team's steward, up the tree.
- **A steward that resolves to nobody shows.** The `steward-unresolved` insight names each scope that serves a workspace or open work whose steward is nobody on the hub, filed in the scope above it. `owner: steward` gives an item its scope's steward now, so `owner: none | owner: steward` repairs what was made while a steward did not resolve. Built in VANR-130.
- **Lists read by owner, scope, and delegation.** The list verbs filter by owner, by scope and the scopes under it, and by delegated, like any other field. A person also reads their own work across every workspace: what they own, what their agents work now, what waits on them, what they watch, and what of theirs is due. The Work tab narrows by owner, holder, scope, label, and due, and acts on many cards at once, each change its own event through the one gate.
- **Items relate to each other.** Beside `came-from`, `part-of`, `waits-on`, and `toward`, an item links to another it `relates` to or `duplicates`. Both name an item, and the hub reads neither for state.

## Consequences

- A team keeps one workspace and one kind for many programs, and still reads each program's work apart.
- An agent's queue holds only what someone gave to agents.
- The person who answers for an item always gets its questions.
- An estate whose sign-in and directory name a person by different addresses still gives each item its steward, and a steward named before they ever sign in owns from the start.

### Costs

- The hub keeps an address table beside its users, and every lookup by address goes through it.
- A pending person is a user row before a sign-in. A merge after the fact writes one assigned event per item it hands over.

## Alternatives considered

### A choice label for the program

A label cannot follow the tree. It goes stale when a program moves, and a steward cannot be read from it.

### One workspace per program

Thirty workspaces for one team scatters its work, and a board can no longer show the team's whole load.

### Rewrite one address domain to another

An estate's rule (this domain stands for that one) is that estate's, and a hub that names no estate cannot hold it. It also misses people with aliases on the same domain.

### Leave a steward who never signed in unowned until they do

Their work waits with nobody to accept it, which is the failure this fixes. A pending person costs one row and keeps every item owned.

### Resolve the steward at each caller

Each caller drifts on its own, which is how one stored email became the only key. One resolver keeps every path the same.
