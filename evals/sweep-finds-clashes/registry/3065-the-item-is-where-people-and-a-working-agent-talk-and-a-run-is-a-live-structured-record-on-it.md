---
record: VAN-3065
id: adr:01M8M70VE9QRDW06V4Y8B0KXHX
url: https://hub.example.com/w/vantage/decisions/VAN-3065
title: The item is where people and a working agent talk, and a run is a live, structured record on it
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-11-29
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T17:53:06.499Z
related:
  - VAN-3010
  - VAN-3054
  - VAN-6002
  - VAN-6001
  - VAN-3064
  - VAN-2011
  - VAN-3006
amended_by:
  - VAN-3137
---

## Context

Agents now pick up planned work from Vantage, and a runtime such as Graft works an item a routine hands it. The item already carries notes with mentions, files, holds, claims, a question as a waiting state, and one run record when a run ends: a summary, proof, a handoff note, time, and cost (VAN-3010). A runtime that wants to say more writes notes, so progress, tests, commits, and screenshots end up as free text at the bottom of the item. A person who wants to steer a run that already started can only write a note the agent reads on its next look. An agent that needs a choice asks in prose, and a failed run looks like any other note.

The suite already defines the run record every member writes, with Graft's as the reference (ORC-4007).

## Decision

- **A run is a thing on the item, live.** It starts with an event naming its runtime, agent, stage, lane, round, and trigger. Each step adds an event: its name, its status, and its links. It ends with its outcome (done, failed, waiting, aborted, or out of budget), its commits, pull requests, pipelines, and tests, its evidence for each acceptance criterion with files such as screenshots, and its cost and tokens. The shape is one for every runtime and follows the suite's run record (ORC-4007); Vantage holds no field for one runtime. The run record of VAN-3010 becomes the run's end.
- **People see it where they work.** The item page has a runs panel: the live run, step by step, and every earlier round folded below it. A board card shows a working run's stage and step.
- **A note can go to the run.** A person writes a note, with files and pictures, to the run working the item. It lands on the item as any note does, and it goes onto the broker for the runtime (VAN-6002), which hands it to the live session. With no run working, it waits for the next round.
- **An agent asks with choices.** A question may carry options. A person answers with one, or with words and files, on the item or from the notice Dispatch sends (VAN-6001). The answer resumes the run, or starts the next round.
- **A failed run asks for a person.** Its end says whether trying again can help (ORC-4007). The item shows it needs someone, with retry, refine (a note, then retry), and withdraw. Each is an event and goes onto the broker.
- **The chat panel is this conversation.** On an item's page, the panel of VANR-52 talks to the run working it; there is one conversation model, not two.
- **An agent reads it as text.** The item's runs, steps, notes, and answers read in parts with size limits, like every other read (VAN-0002).

### What this means for the code

- `packages/hub/src/tracking/state.ts`: run started, run stepped, and run ended events; options on a question and an answer that picks one; a note's addressee.
- `packages/hub/src/tracking/`: the verbs for runs and answers through the one gate; run and note events onto the broker.
- `packages/hub/src/web/` and `packages/viewer`: the runs panel, the card's live step, choices on a question, and retry, refine, and withdraw.
- `docs/agent-guide.md`: how a runtime reports a run and receives a note.
- Work: one VANR item, and Graft's part on the suite roadmap.

## Consequences

### Benefits

- A person sees what an agent is doing, and why it stopped, without reading prose.
- A person steers a run while it works, with words and pictures, from the item.
- Every runtime reports the same way, so a second runtime needs no change to Vantage.

### Costs

- A runtime must report steps as it goes; one that reports only at the end shows only the end.
- A note to a live run reaches the agent only as fast as the broker and the runtime deliver it.

## Alternatives considered

### Keep progress in notes

No board, query, or report can read prose, and every runtime writes it differently.

### Fields for Graft on the item

Vantage would hold one member's shape, and the next runtime would need its own.

### A separate chat beside the item

Two places to tell an agent something, and one of them goes unread.
