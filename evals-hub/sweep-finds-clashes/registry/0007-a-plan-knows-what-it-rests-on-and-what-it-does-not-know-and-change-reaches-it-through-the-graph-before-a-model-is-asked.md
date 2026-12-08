---
record: VAN-0007
id: adr:01M8ZDGCZMXBYYGB0AFKVCW81K
url: https://hub.example.com/w/vantage/decisions/VAN-0007
title: A plan knows what it rests on and what it does not know, and change reaches it through the graph before a model is asked
status: accepted
category: 0
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:18:06.191Z
related:
  - VAN-0002
  - VAN-0004
  - VAN-3013
  - VAN-3026
  - VAN-3028
  - VAN-3032
  - VAN-3067
  - VAN-3071
  - VAN-3072
  - VAN-3054
  - VAN-3082
  - VAN-3111
  - VAN-5002
inherits:
  - line: VAN-0005
    stance: builds
    edition: program:vantage@28
  - line: VAN-0006
    stance: builds
    edition: program:vantage@28
governs:
  - vantage/vantage box tracking
amended_by:
  - VAN-3128
---

## Context

Vantage holds the work and the knowledge in one graph (VAN-0004): outcomes, parts, order, forecasts, proof, decisions, standards, and the picture. An item links to its decisions and its boxes, and the climb (VAN-3026) lists what an agent reads before it starts. Nothing keeps what an item was approved against. So when a decision, an outcome, or a box changes, no item knows.

The program's own pace shows the cost. Its registry took 163 records in 15 days and its repository about 70 commits a day. An approved item that waits two days sits under about 20 new decisions. An agent that picks it up builds to the item and to rules that have since moved. The only check today is to read everything again, one run per item, and nobody wants to pay for that.

Three more things are missing from the plan itself. A plan cannot say what it does not know yet, so open questions live in a person's head. An item's size is a label nobody checks, and an item can be neither split nor merged. And a plan that worked cannot be started again, which is most of the planning that logistics, installs, finance, and customer work do.

A comparison with Wayfinder, a planning prompt that keeps a map of decision tickets in an issue tracker, showed the same gaps from the other side. It keeps its state as prose and asks the agent to follow its rules. The hub keeps state as events and holds rules at one gate, so the hub can make each of these a fact or a gate, not an instruction.

## Decision

- **A plan has four needs past tracking: footing, unknowns, the right size, and a way to repeat.** Each is built from the links, events, facts, kinds, and jobs the hub has (VAN-0004). None brings a store, a search, or a tool of its own (VAN-5002).
- **Footing.** An approved item keeps what it was approved against, and says so when any of it moves. The fact is read, never stored, the way a doc's ties to code are (VAN-3013) and a proposal's plan is (VAN-3028). VAN-3111 decides the pin and the fact.
- **Unknowns.** A thing a plan cannot answer yet is an unknown, a kind the hub ships beside risk and request. An item waits on an unknown as it waits on any item. An unknown ends in an answer or a decision record. A parent's frontier (what can be decided or built now) and its fog (what is not shaped yet) are read from those links.
- **The right size.** An item's Done-when lines are criteria the hub reads. A criterion becomes a part, and a part a criterion, in one act. Ready has a contract the gate holds. Sizes are checked against real runs.
- **Repeat.** Any plan stamps a copy of itself, and each step of the copy forecasts from that step's own past.
- **Code finds the change. A model judges only the change, once, and the verdict is kept.** The hub runs no model to find what a change touches (VAN-3072): it reads links and versions. A judgment is made first by whoever made the change, who already holds it. What they missed goes to one bounded run for each change, never one for each item, handed only the change and the cards it touches. A verdict is an event that names the versions it judged, so the same versions are never judged twice.
- **Whoever changes the ground says what it shakes.** Before a change to a decision or an outcome saves, the hub shows the open items it touches, and the writer says which still hold.
- **No new channel.** What needs a look is a fact, an insight, or a line on the Desk, like everything else that does. What runs is a job a workspace turns on (VAN-3082).
- **People and agents get the same plan.** Every step an agent takes through the text space is one act on a page (VAN-0002).
- **A part gets its record when it is shaped, and only when it changes a seam** (VAN-3067). This record states the direction. It is not the spec of its parts.

### How it answers the platform questions

1. Who uses it: people on pages and agents through the text space, from one definition.
2. What is already here: the climb, waits-on links, the blocked fact, the queue, proposals and evidence that go stale, shipped kinds, routines, and run records. All are reused.
3. Who acts, with what authority: unchanged. An agent acts for its person (VAN-2009), only the owner approves, and only a person answers an unknown asked of a person.
4. What bounds a mistake: the gate. A run that rechecks may send an item back to be shaped and may never approve one.
5. How it gets there: each part lands as any change to the hub does.
6. How it is proven: tests beside the code, and an eval with a call budget for each job a model runs.
7. How we know it is healthy: the hub counts stale items, verdicts, and verdicts a person overturned.
8. What it costs: finding costs no model call. Judging is one bounded, metered run for each change.
9. How big it must get: the estate's size after its tracker move, about 83,000 items. The read is a join on links, like blocked.
10. Where it is recorded: here, and on the roadmap items this record owes.
11. How it ends: what an item keeps is data on an event. A kind that wants none leaves it out of its contract.

### What this means for the code

- Nothing by itself. Each part names its own code when it is shaped.
- Work: VANR-241 is the outcome, with its parts listed on it. Footing: VANR-242 (the pin and the fact, VAN-3111), VANR-243, VANR-244, VANR-245. Unknowns: VANR-246, VANR-247, VANR-248. The right size: VANR-249, VANR-250, VANR-251, VANR-252. Repeat: VANR-253, VANR-254, VANR-255. Beside them: VANR-256 (a person starts a plan in one act) and VANR-257 (money beside work).

## Consequences

### Benefits

- An agent never builds an item whose ground moved without being told.
- Checking costs nothing until something changes, and then one small run.
- A person sees only the items that need their judgment.
- Planning under fog, sizing, and repeat work use parts the hub already has, so the product grows by views and facts, not by new stores.
- Teams outside software get a plan without building one.

### Costs

- Every approval writes more data, and every change to a record or an outcome does one more read before it saves.
- The fact is only as good as an item's links. An item that links nothing rests on nothing the hub can see.
- A record that holds a spec changes often, and each change marks items stale. Records must hold decisions only for this to stay quiet.
- Four parts add four ideas a person must learn: footing, unknowns, criteria, and stamping.

## Alternatives considered

### An agent reviews the backlog on a clock

A nightly run reads every open item against every new record. It costs a model call for each item whether or not anything changed, it is late by up to a day, and its answer is not kept. Rejected: a clock hides the question of what changed.

### Mark an item stale after it sits for some days

This is what the hub did. Time says nothing about whether the ground moved. A fresh item can be wrong in an hour and an old one can be right for a year. Rejected.

### Keep the plan in a prompt, as Wayfinder does

It needs no hub change. But its rules are sentences an agent may ignore, its map is prose an agent must keep true by hand, and it works one repository at a time. Rejected: the hub can hold each rule at its gate.

### Build each part as its own feature

Unknowns as a new store, templates as a new form, staleness as a new detector with its own list. Rejected: VAN-0004 says a feature is a form or a view of one graph, and four new stores would be four more things to keep in step.
