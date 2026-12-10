---
record: VAN-3108
id: adr:01M8YJ498J6AFXCYV3WD1EACTM
url: https://hub.example.com/w/vantage/decisions/VAN-3108
title: A goal lives where it is read, weight is its owner's review weight, share alone rolls it up, and a manager reads their reports' personal goals
status: accepted
category: 3
decided: 2026-12-03
updated: 2026-12-03
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-03T18:19:37.612Z
related:
  - VAN-3105
  - VAN-2008
  - VAN-3083
  - VAN-3094
amends:
  - VAN-3085
  - VAN-3104
---

## Context

VAN-3085 and VAN-3104 treat three different things as one. Where a goal lives (its workspace) decides who reads it and what it rolls up into. Its owner decides whose review it counts for. Its `weight` is its share of its parent, or of its workspace's year.

The last only holds while one person owns every goal in a workspace. Once a second person keeps goals in a team workspace, the workspace's 100 stops meaning anything: two people's review weights add up in one sum.

The gap showed in use. A leader's personal development goal went into their department's goal kind, because a personal goal had nowhere to be read by their manager. It rolled up into the department tree, which it does not serve. The leader's personal Goals page then showed only stale dropped copies, because that page lists only the personal workspace's own goal kinds, and the goals the leader owns elsewhere never appear there.

A personal workspace reaches only its owner today (VAN-2008, VAN-3083). The hub already relates each person to their manager from the catalog (VAN-3094), and opens numbers about a person to their manager.

## Decision

- **Three goal shapes.**
  - **Department goal.** Lives in a team workspace's goal kind. Its owner is the department head. It links `part-of` a parent goal with a `share`. A manager's department goals are also their review goals (VAN-3105).
  - **Personal goal.** Lives in a goal kind in the person's personal workspace. It has no parent and never rolls up.
  - **Contributor goal.** A personal goal that links `part-of` a department goal. It rolls up into it by its link's share.
- **A manager reads their reports' personal goals, and nothing else there.** A person's manager, by the catalog's person to manager link (VAN-3094), reads the items of goal kinds in that person's personal workspace. Read only: the manager never writes, moves, measures, notes, or attests them. The journal, pages, documents, and every other item in the personal workspace stay private to their owner.
- **A parent's readers see a child's title and progress.** A goal linked `part-of` a parent shows each reader of the parent its key, title, state, share, and progress, even when the reader may not open the child. Its body, notes, measures, attestations, and files stay with the child's own readers. A goal that links up into a parent offers its contribution to that parent's readers; a parent whose rollup moves for reasons its readers cannot name is not readable.
- **Share alone rolls a goal up.** A parent counts each child at its `part-of` link's share. With no share set on any sibling, each counts the same; once any share is set, one with none counts for nothing (VAN-3105). A child's `weight` no longer enters a rollup.
- **`weight` is the owner's review weight.** One owner's goals for one year, across every workspace and dropped goals left out, should sum to 100. The card says when they do not, and names the total. The shares under one parent, its owner's `own` share among them, are checked against 100 as before. A workspace's top goals are no longer summed. A weight that misses is never refused.
- **The upgrade keeps every rollup.** A `part-of` link between goals that has no share, whose child has a `weight`, takes that weight as its share, as a `linked` event by the hub. A rollup reads the same number before and after.
- **My goals.** A personal workspace's Goals page (`/w/<me>/goals`, the Spaces panel's Goals line, and the personal Room) shows every goal the person owns for the year, in any workspace, in two groups: Department (goals in team workspaces) and Personal (goals in their own personal workspace). Each row shows its review weight and its progress. The page shows the owner's weight total and says when it is not 100. Dropped goals fold away and show on request. A manager opens each direct report's page at the report's personal workspace (`/w/<report>/goals`), read only, and their own page lists their reports. The text space and the API answer the same view for a personal workspace (`<workspace>#goals`, `GET /workspaces/<workspace>/goals`).
- **A goal kind may carry a `goals:` block** with three settings, each with a hub default when absent, and no more until a real need:
  - `categories`: the allowed values of a goal's `category` label. A goal whose category is not in the list is flagged on its card, never refused. Absent: any category.
  - `contributors`: whether a personal goal may link `part-of` this kind's goals. Default true. False refuses the link.
  - `reviews`: the months the mid-year and year-end reviews are due, `{ mid: 6, end: 12 }` by default. The My goals page and the goals job read them.

### What this means for the code

- `packages/hub/src/tracking/goal.ts`: rollup by share alone; the weights check by owner and year; a hidden child's title and progress shown.
- `packages/hub/src/tracking/access.ts`: a manager's reach over their reports' personal goal kinds, read only, in the one visibility rule.
- `packages/hub/src/tracking/my-goals.ts`: the My goals view; the goals page, the Room, the panel, the text space, and the API read it for a personal workspace.
- The kind definition's `goals:` block in the shipped `goal` kind's schema.
- An upgrade step after the migrations copies a child's weight onto its links with no share.
- `docs/agent-guide.md` Goals and the goals job say the model.
- Work: VANR-235.

## Consequences

### Benefits

- A personal goal has a home its manager can read, so nobody has to put it in a department tree to be seen.
- Two people can keep goals in one team workspace, and each person's review weights still sum to 100.
- A person sees every goal they are reviewed on, wherever it lives, on one page.
- Rollup reads one number, the share, so a review weight changed for one person never moves a department's progress.
- No rollup number changes on upgrade.

### Costs

- A personal workspace is no longer reached only by its owner: a manager reads its goal items. The rule is narrow (goal kinds, read only) but it is a new path in the visibility rule, and every list that uses that rule carries it.
- A child's title and progress now show to readers of its parent who could not see it before. A goal's owner must know that linking up publishes those two facts.
- A link with no share and a weighted child now carries a share the person never typed. It is an event by the hub, so the history says where it came from.
- `weight` changes meaning. Agents and people who set it as a share of a parent must set the link's share instead; the guide says so.

## Alternatives considered

### Keep weight as the workspace's year share and add a review weight label

Two numbers on every goal that mean nearly the same thing. People and agents would set the wrong one. Rejected.

### Put personal goals in a team workspace's goal kind with a private flag

Item-level privacy inside a workspace is a new access model for one feature, and the goal still sits in the department's tree and views. Rejected.

### Grant the manager a viewer role on the report's personal workspace

A role reaches everything in the workspace: the journal, pages, and every item. Too wide. Rejected.

### Hide a child the reader cannot open, as before

The parent's rollup then moves for reasons its readers cannot see or explain, and a contributor goal's effect on a department goal is invisible to the department. Rejected for title and progress; kept for notes, measures, and files.

### Leave a link with no share to fall back on the child's weight

Then review weight and rollup stay tied, which is the problem this record removes. Rejected, with the upgrade copying the weight so no total moves.
