---
record: VAN-3138
id: adr:01M99ZT0A1ERYQ7N30DPT3GP0R
url: https://hub.example.com/w/vantage/decisions/VAN-3138
title: A person decides by answering and never ticks; a Done when line is met by proof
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
  at: 2026-12-08T04:50:19.578Z
related:
  - VAN-3137
  - VAN-2031
  - VAN-5040
  - VAN-0007
amends:
  - VAN-3128
  - VAN-3129
  - VAN-3135
supersedes: VAN-2032
---

## Context

VAN-3128 gave a Done when line a mark that says how it is met. A line that starts `(person)` is met only by a tick from the person it names, or the item's owner. The hub refuses an agent's tick of it. VAN-3135 point 4 kept the mark when it took every other gate a person must press out of the base kind.

Agents use the mark to park what waits on a person. On 2026-12-07 four such lines were open on the owner's items. None asked him to judge work. Two asked for a ruling he had already made and that was already a record (VAN-3137). One asked him to approve an Orrery run that he had approved and that had applied hours before. One asked for an answer on another item that had already shipped. Each line stayed open because the hub cannot know that the decision was made somewhere else. So a person decides once, and then is asked to tick.

The toolkit's own instructions told agents to do this: stop for something the person must approve, and name them in a `(person)` line.

VAN-2032 answered the same finding by letting an agent in its person's session tick the line on their word. That keeps the tick. It only moves who presses it, and the line still waits until someone remembers.

The owner said a person decides and manages their agents, and never marks their work complete. Every kind of thing a person line stood for already has a home:

- A decision is a question on the item (VAN-3137). The answer is the act.
- An approval in another system is a wait on that run (VANR-380). The run's end is the act.
- A judgment of the result comes after it ships, as feedback rows (VAN-3135 point 7).
- A space that wants a person to check every item turns that level on (VAN-3135 point 5).

The owner ruled on 2026-12-07.

## Decision

1. **A Done when line is met only by proof.** A commit, a check, a note with its evidence, or a picture. Every line is one an agent can meet. No line waits on a person's tick, and the hub never asks a person to tick one.
2. **The `(person)` mark retires.** The hub refuses a body that adds a `(person)` line, and the refusal names where the ask goes instead: a question, a wait on a run, or the space's check level.
3. **What waits on a person is asked, never listed.** A decision is a question on the item (VAN-3137). An approval in another system is a wait on its run (VANR-380). The item's next turn is the person a question asks, never a line.
4. **An open person line closes from the fact that settled it.** Where a record, a run, or an answer already settled it, the line closes with that fact as its evidence. Where nothing did, it becomes a question to the person it named, and the line leaves the Done when.
5. **This supersedes VAN-2032.** With no person line, there is nothing for an agent to tick for its person.

This amends VAN-3128: a line is met by a commit, a check, or a picture, and `(person)` is no longer a mark. It amends VAN-3135 point 4: a line may ask for a picture; what needs a person is asked as a question. It amends VAN-3129: an open person line is no longer a next turn.

### What this means for the code

- `packages/hub/src/tracking/criteria.ts` and `tick.ts`: `(person)` is no longer a mark; a write that adds one is refused with the three places to ask; `mayTick` loses its person branch.
- `packages/hub/src/tracking/facts.ts` and the run's `left` answer: a person's turn comes from an open question or a run wait, never a line.
- A one-time pass over every open item: each open `(person)` line closes from the fact that settled it, or becomes a question.
- `docs/agent-guide.md`, `docs/spec.md`, and the `vantage-work` skill: the mark is gone; they teach the question and the run wait.
- Work: VANR-400.

### Verification

Tests beside the code: a write that adds a `(person)` line is refused and names the question, the run wait, and the check level; an item's next turn is the person a question asks; the pass closes a line whose run succeeded, and turns a line nothing settled into a question that keeps its words. Live: no open item on the home hub has a `(person)` line, and the owner's Desk shows no line to tick.

## Consequences

### Benefits

- A person makes each decision once, where it is asked, and the work goes on from that answer.
- No line stays open after its decision was made somewhere else.
- One way to ask a person, the question, so the Desk shows every wait in the same form.
- Every Done when line is one an agent can meet, so the hub can finish every item on its own.

### Costs

- Every open person line needs the one-time pass, and a line turned into a question asks its person again.
- A program that wants a person's sign-off on one item, and not on the whole space, has to ask it as a question before the build, since a line can no longer hold it.
- The guide, the spec, the skill, and the toolkit's instructions all change in the same pass.

## Alternatives considered

### Let an agent in its person's session tick the line (VAN-2032)

Rejected: the person still has to say so, and a line whose decision was made elsewhere still waits until someone remembers it.

### Let the hub tick a person line when a linked record, run, or answer settles it, and keep the mark

Rejected: it keeps two ways to ask a person, a line and a question, and a line with no link still waits on a tick.

### Keep the mark only for judgments, such as how a screen looks

Rejected: a judgment comes after the work ships, as feedback rows (VAN-3135 point 7), and a space that wants it before turns on the person check level.
