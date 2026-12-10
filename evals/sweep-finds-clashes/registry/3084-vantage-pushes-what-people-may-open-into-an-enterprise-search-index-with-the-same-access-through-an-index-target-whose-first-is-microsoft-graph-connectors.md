---
record: VAN-3084
id: adr:01M8RY1C6BKBQBG6NKHG1MFADW
url: https://hub.example.com/w/vantage/decisions/VAN-3084
title: Vantage pushes what people may open into an enterprise search index, with the same access, through an index target whose first is Microsoft Graph connectors
status: accepted
category: 3
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T13:52:18.629Z
related:
  - VAN-2002
  - VAN-2006
  - VAN-2012
  - VAN-2015
  - VAN-3045
  - VAN-3076
  - VAN-3077
  - VAN-4001
  - VAN-5008
inherits:
  - line: VAN-0005
    stance: builds
    edition: program:vantage@9
governs:
  - vantage/vantage box auth
  - vantage/vantage box hub-worker
  - vantage/vantage box publishing
---

## Context

People search for answers in their office suite's assistant, Microsoft 365 Copilot, not in each tool. What Vantage holds (pages, decision records, journals, tracked items) is invisible there today. The suite's synced connector (the Microsoft Graph connectors API) takes items pushed by an outside system, each with its own access list, and Copilot answers from them only to people on that list.

The first estate to use it expects about 90,000 items: about 51,000 mirrored tracker issues, with roughly 170,000 comments folded into their issues. Attachments are not indexed. Tens of thousands of tickets in one index would outrank documents.

Questions this work answers:

- Who uses it: people asking the assistant; no agent reads the index from Vantage's side.
- What is here: the publish targets (one plugin per destination), the change feed, the worker, the connector pool's app identities (VAN-2002).
- Who acts: the worker, as the estate's app, with only the rights the estate grants it.
- What bounds a mistake: an access list wider than Vantage's is the harm; the list is computed from Vantage's own reach and re-checked nightly.
- How it is proven: fixture tests for the target, then a full push whose counts match.
- Healthy: lag, failed pushes, and count parity, as metrics with alerts.
- Cost: Graph quota and worker time; no model runs.
- Size: about 90,000 items and a few thousand saves a day.
- Recorded: here.
- How it ends: deleting the connection removes every item.

## Decision

- **An index target is a plugin.** Beside the publish targets, an index target takes things to index and their access lists. One file per index, with fixture tests. The first is the Microsoft Graph custom synced connector.
- **What is indexed.** Every page, decision record, journal day, and tracked item in a workspace in service. Archived workspaces are never indexed (VAN-3077), and archiving one removes its items. A tracked item's comments fold into its text; attachments are not indexed.
- **Two connections.** One holds pages, decision records, and journals; the other holds tracked items. Tickets never outrank documents.
- **Each item carries** a title, a url, and an iconUrl, each with its semantic label; its text as the content property; and filter fields: workspace, kind, state, date, owner, and source.
- **Access matches Vantage exactly.** A personal workspace grants only its owner, by the identity provider's object id, kept on the person at sign-in (VAN-2006). A team workspace grants one group that matches its members: an identity-provider group where the workspace's audience is one, or an external group the worker creates and keeps in step with the members. Nothing is indexed for a person Vantage would not show it to.
- **Push on every save**, from the change feed, and a nightly pass that compares both sides, removes what is gone, and re-checks every access list.
- **Throttled and patient.** At most 25 operations in flight per connection; a 429 waits as told and retries.
- **The schema comes first.** The worker registers each connection's schema and waits until it is ready before the first push; a schema change is a new schema version, waited for the same way.
- **Watched.** The worker emits how far behind it is, how many pushes fail, and whether item counts match on both sides, and alerts on each.
- **The tenant is the estate's.** The app registration, its Graph permissions, and turning the connection on belong to the estate. Vantage needs only the app's identity in its config, read as its own secret (VAN-2002).

### What this means for the code

- `packages/publish/src/index-target.ts` and `packages/publish/src/targets/graph-connector.ts`.
- `packages/hub/src/indexing/`: what to index, access lists, the change-feed consumer, and the nightly pass, run by the worker.
- `packages/hub/src/auth`: keep the object id from sign-in.
- Work: VANR-159, with parts VANR-166 (the index target), VANR-167 (Graph connectors), VANR-168 (access lists), VANR-169 (the nightly pass and watching), and VANR-170 (mirror fields).

## Consequences

### Benefits

- People find Vantage's answers where they already ask, with no wider reach than Vantage gives them.
- One seam: a second index is one file.

### Costs

- Access is copied to a second system; a gap between a member change and the next push is a window, closed by the push on change and the nightly re-check.
- External groups the worker keeps are one more thing to keep in step.
- The estate must register and approve an app before anything flows.

## Alternatives considered

### A federated connector that queries Vantage live

Rejected for now. Live queries put the hub on the assistant's answer path at every question, and ranking across tens of thousands of items needs the index.

### One connection for everything

Rejected. Tickets would outrank documents.

### Index only what is marked public to the organization

Rejected. Personal and team workspaces are where most answers live; matching access is the point.
