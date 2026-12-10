---
record: VAN-2015
id: adr:01M8PMK0X1J1J3K17Z8N3HVX0C
url: https://hub.example.com/w/vantage/decisions/VAN-2015
title: A workspace's audience comes from the scope tree, it carries one classification level, and it names its work kind
status: accepted
category: 2
decided: 2026-11-30
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T16:28:42.266Z
related:
  - VAN-3017
  - VAN-2012
  - VAN-2008
  - VAN-3015
  - VAN-2014
governs:
  - vantage/vantage box auth
  - vantage/vantage box scopes
amended_by:
  - VAN-2022
---

## Context

A workspace's grants are set by hand, one at a time. In an estate whose scope tree comes from the catalog (VAN-3017), the hub already knows each workspace's owner scope, the program it serves, and the department above it. It did not use them: a new program workspace was open to its maker alone until someone shared it, and a person who joined a team had to be added again in every workspace the team reads.

The hub keeps teams from the identity provider's groups claim. The catalog names, for each team, the identity group its people sign in with. So the tree can say who reads a workspace, in the same words the sign-in uses.

Nothing said how sensitive a workspace's content may be. A workspace that holds a credential index sat behind the same access as one that holds a department's platform overview, and an agent had no rule for which workspace a sensitive page may go in. VAN-2012 marks single things sensitive inside a workspace; it does not say which workspace a thing may live in.

An incident tool that opens action items as Vantage items must find, from a service's program, the workspace and the kind where that program's work lives. A workspace held kinds, but none was named as its work kind, so the hub could not answer program, then workspace, then work kind.

## Decision

### Audience comes from the tree

- **A scope names its groups.** The tree carries, on each scope, the identity groups its people sign in with, as the groups claim names them. From the catalog, a setting names the relation that leads from a kind to its group (`groups: { team: group }`) and whether the claim carries the group's name or its id. A team may also name the scopes it works for beside its parent (`serves: { team: [develops, tests] }`), so a program's developers and testers count as its people. A tree kept in the hub states the same fields by hand.
- **The tree's `access:` setting turns it on.** It names the kinds above a workspace's owner whose whole subtree reads it, such as `viewers: [department]`. With no `access:`, grants are only what people set by hand, and nothing changes.
- **The rule, for each team workspace:**
  - The owner's teams are authors: the groups on the owner scope and on the scopes below it, down to the next scope of a viewer kind or a program kind.
  - The nearest scope of each viewer kind at or above the owner is a viewer: every group in its subtree, but none below a program.
  - `access.programs` names the kinds that are programs. A program's own teams read only the workspaces that serve the program. A catalog nests a team with no department under its program, so without this rule that team would author every workspace its program's owner holds.
  - The program the workspace serves is a viewer: the groups on the program and below it, on its steward, and on every team that serves it.
  - A general workspace is also open to the whole organization. A restricted one gets its owner's authors and nothing else.
  - The strongest role wins when a group is reached twice.
- **The sync keeps them.** Each grant says where it came from: set by hand, or made by the tree. Every grant that existed before is hand-set. The hub recomputes the tree's grants whenever the catalog fills the tree or the tree's text changes, adds what is missing, and takes back only the tree's own grants that no longer apply. It never touches a hand-set grant, and a hand-set grant for the same team wins over the tree's. A group the hub has not seen yet becomes a team at once, so the first sign-in of one of its people lands in it. Personal workspaces are never synced.

### A workspace carries one classification level

- **Three levels:** `general` (anyone in the organization may read it), `internal` (its owner, its department, and its program's people), and `restricted` (only its owner team: credentials, personal data, security findings, contracts). A workspace that states none is `internal`.
- **A thing goes only into a workspace at its level or higher.** The hub refuses a move of a document to a workspace at a lower level than the one it leaves. Whoever writes judges a new thing's level, and the Vantage skills read the workspace's level before they write.
- **The hub shows it.** The workspace's page shows its level, and its outline, the workspace's profile for an agent, opens with its level and what that level holds, its audience (each grant, with where it came from), its owner and program, its registries, and its work kind. A skill places a thing by that answer and keeps no copy of it.
- **It is written where the workspace's place is written:** the workspace's line under `workspaces:` in the tree's text, `slug: { owner, program, level, work }`. Only the workspace's owner or an admin changes it.

### A workspace names its work kind

- `work:` on the workspace's line names the prefix of a kind defined in that workspace. The tree's text then answers program, then the workspaces that serve it, then each one's work kind, in one read; `scopes/<program>` names them too.

### What this means for the code

- `packages/hub/migrations/0069_workspace_access.sql`: a grant's origin, a workspace's level and work kind, a scope's groups and the scopes it serves.
- `packages/hub/src/scopes/`: the fields in the tree, its text, and the catalog fill; `access.ts` computes and syncs each workspace's audience; `level.ts` holds the levels.
- `packages/hub/src/documents/move.ts`: the level check on a move.
- The workspace outline and page, the agent guide, and the skills.
- Work: VANR items linked to this record.

## Consequences

### Benefits

- A new program workspace is open to its program's people the moment it names its owner and program.
- A person who joins a team in the identity provider reads every workspace that team reads, with nothing to share by hand.
- Sensitive content has a workspace of its own, behind its owner alone, and an agent knows before it writes where a thing may go.
- An incident tool, or any agent, finds a program's work kind from the tree in one read.

### Costs

- Access now depends on the catalog naming each team's group, and on the identity provider sending those groups in the sign-in's claim. A group the claim does not carry grants no one.
- A restricted workspace is one more place to look, and a document above its workspace's level has to be moved by a person.
- Levels are judged by whoever writes. The hub enforces them only on a move.

## Alternatives considered

### Keep sharing by hand

It is what failed: every workspace was open to its maker alone, and every change in a team had to be repeated in each workspace.

### Take team membership from the catalog's people instead of the groups claim

It would work before the identity provider sends every team's group, but membership would lag the catalog's reads, and two sources would fight over who is on a team. The identity provider stays the one source of who is on a team.

### Mark only single things sensitive (VAN-2012) and keep one level per hub

A sensitive page next to a department's overview is read by everyone the workspace is shared with, unless every author marks it. A workspace level keeps the whole thing behind the right door.

### Infer the work kind from the kinds a workspace holds

A workspace may hold a roadmap, risks, requests, and work. Guessing which one takes incident actions is wrong as soon as there are two.
