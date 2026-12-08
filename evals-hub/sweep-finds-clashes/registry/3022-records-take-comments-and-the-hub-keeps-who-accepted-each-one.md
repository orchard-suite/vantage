---
record: VAN-3022
id: adr:01M8F1HWMCZFV4N0TYT2HGR848
url: https://hub.example.com/w/vantage/decisions/VAN-3022
title: Records take comments, and the hub keeps who accepted each one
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
  at: 2026-11-27T17:41:21.161Z
related:
  - VAN-3001
  - ORC-4008
governs:
  - vantage/vantage box collab
  - vantage/vantage box decisions
amended_by:
  - VAN-3048
  - VAN-3069
  - VAN-3087
---

## Context

A proposed record is only a label today: any author can mark it accepted, and the hub keeps no approver. Comments attach only to documents, so a record cannot be discussed where it lives. Agents write the proposals and people decide, so the decision and its discussion belong beside the record, and an audit needs to see who accepted it.

## Decision

- **Records take comments**, the same comments documents take, with mentions and replies.
- **The hub keeps who accepted a record and when.** It shows them on the record page beside its history.
- **A records list names who signed each record into being, never who wrote it.** A row shows who accepted it; one the hub never saw accepted (an import, a record written ruled) shows its owner; a proposed one shows who it waits on. Its deciders and authors stay on the record page.
- **A proposed record that changes an accepted one waits** for its scope's steward, who accepts or turns it down. Whether the accepter must differ from the writer is a setting for each kind of scope.
- **An accepted record changes in place by a proposed revision.** A writer who may not change an accepted record's Decision, Consequences, or position proposes a revision under the same number; its rulers see the diff and accept or decline it in one act, and an acceptance lands as a new revision, with who accepted it and when, never as a supersede (VAN-3087).
- **The record page shows its history and its roadmap items**, which the hub already keeps.

## Consequences

### Benefits

- The whole story of a decision lives on the record.
- An audit reads who accepted what without a second system.

### Costs

- Comments widen from documents to records.

## Alternatives considered

### Discussion in an issue tracker

It sits apart from the record, and an estate may not run that tracker.
