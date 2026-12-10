---
record: VAN-2020
id: adr:01M8T42SPF3JVGHJYXA07BWCA7
url: https://hub.example.com/w/vantage/decisions/VAN-2020
title: An agent in a session acts as its person; standing delegations and proposals govern background runs only
status: accepted
category: 2
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T00:57:11.112Z
related:
  - VAN-2009
  - VAN-2016
  - VAN-2018
  - VAN-3010
  - VAN-3022
  - VAN-3024
amends:
  - VAN-2010
  - VAN-3028
  - VAN-3072
governs:
  - vantage/vantage box decisions
amended_by:
  - VAN-3106
---

## Context

A standing delegation (VAN-2010) bounds what an agent may do alone, and a proposal (VAN-3028) is how it asks for the rest. The hub applied both to every call the agent made, so a coding agent that held a delegation was bound by it even in a live conversation with its person. In one day a person's own coding agent was refused sixteen times for editing titles, bodies, and labels the person had asked it to edit, and each refusal told it to file a proposal. The person would then have to leave the conversation, accept a proposal in the hub, and come back to say so.

In a conversation the agent can simply say what it wants to do, and the person tells it to do it. The real brakes already sit in the lifecycle: a move only people make (`people: true`), a record's ruling policy, and, outside Vantage, the infrastructure approval an apply waits on. A second layer of agent proposals in a session adds a round trip and no safety. The hub already tells a session from a background run for journals (VAN-2018), by the run kind a background run sends.

## Decision

- **An agent in a session its person started acts with that person's authority.** That is a coding agent, an office chat assistant, or the hub's ask agent, signed in for the person and sending no background run kind. Its writes pass the same gates the person's would: their workspace role, the lifecycle, and the ruling policy. A move only people make stays refused to it, and the rule act still needs `agents: true` (VAN-2016).
- **A standing delegation binds only a background run:** a run under a delegation or a routine, which says so in its run kind (VAN-2018). There its policy decides what the agent does alone, its scope widens what the agent may reach and what the queue offers (VAN-3010), and an act it does not list is refused with leave to propose. A delegation the same agent holds neither widens nor narrows its sessions.
- **A decision a person makes in a session is recorded at once.** Where they rule the record (they own the workspace, or the policy names them), the agent writes it accepted. Where they do not (a guest), it writes it proposed and it waits on its rulers. A later record amends or supersedes it; nothing waits for more governance. Guarding against an agent writing a decision the person did not make is the agent's instructions' job: write only what the person decided in the conversation.
- **A person may let their chat agents rule where they rule.** With `agents: true` in the ruling policy (VAN-2016), an agent in a session takes the rule act for its person, and settles a conflict between records its person rules (amends VAN-3072), when the person says so in the conversation. History names the agent and the person. A background run still rules only where its delegation also lists `rule`. The home estate turns it on at its estate layer.
- **A proposal is never an agent asking its own person in a session.** It is how a background agent shows intent nobody is there to hear (a program agent's replan, a cleanup a workspace agent noticed), or how a person puts a change before others to accept, such as their manager or a team. An agent may draft a person's proposal for them to read before it goes.

### What this means for the code

- One test in `packages/hub/src/tracking/standing.ts` names the agent a delegation binds: a background run's. The item gate, item reach, the queue, the decision gate, status writing, and policy writing all ask it.
- The guide, the spec, and the `vantage-work` and `decide` skills say a delegation and its proposals are for background runs.
- `packages/hub/src/conflicts/settle.ts` lets an agent settle where the ruling gate lets it rule every side.
- Work: VANR-191.

## Consequences

### Benefits

- A person's conversation with their agent does what they say, with no detour through the hub.
- Proposals and refusals only come from runs nobody is watching, so each one is worth reading.
- One rule tells a session from a background run, for journals, delegations, and proposals alike.

### Costs

- An agent the person runs headless under their own grant, sending no run kind, counts as a session and acts with their full authority. That was already true of an agent with no delegation, and of journals (VAN-2018).
- The guard against invented decisions is the agent's instructions, not the hub.

## Alternatives considered

### Widen each delegation's policy to cover what sessions do

Rejected. It loosens the background runs the policy exists to bound, and every new act in a conversation would need another policy change.

### Keep proposals in sessions and make accepting them quicker

Rejected. Any proposal in a session is a round trip out of the conversation for something the person already said yes to.

### Let the person approve agent proposals from the conversation

Rejected. It is the same round trip with a different button. The conversation is the approval.
