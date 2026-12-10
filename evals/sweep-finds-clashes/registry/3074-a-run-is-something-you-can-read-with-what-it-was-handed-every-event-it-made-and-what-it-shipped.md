---
record: VAN-3074
id: adr:01M8PM9X968TX9K0J7QR5M6407
url: https://hub.example.com/w/vantage/decisions/VAN-3074
title: A run is something you can read, with what it was handed, every event it made, and what it shipped
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:23:43.650Z
related:
  - VAN-0002
  - VAN-0003
  - VAN-3006
  - VAN-3010
amends:
  - VAN-2009
amended_by:
  - VAN-3131
---

## Context

VAN-2009 made a run one working session of one agent, sent in the `X-Vantage-Run` header. A claim names its run, and a `ran` event holds a run's summary, proof, handoff, and cost. But an item event records only the person and the agent, not the run. Nothing reads work by run, so nobody can see what one session did across items.

Agents now take work in bundles: one session is handed a few items and works them in order. A bundle is a hand-out, not a new thing to track: each item still ships alone. Nothing kept what a session was handed.

On 2026-11-30 the two bundles of the day before could not be found. Their events named the person and no agent. The laptop's device token was made before VAN-2009 added agents to tokens, and nothing gave it one.

## Decision

- **Every item event an agent makes records its run** beside its person and its agent. A person's own act records none.
- **A run is a readable thing at `runs/<run>`, and a scope's runs are listed at `runs/<scope>`.** Both are text first, with a size limit and the call that reads more (VAN-0002). A run answers its agent, machine, and person; when it started and last acted; what it was handed; the items it worked, each with its size, time from first claim to shipped, the release it shipped in, and the proof its `ran` record names; the items it filed; and its events, with claim renewals folded.
- **A run may carry its hand-out**: who handed it out, the words, and the items or the query it named. The hand-out is a field of the run, sent when the run starts or with its first claim. It is not a kind of thing and it ships nothing.
- **The viewer draws runs on a Runs tab** for a workspace and a program: one lane per run over a day or a week, releases as ticks, earlier and later, and a page per run with the runs before and after. A person and an agent read the same answer.
- **A device-flow token always names an agent.** A token from the device flow made before agents existed is given one, named for the machine that signed in.

### What this means for the code

- `packages/hub`: the run on item events, the hand-out on a run, `runs/<run>` and `runs/<scope>` in the text space and the API, the Runs tab, folded renewals in item history, and the repair of old device tokens.
- `packages/mcp`: the bridge sends its hand-out when one is given, and says at the start of a session when its token names no agent.
- Guide: how to hand a run its bundle, and how to read runs.
- Work: VANR-124 (the token repair) and VANR-122 (runs).

## Consequences

### Benefits

- A person sees what each agent session was given, what it did, and what shipped, and steps back and forth through them.
- Sizing, bundling, and testing can be graded per run from what the hub already records.
- Work done by agents is never mistaken for the person's own.

### Costs

- One more column on every item event, and a run table the event fold keeps.
- A run with no hand-out still shows, but only as what it did.

## Alternatives considered

### Make a bundle a kind of item

A bundle would need its own states, and it would duplicate its items' states. A bundle is only what one session was handed, so it belongs on the run.

### Read runs from the forge and the pipelines

Commits and releases show what landed, not what a session was handed, claimed, asked, or filed. The hub already holds those events.
