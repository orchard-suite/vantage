---
record: VAN-5025
id: adr:01M925TQG9BMK22VX0N60FQJN1
url: https://hub.example.com/w/vantage/decisions/VAN-5025
title: The hub's agent is named Sprout, and a sprout is its face and its mark
status: accepted
category: 5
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
  at: 2026-12-05T04:01:39.333Z
related:
  - VAN-3082
  - VAN-5019
  - ORC-0064
  - VAN-2011
amends:
  - ORC-0063
  - VAN-5021
retires:
  - name: the ask agent
    use: Sprout
  - name: "@Ask"
    use: "@Sprout"
---

## Context

VAN-5021 named the hub's agent surface Ask. Ask is a verb, and it says the agent answers. Since ORC-0063 the agent does far more: it works a person's items with them, reads their mail and files for them, and changes things in the hub. It is also the one agent a person meets on every page, so it should be someone, with a face a person learns once.

The suite is an orchard. An orchard starts as sprouts.

## Decision

1. **The hub's agent is named Sprout.** This replaces "It is called Ask" in VAN-5021, and the name Ask wherever a record or an item means that agent. A person writes `@Sprout` in a comment.
2. **A sprout is its face.** Two leaves on a stem, drawn in one colour, clear at the size of a letter. It sits in the chat panel.
3. **The same sprout, small, is its mark.** It shows each place Sprout can be started: the pill, a selection, a notice, an empty spot. No second symbol means the agent.
4. **Its states are drawn, one each:** resting, opened, turned to the thing the person handed it, working, done, and failed.
5. **It never speaks first.** The mark shows where it can help. It does nothing until a person starts it.
6. **It moves only when its state changes.** One short motion, then still. Nothing about it repaints while it rests, and a person who asks their system for less motion gets none.
7. **Everything else VAN-5021 and ORC-0063 say of Ask holds for Sprout.**

### What this means for the code

- `packages/viewer` and `packages/hub/src/web/`: the face, its states, and the mark, with the pill and the panel.
- Work: VANR-52.

## Consequences

### Benefits

- One name and one face for the agent on every page, in every member that shows it.
- A person sees where the agent can help without reading anything.
- The name says nothing about what the agent may do, so it need not change as the agent grows.

### Costs

- A face must be drawn, in each state, and kept good at small sizes.
- A mascot can annoy. Points 5 and 6 are the guard, and they must hold as features are added.
- Older records and pages say Ask. They are found by the names this record retires.

## Alternatives considered

### Keep Ask

Rejected: a verb that undersells an agent that acts, and nothing to draw.

### A plain label: Aside, Aide, Scout

Rejected: a label, not someone. None gives the agent a face.

### An apple's name: Pippin, Russet

Rejected: each draws as an apple, and that mark belongs to another company.

### A bee

It could fly to the thing it changed. Rejected: too busy when small, and a bug is the wrong picture for software.
