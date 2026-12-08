---
record: VAN-3077
id: adr:01M8PZ0Z7W556KEJHZK4824E9S
url: https://hub.example.com/w/vantage/decisions/VAN-3077
title: A workspace is archived whole, out of every list and answer, read-only, and an admin restores it as it was
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-11-30T19:31:05.077Z
related:
  - VAN-3076
  - VAN-3027
  - VAN-2008
  - VAN-2014
  - VAN-3007
  - VAN-5008
amends:
  - VAN-2008
governs:
  - vantage/vantage box auth
  - vantage/vantage box blob-store
  - vantage/vantage box hub-mcp
  - vantage/vantage box item-read
  - vantage/vantage box item-write
  - vantage/vantage box pages
  - vantage/vantage box postgres
---

## Context

An estate is cancelling its tracker. Its live projects mirror into Vantage (VAN-3076). About a hundred more projects are archived or locked in the tracker and will never change again, and cancelling the tracker would lose them. They must be kept, and nobody needs them day to day. Kept whole, they would more than double the items the hub holds, so they must cost nothing to the people and agents working in live workspaces, and appear nowhere until someone needs one.

The hub already has one state for a workspace taken out of service: an admin disables it, it leaves every list, and it is purged after a grace period. A direct link still opened it, and a person named on one of its items still saw that item (VAN-2008). VAN-3076 added the one lock that makes a workspace read-only.

## Decision

- **Archived is the out-of-service state with no purge date.** An owner of the workspace or an org admin archives it. Nothing in it is moved, copied, or deleted: documents, records, kinds, items with their events, notes, and files, members, grants, settings, and a mirror's provenance stay as they are. Deleting is the same state with a purge date, which only an admin sets.
- **Out of service is out of reach.** A workspace out of service is in no list, sidebar, switcher, search, query, roadmap, inbox, queue, MCP answer, or agent read, for everyone, admins too, and a person named on one of its items no longer sees the item. A direct link answers as if the workspace did not exist. Its guest links, publications, connectors, and the hub's own jobs stop with it.
- **It is read-only through the one lock.** Archived is one more reason in VAN-3076's lock, not a second lock: every change to its content is refused in the same places, with the reason.
- **Only the admin console holds it.** An admin sees archived workspaces there, with their size, and restores one. Restoring clears the state and nothing else, so the workspace comes back as it was: its members, its grants, its own read-only setting, and its mirror state.
- **A live mirror is not archived.** It is cut over first (VAN-3076), so no connector writes into an archived workspace.
- **It costs nothing at query time.** Every read narrows to the workspaces in service before it does any work, so an archived workspace's rows are never ranked, counted, or joined. Archiving takes its items out of the search index, and restoring puts them back, so no search reads past them. Item reads use the index of what they narrow by, never an OR across lookups that reads the whole hub. The scale bench proves this at the estate's size before a bulk move. Files live in the blob store; the database holds their keys and sizes, never their bytes.
- **One rule says what is in service.** `in-service.ts` is the one place a query that reaches a workspace's content some other way than the reader's own list (by key, by owner, by kind, across the organization, from a worker) narrows to workspaces in service; a new such query uses it.

### What this means for the code

- `packages/hub/src/authz.ts`: the out-of-service rule in `listWorkspaces`, `requireWorkspace`, and `requireWorkspaceById`, and `archived` in `workspaceLock`.
- `packages/hub/src/tracking/access.ts`: a named person reaches an item only while its workspace is in service.
- `packages/hub/src/api/workspaces.ts`, `api/admin.ts`, the MCP `vantage_workspaces` tool, and the admin console: archive, the archived list, and restore.
- `packages/hub/src/in-service.ts`: the one rule; `workspace-lifecycle.ts`: archive, restore, delete, and the purge of a deleted workspace's tracked work.
- `scripts/bench/jira-scale.ts`: the load and the measures that prove the cost at the estate's size.
- Work: the VANR item linked to this record.

## Consequences

### Benefits

- A closed project is kept whole and restored in one act, with nothing to rebuild.
- People and agents in live workspaces never see, rank, or pay for what is archived.
- One state and one lock: archive, delete, mirror, and read-only share the same checks.

### Costs

- An owner who archives a workspace cannot see it again without an admin.
- The archived rows and files still take room in the database and the blob store, and in every backup.
- Every read path must narrow to workspaces in service; a path that reads rows directly is a leak, so the rule is tested at each one.

## Alternatives considered

### Export each project to files and keep them outside the hub

Nothing could restore it as a workspace, and its items, links, and files would no longer be one graph with the rest.

### A separate archived flag beside the disabled state

Two states that both mean out of service, each needing its own filter in every query, and the existing filters would not cover the new one.

### Move archived workspaces to a second database or schema

It keeps the main indexes small, but restore becomes a copy, and the measured cost of rows filtered before the work does not justify it at this size.

### Let the owner still see their archived workspace

Then it is not out of every list, and agents reading as the owner would still find it.
