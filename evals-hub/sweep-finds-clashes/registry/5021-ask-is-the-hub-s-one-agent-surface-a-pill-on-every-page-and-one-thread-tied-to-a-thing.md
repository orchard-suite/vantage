---
record: VAN-5021
id: adr:01M8Z72VRF7X8MPQ41CGJGK7PZ
url: https://hub.example.com/w/vantage/decisions/VAN-5021
title: Ask is the hub's one agent surface, a pill on every page and one thread tied to a thing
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
  at: 2026-12-04T00:25:51.116Z
related:
  - VAN-2011
  - VAN-3065
  - VAN-2020
  - VAN-2009
  - VAN-0002
  - VAN-0005
  - VAN-5002
  - VAN-5017
governs:
  - vantage/vantage box pages
  - vantage/vantage box viewer
amended_by:
  - ORC-0063
  - VAN-5025
  - VAN-5027
---

## Context

VANR-52 plans a chat panel beside any page. VAN-2011 settled its credential and metering, VAN-3065 that an item's panel is the conversation with its run, and VAN-2020 that an agent in a person's session acts with that person's authority. Nothing said where the surface sits, how a person hands it things, or how its work comes back. The hub also has three older ways to send an agent something: Revise under comments, "Hand to an agent" on create, and Steer on a Floor card.

## Decision

- **It is called Ask.**
- **One pill, in the same spot on every hub page**, at the foot of the content. It names the thing the reader is on. Opening it puts the thread in the right slot.
- **What a reader can see, they can hand over.** A selection (a box, a passage, a slide, cards, rows) offers Ask beside Comment and Steer. A tree line, a card, a key chip, a slide, or a file from the desktop drops onto the bar. `@` in the bar names any thing. A sentence in the palette sends to Ask, after the search results. A notice of a broken link, a stale box, or a check problem offers Ask already filled in, and so does an empty space, folder, or diagram.
- **Its work comes back on the thing.** A change is drawn on the page it changed. A thing it made is a card with the hub's one object grammar, kept as a draft in the person's own space until they drag it into a tree. A long ask is a run on the Floor.
- **One kind of conversation.** An ask, a comment thread, an item's notes, and a run's steering are the same thread, tied to a thing (VAN-3065). `@Ask` in a comment answers in that thread. Revise, "Hand to an agent", and the Floor's Steer note become this thread.
- **A thread has a text form and an outline**, read in parts like every other thing (VAN-5002), so an agent outside the hub reads what was asked and done.
- **A version an ask made links to its thread.**
- **Not shown** while presenting, on a guest link, in an embed, or in an export.

### The platform's questions

- Who uses it: people in the browser; agents read threads as text.
- What is already here: the comment and revise flow, runs and the broker, the Desk and the Floor, the palette. Ask reuses each.
- Authority: the agent acts as the person who asked, never past their access (VAN-2020, VAN-2009).
- What bounds a mistake: the same gate and tools any agent uses, a version for every change, and the rule for when a change waits (the record on a person's own ask).
- How it gets there: the repository's landing, with skill evals for the agent's instructions.
- How it is proven: tests on each way in and out, and evals for the ask agent's jobs.
- How we know it is healthy: turns, failures, latency, and spend in the hub's telemetry.
- Cost: one credential per hub, metered per person (VAN-2011).
- Size: every person on a hub, a few threads each a day.
- Where it is recorded: here, and VANR-52.
- How it ends: threads are text and export with the workspace; the pill is one switch.

### What this means for the code

- `packages/hub`: threads as a kind of content, the ask agent behind the provider interface, the ways in and out.
- `packages/viewer` and `packages/hub/src/web/`: the pill, the thread panel, selection and drop targets, cards.
- Work: VANR-52.

## Consequences

### Benefits

- A person never leaves the hub to have an agent change what they are looking at.
- Three older surfaces become one.
- Every way in ends the same way, a chip in one bar, so there is one thing to learn.

### Costs

- The largest piece of interface work the hub has taken on, and it touches every page.
- Drag and drop across the tree, the content, and the thread must work with keys too.
- Folding Revise into threads moves saved revisions and their history.

## Alternatives considered

### A chat page of its own

It would not know what the reader is looking at, and its work would come back as words.

### Keep the right slot for the thread only

The open thing's own parts would have no home while a person talks, most of all a deck's slides.

### Keep Revise and Steer as they are beside Ask

Three ways to say one thing to an agent.
