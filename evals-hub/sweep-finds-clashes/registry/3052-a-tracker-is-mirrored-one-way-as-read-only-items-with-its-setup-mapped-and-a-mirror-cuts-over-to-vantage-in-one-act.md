---
record: VAN-3052
id: adr:01M8KYNGM2609QWFBGMGB62CZ3
url: https://hub.example.com/w/vantage/decisions/VAN-3052
title: A tracker is mirrored one way as read-only items, with its setup mapped, and a mirror cuts over to Vantage in one act
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T15:27:06.364Z
related:
  - VAN-3042
  - VAN-3010
  - VAN-3027
  - VAN-3006
  - VAN-4001
  - VAN-2008
  - VAN-3015
  - VAN-3005
  - VAN-3043
  - VAN-3044
amends:
  - VAN-3027
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box item-read
  - vantage/vantage box sources
amended_by:
  - VAN-3076
---

## Context

ORC-0057 lets a team keep its tracker mirrored into Vantage for as long as it wants, and cut over in one act when it is ready. VAN-3027 brings work in once, item by item, and leaves closed work in the old tracker. A mirror must show the team's work in Vantage exactly as the team runs it today, so the team and its organization can compare the two side by side, and it must make the cutover a single act with nothing left to move.

The hub already tracks items whose content an owner keeps elsewhere (VAN-3005), runs connectors in a shared pool (VAN-4001), and links tickets as `ticket:<connector>#<key>` (VAN-3027).

## Decision

- **A mirror is a connector bound to a workspace.** It reads one or more of the tracker's projects, open and closed, on a schedule and on the tracker's change hooks where it has them. Jira first, then YouTrack and GitHub issues, each one file like every connector.
- **The setup comes across, not only the tickets.** A project becomes a kind (VAN-3015); its workflow becomes the kind's lifecycle; its issue types and hierarchy become kinds and `part-of`; its custom fields become labels and fields; its sprints become sprints (VAN-3044); its boards become saved views (VAN-3043); its saved filters become saved queries (VAN-3042), each one translated or reported as not translatable; its project roles and groups become grants (VAN-2008). Every value the mirror cannot map is listed, so the gaps are known before anyone moves.
- **A mirrored item is read-only and says so.** Its card, its text form, and every answer name its source (`mirror: jira PROJ-123`) and the time it was read. No person or agent may move, claim, or change it (VAN-3010); the gate refuses with the reason and the link to the ticket. It is in search, roadmaps, boards, forecasts, links, and pages like any other item, and a Vantage item may wait on it.
- **History is kept as events.** Each change the mirror reads becomes an event on the item (VAN-3006), with the tracker's time and who made it, so flow, forecasts, and the timeline read mirrored work the same as native work.
- **A parity report.** The workspace shows what the team uses in its tracker (workflows, fields, boards, filters, sprints, dashboards, automations) and, for each, what Vantage does in its place or that it has no answer yet.
- **Cutover is one act.** An owner of the workspace chooses to make the mirror Vantage's own. The mirror reads one last time, the items become ordinary items with their history, the connector stops, and every item keeps its ticket as a link back. Nothing is copied again and nothing waits. The team then archives the project in the tracker.
- **A one-time import stays** for a team that wants no mirror (VAN-3027), and is the same mapping run once.

### What this means for the code

- `packages/connectors/src/connectors/jira/`: the mirror reader, with fixture tests.
- `packages/hub/src/tracking/`: mirrored items, read-only in `gate.ts`, events from the tracker, and the cutover.
- `packages/hub/src/sources/`: the setup mapping and the parity report.
- Work: VANR-74, waiting on VANR-61 and VANR-62.

## Consequences

### Benefits

- A team sees its own work in Vantage before it decides anything.
- The cutover is a click, with nothing lost.
- Agents can never confuse a mirror for work they may change.

### Costs

- Mapping a tracker's setup is the hard part, and some filters and automations will not translate.
- A large tracker's history is a lot to read and keep current.

## Alternatives considered

### Mirror tickets only, not the setup

The team could not compare boards, filters, and workflows, and the cutover would still need a migration.

### Let people edit mirrored items and write back

That is two-way sync, rejected in ORC-0057.
