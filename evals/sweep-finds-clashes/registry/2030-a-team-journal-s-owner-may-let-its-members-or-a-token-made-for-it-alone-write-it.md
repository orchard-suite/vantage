---
record: VAN-2030
id: adr:01M98HA6FYRNSB4GY39N8YKTS2
url: https://hub.example.com/w/vantage/decisions/VAN-2030
title: A team journal's owner may let its members, or a token made for it alone, write it
status: accepted
category: 2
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
  at: 2026-12-07T15:17:47.124Z
related:
  - VAN-2009
  - VAN-2014
  - VAN-3082
  - VAN-3083
  - JAR-3001
amends:
  - VAN-2018
governs:
  - vantage/vantage box auth
  - vantage/vantage box document-store
---

## Context

VAN-2018 lets a team journal be written only by its workspace agent's journal job (VAN-3082). That job has not shipped, so no team journal takes a write today.

A household is a team of a few people who share one account of their days. Its assistant runs outside the hub, as an agent acting for whoever is talking (VAN-2009), and it keeps a diary of its own. JAR-3001 puts the family's journal in a shared team workspace and the assistant's diary in a workspace of its own. Neither can be written under VAN-2018.

An automation token (VAN-2014) is refused every journal because a personal journal is a person's own account. An outside agent's own workspace is different: its journal is the agent's account, and a token that reaches that one workspace and nothing else is exactly the agent's identity there.

## Decision

- **A team journal's owner chooses who writes it, with two switches, both off by default.** Only the workspace's owner and org admins turn them, and only while the journal is on.
- **Member writers.** Turned on, the workspace's authors write its journal, and so do agents acting for an author in a session that author started. A background run is still refused.
- **Token writers.** Turned on, an automation token whose scope is this one workspace, at author, writes its journal. A token that reaches any other workspace is refused. Each version names the token.
- **With both off, VAN-2018 stands.** The journal waits for its workspace agent's journal job, and the refusal names both switches.
- **A personal journal is unchanged.** VAN-2018's rules for it hold as written; an automation token never writes one.
- **The same one check decides it**, at the journal store's write, for every path in.

### What this means for the code

- `packages/hub/src/journal/writers.ts`: the team branch of the writer check reads the two settings.
- `packages/hub/src/api/workspaces.ts`: `journalMemberWriters` and `journalTokenWriters`, team only, owner and org admins only.
- `packages/app` and `packages/hub/src/web`: the two switches under a team journal's switch.
- Work: the VANR item this record links.

## Consequences

### Benefits

- A household, or any small team, keeps a shared journal now, written by its people and their assistants.
- An outside agent keeps a diary in a workspace of its own, with an identity that reaches nothing else.
- Every version still names who wrote it, so the owner rolls back what they do not want.

### Costs

- A team journal written by members can read as several voices; the owner turns member writers on knowing that.
- When the workspace agent's journal job ships, a team with member writers on has two kinds of writer, and the owner decides which to keep.

## Alternatives considered

### Wait for the workspace agent's journal job

Rejected. It has not shipped, and an assistant that runs outside the hub would still need a way in.

### Give the assistant its own person account

Rejected. A non-person would appear as a person in every people list, and its account would need its own sign-in and password to keep.

### Let any automation token the owner made write a team journal

Rejected. A token that reaches other workspaces is not one agent's identity; scoping the writer to the one workspace keeps the diary's author plain.
