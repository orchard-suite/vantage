---
record: VAN-5024
id: adr:01M917DWR2NP5EM21BZ2XDES19
url: https://hub.example.com/w/vantage/decisions/VAN-5024
title: The Desk ranks what waits by how much work it moves, approvals first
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
  at: 2026-12-04T19:10:21.433Z
related:
  - VAN-0007
  - VAN-3030
  - VAN-3080
  - VAN-0006
amends:
  - VAN-5017
governs:
  - vantage/vantage box pages
amended_by:
  - VAN-5039
---

## Context

The Desk is where a person lands in Vantage and where they spend most of their time (VAN-5017). It listed what waits on them in a fixed order: Decide, Approve, Answer, Check. Inside each group, the newest came first.

That order puts the least urgent thing first. An approval from another system, such as an Orrery self-service action, often holds up an agent that is mid-run, or another team. A question from an agent holds up work in flight. A proposed record can usually wait a day. A shipped item that nobody marked done can wait longer.

The rows also hid what state the work was in. Every row showed the same half-filled ring, which reads as "in progress". When an agent asked its question and then let go of the item, the row named the hub as the asker. The person could not tell that nothing was working on it. The hub already knows which items each one frees (VAN-0007), each item's horizon or priority, the milestones items move toward (VAN-3030), and whether an agent's run is live (VAN-3080). The Desk used none of it.

Two directions were mocked up: a ranked list with each row's state and reason, and a single "do this next" card above three lanes. The owner chose the ranked list, with the second direction's chain of what an answer frees shown on the selected row.

## Decision

- **The Desk's groups run Approve, Answer, Decide, Review.** Approvals from other systems lead the Approve group, before moves and plan changes the hub holds. A person aims to keep approvals at zero.
- **Inside each group, the row that moves the most work comes first.** A row's weight is the item itself plus every open item it frees, at any depth along waits-on links, each counted by how urgent it is: the Now horizon or a high or critical priority counts most, then Next or medium, then Later or low. A proposed record weighs the open items that link it as their decision. Ties go to the nearest milestone date among those items, then to the row that has waited longest.
- **A row says why it sits where it does.** It shows how many items it frees, the most urgent horizon among them, and the nearest milestone with its days left. The selected row's stage shows the same as three numbers, and below them the chain: what the answer frees, then what that frees, up to the milestone.
- **A question row names the agent that asked it, and says whether that agent still works.** An agent that holds the item with a live run reads "needs your answer". An agent that asked and let go, or whose run ended, reads "stopped", with the first words of its question, so the person sees what is stuck without opening it. Each state has its own mark; none of them shows work in progress.
- **Review folds its tail.** Rows that free nothing, past the first few, fold into one line that says how many and that nothing waits on them.

The weights are read from links and labels the hub already keeps, and never stored.

### What this means for the code

- `packages/hub/src/desk/`: the queue's lane order and ranking, and a read of each row's weight in one batch.
- `packages/hub/src/web/`: the queue's rows, groups, and fold, and the stage's reason and chain.
- Work: VANR-278.

## Consequences

### Benefits

- The first row is the one that frees the most work, so a person who acts top down unblocks agents and other teams first.
- A stalled agent is visible as stalled, with what it asked, instead of looking busy.
- Each row explains its place, so a person can trust the order or skip a row on purpose.

### Costs

- The Desk reads the waits-on links of every row each time it loads, which adds a query to the Desk's batch.
- A kind with no horizon or priority label weighs all its items the same, so its rows rank only by what they free.
- People used to Decide first learn a new order.

## Alternatives considered

### One "do this next" card above three lanes

It makes the single best act plain and works well when little waits. With many rows it hides the rest behind one pick. Its chain of what an answer frees is kept, on the selected row's stage.

### Keep the lane order and add a priority sort only

It leaves decisions above approvals that hold up running agents and other teams, which is the problem.

### Let each person set their own order

A knob that hides the symptom. The order follows from what blocks work, which is the same for everyone.
