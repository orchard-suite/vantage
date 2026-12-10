---
record: VAN-3021
id: adr:01M8F1HWHP807W473ACXXMN3J8
url: https://hub.example.com/w/vantage/decisions/VAN-3021
title: Vantage offers what it holds to the catalog under its own prefix, and its steward items as approvals
status: accepted
category: 3
decided: 2026-11-27
updated: 2026-12-02
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:21.076Z
related:
  - ORC-4008
  - VAN-3001
  - ORC-0062
  - VAN-3054
  - VAN-3106
governs:
  - vantage/vantage box connector-kinds
  - vantage/vantage box hub-worker
---

## Context

The suite decided that every member pushes an inventory of what it holds into the catalog and stays the source of its own records (ORC-1001), and that the catalog is the estate's console while each member keeps a panel of its own (ORC-1002). Vantage pushes nothing yet. A steward should see their scope's standard, its health, and their queue as things they own, in the same console as everything else they own. A diagram or a document from Vantage must never be mistaken for a file from another system.

## Decision

- **Vantage's kinds carry its prefix.** By the catalog's naming method, a product's own objects take the product's prefix and their section is the product's name: `vantage_workspace`, `vantage_document`, `vantage_registry`, `vantage_decision`, `vantage_standard` (an edition), `vantage_standard_line`, `vantage_exception`, `vantage_conflict`, `vantage_kind` (a kind of tracked item, a roadmap among them), `vantage_item` (ORC-0051), `vantage_delegation` (a standing delegation, VAN-2010), `vantage_agent` (a named agent that signs in to the hub), `vantage_routine` (VAN-3054), `vantage_install` (a job template installed in a workspace, ORC-0062), `vantage_connector` (a source a document or goal reads), and `vantage_publication` (a place a document is published). Titles stay plain ("Document"), and the catalog shows "Document · Vantage".
- **Each is inventory.** Vantage pushes it on every change and the push overwrites it. The hub stays the source, and the catalog is where anyone finds what Vantage holds, how it is set, and what it is tied to.
- **Every workspace is listed.** A personal workspace is listed with its owner and its installs, never its contents.
- **Links tie them to what they are about.** A workspace to its owner scope; a document to the services, programs, and repositories it describes; a record to what it governs and its roadmap items; an edition to its scope, its steward, and the editions it builds on; a line to its record, the mechanisms that enforce it, and the judge's rules that check it; an exception to its line, the thing it covers, and who granted it; a conflict to its lines, its program, and the steward who must rule; a kind to its workspace; an item to its kind, its parent, its holders, and the records and boxes it links; a delegation to its scope or kind, its agent, and who granted it; a workspace to its owner and its level; an agent to the person it answers to and the Graft `agent_template` it runs, where it runs one; a routine to its delegation and its kind; an install to its workspace, its `agent_template`, its model's catalog entry, who installed it, and each member who turned it on, with its mode, budget, and guidance; a connector to its workspace and the system it reads; a publication to its document and where it publishes. An item carries its state, its labels, and the evidence that put it in its state (VAN-3059), never a tool's content. A kind carries its lifecycle (its states and moves, with each approval's role and whether a person may approve their own submission) and its delivery path (each evidence state and what moves an item there).
- **Steward items are approvals.** Accepting a proposal, publishing an edition, granting an exception, ruling on a conflict, and passing a review appear as the catalog's approval records, whose action calls Vantage as the person who acted.
- **Vantage never writes the organization's kinds.** It reads them (VAN-3017).
- **Health is the catalog's to score.** Scorecards for each program (open conflicts, exceptions about to end, records not checked against what they inherit, stale documents) and for each steward (queue age, edition freshness, lines with no check, exceptions per line) read these kinds.
- **Events follow pushes.** Once the estate's members share its message broker, each push also publishes an event (ORC-1004).

## Consequences

### Benefits

- A steward sees what they own and what needs them in one console.
- Vantage's things are never confused with another system's.
- This settles what ORC-1001 asked of Vantage.

### Costs

- A pusher and eight kinds to keep current with the hub's model.
- An estate adopts the kinds before it sees them.

## Alternatives considered

### Generic kinds shared by every document system

A document from any system in one list blurs whose it is and who keeps it, and the catalog's own method gives a product's objects the product's prefix.

### Vantage pushes nothing and links out

Then no scorecard and no console can show a steward what they own.
