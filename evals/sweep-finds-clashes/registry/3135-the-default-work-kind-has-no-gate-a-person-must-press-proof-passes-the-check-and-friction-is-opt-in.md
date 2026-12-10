---
record: VAN-3135
id: adr:01M99CCM604G77Y8KZAMMA3MZ2
url: https://hub.example.com/w/vantage/decisions/VAN-3135
title: The default work kind has no gate a person must press, proof passes the check, and friction is opt-in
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
  at: 2026-12-07T23:10:58.223Z
related:
  - VAN-3059
  - VAN-3079
  - VAN-5039
  - VAN-5017
  - VAN-3029
amends:
  - VAN-2031
  - VAN-3024
  - VAN-3071
  - VAN-3133
amended_by:
  - VAN-3138
  - VAN-5040
---

## Context

The shipped base for agentic work (VAN-3071) has a check step after the build. Only someone who did not build the item may pass it, and a kind built on the base may not drop that gate. VAN-2031 lets a person pass work their agents built, and lets no agent pass work another agent of the same person held. No checking agent exists. So every item an agent builds lands on its owner's Desk, with the acts Pass, Fail, and Fail the design.

On 2026-12-07 an owner had 24 such cards. One asked him to pass a physics change with none of its five Done when lines ticked and no proof on the card. He said choosing a button was harder than deciding the request, and that he has no good way to test most of this work: the agent that built it knows whether it works.

Outside the hub the same person's agents already work with little friction. An agent verifies its work, lands it, releases it, and fixes forward when it is wrong. A program with one developer has no second person to check, so a rule that needs one can never be met there.

The hub already holds what a proof gate needs. A criterion is ticked with a commit, a check, or a note (VAN-0007). An item holds files. A commit and its green pipeline are proof (VAN-3059). The states after the check already move on proof alone.

Every space gets a task list from its first day (VAN-3133). A task is a thing a person does, with no shaping and no proof. A space has no list from its first day for work an agent builds and ships.

The owner ruled on 2026-12-07.

## Decision

1. **The base work kind has no gate a person must press.** A person plans the work and hands it to an agent. The agent builds it, proves it, and ships it. No move on the way needs a person's press: not the plan's approval, not the check, not the release. What ships and how (a pull request, or straight to production) is the program's own delivery rule, never the kind's.
2. **Proof passes the check.** The move out of Verifying is a proof move. It needs every Done when line ticked with evidence, the commits that carry the work landed, and their pipeline green where the program has one. The builder ticks its own lines. For a change to logic, the agent's word that it built and ran the tests it could is enough. For a change a person sees, the evidence is a picture, attached to the item.
3. **A builder never asks for a check with a line unticked.** The move into Verifying needs every line ticked or marked as waiting on a person.
4. **A line may ask for more.** A line marked `(person)` waits on a person, as today. A line marked for a picture needs one. These are the item's own asks, never a gate of the kind.
5. **Friction is opt-in.** One setting says who checks: proof, a second agent that did not build the item, or a person. Proof is the default. A workspace's admins, or a kind built on the base, turn it up, and may add an approval before the build the same way. A kind built on a kind that adds a gate keeps that gate, as VAN-3071 says of the base.
6. **Every space has a work list on this base from its first day.** A personal space and a team space each get one, so work an agent ships has somewhere to go at once, with no kind to write. It follows the base, so a release reshapes every list at once.
7. **A person judges after it ships.** Shipped work shows to its owner as something to look at, never as something that waits. From there they say what is not right, one row for each thing: a choice of what kind of problem it is, a comment, and one or more files. Each row becomes work an agent takes.
8. **The Desk's side panel is three parts.** What shipped lately, the agents working now, and a timeline of what the person and their agents did, newest first, that can be filtered. It replaces one long list of jobs.

This amends VAN-3071: the check is a proof move on the base, the base carries no approval a person must make, and independence is a level a space turns on. It amends VAN-2031: under the second level, an agent that never held the item passes it, even when it acts for the same person. It amends VAN-3024: review by someone other than the worker is opt-in. It amends VAN-3133: a space gets a work list beside its task list.

## Left open

- Whether the work list replaces the task list in a space or sits beside it. Until ruled, beside: a task is a thing a person does, and work is a thing an agent ships.
- What the hub can check of a picture beyond that one is attached.
- What becomes of items that sit at the check when this ships. The pick: those with every line ticked pass, and the rest go back to an agent to tick.

## Consequences

### Benefits

- A person plans and an agent ships, with nothing to press in between. A program with one developer works.
- The Desk holds decisions only an owner can make. Checks leave it.
- The proof of each line is on the item, so anyone can read why it passed.
- A space that wants a second look turns it on, and says so in its own settings.

### Costs

- A wrong tick ships. The builder grades its own work, and the hub cannot tell a real test from a weak one. The answer is a fix or a rollback, as outside the hub.
- The platform guide's principle that a requester never decides their own approval is departed from further than VAN-2013 and VAN-2031 did. An estate that must keep that line turns the levels up.
- The base's binding gates were a floor every kind kept. Now the floor is whatever a space sets, and a space that sets nothing has none.
- Three accepted records change, and kinds in use move to the new default unless their space turns friction on.

## Alternatives considered

### Keep the person's check and make the card clearer

Rejected. A clear card still asks a person to grade work they cannot test.

### A checking agent by default

Rejected as the default. It costs a second run on every item. It is the second level, for a space that wants it.

### Turn the gates off only in the owner's own spaces

Rejected. A new person or team would meet the gates first and have to learn to turn them off. People opt into friction, never out of it.

### Let a kind drop the gate, and keep the base as it is

Rejected. Every space's first list builds on the base, so the base's default is what people meet.
