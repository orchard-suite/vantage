---
record: VAN-5033
id: adr:01M94J4NT07FVGVDSZ7CFEP64G
url: https://hub.example.com/w/vantage/decisions/VAN-5033
title: Sprout's engine runs in its own deployment, with slots, a fair queue, and a limit on every turn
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
  at: 2026-12-06T02:15:17.050Z
related:
  - ORC-0063
  - ORC-0066
  - VAN-2011
  - VAN-5027
---

## Context

ORC-0063 point 7 runs Sprout on Claude Code inside the hub. As built, each running conversation is its own process in a web pod.

- One process measured 250 MB for a one-word turn. The engine's maker says to plan 1 GiB and one CPU for each session. A web pod's whole limit is 1 GiB.
- Nothing caps how many sessions start. Each stays warm for ten minutes after a turn.
- A pod that runs out of memory takes page serving down with it.
- Hourly scheduled prompts (ORC-0066) would all start on the hour.
- A person's limit is checked only when a turn starts. No turn has a limit on its steps or its cost. Limits are counted in tokens, and one runaway turn can use up the organization's.
- A pod that dies in a turn leaves its message taken and never picked up. Every deploy cuts every running turn. A pod that lost its lease could keep writing.
- The model's cache lasts five minutes, and a session stays warm for ten.
- Nobody can see how many sessions run, how long the queue is, or how long the first word takes.

## Decision

1. **The engine has its own deployment in the hub's chart.** It is the hub's image, run as engine pods. Web pods run no session. It is still Claude Code inside the hub with no sandbox, as ORC-0063 point 7 says.
2. **An engine pod has a fixed number of slots,** sized from what a session needs. A turn takes a slot. With none free it waits in a queue, and the person sees that it waits.
3. **The queue is fair across people.** One person's many turns never hold back another person's first.
4. **A person runs a set number of sessions at once.** The number is a setting.
5. **A person at the keyboard goes ahead of a scheduled prompt.** A repeating prompt runs at a minute the hub picks inside its period, so they do not all start together.
6. **Every turn has a step limit and a cost limit.** A turn that reaches one ends cleanly and says what it did. Limits for a person and for the organization are counted in money. A person's limit is reached before they can use up the organization's.
7. **A turn outlives its pod.** A pod that stops hands its turns over or finishes them first. A turn whose pod died is taken up by another from the kept transcript. A pod that lost its lease cannot write.
8. **A warm session keeps its cache.** The time a session stays warm and the life of the model's cache are set together.
9. **The engine is watched.** Sessions running, slots free, the queue's depth and wait, the time to the first word, turns cut short, and spend for each person.

### What this means for the code

- `deploy/helm/vantage`: the engine's deployment, its slots, and its limits.
- `packages/hub/src/sprout`: slots, the queue, handing a turn over, a fenced lease, limits on a turn, and the gauges.
- `packages/hub/src/revise/limits.ts`: limits in money.
- Work: the items this record links.

## Consequences

### Benefits

- A burst of chats cannot take the hub's pages down.
- The most a turn can cost is known before it starts.
- A deploy no longer loses anyone's turn.
- Operators can see the engine's load and its wait.

### Costs

- One more deployment to size, watch, and pay for.
- At a busy time a person waits for a slot.
- A turn can end at its limit with the job half done.

## Alternatives considered

### Keep sessions in the web pods and raise their memory

Rejected: page serving and sessions would still fail together, and nothing would cap the count.

### A sandbox for each conversation

Rejected by ORC-0063: a chat would wait for a sandbox to start.

### The model's plain API with a loop of the hub's own

One reviewer's pick: no process for each conversation. Rejected: ORC-0063 chose one engine for the suite, and the hub would build conversation memory and compaction again.
