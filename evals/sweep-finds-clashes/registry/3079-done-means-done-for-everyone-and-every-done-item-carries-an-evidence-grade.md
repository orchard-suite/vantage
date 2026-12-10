---
record: VAN-3079
id: adr:01M8QHV65ZZ3F74M4KBT7TD3TG
url: https://hub.example.com/w/vantage/decisions/VAN-3079
title: Done means done for everyone, and every done item carries an evidence grade
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-12-01T01:35:00.372Z
related:
  - VAN-3009
  - VAN-3063
  - VAN-3038
  - VAN-3057
  - VAN-3058
  - VAN-3059
  - VAN-3071
  - VAN-3006
  - VAN-3036
amends:
  - VAN-3009
  - VAN-3063
---

## Context

VAN-3009 reads status from proof and lets a person only report an item done when no machine proof exists. VAN-3063 lets a lifecycle allow people to move an item to done by attestation. The shipped roadmap item and milestone never took that path: their `reported` state is in progress, and only proof moves it on.

In use that went wrong. A program whose slices are answered by play, not by a commit, reported two slices done. Neither named any proof, so no proof could ever come. They sat in the Doing lane for six days under a "proof 6d" line that read as if proof were on its way. A done item that looks unfinished misleads as much as an unfinished item marked done.

Vantage is for every kind of team, not only software. A finance team runs its work by hand, with no repository, no pipeline, and no connector. Its best evidence is a person: the one who did the work, and a second person who checked it. A model that ranks a person's word below a machine's, and keeps it out of Done, has no honest way to finish their work.

The board also hides how sure anyone is. A work item a person finished shows as finished "by proof" on the roadmap, because only an attested date marked anything as a person's word.

## Decision

- **Done means done, for everyone.** A person or an agent who finishes work moves it to a done state, where the lifecycle lets them. Flow, forecasts, and the board count it from that day. A state that only waits for a machine to confirm finished work is a done state, not an in-progress one.
- **The shipped roadmap item and milestone change.** Their `reported` state (Reported done) moves to the done class. Proof still moves an item on from there to Shipped. Real steps in a delivery path (delivery, test, shipping, releasing) stay in progress: they are work still under way, not a wait for confirmation.
- **Every done item carries an evidence grade**, worked out from the move that made it done and shown on every surface:
  - **Proven**: the hub moved it on evidence a machine read (a commit and its release, a pipeline, a connector, a check, or parts that are all proven).
  - **Approved**: a person made it done through an approval move (`approval: true`), so a second person checked it.
  - **Attested**: a person or an agent made it done on their own word, or a tracker closed its ticket.
- **A parent is graded by its proof.** A roadmap item or milestone made done by its parts takes the weakest grade among them: one attested part makes it attested.
- **The program sets the bar, not each report.** A kind's lifecycle already says who may make each move into done (VAN-3063). A finance kind lets people approve; a software kind lets only proof ship. Nobody picks a grade when they move an item.
- **A state with proof moves out of it can still be certified.** An item done by attestation in such a state moves on when its named proof lands, and its grade rises to proven. When it names proof that has not landed, it shows "awaits proof". When it names none, it is attested and nothing more will come.
- **Missing proof is a fact, not a timer.** A new worked-out fact, `unproven` (VAN-3071's facts), finds done items that wait on named proof that has not landed. It is a filter, a chip, an outline part, and a part of the program read, so a person sees it as work to check.
- **The grade is history.** A move into done carries its grade on the `moved` event (VAN-3006), and the fold keeps it on the item. A move made before grades existed is graded from who made it: the hub's own move is proven, anything else attested.
- **A state whose class changes restates its items.** When a kind (or a shipped base) changes a state's class, each item in it gets a `restated` event with the new class, keeping when it reached the state. This holds for any kind save and for the shipped bases at startup.

This amends VAN-3009: a person's report of done is done, with its grade, and machine proof certifies it. It amends VAN-3063: the attested mark is one grade of three, set by the move, not by whether a date was given.

### What this means for the code

- `packages/hub/kinds/roadmap-item.vantage.yaml` and `milestone.vantage.yaml`: `reported` in the done class.
- `packages/hub/src/tracking/state.ts`: a `grade` on a done item, from the `moved` event's `grade`; `store.ts` and a migration keep it on the row.
- `packages/hub/src/tracking/write.ts`, `work.ts`, `proposal-accept.ts`, `worked.ts`, `commits.ts`, `insights/insight.ts`: each move into done names its grade.
- `packages/hub/src/tracking/worked.ts`: proof moves an attested done item on to a proven done state.
- `packages/hub/src/tracking/register.ts`: a class change restates the items in that state.
- `packages/hub/src/tracking/facts.ts` and the program read: the `unproven` fact.
- `packages/layout`, `packages/render`, `packages/viewer`, `packages/hub/src/text`: the grade on cards, sheets, the timeline, and item text.
- Work: VANR-140.

### Verification

Tests beside the code: an item reported done stands in Done, attested; its proof landing moves it to Shipped, proven; an approval into done is approved; a parent with an attested part is attested; a kind whose state changes class restates its items and keeps their dates; `unproven` finds an attested item with proof named and not landed, and not one with none named. The board is looked at on a running hub.

## Consequences

### Benefits

- One model fits a finance team that works by hand, a software team proven by machines, and agents in between.
- The Done lane holds what is finished the day it finishes, so Doing shows only work under way.
- Every done item says how sure we are, and a reader can filter for the ones still waiting on proof.
- A dead end goes away: an item with no proof named is honestly done on someone's word.

### Costs

- Done now includes items on a person's word. A reader who wants only proven work filters by grade.
- Forecasts count reported items as finished from the day they were reported, not when proof landed.
- Every surface that shows done learns the grade; the roadmap's `endedBy` gains `approved`.
- A restate event lands on every item in `reported` the first time the hub starts with this change.

## Alternatives considered

### Keep reported done in progress, and fix only the card's words

The card would stop saying "proof 6d", but finished work would still sit in Doing forever when no proof is named, and a team with no machines could never finish a roadmap item without splitting it into parts.

### A separate Reported lane on the board

A lane is a view, and the API, forecasts, and agents never see it (VAN-3043). Flow would still count the work as open.

### Each report names its proof or says why there is none

It puts the bar on each person, every time, and lets two items of the same kind be held to different bars. The kind's lifecycle already says who may make each move.

### Expire reported items after some days

A time window hides the symptom. It says nothing about whether the work is finished, and it picks a number nobody can defend.
