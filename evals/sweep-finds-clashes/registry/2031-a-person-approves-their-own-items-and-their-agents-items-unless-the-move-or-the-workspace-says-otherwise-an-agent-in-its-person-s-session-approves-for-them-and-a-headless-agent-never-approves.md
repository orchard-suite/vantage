---
record: VAN-2031
id: adr:01M995VYFC1A9FP5T557N143XV
url: https://hub.example.com/w/vantage/decisions/VAN-2031
title: A person approves their own items and their agents' items unless the move or the workspace says otherwise, an agent in its person's session approves for them, and a headless agent never approves
status: accepted
category: 2
decided: 2026-12-07
updated: 2026-12-07
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T21:17:00.263Z
related:
  - VAN-2013
  - VAN-3015
  - VAN-3071
  - VAN-5039
  - VAN-2010
  - VAN-3106
amends:
  - VAN-3024
governs:
  - vantage/vantage box move-gate
supersedes: VAN-2013
amended_by:
  - VAN-3135
---

## Context

VAN-2013 let a person approve their own submission only where a move said `self_approve: true` or the workspace said `approvals.self_approve: true`. It never let the agent that asked for an item approve it.

On 2026-12-07 a person asked an agent, in a conversation, to plan a game's first work. The agent filed thirteen items and moved them to Shaping. The agent could not approve them, because it had asked for them. The person could not approve them either: the request counted as their own submission, and the workspace had not turned self approval on. Each item sat on the Desk offering only Decline. The person had already approved the work by telling the agent to do it.

The suite now starts approval with no friction (ORC-2006). This record says how Vantage's gate applies it.

## Decision

- **A person approves their own submission by default.** The approval is open to them unless the move says `self_approve: false` or the workspace's settings say `approvals.self_approve: false`. Either one turns friction up. A move's `true` never overrides a workspace's `false`.
- **The person who asked approves what their agent submitted**, as before.
- **An agent in a session its person started makes the approvals its person could make.** It acts on its person's word in the conversation, so an item it files for them needs no approval card. History names the person and the agent. Where its person could not approve, it cannot either.
- **A headless agent never approves.** A job's agent (VAN-3106) and a background run, under a standing delegation or a routine (VAN-2010), are refused every approval move, so their work waits for a person.
- **A person passes an independent review of work their agents did, and of their own** (VAN-3024, VAN-3071), unless the move or the workspace turns self approval off. No agent passes a review of work that it or another agent of the same person held.
- **The move's role still names the approver**, as VAN-3015 says.

### What this means for the code

- `packages/hub/src/tracking/gate.ts`: `approvalBar` and the independent check follow the rules above. A session agent is an agent with no background run and no job token.
- `packages/hub/src/tracking/access.ts`: the workspace's `approvals.self_approve` is read as on, off, or unset.
- `packages/model`: unset `self_approve` on a move means allowed, and `false` turns it off.
- `packages/hub/src/flow`: a stage with self approval off writes `self_approve: false`.
- Work: VANR-390.

## Consequences

### Benefits

- A person's own work and their agents' work never wait on a second person they did not ask for.
- A conversation counts as the approval. An agent in it files work that is ready to build.

### Costs

- A workspace that needs a second pair of eyes must say so.
- The gate trusts a session agent to carry its person's word. History names the agent, and a reshape undoes a wrong approval.
- A kind that sets `self_approve: true` now carries a line that only repeats the default.

## Alternatives considered

### Keep VAN-2013 and turn self approval on per workspace

Every new workspace would start with friction nobody asked for. The estates read so far turn it on almost everywhere.

### Let every agent approve what its person could

A headless agent has no person in its conversation, so its approval would be its own judgment.

### Start an agent's filed items past Shaping, with no approval move

That would skip what the approval checks: criteria, a size, and unknowns answered. The agent makes the move instead, and the gate checks them.
