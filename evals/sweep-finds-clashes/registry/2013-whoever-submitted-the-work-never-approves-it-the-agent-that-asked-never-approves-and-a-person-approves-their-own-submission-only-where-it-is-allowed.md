---
record: VAN-2013
id: adr:01M8M47CDD30QF8VEVZQ5RQQ4A
url: https://hub.example.com/w/vantage/decisions/VAN-2013
title: Whoever submitted the work never approves it, the agent that asked never approves, and a person approves their own submission only where it is allowed
status: superseded
category: 2
decided: 2026-11-29
updated: 2026-12-07
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-29T17:04:14.762Z
related:
  - VAN-3015
  - VAN-2009
  - VAN-2010
  - VAN-3059
amends:
  - VAN-3015
governs:
  - vantage/vantage box move-gate
superseded_by: VAN-2031
---

## Context

VAN-3015 said an approval is a move a named role may make, and "the person who asked never makes it". The gate in the hub kept that line: the person who asked for an item could never approve any move on it.

Most items are now asked for by a person and built by an agent acting for them (VAN-2009). The person who asked is then the best judge of whether the agent did what they asked. The old line forced a second person to approve every agent's work, even where that person had no stake in it. What an approval guards against is the one who did the work judging it. The agent that asked for an item would be that judge of its own request, and so would a person approving work they submitted themselves.

The platform guide's principle "Name an approval's approvers where it is asked, and never let the requester decide it" (guide 2026.1127.1340) puts the line at the requester. This record departs from it on purpose: the line that matters is between who submitted the work and who approves it. A person's own submission still waits for someone else unless a configuration that the workspace or the lane owns allows it.

## Decision

- **The agent that asked for an item never approves it.** An item records the agent that asked for it, when an agent did, and no approval move on it is open to that agent.
- **The person who asked may approve an agent's submission** on their item. The submission is the move that brought the item into the state the approval leaves; when an agent made that move, the person who asked may make the approval.
- **A person approves their own submission only where that is allowed.** Where the person who asked also made the submission, the approval is open to them only when the approval move says `self_approve: true` in its lifecycle (the lane's configuration), or the workspace's settings say `approvals.self_approve: true`. Otherwise someone else in the named role approves it.
- **An item nobody has submitted yet is the asker's own.** Until a report-done move or a closing word submits it, an approval on it counts as the asker's own submission (and the asking agent's), so a request is never approved by the one who asked unless self approval is allowed.
- **The approver is always named by the move's role**, as VAN-3015 says. This record changes only who is excluded.
- **Under a standing delegation an agent still never approves** (VAN-2010).

### What this means for the code

- `packages/hub/src/tracking/state.ts`: the item keeps the agent that asked (`askerAgent`, from the created event) and who made the move into its current state (`submittedBy`, the person and the agent).
- `packages/hub/src/tracking/gate.ts`: the approval check reads the three rules above, and a refusal names which one held.
- `packages/model`: `self_approve` on a lifecycle move; workspace settings read `approvals.self_approve`.
- Work: VANR-84.

### Answers to the platform's questions

3. **Who acts, and with what authority?** The approver acts as themself, named by the move's role. An agent acts for its person and can never approve what it asked for.
4. **What bounds a mistake?** The gate, not a prompt: the hub refuses the move.
Every other question is answered by VAN-3015 and VAN-2009, which this record leaves standing.

## Consequences

### Benefits

- A person checks their own agent's work without a second person.
- Approval still never lets the one who did the work judge it, unless a workspace or lane chose that.

### Costs

- Two more facts on every item: the asking agent and the last submitter.
- A workspace that turns on self approval gives up a second pair of eyes there, by its own choice.

## Alternatives considered

### Keep "the person who asked never approves"

Every agent's work would need a second person, which is the cost the owner rejected.

### Let anyone in the role approve, the submitter too

The one who did the work would judge it everywhere, with no way for a workspace to keep a second pair of eyes.
