---
record: VAN-3092
id: adr:01M8VK7JNYV6SCWC6BRR269WAC
url: https://hub.example.com/w/vantage/decisions/VAN-3092
title: A line binds by its domain or stays a house line, and a scope takes house lines from a link of its own
status: accepted
category: 3
decided: 2026-12-02
updated: 2026-12-02
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-02T14:41:10.837Z
related:
  - VAN-3017
  - VAN-3018
  - VAN-3019
  - VAN-3075
  - VAN-3091
amends:
  - VAN-3019
  - VAN-3075
---

## Context

VAN-3075 lets a scope hand a topic, an area of authority, to an owning team, and a line that names the topic reaches from the scope that handed it. In use, one team held one broad topic, and every line it tagged read as a rule for the whole organization, including a line about how that team writes its own software. People in other departments read it as their rule.

Two things were missing. A reader could not tell a line that governs a domain the organization handed out from a line that is one team's own practice. And a scope has one parent link, which carries both who reads its workspaces (VAN-3017) and whose lines it follows (VAN-3019). An organization chart often puts a unit under a department that does not govern it, such as a technology department that reports to finance. Then every line finance writes for itself binds technology, which nobody meant.

Ownership of a domain does not follow the organization chart either. A finance department may set a purchasing rule that binds every department, including those above it on the chart, while its own filing practice binds only itself.

## Decision

- **Two kinds of line.** A **domain line** names its topic. It reaches from the scope that handed the domain out, as VAN-3075 says, so a domain handed out at the top binds every scope, above and beside its owner alike. A **house line** names no topic. It binds the scope of the workspace that wrote it and the scopes that take house lines from it.
- **A domain line governs the domain's things.** It binds whoever acts in that domain. A topic carries one sentence, `applies:`, set where it is handed out, that says when a reader is in the domain ("when you build on or change the cloud platform"). An edition groups its domain lines by domain, with the owner and that sentence, ahead of its house lines.
- **A scope may name where it takes house lines from.** `rules_from: <scope>` on a scope; left out, it is the scope's parent. House lines flow down `rules_from` links. Domain lines and the estate's own lines are untouched by it, since they reach from the scope that handed the domain out. Who reads a workspace still follows the parent link (VAN-3017). Both settings are governance data the hub keeps (VAN-3091).
- **A line's reach is said in words before it binds.** A record's page and its outline say whom its position binds ("binds all of acme, by the platform domain" or "binds platform-eng") while it is proposed. The decide skill asks, when a record names a topic, whether the line binds everyone in the domain or only the team, and names the topic only for the first.

### What this means for the code

- `packages/hub/src/scopes`: `rules_from` on a scope, and `applies` on a topic grant.
- `packages/hub/src/standards/inherit.ts`: house lines follow `rules_from`; domain lines keep reaching from the handing scope.
- The edition text and the standard page group domain lines by domain, with owner and `applies`.
- The record page and outline state a position's reach in words.
- `skills/decide`: the domain or house question.
- Work: VANR-205.

## Consequences

### Benefits

- A reader sees at once whether a line is a rule of a domain they act in or another team's practice.
- A team keeps its own practice without it leaking to the organization.
- A unit that reports under a department it is not governed by stops inheriting that department's practice, with one link and no line-by-line setting.
- A domain owner's rules still bind everyone in the domain, above or beside the owner.

### Costs

- A scope tree has a second link to understand, and the guide must teach both.
- Every existing topic line must be read again and kept or untagged.
- `applies` is one more sentence each topic owner must write.

## Alternatives considered

### Narrow topics, one per area of authority

The organization would hand out many small topics under one owner's area. Each new kind of rule would need a new topic, and the tree would grow one hand-off at a time. The owner holds the whole domain; what varied was whether a line binds the domain or only the team.

### `below: false` on each house line

It exists, and it stops a line at its own scope. Every writer would have to remember it on every line, and it would also cut the writer's own teams out of the line.

### Move the unit in the tree to the organization

It would stop the inheritance, but the tree would no longer say who reports to whom, and the workspace audiences that follow the parent link would change with it.
