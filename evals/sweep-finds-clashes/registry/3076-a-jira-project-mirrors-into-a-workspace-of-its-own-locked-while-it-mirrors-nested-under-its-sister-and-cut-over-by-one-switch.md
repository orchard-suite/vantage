---
record: VAN-3076
id: adr:01M8PYPXHR7PBCX0M9VVCHQBTN
url: https://hub.example.com/w/vantage/decisions/VAN-3076
title: A Jira project mirrors into a workspace of its own, locked while it mirrors, nested under its sister, and cut over by one switch
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-12-05
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-11-30T19:25:35.663Z
related:
  - VAN-3052
  - VAN-3027
  - VAN-3007
  - VAN-3006
  - VAN-2002
  - VAN-2014
  - VAN-2015
  - VAN-3017
  - VAN-4001
  - VAN-3084
amends:
  - VAN-3052
governs:
  - vantage/vantage box auth
  - vantage/vantage box connector-kinds
  - vantage/vantage box item-write
  - vantage/vantage box pages
  - vantage/vantage box sources
amended_by:
  - VAN-3078
  - VAN-3090
---

## Context

An estate is moving its people off Jira onto Vantage work items, one project at a time. Until a project moves, its people and their agents must read its work inside Vantage, with the access they have today and no wider. At cutover the copy stops and the same place becomes where they write, with nothing copied again.

VAN-3052 decided that a tracker is mirrored one way as read-only items and cut over in one act, with the tracker's whole setup mapped (workflows, boards, filters, roles) and a parity report. That setup mapping is the large part, and it is not needed to start moving people. The import (VAN-3027) already reads Jira with one reader and places every ticket by a mapping file the importer writes. Locking each item alone leaves the workspace's documents, kinds, and pages open, and it makes the cutover a change to every item instead of one switch.

The scope tree (VAN-3017) places a workspace under an owner scope. It does not relate one workspace to another, so it cannot say which native workspace a mirror belongs beside.

## Decision

- **A mirror is a workspace with a source.** A workspace may name one source: one Jira project, by site and project key, read by a `jira-mirror` connector in that workspace. The connector runs in the shared pool as its own app (VAN-4001), reads its token from Key Vault (VAN-2002), and reads Jira with the import's Jira reader. The hub never reads Jira (VAN-3027).
- **It copies every issue, and keeps doing so.** Each issue becomes a work item of the workspace's mirror kind, placed by the import's mapping file: its title, body, state, owner, labels, parent and links, comments as notes, and its attachments as files the hub keeps, because Jira will be shut off and a link is not enough. Each item keeps its Jira key as its ref and its Jira URL as provenance. After the first read it reads only the issues Jira changed since the last one. When Jira says an issue changed, through the estate's forwarder to the event door, the mirror reads that issue again at once; the event's text is never placed. A mirror that heard such an event lately reads on them, and its schedule becomes the net: every hour it reads what changed since the net before and reports each change no event named as a missed event (ORC-1008, point 6). A mirror that hears no events reads on its schedule. A change it reads becomes a `mirrored` event on the item (VAN-3006), so the log says the tracker changed it and when. An issue deleted in Jira, or moved out of the project, stays as it was last read.
- **A mirror is locked while it mirrors.** A workspace with a live source takes no change to its content from any person or agent: documents, pages, records, kinds, and items. Every caller's role there is viewer, admins too, and every item write in it is refused in the one place items are written (VAN-3007), with the reason and the Jira project. Only the mirror's connector writes, as its own app. Reads are as before, through the pages, the API, and MCP. Comments and reactions, which change no content, stay open to viewers.
- **Who reads it is set once, then kept in Vantage.** Nothing syncs membership from Jira. An agent reads each Jira project's people and seeds the mirror's members once, in bulk, through the API or MCP. Membership, the source, and the settings below stay with the workspace's owner and org admins while it is locked.
- **Cutover is one switch.** The owner or an admin turns the mirror off. The connector stops, every item, note, file, and link stays, each item keeps its Jira key and URL, and the workspace takes writes at once. Nothing is copied again.
- **Any workspace may be made read-only.** Its owner or an admin may make a workspace read-only without archiving it; it is locked the same way, with no writer at all. The switch is shown but cannot be used while the workspace is a live mirror, and it can be used once the mirror is cut over.
- **A mirror shows where it came from.** A live mirror wears the Jira mark in the sidebar and in its header, with its project. Each item that came from Jira wears the mark beside its Jira key, and keeps it after cutover, so people can tell an item came from Jira.
- **Every answer says a mirrored thing is mirrored.** While its workspace mirrors, each item carries three fields: `source` (the system and its key, `jira PROJ-123`), `read only in Vantage: true`, and `edit at`, the source system's own link to change it. The card, the text form, every MCP read, and the search index (VAN-3084) carry them. Its indexed text starts with one line a search assistant repeats: "Mirrored from Jira, PROJ-123. Read-only in Vantage. Change it in Jira: <link>". A write aimed at a mirror, from any tool or page, is refused with a plain message that names the item and gives that link. The guarantee lives in the hub's gate, never in a client.
- **A mirror sits under its sister.** A mirror names one native workspace, its sister: the workspace its people use from here on. In the sidebar a mirror is nested under its sister, and a sister may have several, one per Jira project. The sister's page lists each mirror and the Jira project it mirrors. There is one relation, the sister link, and no second way to show it. A reader who cannot open the sister sees the mirror at the top level.

