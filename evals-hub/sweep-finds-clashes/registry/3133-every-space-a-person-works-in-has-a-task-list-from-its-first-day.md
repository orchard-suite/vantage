---
record: VAN-3133
id: adr:01M98PT0Q7XQSMP8ANAS84HZAG
url: https://hub.example.com/w/vantage/decisions/VAN-3133
title: Every space a person works in has a task list from its first day
status: accepted
category: 3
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
  at: 2026-12-07T16:53:48.383Z
related:
  - VAN-0007
  - VAN-3068
  - VAN-2029
amended_by:
  - VAN-3135
---

## Context

An item belongs to a kind, and it lives in its kind's space. That space decides who sees it. A personal space gets a task list, named Tasks, from its first day (VAN-0007). A team space gets nothing. A team that starts using the hub finds no place to put its work, and its Roadmap line is hidden, until someone learns to write a kind. A team moving off another tracker has nowhere to import into.

People should sign in and start. No setup, no wizard, no approval, and no kind file. An agent acting for them should find a place to file work the same way.

## Decision

- **Every team space has a task list from its first day.** The hub writes it when the space is made, as it does for a personal space: a kind named Tasks on the shipped `task`, its prefix grown from the space's name. A project started in a new space brings its own kinds, and gets no second list.
- **Spaces made before this get one.** When the worker starts, it gives every personal and team space that keeps no task list one. The worker does it, not the migration, so the release that decided which spaces get a list is the one that writes them. A restricted area keeps none of its own.
- **One shape for everyone, shipped with the hub.** Every list the hub writes builds on the shipped `task`, so a release that changes the shipped kind changes every list at once. A space that wants more makes its own kinds, as before.
- **Every space shows its Roadmap.** The Spaces panel shows the Roadmap line for every space, since every space has a Map (VAN-3068).

### What this means for the code

- `packages/hub/src/workspace-create.ts`: making a team space queues its task list, unless a project brings its own kinds.
- `packages/hub/src/tracking/projects.ts`: `taskListFor` and `backfillTaskLists` take team spaces as well as personal ones.
- `packages/app/src/frame/spaces.tsx`: the Roadmap line shows for every space.
- Guide and spec.
- Work: VANR-386.

## Consequences

### Benefits

- A person and a team sign in and file work, with no setup.
- An agent outlines a space and finds its Tasks prefix, in every space.
- A team moving off another tracker has a list to import into.

### Costs

- Every team space holds one more kind and one more prefix, used or not.
- A space that only wants its own kinds keeps an empty Tasks list beside them.

## Alternatives considered

### One kind for the whole organization, each item naming the team it serves

Rejected: an item lives in its kind's space, so every team's work would live in one space, and no team could keep its work private or at a higher level.

### An organization setting that names the kind every list builds on

Rejected for now: no organization has asked to tune the shape, and the shipped kind already changes everywhere with a release. A kind can build on another kind (VAN-3025), so this can come later without moving any item.

### Leave team spaces empty and show the Roadmap line only

Rejected: a team still needs someone who knows how to write a kind before it can file its first item.
