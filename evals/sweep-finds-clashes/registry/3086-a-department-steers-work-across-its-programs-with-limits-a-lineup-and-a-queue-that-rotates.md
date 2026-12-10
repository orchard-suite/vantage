---
record: VAN-3086
id: adr:01M8SEQFB6K8QE0870K06ADPPJ
url: https://hub.example.com/w/vantage/decisions/VAN-3086
title: A department steers work across its programs with limits, a lineup, and a queue that rotates
status: accepted
category: 3
decided: 2026-12-01
updated: 2026-12-01
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T18:43:59.970Z
related:
  - VAN-3010
  - VAN-3024
  - VAN-3061
  - VAN-3043
  - VAN-3068
  - VAN-2016
  - VAN-0003
amends:
  - VAN-3061
  - VAN-3068
governs:
  - vantage/vantage box item-read
---

## Context

A department runs many programs with few people. Ten programs sit under one department scope, each with its own workspace and roadmap kind, joined upward by part-of. Three people and their agents work on every program. The queue (VAN-3010) offers delegated work oldest first, so the program that filed most floods it. Ordering by one strict priority starves the programs at the bottom. A kind's own rank (VAN-3061) orders one kind only, and a list across kinds sorts by updated, so nobody can say "feature A of program 2, then feature C of program 1".

The department head needs three controls that change apart: goals say why (already a top roadmap kind whose parts are the programs' roadmap kinds), limits say how much, and a lineup says what is next.

## Decision

- **Steering is text at `steering`, per scope.** A scope that steers names, for each program under it, a cap (most items in progress at once), a floor (at least this many moving while it has ready work), and an optional target share of the department's work this month. A default for every program sits beside each program's own. It also names `quiet_days`: a program untouched that long is flagged. Steering is not in the scope tree, which a catalog may own and only an admin changes; it is not per kind, because a program spans kinds. The scope's steward, a steward above it, or an admin changes it, the way a scope's ruling policy is changed (VAN-2016). An agent under a standing delegation never changes it.
- **A program is every `program` scope beneath the steering scope, at any depth.** A catalog hangs programs under their owning team, so a department's programs sit two levels down or more; steering on the department then steers the programs of all its teams as one lineup. Where a program sits under another, the outer one is the program. A tree that names no scope `program` beneath the steering scope falls back to the scopes directly under it. An item belongs to the program whose tree holds its scope (its own, else its workspace's). `programs:` names these programs by id, and a write that names any other scope is refused.
- **A lineup is one order across kinds for one scope.** It is a list of open items under the scope, in any kind and any workspace, kept in the same `steering` text. A person drags it on the scope's roadmap, which reads `sort: lineup`; an agent patches it or reads it as rows with `scope: <dept> sort: lineup`. An item under a lined-up item takes its place, so lining up a feature lines up its parts. A drop beside an item not yet lined up lines that one up too, at the end.
- **The queue walks the steering.** Delegation still decides what an agent may take (VAN-3024); steering only orders it. For items under a scope that steers, the nearest such scope above the item decides: a program below its floor with ready work is offered first; then the lineup, in order; then the rest, by rotation, the program served longest ago first. A program at its cap is skipped for new work; an item already in progress is never held back, since taking it adds nothing in flight. Within one program, oldest first breaks a tie. Each card the answer lists counts as served, so five cards alternate programs the way five claims would. Items under a steering scope but in no program (scoped to the department or a team itself) rotate as one group of their own, with no cap and no floor, since the limits are per program; so do items under no steering scope. A cap holds at every steering scope above an item, each counting its own programs. With no steering anywhere, the queue is exactly what it was.
- **In progress** counts work items (not roadmap items, milestones, risks, requests, proposals, or insights) in an in-progress state or under a live claim, in the program's scope and every scope under it. **Served** is the newest claim on one of its items. **Share** is the program's part of the department's claims this month, in the estate's time zone.
- **The department card shows it.** `program/<dept>#programs` lists the same programs the queue steers, and names, per program, items in progress against its cap, when it was last touched, this month's share against its target, and `quiet` past `quiet_days`.
- **A department workspace's Work tab opens on its scope.** A workspace whose owner scope has scopes under it opens All work on `scope: <dept> parent: none`, not only its own items (amends VAN-3068). A steering scope's tab offers its lineup.

### What this means for the code

- `packages/hub/src/steering/`: the text, its store, and the rule that orders the queue.
- `packages/hub/src/tracking/queue.ts`: reads the steering.
- `packages/hub/src/tracking/query.ts`: `sort: lineup`.
- `packages/hub/src/program/`: the programs part.
- `packages/viewer/src/roadmap/`: a lineup roadmap's drag writes the lineup.
- Work: VANR-184; programs at any depth, VANR-190.

## Consequences

### Benefits

- Agents spread across programs instead of draining one, and no program starves.
- The department head steers with three separate controls, each in one place.
- Nothing changes for an estate that sets no steering.

### Costs

- The queue reads more than one query to answer: the steering, the scope tree, the program loads, and the lineup's ancestors.
- A lineup kept as a list in text can name items a reader may not see; the text shows each reader only the items they may see, and a write keeps the hidden ones where they stood.
- Within a program the queue stays oldest first; the owner's order inside a kind (VAN-3061) is still owed by VANR-51.

## Alternatives considered

### Strict priority across programs

It starves every program below the top, which is the problem.

### A cap per kind (VAN-3043)

A program spans kinds, and the department, not each kind, decides how much each program gets.

### Steering in the scope tree

A catalog may own the tree, where edits are refused, and only an admin changes it. A department head turns these knobs weekly.

### The lineup as a rank on each item

A rank on the item, by event, would give history per item, but an item sits under several scopes and each could line it up. The lineup is the department's list, not the item's state, so it lives with the department's steering, and each change keeps an audit entry.

### Let each agent sort the queue itself

Every agent would sort differently, and the department could not steer them from one place.
