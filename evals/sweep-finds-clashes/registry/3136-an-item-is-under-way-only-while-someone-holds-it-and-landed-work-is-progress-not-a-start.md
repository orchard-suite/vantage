---
record: VAN-3136
id: adr:01M99QN9YJX5X9A488ATD9NA7G
url: https://hub.example.com/w/vantage/decisions/VAN-3136
title: An item is under way only while someone holds it, and landed work is progress, not a start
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
  at: 2026-12-08T02:27:56.971Z
related:
  - VAN-3080
  - VAN-3024
  - VAN-3061
  - VAN-3027
  - VAN-3070
  - VAN-4001
  - VAN-3010
  - VAN-3079
  - VAN-3057
  - VAN-3015
  - VAN-3063
amends:
  - VAN-3026
  - VAN-3059
  - VAN-3128
  - VAN-3129
  - VAN-5035
governs:
  - vantage/vantage box hub
---

## Context

A board says what is being built. On 2026-12-07 the home hub showed 79 items in progress, and 3 of them had anyone holding them. The work hub showed 1,005 in progress, and 1 of the first 100 had a holder.

Four rules put them there and none takes them out:

- A landed commit that names an item puts it under way (VAN-3026), and from Building a roadmap item can only ship, be reported, or be dropped. 39 of the 79 got there this way, and 25 of those have no line of their Done when met. One went to Building from a commit that changed two lines of two documents.
- A parent is under way when any part has started, so a parent of parts nobody works stays Building too. 19 of the 79.
- A session moves a work item to Doing and ends without finishing it. The hub closes an item whose every line is met (VAN-3128) only for kinds whose state proof moves, so five work items with every line ticked stayed in Doing after their agent quit.
- The Stop hook of VAN-5035 names every landed item still under way at the end of every turn, for the whole session. It cannot tell that the session already answered it in a note, so it asks again each turn.

## Decision

- **Under way means someone holds it.** An item stands in an in-progress state only while a person holds it or a live run claims it (VAN-3080), or while a part of it does. When the last claim ends (finished, released, exited, lost, lapsed, or stopped) and nobody holds it, the hub moves it back to where its work starts: a roadmap item and a milestone to Planned, a work item to Open, an agentic work item to Ready. Each kind draws that move as `work stops`, made by proof. A state that waits only on proof (Reported done, a delivery stage) is finished work and stays, and so is an item whose every line is met and waits on its release. The move back tells nobody: the end of the run already told the owner. A workspace that mirrors a tracker (VAN-3076) is left alone: its tracker holds its items.
- **Whoever starts work takes it.** A move out of where work starts, or out of done, into a state that draws `work stops` makes the mover hold the item: a person holds it, and an agent's run claims it. A send back or an answer takes nothing, and a module's own app takes nothing. A commit from a live run already claims its item for that run (VAN-5035). A work item also draws a finish from Open for its holder, so its owner can close shipped work nobody holds (VAN-3117).
- **Landed work is progress, not a start.** A commit still links as proof, still ticks the lines its `Meets:` names (VAN-3128), and a release still ships what it carries. It no longer puts an item under way by itself. A part done, a box seen, and a commit landed show on the item as how far it got, never as Building.
- **Started work stays found.** VAN-3129's started work is any item whose work began (it was ever under way) with a line open that a commit or a check meets: it stays in its owner's agents' queue, its next turn names them, and released work nobody is on with no line open is an orphan, whether it began or not: shipped work nobody closed is found even when nobody ever started it.
- **Every kind closes when its lines are met.** The hub's finish when every line is met and a release carries every commit applies to every kind that draws a finish move, not only kinds proof moves, and to an open item that never started, so an item whose agent quit after its last tick still closes. An undo of the ticks takes the finish back by the kind's reopen move where it draws no way straight back, and the hub settles the item again.
- **The Stop hook asks once.** It names a landed item only while it is under way, and names each item once per session until a new commit for it lands. A second stop in a turn still passes.

This amends VAN-3026 and VAN-3059: a commit, in any style, is proof and progress, and starts nothing; a closing word still reports the part done. It amends VAN-3128: the finish applies to every kind with a finish move. It amends VAN-3129: started means began, not standing in progress. It amends VAN-5035: the hook asks once per item per landing.

### What this means for the code

- `packages/hub/src/tracking/worked.ts`: `provenClass` reads whether the item is held; `readProof` stops treating a part with landed commits as under way; the met-line finish runs for every kind.
- `packages/hub/kinds/`: the `work stops` proof move on `roadmap-item`, `milestone`, `work-item`, `agentic-work`, `delivery-gated`, and `delivery-expedited`.
- `packages/hub/src/tracking/liveness.ts`: a claim the liveness pass ends works the item out again.
- `packages/hub/src/tracking/take-on.ts` and `write.ts`: whoever starts or reopens an item holds or claims it.
- `packages/hub/src/tracking/undo.ts`: the hub's moves in one write fold into one, taken back by the reopen.
- `packages/hub/src/tracking/notices.ts`, `packages/hub/src/desk/panel.ts`: the move back tells nobody and ships nothing.
- `packages/hub/src/tracking/queue.ts`, `turn.ts`, `facts.ts`: started work read from `began`.
- `packages/mcp/src/landed.ts`, `packages/cli/src/landed.ts`, `scripts/landed-check.sh`: the hook's memory of what it named.
- `packages/hub/src/worker/loop.ts`: the worker's start pass works out again every item in progress that nobody is on (`reworkUnheld`).
- `docs/agent-guide.md` and `docs/spec.md`: what Building means.
- Work: the VANR item filed with this record.

### Verification

Hub tests: a claimed roadmap item is Building and goes back to Planned when its claim ends, keeping its commits and ticks; a commit on an unheld item leaves it Planned; a parent whose parts nobody holds is Planned; a work item in Doing goes back to Open when its run is lost; a work item with every line met and released finishes when its claim ends; started work back in Planned is still in its owner's agents' queue and named as their turn. Plugin tests: the Stop hook names an item once and again only after a new commit. On both deployed hubs: the count of items in progress with no holder falls to none after the worker's start pass.

## Consequences

### Benefits

- The board's Building and Doing columns are what is being worked on now. A person never has to ask whether anyone is on an item.
- An item an agent left keeps its progress and its place in the queue, and says where it stopped.
- The Stop hook stops nagging a session about work it already answered.

### Costs

- Items move more often: every claim that ends moves its item, and the history says so.
- A run with no bridge holds its claim 20 minutes past its last call (VAN-3080), so a quiet agent's item drops back while it thinks, and comes back with its next claim.
- Cycle times that read the first move into progress now count from the first claim.

## Alternatives considered

### A Paused state that commits still drive

A run that ends with lines open moves its item to Paused. Rejected: a commit from someone not working the item still turns Building on, and a session that crashes never ends its run, so its items never pause.

### Clean up by hand and teach the hook to read notes

Rejected: the next commit that names an item puts it back in Building.

### Only a `Work:` or `Meets:` trailer links a commit as proof

Rejected: the commit that sent an item to Building from two lines of documents carried a `Work:` trailer, so this would not have stopped it. Once a commit starts nothing, a mention only shows as landed work.
