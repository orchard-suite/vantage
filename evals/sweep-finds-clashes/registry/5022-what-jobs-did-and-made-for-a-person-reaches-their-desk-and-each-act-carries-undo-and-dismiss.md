---
record: VAN-5022
id: adr:01M8ZEHFJFSGXRRGCB99AAZQY6
url: https://hub.example.com/w/vantage/decisions/VAN-5022
title: What jobs did and made for a person reaches their Desk, and each act carries Undo and Dismiss
status: accepted
category: 5
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:36:10.186Z
related:
  - VAN-5017
  - VAN-5019
  - VAN-3112
  - VAN-2022
  - VAN-2024
governs:
  - vantage/vantage box pages
amended_by:
  - VAN-5040
---

## Context

Jobs run for a person overnight and through the day (VAN-3112): briefings, triage, the classifier (VAN-2024). The person needs to see, first thing in the morning and through the day, what ran, what it made, and what it changed on their behalf, and to disagree with a change in one click. The platform team needs to know whether a job judges well.

## Decision

- **The Desk shows a person's job runs** since they last looked: each run, its outcome, and what it made (a briefing, a report), each opening in one click.
- **Each act a job took on the person's behalf shows with Undo and Dismiss.** Undo reverses it as the person's own act, as VAN-5019's Undo does. Dismiss keeps it and clears it. An act left alone stays, and counts as accepted.
- **Undos and dismissals are counted per template.** The template's page and the hub's telemetry show the share undone. A high share says the job needs tuning; many dismissals or silence say it is right.
- A restricted deliverable or act shows only to its person (VAN-2022).

### What this means for the code

- `packages/hub/src/web/`: the Desk's runs section, deliverables, and act cards with Undo and Dismiss.
- The act record on a run, its undo, and the counts per template in telemetry.
- Work: the VANR item this record links.

## Consequences

### Benefits

- A person starts the day knowing what their agents did, and fixes a wrong act at once.
- The platform team tunes templates from real disagreement, not guesses.

### Costs

- Every job act must be reversible to show an Undo.

## Alternatives considered

### A notice per act

Notices pile up and say nothing about the run as a whole. Rejected.

### No undo, only a report

The person must ask an agent to reverse each act. Rejected.
