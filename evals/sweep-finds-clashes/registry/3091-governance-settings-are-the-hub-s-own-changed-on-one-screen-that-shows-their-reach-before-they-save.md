---
record: VAN-3091
id: adr:01M8VK6X9VZ037T5EPNJV0E7QM
url: https://hub.example.com/w/vantage/decisions/VAN-3091
title: Governance settings are the hub's own, changed on one screen that shows their reach before they save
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
  at: 2026-12-02T14:40:48.947Z
related:
  - VAN-3017
  - VAN-3075
  - VAN-2017
amends:
  - VAN-3075
---

## Context

Governance in the hub is set in three places today. The tree's shape and the topics it hands out come from the catalog when one is connected (VAN-3017, VAN-3075), and the hub refuses edits to that tree. The workspace audiences and the standard's settings are YAML an admin edits at `scopes` and `standard`. The Governance page (VAN-2017) shows layers and ruling policies to admins and changes nothing. None of them says what a change will do before it is made.

The catalog holds the organization chart: who reports to whom, who is on which team, which programs exist. Which department owns which domain, where a scope takes house lines from, and which workspace is a department's home are governance choices the organization makes and changes as it learns, not facts of the chart.

## Decision

- **The chart comes from the catalog; governance is the hub's.** Scopes, parents, groups, programs, and facets keep coming from the catalog when one is connected. Topic hand-offs with their `owner`, `steward`, and `applies`, a scope's `rules_from`, and a scope's home workspace are kept in the hub, each change an event with who made it and when, for any tree source.
- **One Governance screen changes them.** It draws the tree with each domain hand-off and each `rules_from` link on it. An admin changes any of them; a scope's steward changes the hand-offs and links of the scopes under it.
- **A change shows its reach before it saves.** The screen and the API answer a dry run: which lines move into or out of which scopes and how many editions change. Saving publishes the new editions at once, as any change that moves a line does. Undoing a change is one act, and the history keeps every state.
- **Org readers read it.** The screen opens read only to org readers (VAN-3081).
- `catalog.topics` retires. A tree read from the catalog takes its topics from the hub.

### What this means for the code

- `packages/hub/src/scopes`: governance events and their fold, read beside the catalog tree.
- A governance API with a dry run, and the Governance screen, replacing the admin-only page's read view.
- Guide and spec: where each setting lives.
- Work: VANR-205.

## Consequences

### Benefits

- One place to see and change who governs what, with the effect shown first.
- Governance can be tried and undone without a catalog edit.
- The catalog stays the organization chart and nothing more.

### Costs

- Topics already mapped from a catalog field move into the hub once.
- A new screen and API to build and keep.

## Alternatives considered

### Keep topics in the catalog

Every change to who owns a domain would be a catalog edit, with no preview, no undo in the hub, and no history beside the lines it moves.

### Edit governance as YAML only

It works for an admin and an agent, but nobody sees the reach of a change before it lands. The YAML stays as the text form; the screen is added beside it.
