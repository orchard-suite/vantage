---
record: VAN-3049
id: adr:01M8KTWNBVQT86N46511RQTFDS
url: https://hub.example.com/w/vantage/decisions/VAN-3049
title: A bundle shares chosen knowledge with people outside its workspaces, live and read through Vantage, and the Library lists what is shared
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T14:21:06.295Z
related:
  - VAN-0004
  - VAN-2012
  - VAN-3045
  - VAN-3042
  - VAN-3034
  - VAN-5003
  - VAN-0002
governs:
  - vantage/vantage box document-store
  - vantage/vantage box notify
  - vantage/vantage box pages
  - vantage/vantage box scopes
amended_by:
  - VAN-3089
---

## Context

A team's workspace holds knowledge others need, beside things they must not see: addresses, topology, and details shared only when needed. Opening the whole workspace is too much. Copying pages into a new workspace makes a second copy that goes stale. People need to share a chosen set, keep it true, and let others find it.

An earlier design for local agents called this a knowledge bundle: a curated set with a published identity separate from where its content lives, an audience, and an export gate that refused confidential content. It mirrored each bundle to every reader's disk, because those agents read from disk.

## Decision

- **A bundle is a thing** (VAN-3045) with a name, a description for people and a short one for agents, stewards, members, and an audience. Members are chosen by address or by a query (VAN-3042), from one or more workspaces, and a bundle may hold other bundles. The audience is people, groups, scopes, or the whole organization.
- **Only an author of a member's workspace may add it.** No one shares what they could not grant.
- **Live by default.** A reader sees each member as it stands now, under the guard of VAN-2012. A steward may publish an edition, a frozen copy for an audience that needs one (an audit, a release), the way styles publish editions (VAN-3034).
- **Read through Vantage, never mirrored.** Bundle members are read with the same verbs, search, links, and embeds as everything else. A link to a member works for a bundle reader. Access is judged on every read, so taking someone out of a bundle takes effect at once. There is no local copy to sync, go stale, or leak from a laptop. An agent asks for a bundle's members in one bounded read (VAN-0002).
- **Files on demand.** A person or an agent exports any member as a file (a deck as PowerPoint or PDF, a diagram as PNG or SVG, pages as Markdown), or a whole bundle as a static site or an archive, to hand on or keep.
- **Editing stays where the thing lives.** An agent with a disk checks out what it may write (VAN-5003) and syncs back to the source. A bundle never holds a second copy.
- **The Library lists bundles** the organization may browse and search, with their descriptions and stewards. A person joins one their audience includes, or asks its stewards. A subscriber hears when members are added or change, and a bundle's members appear in their search and home.
- **An agent sees what it holds.** Its index names each bundle it can read, with the short description, so it reads deeper only when the bundle fits the task.

### What this means for the code

- `packages/hub`: bundles, their members and audience in the access check, editions, the Library page and search, subscriptions through notify.
- `packages/export`: a bundle as a static site or an archive.
- `packages/viewer`: share as a bundle, the Library, and a bundle's page.
- Work: VANR-69, part of VANR-70.

## Consequences

### Benefits

- Knowledge reaches the people who need it without opening a workspace or copying a page.
- Shared knowledge stays as fresh as its source.
- The Library makes an organization's knowledge findable, ending silos.

### Costs

- Every read path must know bundle access, and stay fast at the large size (ORC-1009).
- No offline reading except through an export.

## Alternatives considered

### Mirror bundles to each reader's disk

It made sense when agents read only from disk. Here it would add a sync lifecycle, stale copies, revocation that lags, and knowledge left on laptops. Vantage already answers in bounded reads, and export covers handing a file on. Rejected.

### Share single pages outside the workspace

Each share would be its own rule, with no steward, no description, and no place in the Library. Sharing one page is a bundle of one.

### Copy shared pages into a new workspace

Two copies drift. Rejected.
