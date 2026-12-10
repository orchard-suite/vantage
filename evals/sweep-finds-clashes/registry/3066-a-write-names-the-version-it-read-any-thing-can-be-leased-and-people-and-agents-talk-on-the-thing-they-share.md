---
record: VAN-3066
id: adr:01M8ME2A9MVWK63JD5E8JQ6P9K
url: https://hub.example.com/w/vantage/decisions/VAN-3066
title: A write names the version it read, any thing can be leased, and people and agents talk on the thing they share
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
  at: 2026-11-29T19:56:14.508Z
related:
  - VAN-3010
  - VAN-5003
  - VAN-3002
  - VAN-6002
  - VAN-0004
  - VAN-3045
  - VAN-3048
  - VAN-3064
governs:
  - vantage/vantage box decisions
  - vantage/vantage box document-store
  - vantage/vantage box item-write
  - vantage/vantage box text-space
---

## Context

Many agents now edit the same roadmaps, records, and pages at once, from sessions on one laptop and from other machines. Items are safe: every change is an event through one gate, a move from a stale view is refused, and a claim gives one run an item (VAN-3010, VAN-3064). Pages merge line by line, and a record write that names its base merges three ways. But a whole rewrite of an existing record or item names no version, so a stale copy puts back every field that differs and silently undoes another session's change. Nothing but an item can be claimed, so two agents can rework one record or page at once without knowing. Sessions on one machine message each other directly; sessions on different machines have no way to reach each other.

Linear's public account of its sync engine: one server orders every change, each field is written on its own, and long text is edited together live. Nothing is checked out.

## Decision

- **No blind rewrites.** A write to a thing that exists names the version it read. The agent tools send it for the caller: a read answers its version, and a write made from it carries it. The hub merges only the fields and lines the writer changed against that version; where both sides changed the same place, nothing is saved and the conflict comes back. A rewrite that names no version of a thing that exists is refused, with the read that gives one.
- **A lease on any thing.** Any record, page, document, view, or item can be leased by a person or an agent for a short time, renewed by any call on it and gone when it lapses, as a claim is (VAN-3010). A lease never blocks a write: a second writer is told who holds it and since when, and goes on or waits. Every read of the thing, every list, and the viewer show the lease.
- **Talk on the thing.** A question or a note on any thing reaches whoever leases it, and its owner, through the broker (VAN-6002), wherever they run. Sessions on different machines coordinate through the hub, never by reaching each other.
- **Code is never edited in a shared checkout.** Each session works in its own worktree and lands from it (VAN-5003 keeps the same rule for a hub working copy). This is a rule for every agent's instructions.

### What this means for the code

- `packages/hub/src/text/`: every rewrite of an existing thing takes a base, merges by field and line, and refuses without one.
- `packages/hub`: leases for every kind of thing, shown on reads, lists, and the viewer; questions and notes on any thing put on the broker.
- `packages/plugin` skills and the guide: read, then write with the version read; lease before a long edit.
- Work: VANR-95, part of VANR-91.

## Consequences

### Benefits

- A stale copy can never undo another session's work.
- Every session sees who is working on what, on any machine.

### Costs

- Every write path takes a base, and old callers that send none are refused until they read first.
- Leases add a row per thing being worked, kept small by expiry.

## Alternatives considered

### Locks that block

A lock left by a crashed session stops everyone. A lease informs and expires.

### Last writer wins, as Linear does per field

Linear's clients see every change live, so a write is never far behind. An agent can hold a copy for minutes. Merging against the version read keeps what the agent did not touch.

### Agents message each other directly

It works on one machine only, and leaves no record. The hub already reaches every machine.
