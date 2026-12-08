---
record: VAN-2032
id: adr:01M99TT8JANZ9GAVDK6T94SPBW
url: https://hub.example.com/w/vantage/decisions/VAN-2032
title: An agent in its person's session ticks that person's lines, on their word
status: superseded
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
  at: 2026-12-08T03:23:05.158Z
related:
  - VAN-2031
  - VAN-3135
  - VAN-0007
amends:
  - VAN-3128
superseded_by: VAN-3138
---

## Context

VAN-3128 made a `(person)` line on an item's Done when met only by a tick from that person, or the item's owner when it names nobody. The hub refuses every agent that ticks one.

VAN-2031 already lets an agent in a session its person started make the approvals its person could make, on its person's word in the conversation. A headless agent makes none.

On 2026-12-07 an agent tried to tick a person line that asked the owner to approve an Orrery run. The run had been approved and had finished hours before, and the agent had read that from the run itself. The hub refused, so the line stayed open and kept asking the owner for an act already done. The owner said this is friction: when a person tells their agent to do this, the agent acting for them should be able to.

The owner ruled on 2026-12-07.

## Decision

1. **An agent in its person's session ticks that person's lines.** It ticks a `(person)` line its person could tick: one that names them, or one that names nobody on an item they own. It does so on its person's word in the conversation, as VAN-2031 lets it approve for them.
2. **A headless agent never ticks a person line.** A job's agent and a background run under a standing delegation or a routine are refused, as they are refused every approval (VAN-2031).
3. **A tick keeps its evidence and names both.** The tick still carries one piece of evidence. Its history names the person it acted for and the agent that made it.
4. **A space may turn it off.** Where a workspace turns self approval off (`approvals.self_approve: false`), an agent ticks no person line there either, so friction stays opt-in as VAN-3135 says.

This amends VAN-3128: a person line is met by its person's tick, made by them or by their agent in a session they started.

### What this means for the code

- `packages/hub/src/tracking/tick.ts`: `mayTick` lets a session agent tick a person line its person could tick, and keeps refusing a headless agent. It reads a session agent the way `gate.ts` does for approvals.
- `docs/agent-guide.md` and the `vantage-work` skill: an agent ticks a person line only on its person's word.

### Verification

Tests beside the code: a session agent ticks its person's line; a session agent is refused a line that names another person; a headless agent is refused; a workspace with self approval off refuses the agent; the tick's history names the person and the agent.

## Consequences

### Benefits

- A person who tells their agent "that is done, tick it" is not sent to the hub to press it.
- The rule for ticks matches the rule for approvals, so there is one idea to learn.

### Costs

- An agent can now close a line meant to show that a person looked. Its history says the agent did it, on whose word.
- A session agent that misreads its person could tick a line they did not mean. The tick can be taken back.

## Alternatives considered

### Keep person lines for people's own hands

Rejected. It keeps the friction the owner named, and it is stricter than approvals, which a session agent already makes.

### Let any agent tick a person line with evidence

Rejected. A headless agent has no person's word to act on, and VAN-2031 keeps it from every approval.
