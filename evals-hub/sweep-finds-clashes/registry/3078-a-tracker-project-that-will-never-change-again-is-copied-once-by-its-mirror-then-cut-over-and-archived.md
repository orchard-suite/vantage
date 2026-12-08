---
record: VAN-3078
id: adr:01M8PZ4HJ606KPDMRZ1A9G7TRX
url: https://hub.example.com/w/vantage/decisions/VAN-3078
title: A tracker project that will never change again is copied once by its mirror, then cut over and archived
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-11-30T19:33:02.144Z
related:
  - VAN-3076
  - VAN-3077
  - VAN-3052
  - VAN-2002
  - VAN-4001
amends:
  - VAN-3027
  - VAN-3076
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box sources
---

## Context

VAN-3027 left closed work in the old tracker, as its archive, because a link back cost less than copying it. That holds only while the tracker lives. An estate is cancelling its tracker, and about a hundred of its projects are archived or locked there. Their history would be lost.

VAN-3076 copies a live project into a workspace with every field, comment, link, and file, and keeps its key and URL. A closed project needs the same copy once. An archived project in Jira answers no search, so a reader that lists issues by search finds none, though each issue still reads by its key.

## Decision

- **The tracker's own archive moves into Vantage when the tracker is cancelled.** This changes VAN-3027's last line for that case: closed projects are copied, not left behind.
- **A copy is the mirror run once.** The same `jira-mirror` connector and mapping (VAN-3076) read the project into a new workspace of its own, with every field, state, parent and link, comment, and attachment as a file, and the Jira key and URL as provenance. The run's last push says its read was complete once every ticket is read and no file is owed: a file a run could not send is kept by its ticket and sent first by the next run, so the copy waits for it. The hub finishes the copy only once every push before it is written, since pushes are written as jobs that may run out of order or retry, then cuts the mirror over and, when the copy asked for it, archives the workspace (VAN-3077). A push that failed for good leaves the mirror live and owing a full read: while it is owed, the hub asks the connector to read every ticket on each run, and the run says it did. Such a run supersedes every push before it, so the copy finishes on the first one whose own pushes are all written and that owes no file. Nothing else reads it again.
- **Every file comes across.** Files stream from the tracker through the run's disk to the hub and into the blob store, never held whole, up to 2 GB, Jira's own ceiling. A file the connector dropped is stored once; the item names it where it lies.
- **An archived project is read issue by issue, by key.** When a full read by search finds no issues, the reader walks the project's keys from 1 upward, reads each that exists, skips one Jira answers under another project's key (it moved), and stops after a long run of keys that answer nothing past the last one found. The tracker is never changed: no project is restored for the read. The pass reports what it read, what it could not, and where it stopped.

### What this means for the code

- `packages/connectors/src/trackers/jira.ts`: the read by key.
- `packages/connectors/src/connectors/jira-mirror/`, `packages/hub/src/sources/mirror-once.ts`, and the `once` setting of a mirror: the run-once source, and the cutover and archive once every ticket is read, every file sent, and all of it written.
- Work: the VANR item linked to this record.

## Consequences

### Benefits

- Every closed project survives the tracker, whole, with nothing new to learn: it is the same mirror and the same items.
- The read is read-only on the tracker, so it needs no tracker admin and leaves nothing to undo.

### Costs

- A walk by key makes one request per key, and a project's deleted keys cost a request each.
- A project whose last keys were all deleted could end the walk early; the miss run is long, and the report says where it stopped.
- The hub holds every closed project's items and files from then on.

## Alternatives considered

### Restore each archived project in Jira for a moment, and read it by search

It needs a Jira admin for every project, changes the tracker the estate is leaving, may be refused for a locked project, and a run that stops halfway leaves the project restored. The read by key needs none of that.

### The one-time import (VAN-3027) into an ordinary workspace

It runs on a laptop with the token on its disk, and places items its own way: closed and live projects would arrive in two shapes, with two paths to keep. The mirror runs in the pool with its token in the vault, the way the estate's other projects already arrive.

### Export each project to files

Nothing in Vantage could read, link, or restore it as work.
