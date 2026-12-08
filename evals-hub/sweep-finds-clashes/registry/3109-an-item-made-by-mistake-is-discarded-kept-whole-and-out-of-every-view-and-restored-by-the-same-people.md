---
record: VAN-3109
id: adr:01M8YK4S3164QN3X94Q0S55HH7
url: https://hub.example.com/w/vantage/decisions/VAN-3109
title: An item made by mistake is discarded, kept whole and out of every view, and restored by the same people
status: accepted
category: 3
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
  at: 2026-12-03T18:37:22.395Z
related:
  - VAN-3006
  - VAN-3007
  - VAN-3015
  - VAN-3108
  - VAN-5001
---

## Context

Items are never deleted (VAN-3006): every change is an event, and an item's history is its record. Items also have no move between kinds. When work lands in the wrong kind, the fix is a new item in the right kind, its history carried over in notes, and the old item dropped with a note that points to the new one.

The dropped copies stay. An import that put a person's goals into the wrong kind twice left two dropped copies of each goal. They clutter every list, the goals page, search, and the counts, for good. A dropped state says "this no longer matters"; it does not say "this was never real".

VAN-3108 makes the same move common: a personal goal kept in a department's kind now moves to the person's own workspace, and leaves a copy behind.

## Decision

- **An item may be discarded.** A discarded item is kept whole, with its history, read only, like an archived workspace. It is out of every list, search, query, count, queue, rollup, roadmap, goals page, Room, and notice. Nothing is erased: VAN-3006 stands, and the discard is an event (`discarded`) like any other.
- **A read of its key answers one line**: that it is discarded, when, by whom, why, and the key that replaced it when one was named.
- **Who discards**: the owner of its kind's workspace, the item's owner, or an org admin. An agent may discard for its person in a session; a background run (a delegation, a routine, an app, an automation token) never does.
- **Only what nothing needs.** An item discards only from a closed state (done or parked: dropped, declined, and the like). Only a live item's `part-of`, `waits-on`, `toward`, or `proof` link to it refuses it. A live item's `relates`, `duplicates`, or `came-from` link to it is kept, and reads as "discarded, see <key>".
- **A citation never blocks.** A decision record, a page, or a journal that names the key is history, correct as written; nobody edits one away to discard. The dry run lists what cites the key, as information. Wherever a key is drawn or linked (a page, a record, an answer, the viewer), a discarded key resolves to its pointer: the reader sees "discarded, see <key>" and the link opens the item that replaced it, or the discarded key's one line when none did.
- **A citation is the whole key**, bounded by what is not part of a key: `BR-SW-001` never cites `SW-1`, and `SW-11` is not `SW-1`. It is the one matcher every surface links keys by (`citesKey` beside `splitKeys` in `@vantage/model`), and anything that finds a key's citations uses it, never the search index's word match.
- **It takes a note** (why) and an optional `to`: the item that replaced it.
- **Restore** is the undo, by the same people, as a `restored` event. The item comes back as it was.
- **The verbs stay nine (VAN-5001).** Discard is an action of `vantage_item` (`{"item": "X-3", "discard": {"note": "...", "to": "Y-9"}}`) and `POST /items/X-3/discard`; `dryRun` says what it would hide, what blocks it, and what cites it. A command query discards many, at most 50 a call, each its own event, and `POST /items/batch` takes `discard` and `restore` verbs. Restore is `{"item": "X-3", "restore": {"note": "..."}}`; many at once is a command on `is: discarded`, the one query term that reads discarded items.
- **The guide says it** beside the item lifecycle, and in guide#goals as the way to clear a goal's copy after moving it.

### What this means for the code

- `packages/hub/src/tracking/state.ts`: the `discarded` and `restored` events, folded into the item's `discarded` state.
- `packages/hub/migrations/0109_discarded.sql`: the table of every item is `item_rows`, and `items` is the view of the ones not discarded, so every read leaves a discarded item out with no condition of its own. Only the store and a lookup by key read `item_rows`.
- `packages/hub/src/tracking/access.ts`: a read of a discarded item's key answers the line (410).
- Discard and restore commit through the one write path (VAN-3007); they stand beside a kind's lifecycle and never move an item's state (VAN-3015).
- `packages/hub/src/tracking/discard.ts`: who may, what blocks it, the dry run with its citations, and restore.
- `packages/hub/src/text/links.ts`: `linksFor` resolves a discarded key to its pointer, a link's `aside`, which every text surface writes after the key.
- Work: VANR-236.

## Consequences

### Benefits

- A copy made by mistake leaves every view, so lists, the goals page, and counts show only what is real.
- Nothing is lost: the history stays, a key still answers, and a restore brings the item back.
- Moving an item between kinds becomes clean: make it in the right kind, then discard the old one with `to` naming the new.

### Costs

- Every read path must leave a discarded item out. The visibility rule carries most of them; queries that do not use it must add the condition.
- One more state an item can be in that is not its lifecycle's.

## Alternatives considered

### Delete the item

Breaks VAN-3006: the history is the record, and links and citations would dangle. Rejected.

### Leave it dropped

The clutter stays forever, in every list and count. Rejected.

### A move between kinds

The right fix for the cause, and a larger change: a kind's lifecycle, labels, and keys differ. Discard clears what a move would leave behind either way. Not chosen now.

### Refuse while a record or a document cites it

Shipped first, and wrong in use. The check read the search index, so a page listing `BR-CFG-001` blocked `CFG-1`, which it never names. And the real citations were history: day pages, a follow-up, and a record that say what moved where. Making a person rewrite history before a discard trades a true record for a tidy list. Replaced by the pointer.

### Admins only

Copies are made by the people who keep the items; making them ask an admin each time leaves the clutter in place. Rejected for owners; admins keep the power too.
