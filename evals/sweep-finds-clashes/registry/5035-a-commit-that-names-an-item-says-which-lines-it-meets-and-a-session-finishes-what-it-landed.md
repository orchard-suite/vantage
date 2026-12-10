---
record: VAN-5035
id: adr:01M96XX9RV5JCFDF24BQFE85D1
url: https://hub.example.com/w/vantage/decisions/VAN-5035
title: A commit that names an item says which lines it meets, and a session finishes what it landed
status: accepted
category: 5
decided: 2026-12-06
updated: 2026-12-06
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-07T00:19:27.124Z
related:
  - VAN-3128
  - VAN-3129
  - VAN-5023
  - VAN-3015
  - VAN-3063
  - VAN-4001
  - VAN-3027
  - VAN-3070
  - VAN-3010
  - VAN-3061
amends:
  - VAN-3026
governs:
  - vantage/vantage box hub
amended_by:
  - VAN-3136
---

## Context

VAN-3128 closes an item from its ticked lines, and a commit ticks lines with a `Meets:` trailer. Agents skip optional lines: 436 commits said `Work:` and 73 said `Fixes`. A trailer nobody is made to write will not be written.

Sessions also end with work landed and not finished: on the items left open on 2026-12-06, 17 claims ended because the session closed, and 6 runs wrote a summary and never moved the item.

## Decision

- **The commit rule refuses a commit that names an item and says nothing of its lines.** Where a repository's `vantage.yaml` names a work or a roadmap kind, a commit that names one of its items carries a `Meets:` trailer: the lines it meets (`Meets: SW-12#2`) or `Meets: none`. release-damnit's commit check refuses it at the hook and at landing, and `release-damnit commit --meets` writes it. A commit that names no item is held to the rule that already applies: refused where the repository names a work kind.
- **A session finishes what it landed.** The Vantage plugin's Stop hook reads the items this session's commits named since it started. For each that is still under way with a line open, it stops the turn once and names the item and its open lines: tick what is met, finish, or say in a note what is left and whose turn it is. A second stop in the same turn passes.
- **This amends VAN-3026**: a commit that names an item also says which of its lines it meets.
- **A commit claims for its session.** When a session's commit names an item nobody holds, the hub claims it for that session's run, so no work happens outside a claim and the run's end says where it stands.

### What this means for the code

- release-damnit `internal/commitcheck`: the `Meets:` rule; `commit --meets`.
- `skills` and `hooks` of this plugin: the Stop hook.
- `packages/hub/src/tracking/liveness.ts`, `commits.ts`: a claim for the run whose beat names the commit's repository and head.
- `~/.toolkit/docs/standards/git.md` and the `vantage-work` skill: the trailer.
- Work: VANR-370, VANR-375, and RDR-3 in release-damnit's roadmap.

### Verification

release-damnit tests: a commit naming an item with no `Meets:` is refused, one with `Meets: none` or a line passes. Plugin tests: the Stop hook stops once on an open landed item and passes the second time. Hub tests: a commit from a beating run claims an unheld item for it.

## Consequences

### Benefits

- The evidence for each line is written when the agent knows it, in the commit that did it.
- A session that closes leaves no landed work unexplained.

### Costs

- One more trailer on every commit that names an item.
- The Stop hook costs one read of the hub at the end of a turn that landed work.

## Alternatives considered

### Only the Stop hook

It covers sessions that run the plugin, and not a person's commit or another tool's. Rejected as the only guard.

### Only the commit rule

It covers the lines a commit meets but not the `(live)` checks and notes a session owes after it lands. Rejected as the only guard.
