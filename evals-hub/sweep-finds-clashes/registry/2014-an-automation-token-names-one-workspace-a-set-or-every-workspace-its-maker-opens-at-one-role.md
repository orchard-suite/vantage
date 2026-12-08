---
record: VAN-2014
id: adr:01M8PM3R2WB553KSSX44YFZDRM
url: https://hub.example.com/w/vantage/decisions/VAN-2014
title: An automation token names one workspace, a set, or every workspace its maker opens, at one role
status: accepted
category: 2
decided: 2026-11-30
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:20:21.695Z
related:
  - VAN-2009
  - VAN-2008
  - VAN-2001
governs:
  - vantage/vantage box auth
---

## Context

An automation token reaches exactly one workspace, at viewer or author. Two services now need more than one. An estate's cost meter (ORC-4010) follows the change feed, `GET /api/v1/changes`, to tie each agent run to its item and program, so it must read every workspace the estate's agents work, and write nothing. An incident desk opens action items as items in the program that owns each service (ORCR-165), so it must write in several programs' workspaces as one agent. A personal token answers neither: it is the person, with every right they hold, and it is not narrowed to a job. VAN-2009 already says a person may narrow an agent to some workspaces; nothing builds that.

## Decision

- **A token names its reach in one of three ways.** One workspace (`workspace: <slug>`), as before. A set (`workspaces: [<slug>, ...]`, up to 50). Or every workspace its maker is a member of (`workspace: *`), which follows the maker's library as it changes. Exactly one is named.
- **One role for the whole token, viewer or author.** In each workspace it reaches, it holds the lower of that role and the maker's own there. A token never reaches past its maker: it reaches the workspaces the maker owns or was shared, and never the admin console's reach, even when its maker is an admin. A set is checked against the maker's library when it is made.
- **A viewer token for more than one workspace never writes.** Every method but GET, HEAD, and OPTIONS is refused to it, on the API, on `/mcp`, and on the pages, before any route runs. A one-workspace token keeps the role gate it always had, so tokens already in use behave as they did.
- **It may sign in an agent (VAN-2009).** With `agent`, what the token does reads as that agent acting for its maker; disconnecting the agent ends the token.
- **A token sees only inside the workspaces it covers.** An item that names its maker (VAN-2008) is visible to an automation token only when it sits in one of the token's workspaces: the ones it names, or for `workspace: *`, the ones its maker is a member of. Inside them the named rule holds as before. The change feed, find and list, one item by its key, the agent queue, and MCP reads all keep to this. A personal token and a browser session are the person, and still see every item that names them.
- **The token says what it reaches.** Its scope on the API carries `workspaceId`, `workspaceIds`, or `reach: maker`, with its role, and the Account page shows it beside the token ("Every workspace, viewer").
- In the code: `TokenScope` and `scopeReaches` in `packages/hub/src/auth/principal.ts`, the one filter in `listWorkspaces` in `authz.ts`, the read-only door `readOnlyGuard` in `web/middleware.ts`, and minting in `api/tokens.ts`. What a token sees of items is `Reach.within` in `packages/hub/src/tracking/access.ts`, read by `visibleWhere`, `findItem`, and the queue. The work is [VANR-123](https://hub.example.com/w/vantage/work/VANR-123) and [VANR-131](https://hub.example.com/w/vantage/work/VANR-131).

## Consequences

### Benefits

- A cost meter reads the whole change feed with a token that can change nothing.
- An incident desk writes in each program it serves as one named agent, and nowhere else.
- A token's reach is still bounded by a person who answers for it.
- A token's scope is the whole of what it sees. Being named in another workspace never widens it.

### Costs

- A viewer token for many workspaces cannot call the few reads that use POST (a preview, a check), nor `/mcp`. A service that needs them uses a one-workspace token.
- A token for every workspace grows as its maker's library grows. Its maker must know that sharing a workspace with them widens the token too.
- A token made before this change sees less than it did: an item that names its maker in a workspace outside the token is gone from its reads. A consumer that needs those items uses a token that covers their workspaces.

## Alternatives considered

### A read-everything token as its own kind

It answers the meter and not the desk, and adds a second kind of token beside automation for one case. The scope already says where and at what role; widening where is the smaller change.

### A personal token for each service

It is the person, with every right they hold and every write. A meter that can write, or a desk that can do anything its maker can, is reach no job needs.

### The admin's reach for a token made by an admin

It would let a token see workspaces nobody shared with its maker. A token reaches what its maker opens as a member, never what the admin console holds.

### Gate every viewer token, one workspace or many, at the method

It would close writes outside any workspace for old tokens too, but it changes tokens already in use, which may call reads that use POST. The method gate is held to the new reach.
