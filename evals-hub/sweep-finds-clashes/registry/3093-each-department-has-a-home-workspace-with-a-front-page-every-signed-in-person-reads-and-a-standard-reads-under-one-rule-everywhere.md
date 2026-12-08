---
record: VAN-3093
id: adr:01M8VK7K72CH54CJVCE7395VKP
url: https://hub.example.com/w/vantage/decisions/VAN-3093
title: Each department has a home workspace with a front page every signed-in person reads, and a standard reads under one rule everywhere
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
  at: 2026-12-02T14:41:11.387Z
related:
  - VAN-3017
  - VAN-3018
  - VAN-3020
  - VAN-3091
  - VAN-2015
amends:
  - VAN-3018
---

## Context

A standard belongs to a scope, but the web shows it only inside a workspace, at `/w/<workspace>/standard`, to that workspace's viewers. A scope with no workspace has a standard nobody can open on the web. Meanwhile `GET /standards/<scope>`, `vantage_read standard/<scope>`, and `GET /exceptions` answer any signed-in person, with every line, every exception's reason and safeguard, and the things it exempts. No record decided either behavior (VANR-204).

People outside a department need to see what that department's domain asks of them, who is in it, and what it runs. They do not need its internal practice, its work, or its documents.

## Decision

- **A department has one home workspace.** The tree names the kinds that get one (`homes: [department]`). An admin binds an existing workspace as a scope's home, or the hub makes one for a scope that has none, owned by that scope. The binding is governance data the hub keeps (VAN-3091). Its people get access from the tree as any workspace does.
- **A home has a front page every signed-in person reads.** It shows the scope's domain lines, its people, its programs, and the names of its workspaces. Work items, documents, diagrams, analytics, and house lines keep the workspace's level and grants.
- **A standards library every signed-in person reads.** One page lists every scope. For a scope it shows each line that binds it and why (own, inherited, by domain). For a line it shows every scope it reaches. Domain lines show to everyone. House lines show to the scope's members, org readers, and admins.
- **A line shows its record's title, not its body.** The body opens to whoever may open the record's workspace.
- **An exception reads as its line does,** and its reason, safeguard, and exempted things only to the line's scope's members, org readers, and admins. Who grants one is unchanged (VAN-3020).
- **One read check serves every door.** The web, the HTTP API, and the MCP tools call the same check for a standard, a line, and an exception, and a test holds each door to it.

### What this means for the code

- `packages/hub/src/standards`: one read check, used by `api/standards.ts`, `standards/text.ts`, and the web routes.
- A home binding on a scope, the front page, and the library page.
- Work: VANR-206, with VANR-204 as its part.

## Consequences

### Benefits

- Anyone can find what a department's domain asks of them, without access to its work.
- A department's internal practice stays internal.
- The API and the web stop disagreeing.

### Costs

- A front page is a new middle level between a workspace's grants and `general`.
- API callers that read every line today will read fewer.

## Alternatives considered

### A standalone standards page per scope, outside any workspace

It answers who may read a standard, but leaves a department with no one home for its standard, people, and programs.

### Open every standard to everyone

The API's behavior today. It shows each team's internal practice and every exception's exempted things to the whole organization.