### What this means for the code

- `packages/connectors/src/connectors/jira-mirror/`: the connector kind, reading with `trackers/jira.ts`, keeping its last read time and the files it sent between runs.
- `packages/connectors/src/batch.ts`: a batch may carry tickets; the runner sends each new file before the batch.
- `packages/hub/src/sources/mirror.ts`: placing a batch's tickets into the workspace, as items and `mirrored` events.
- `packages/hub/src/sources/mirror-heard.ts`: the tracker's change event, the tickets each mirror heard of, the net, and the missed changes.
- `packages/hub/src/authz.ts` and `packages/hub/src/tracking/write.ts`: the lock.
- `packages/hub/src/api/workspaces.ts`, the MCP `vantage_workspaces` tool, and the hub pages: the mirror switch, the read-only switch, the sister link, bulk members, and the Jira mark.
- `packages/hub/src/sources/mirror.ts` and the item text form: the `source`, `read only`, and `edit at` fields, and the notice line the index text starts with.
- Work: the VANR items linked to this record; the mirror fields are VANR-170.

VAN-3052 stands for what this leaves out: mapping the tracker's setup (workflows, boards, filters, sprints, roles) and the parity report remain its later work. This record changes its unit from an item to a workspace and its mapping from a new setup mapping to the import's file.

## Consequences

### Benefits

- People read a project's Jira work in Vantage the day its mirror is set up, with no wider access than they choose.
- The lock is one rule for the whole workspace, so nothing in a mirror can drift from Jira by hand.
- Cutover is one switch, and every item keeps where it came from.
- One reader and one mapping file serve the import and the mirror.

### Costs

- A Jira workflow, board, or filter does not come across; a team that needs them waits for VAN-3052's setup mapping.
- Deletions in Jira are not mirrored, and a mirrored state change is not a move, so a mirror's flow and forecasts read only what happened after cutover.
- Attachments are kept twice until Jira is shut off.

## Alternatives considered

### Lock each mirrored item, as VAN-3052 first said

It leaves the workspace's documents and kinds open beside Jira's copy, and the cutover would touch every item instead of one switch.

### Map the tracker's whole setup before anyone moves

It is the largest part of VAN-3052 and blocks people reading their work in Vantage until it is done.

### Sync membership from Jira

Jira's people and groups would become a second source of access, and access would follow Jira after cutover too. Seeding once keeps one source.

### Show mirrors nested or flat, by a toggle

Two features for one relation; nesting by the sister link answers it alone.

### Group mirrors through the scope tree

The tree places a workspace under an owner scope, not beside another workspace, so it cannot name a sister.
