---
record: VAN-3116
id: adr:01M917ZA0B9RPQ4DH270CVPCS5
url: https://hub.example.com/w/vantage/decisions/VAN-3116
title: A person's follow-ups are tracked items and their own decisions are records, in their own space
status: accepted
category: 3
decided: 2026-12-04
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T19:19:52.068Z
related:
  - VAN-0008
  - VAN-5015
  - VAN-3103
  - VAN-2025
amends:
  - VAN-3083
---

## Context

VAN-3083 put a journal's companion pages (follow-ups, decisions, projects, people) beside it as plain pages, at the paths the journal contract uses. That kept what a chief of staff kept before Vantage: Markdown files. A follow-ups page is a hand-kept table (I owe, Waiting on, Done). A decisions page is a flat list.

Vantage already has better homes for both. A decision is a decision record, with supersede, rulers, and citations, and a personal workspace can hold a registry like any other. A promise with a person and a date is a tracked item: it has a state, a due date the hub reads, and a history. The pages had none of that: nothing notices a late follow-up, and a personal decision had no record to supersede.

The settle and journal skills send a decision to an estate, a suite, or a program. None of them has a place for a decision a person makes about themselves: how their own agents talk to them, or how their own projects run. A person who leads a department makes both kinds, and most of theirs are about the department.

## Decision

- **A person's own decisions are records in their own space.** A decision about how a person's own agents behave, or about their own projects, is a decision record in a registry in their personal workspace, written with the same record tools as any other. A personal workspace gets its registry the first time one is needed.
- **When it could be either, the agent asks.** A person who may write records in more than one scope, deciding something that could be about themselves or about one of their programs, is asked which before anything is written: for yourself, or for a program, named. An agent never writes a person's decision into a program's registry unless the decision is plainly about that program.
- **The hub ships a follow-up kind.** Its states are open, done, and dropped. Each follow-up says which way it runs (`owe`: the person owes it; `waiting`: someone owes the person), who is on the other side, when it is due, and where it came from (a journal day, a thread, a mail, a meeting). A late one is late by its due date, as the hub reads every due date.
- **A space keeps one Follow-ups kind** (VAN-3103), built on the shipped one, made the first time someone files a follow-up there. A follow-up can be restricted on its own (VAN-2025).
- **The journal reaches both through Vantage's own tools.** The journal contract stays its six tools (VAN-5015). An agent that keeps a journal files a follow-up it hears as an item, links the day's line to it, and writes a personal decision with the record tools. The follow-ups and decisions pages are no longer written.
- **Existing pages move.** A person's follow-ups page becomes items, and their decisions page becomes records, once, by an agent acting for them; the pages are then retired.

### What this means for the code

- `packages/hub/kinds/follow-up.vantage.yaml`, `packages/model/src/schema.ts` (the base kind), and `packages/hub/src/tracking/kinds.ts` (one per space).
- `docs/agent-guide.md` (Journal and Tracked work topics) and `docs/spec.md`.
- The decide skill already files a person's own decision to their personal registry and asks when the scope is not plain (VAN-0008); it needs no change.
- The journal plugin's skills: follow-ups as items, personal decisions as records (JNL).
- Work: VANR items linked to this record.

## Consequences

### Benefits

- A late follow-up shows by itself on the Desk and in a briefing; nobody reads a table to find it.
- A person's decision can be superseded, cited, and found like any other.
- No new tools: the journal uses what every agent already has.

### Costs

- A one-time move of each person's existing pages.
- One more shipped kind to keep.
- An agent asks one more question when a decision's scope is unclear.

## Alternatives considered

### Grow the journal contract

Not taken. The journal contract's six tools are an outside contract (VAN-5015). Items and records already have tools every agent holds.

### Keep the follow-ups page

Not taken. A table cannot be late, cannot be found by due date, and cannot be restricted line by line.

### Let the agent guess the scope of a decision

Not taken. A guess that writes a personal preference into a department's registry binds a department by accident.
