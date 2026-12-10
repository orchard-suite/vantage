---
record: VAN-5030
id: adr:01M94J3YXQ1FDFW9HM9YRRA359
url: https://hub.example.com/w/vantage/decisions/VAN-5030
title: Sprout has more doors than the hub's pages, and the Office pane is the first
status: accepted
category: 5
decided: 2026-12-05
updated: 2026-12-05
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-06T02:14:53.616Z
related:
  - VAN-5025
  - VAN-5026
  - VAN-5027
  - VAN-3084
  - ORC-0063
---

## Context

Sprout has one door: the hub's own web pages (VAN-5026). A person must come to the hub to ask. Most of an office worker's day is spent in a document, in chat, in mail, and on a phone. No record plans a door in any of them.

The engine does not care which door a message came through. A message goes into a queue, and the answer comes back as a typed stream. So a second door is new work, not a new design.

File work also needs one. A Word file or a deck that is open cannot be changed from the hub's chat, and a pane inside the app can change it (VAN-5028).

VAN-3084 sends the hub's content to a bought assistant's index. That serves people who keep that assistant. It stands, and this record does not change it.

## Decision

1. **A door is a client of the same engine.** It has the same person, the same conversations, the same tools, and the same limits. A door has no engine, no tools, and no history of its own.
2. **A conversation started at one door is open at every other.**
3. **Every door signs the person in as themselves, with the hub's own sign-in.** No door holds a tool credential.
4. **The order is fixed.** The Office pane first, in Word and PowerPoint. Then Teams. Then Outlook. Then the phone.
5. **The chat in the hub is the reference.** VAN-5026 point 6 and its feature list govern it. A door shows the part of that chat that fits it. A door that is a web page, as the pane is, uses the same components.
6. **Sprout still never speaks first at any door** (VAN-5025).

### What this means for the code

- The web app: the chat as components a second page can mount.
- A new package for the Office add-in: its manifest and its page.
- `packages/hub`: a sign-in a pane inside another app can complete. It goes through the app's own dialog: tested in Edge, the dialog reached the hub's sign-in at every tracking setting, and the pane never saw the storage the hub's own pages keep.
- Work: one item for each door, linked to this record.

## Consequences

### Benefits

- People reach Sprout where they already work.
- One conversation list across every door.
- File work on an open file has a way that works.

### Costs

- Each door is its own thing to build, ship, and keep in step with the chat.
- A door inside another maker's app follows that maker's rules for sign-in and for shipping.

## Alternatives considered

### The hub's pages only

Rejected: people would have to leave their work to ask, and an open file could not be changed.

### Teams first

Where most people already chat. Rejected as first: file work needs the pane, and nothing else can do its job.

### A separate assistant for each app

Rejected: a second history, a second set of tools, and answers that disagree.
