---
record: VAN-5013
id: adr:01M8PZ75CE1P9H28V0Z8QW3BMD
url: https://hub.example.com/w/vantage/decisions/VAN-5013
title: The Inbox shows the approvals that wait on the reader in the estate's approvals inbox, and decides them through their own actions
status: accepted
category: 5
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
  at: 2026-11-30T19:34:27.976Z
related:
  - VAN-0002
  - VAN-5010
  - VAN-3021
  - VAN-3024
  - ORC-4008
  - VAN-5002
  - VAN-3061
  - VAN-3010
amends:
  - VAN-5010
---

## Context

VAN-5010 made the Inbox the hub's front door: one list of what waits on the reader. It draws only what Vantage holds. A person's work also waits in other systems: a run or a schedule in the catalog that needs their approval, an access request, an admin consent. Each estate keeps one approvals inbox for all of these, as records of one kind in the catalog, and every system pushes its own there (ORC-4008 point 4). VAN-3021 already sends Vantage's steward items into that inbox, and the catalog calls Vantage back to decide them.

A person who works from Vantage still has to open the catalog to find and decide the rest. The catalog's own guidance is that a business app builds its own portal and uses the catalog as its approval system. So the other direction is open: Vantage can show that inbox and decide from it, without owning any of it.

The catalog already lets a product act for a person: a run asked `for` a person is judged by that person's rules and records who carried it. A run that must start from the person's own signed-in approval refuses any other path and says where to approve it. Today the catalog can count what waits on a person, but cannot list it for a product.

## Decision

- **The Inbox and My work show the approvals inbox.** A row for each pending record of the estate's approvals kind that names the reader among its approvers, from every system but Vantage, whose own items already show as native rows. It sits in Waiting on you, with a chip naming the system it came from.
- **Kept as the catalog last said it, read again on its event.** Vantage asks the catalog on each page, as a product reading for the reader. It keeps no copy. When the catalog does not answer in time, the group says so in one line, and the rest of the page works.
- **Decide through the record's own actions.** Picking a row opens the record in the pane: who asked, why, its round, how many approvals it needs and who gave one, and its page in the system that owns it. Its buttons are the row actions the catalog opens to the reader on that record. Pressing one runs it for the reader, so the owning system's rules decide, and Vantage learns none of them. An action that asks for an input Vantage does not draw, or a decision the catalog refuses without the person's own sign-in, sends the reader to the record's own page.
- **Agents read, people decide.** An agent sees the same rows in `@me`, with their links. It never runs their actions.
- **One setting turns it on.** `CATALOG_ASK` names the catalog's API and a secret holding a token with `actions.list` and `actions.ask`. Without it, the Inbox is as VAN-5010 drew it.

### What this means for the code

- The catalog lists what waits on one person, with the row actions each record opens to them, for a product that reads for that person.
- `packages/hub/src/catalog/`: a reader of that list, the copy kept for each person with the reads that fill it, and a decider that runs an action for the reader.
- `packages/hub/src/web/`: the rows in the Inbox and My work, and the approval's pane with its acts.
- `docs/agent-guide.md` and `docs/spec.md` say what the Inbox now shows.
- Work: VANR-134.

## Consequences

### Benefits

- One place holds everything that waits on a person, whichever system holds it.
- Every rule stays with the system that owns the approval. Vantage adds a window, not a second engine.
- No page waits on the catalog: the Inbox, My work, and the rail draw the copy.
- What is kept is only what the catalog said, so it can be thrown away and read again.

### Costs

- What a page shows can trail the catalog until its event arrives; with no event wired, until the net reads it.
- The catalog trusts Vantage to say who the reader is, as it trusts any product that asks for a person. Its token is that trust, and it is kept as narrow as the two grants.
- A decision that needs the person's own sign-in still opens the catalog.

## Alternatives considered

### Show the rows, and decide only in the catalog

Cheap, and needs no grant to act. Rejected: the reader still leaves Vantage to act, which is the point of the change.

### Copy the approvals into Vantage

Fast, and works with the catalog down. Rejected as a copy Vantage owns: it would go stale and need rules of its own. What Vantage keeps instead is the catalog's last answer for each person, read again on the catalog's event and by the net (ORC-1013).

### Read the catalog's runs, not its approvals inbox

Rejected: it would show one system's approvals and miss the rest, and Vantage would have to know that system's rules.

### Call the catalog with the person's own token

The strongest proof of who acts. Rejected for now: a hub behind a front door that passes no token has none to trade, and the catalog already names the product path for this. A run that needs the person's own sign-in still gets it, on its own page.
