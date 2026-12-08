---
record: VAN-5037
id: adr:01M974YRP1BCMS7ZPXG1FG0NV4
url: https://hub.example.com/w/vantage/decisions/VAN-5037
title: Diagram quality is the engine's job, fixed in layout, routing, labels, framing, and the linter, not in instructions to agents
status: accepted
category: 5
decided: 2026-11-08
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T02:22:35.197Z
related:
  - VAN-5036
---

## Context

A council judged the diagrams agents made and found them weak: crossing and kinked lines, shared runs, labels that wrapped badly, loops laid out by hand, and views framed too small. Each fault could be met by telling agents to draw more carefully, or by making the engine draw it right. Sorted by cause, about four in five of the faults were the engine's: layout, routing, labels, and framing. Only a few were real choices in one document's content.

## Decision

1. **The engine fixes what it draws.** Layout, line routing, label wrap, legends, and framing are the engine's work. A fault of that kind is fixed in the engine, never by a new instruction to agents.
2. **The linter catches what is left.** Quality checks in the linter flag what an author must fix, so an agent learns it from the check, not from a skill.
3. **Engine work comes first, then a re-render.** A document's own edits are made only for what the engine cannot know.

Shipped in 2.8.0 to 2.8.2: linter quality checks, straight ports, no shared runs, kink straightening, automatic loop layout, an automatic legend, balanced label wrap, and viewer bands.

## Consequences

### Benefits

- Every document gets better at once, including ones no agent touches again.
- Agent instructions stay short, and a rule an agent can forget becomes a rule the engine keeps.

### Costs

- Engine changes move every drawing, so a change needs checking across many documents before it lands.

## Alternatives considered

### Teach agents to draw well in the authoring skill

Rejected. It fixes only new drawings, depends on each agent following it, and grows the skill one rule at a time.

### Fix each document by hand

Rejected. It fixes one document and leaves the cause in place.
