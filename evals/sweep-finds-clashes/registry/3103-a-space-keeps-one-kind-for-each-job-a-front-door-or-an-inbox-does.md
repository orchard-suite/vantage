---
record: VAN-3103
id: adr:01M8W86Y04KNZYG321H7FH39TS
url: https://hub.example.com/w/vantage/decisions/VAN-3103
title: A space keeps one kind for each job a front door or an inbox does
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T20:47:49.757Z
related:
  - VAN-2015
  - VAN-3015
  - VAN-3025
  - VAN-3029
  - VAN-3032
  - VAN-3085
amends:
  - VAN-3029
---

## Context

A kind builds on a base the hub ships (VAN-3015, VAN-3025). Some bases are a space's front door or inbox: request (the door anyone files at, VAN-3029), risk (the register the program read sorts), insight (where detectors file, VAN-3032), proposal, and goal (the year a weight shares, VAN-3085). A space wants exactly one of each.

Nothing held that. Anyone could add a kind to a space, and nothing asked whether the space already had one for the job. On a real hub, one space got two request kinds three days apart: the first made with the standard set of kinds, the second made for a service catalog by an agent that never saw the first. The catalog's offerings filed to one, the space's front door named the other, and the panel listed both as "Requests". A cleanup fixes that day and leaves the door open for a third.

The front door also named a kind's prefix (`/request/<PREFIX>`), so every link and every offering that sent people there named one kind, and broke or split when a kind was replaced.

A space already names one kind by its role: its work kind (VAN-2015).

## Decision

- **One kind per job.** A space holds at most one kind built on each of request, risk, insight, proposal, and goal, followed through its base chain to the shipped kind. The hub refuses a kind document that would add a second, or turn a kind into one, and names the kind the space already has: add the labels there. Kinds built on work item, roadmap item, the delivery kinds, agentic work, and milestone stay as many as a space needs.
- **The name comes from the job.** Inside its own space, a kind reads by what it is: Requests, Risks, Insights, Proposals, Goals. Outside, it reads with its space's name. Every other kind reads its own name, with its space's name taken off its front.
- **The front door names the space.** `/request/<space>` opens the space's one request kind; `/request/<PREFIX>` still works. A link, an offering, or a module that sends people to file a request names the space, so a kind replaced or renamed breaks nothing.
- **Doubles already on a hub are found, never merged on their own.** A detector raises one setup finding per space that holds two kinds of one job, for its steward to rule on. It ends itself once only one is left.

### What this means for the code

- `packages/hub/src/tracking/register.ts`: the one-per-job rule where a kind is saved.
- `packages/hub/src/web/work-routes.ts`: the front door by space.
- `packages/hub/src/web/shell-panel.ts`: kind names by job.
- `packages/hub/src/insights/detectors/`: the doubles finding.

## Consequences

### Benefits

- A space has one door for each job. An agent that adds a request flow finds the door and adds to it.
- Links to the front door survive a kind being replaced.
- The panel reads by job, with no space name repeated.

### Costs

- A space that truly wants two request queues uses one kind with a label that splits them, or a second space.
- A hub that already holds doubles shows a finding until someone retires one.

## Alternatives considered

### Delete the extra kind and move on

It fixes one space on one day. Nothing stops the next agent from making a third.

### Warn instead of refuse

A warning in a save answer is read by the agent that is already writing the second kind, and it goes on. The refusal names what to do instead.

### Name the slots by hand, like the work kind

A space would name its request kind, its risk kind, and the rest, as it names its work kind. It is more to set and keep true, and the base already says which job a kind does.
