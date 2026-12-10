---
record: VAN-5028
id: adr:01M94J3RYMNRS6FFFS93PHGTD1
url: https://hub.example.com/w/vantage/decisions/VAN-5028
title: Sprout works on office files where they live, and a pane inside the app works on an open one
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
  at: 2026-12-06T02:14:47.502Z
related:
  - ORC-0063
  - ORC-0064
  - ORC-0067
  - VAN-0002
  - VAN-5002
  - VAN-5025
  - VAN-5026
  - GRF-2009
---

## Context

People keep their work in Word, Excel, and PowerPoint files in a cloud file store. Sprout cannot read a sheet, change a document, or make a deck as a file. ORC-0063 point 7 gives it no sandbox and no file tools, and it turned down a sandbox for each chat.

A sandbox would also copy files out of the store, and people end up with stray copies. VAN-5002 already says what to do with a new kind of content: give it a text form and an outline, and the five verbs reach it. The hub reads and writes PowerPoint only.

The design below was tried on a live Microsoft 365 tenant on 2026-12-05, as a signed-in person, in 19 tests. What they showed:

- Graph hands over a Word, Excel, or PowerPoint file, and a PDF copy of each.
- Excel cells and formulas change in place, live, while the workbook is open on the web or the desktop.
- A save to a Word file or a deck is refused while the file is open anywhere.
- A save with no version stamp wiped text a person had just typed. A save with a stale stamp was refused.
- A save keeps the file's sensitivity label only when the new file carries the label part.
- An encrypted file cannot be read through Graph. A pane inside Word read it and changed it.
- A pane inside Word made tracked changes.
- The store's preview shows in another site's page. Its link works for anyone who holds it, for about ten minutes, and it showed an encrypted file's text.
- The preview and the store's editable frame go blank in Chrome when it blocks third-party cookies. In Edge both kept working at every tracking setting tried, also with third-party cookies blocked, and a typed edit still saved.
- The store's picker, in a new session, asks the page that hosts it for a token to the store. That takes an app registration of our own with delegated rights to the store. An older session's picker worked on the sign-in cookie alone.
- Search finds a new Word file only after up to 19 minutes.
- Restoring an older version works.

## Decision

1. **The person's file store is the workplace.** A file stays where it lives. Sprout reads and changes it in place, as the person, through the gate. No sandbox joins a chat, and nothing is copied into the hub to be worked on.
2. **An office file is hub content at an address.** Word, Excel, and PowerPoint each get a text form and an outline, and the five verbs reach them (VAN-5002). The hub learns to read and write Word and Excel as it does PowerPoint.
3. **The hub picks one of three ways to change a file, and never guesses.**
   - Excel: cells and formulas in place, also while the workbook is open.
   - A closed Word file or deck: saved as a new version.
   - An open or encrypted Word file or deck: the pane (point 6).
4. **Every save follows two rules.** It carries the version stamp it read, so a stale one is refused and the turn reads again. It keeps the file's label, and Sprout never sets or removes one. Both are rules of the save itself, not of a template.
5. **A refused save means the file is open somewhere.** Sprout says so and points to the pane. The hub reads the refusal by its status, not by its name.
6. **A Sprout pane inside Word and PowerPoint works on an open file.** It is the same conversation with the same tools. A change to a Word file lands as a tracked change. It is also the way into an encrypted file.
7. **Undo is the store's own version history.** One click restores the version from before a change.
8. **The chat gives the moves people know.** Pick a file with the store's own picker. See it beside the chat. Make a new one, saved to the person's store. A file dropped from a disk is saved to the store first.
9. **Showing a file tries the store's preview, then a PDF copy the hub shows itself.** An encrypted file in a browser that blocks the preview gets a button that opens it in its app.
10. **A preview link is a key.** The hub hands it to that person's browser and nowhere else: never to the model, a conversation, a log, or a trace. It asks for a fresh one each time.
11. **The store's editable frame is offered where it works.** It is never the only way to do a job.
12. **Finding a file is the store's search by name and words.** Sprout remembers the files it made or touched by their ids, since search lags. Search by meaning is not built; what people miss is measured first.
13. **Work past what Excel does itself is a template** Sprout offers by name (ORC-0064).

### What this means for the code

- `packages/import` and `packages/export`: Word and Excel beside PowerPoint.
- `packages/hub/src/text/`: an office file as a kind of thing, with its text form and outline.
- The file tools: a personal template (ORC-0067) that reads, saves with the two rules, changes cells, lists versions, and restores one.
- The web app: the picker, the file beside the chat, the file card, and undo.
- The pane: a web page of the same chat, shipped as an Office add-in.
- Work: the items this record links.

## Consequences

### Benefits

- People keep their files, their apps, and their sharing. Nothing moves.
- No stray copies, and no sandbox to wait for.
- One undo for every change, kept by the store.
- An encrypted file stays encrypted; only the person's own app opens it.

### Costs

- Reading and writing Word and Excel is new work in the hub.
- The pane is a second place to build and ship.
- A Word file or deck open elsewhere cannot be changed from the hub's chat.
- Parts of the experience rest on the store's behaviour, which its maker can change.

## Alternatives considered

### A sandbox joins a chat when a turn needs a file

Rejected: it brings back the sandbox for each chat that ORC-0063 turned down, and it copies files out of the store.

### Move people's files into hub pages and decks

Rejected: it forces everyone to change how they work on the first day.

### The maker's own agent tool servers

Rejected: they need the bought assistant's licence for each person, which is the licence this replaces.

### The store's editable frame as the way to change an open file

Rejected as the base: it is a beta option, and it goes blank when Chrome blocks third-party cookies.
