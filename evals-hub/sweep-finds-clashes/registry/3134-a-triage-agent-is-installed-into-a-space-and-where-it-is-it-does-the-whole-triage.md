---
record: VAN-3134
id: adr:01M9990DM21PVE43RF81TNNH21
url: https://hub.example.com/w/vantage/decisions/VAN-3134
title: A triage agent is installed into a space, and where it is, it does the whole triage
status: accepted
category: 3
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
  at: 2026-12-07T22:11:52.560Z
related:
  - VAN-3106
  - VAN-3112
  - VAN-3082
amends:
  - VAN-3029
---

## Context

VAN-3029 says an agent under a standing delegation triages requests. A space with no such agent sent every new request to its owner's Desk, bare, with a Triage button that asked the person for an owner, a scope, and a size. Setting those by hand is an edit, not triage. Triage is work: read the request, look into it, find duplicates, size it, and fit it into the roadmap. Decisions may come out of it, and those are a person's.

VAN-3106 makes the install the consent: nothing runs in a space until an admin installs it there.

## Decision

- **A triage agent is a job installed into a space** (VAN-3106). It is never on by default. Its install's trigger is triage: it fires on the space's requests.
- **Either it is installed in a space or it is not.** Where no triage agent is installed and on, nothing of triage shows to anyone there: no Triage button, no "your move: triage", no word of triage on the Desk or the item. A person handles a request as any other item: edits its owner, scope, and size, and accepts it, declines it, marks it a duplicate, or asks the asker.
- **Where it is installed, there are two ways in.** The install triages every new request by itself (the hub sends each request that reaches new to it), or a person sends one: the Triage button, one press, which needs nothing from the person and queues the request for the agent.
- **The request lifecycle gains a state for that wait.** `triaging` (With the triage agent): a request there waits on the agent and on no person. Only the agent moves it on: to triaged, which needs the owner, the scope, and the size; to waiting, to ask the asker; to duplicate; or back to new with a note of what it tried and what it needs, when it cannot work it out. A person may accept, decline, or mark a duplicate straight from new, so a space without the agent never needs triaged.
- **The kind language says it.** A move marked `job: triage` is offered only where the space has a triage agent installed and on, and the hub refuses it elsewhere. A built-in role `job` names the agent of a job installed in the item's space; a person never holds it.
- **The triage is the agent's whole job.** It reads the request and the code, records, and roadmap it touches; finds and links duplicates; asks the asker when it is unclear; sets the scope, the owner, and the size, with why in a note; and fits the request into the roadmap: the item it widens or the new item it becomes, its place in the order, what it waits on, linked came-from.
- **A person sees only a decision.** Accepting into the roadmap where the install keeps that for a person (its `acts` is suggest), a ruling the request raised, or a choice between ways. The agent puts its pick on that move as a suggestion with its analysis, and the card shows it filled in: one card, one press.
- **When the agent leaves, its requests come back.** Turning the install off or removing it moves each request still with it back to new, with a note.

### What this means for the code

- `packages/hub/kinds/request.vantage.yaml`: the `triaging` state and its moves.
- `packages/model`: `job:` on a move, and the `job` role.
- `packages/hub/src/tracking`: the gate, the next turn, and what waits on a person read whether the space has the triage agent.
- `packages/hub/src/jobs`: the triage trigger, sending new requests when it triages by itself, and the hand back.
- Work: VANR-391.

## Consequences

### Benefits

- Nobody sets a size or a scope to make a button work.
- A space without the agent shows no half feature.
- What reaches a person is a decision with the agent's pick.

### Costs

- The shipped request kind changes: a kind built on it gains the new state and moves.
- The gate and the Desk read a space's installs for request moves.
- Each triage is a metered run.

## Alternatives considered

### Triage on by default in every space that takes requests

No setup, but it clashes with the install as the consent (VAN-3106), and spend would start everywhere at once.

### The person's Triage press makes the triage move

The press would need the owner, the scope, and the size from the person, which is the edit this decision takes away.

### Hold the request with the agent without a state

The wait would be worked out from runs, invisible in the item's history and in lists. A state says it where everyone reads state.
