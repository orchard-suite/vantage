---
record: VAN-3105
id: adr:01M8WPTCMBD8PST3D0FQ8Y6946
url: https://hub.example.com/w/vantage/decisions/VAN-3105
title: A goal's progress has two parts, attributed from the record and attested by its owner, and an attestation names the work it covers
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
  at: 2026-12-03T01:03:07.391Z
related:
  - VAN-3082
  - VAN-3104
amends:
  - VAN-3085
---

## Context

VAN-3085 works a goal's progress out from one source: its measure; with no measure, its children rolled up by weight; with neither, the share of the items toward it that are done. A measure set by a person hides everything under it. A department head who measures a department goal by hand stops its rollup, and every child goal that moves after that moves nothing above it.

That throws away what the record knows. An owner raises a goal for work the record cannot see, which is good information. The work the record can see keeps happening after they do, and it must keep counting. A year-end review needs both, told apart: what the evidence shows, and what the owner vouches for.

A job that reads a person's journal each night and measures their goals (VAN-3082's workspace jobs) makes this sharper. Its measure and the owner's would overwrite each other.

## Decision

- **A goal's progress has two parts.** Attributed is what the record supports: on a goal with no child goals, the measure from evidence (a person's or a job's measure, each with its note, or a source measure); on a parent, its children rolled up by share (VAN-3104); with neither, the share of the items toward it that are done. Attested is what the goal's owner adds on top.
- **A manager's goals are their department's goals.** A department keeps one set of goals, owned by the person who runs it; the manager has no second set of their own. Each department under it keeps its own goals, owned by its manager, linked up to the goals above with shares. Each contributor in a department, at any depth, keeps goals linked up to that department's goals. A manager under another manager is the same: their goals are the goals of the department they run.
- **A goal's owner contributes like a child.** A parent's attributed part adds its owner's own work, measured from the owner's evidence (their journal, meetings, decisions), beside its children. The owner's own work counts as one more child of the goal, at its own share, so the shares under the goal (the owner's and each child's) are the siblings that should sum to 100; with no shares set, the owner's work counts the same as each child. A director's work moves their department's goal just as each department under them does.
- **Neither part replaces the other.** An attestation never stops attribution. A parent rolls up its children whatever its owner attests, and evidence keeps moving the attributed part after an owner attests.
- **An attestation names the work it covers.** It is an amount and a note that says what it is for. Attribution never counts that work again; work it does not name adds to the attributed part. So a goal at 65 attributed with 15 attested stands at 80, and new work the attestation does not name moves it past 80.
- **The total is the two added together, held at the target.** The card, the goals view, and the goal's chart show both parts: one bar, the attributed part and the attested part in their own shades, each with its own history.
- **A parent rolls up both parts separately.** Each child's attributed part counts toward the parent's attributed part, and each child's attested part toward the parent's attested part, each at its link's share. A head reads how much of their department's progress the record shows and how much people vouch for.
- **Only the goal's owner attests.** An agent or a job never attests. An agent measures, with the evidence in its note: on a goal with children, its measure sets only the owner's own part.

### What this means for the code

- `packages/hub/src/tracking/goal.ts`: progress as two parts; a rollup that no longer stops at a measured parent; an `attested` event with its amount and the work it names, beside `measured`.
- The goal card, the goals view, and the goal's page: one bar with two parts, and the attestations listed with what each names.
- `docs/agent-guide.md` Goals: the two parts, attesting, and that a job never attests.
- Work: VANR-227.

## Consequences

### Benefits

- Nothing the record knows is thrown away when an owner sets a number.
- Work keeps counting after an attestation, so a goal never freezes.
- A review reads what the evidence shows apart from what people vouch for.
- A nightly goals job and an owner never overwrite each other.

### Costs

- An owner writes a line saying what an attestation covers.
- Attribution has to read the attestations, so the job that measures must skip the work they name.
- Every goal view draws two parts, and the rollup carries two sums.

## Alternatives considered

### Keep VAN-3085: a measure hides the children

Simple, one number. But it throws away the rollup the moment someone sets a number, and work after that counts for nothing.

### The attested number is a floor

The owner's number is a minimum and the total is the larger of the two. Simple, but new work moves nothing until attribution passes the owner's number.

### The attested amount is a fixed add-on

The amount always stacks on top. Simple, but when the record later finds the same work the owner vouched for, it counts twice.
