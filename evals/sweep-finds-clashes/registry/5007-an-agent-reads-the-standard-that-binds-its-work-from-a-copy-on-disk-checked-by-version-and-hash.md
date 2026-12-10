---
record: VAN-5007
id: adr:01M8F1HWPZQ7T17MAYDXJM50R5
url: https://hub.example.com/w/vantage/decisions/VAN-5007
title: An agent reads the standard that binds its work from a copy on disk, checked by version and hash
status: accepted
category: 5
decided: 2026-11-27
updated: 2026-11-27
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-27T17:41:21.245Z
related:
  - ORC-4008
  - VAN-0002
  - VAN-5003
governs:
  - vantage/vantage box local-bridge
  - vantage/vantage box session-hook
---

## Context

An agent searching the hub for the rules that bind its work spends thousands of characters on answers that miss. On a disk the same lookup is one read of one file. But a copy can go stale while the agent works, and a stale rule can shape what it does.

## Decision

- **The copy is one file per scope.** A checkout of `standard/<scope>` writes the scope's effective standard (VAN-3018) with its edition, hash, and the time it was fetched.
- **The copy opens with the scope's profile.** Its name, owner, steward, and the profile fields the estate names (VAN-3017), such as its mission and north star, come before the lines that bind it. An agent with no repository reads the same profile from the scope's address or from the catalog.
- **A session starts with one line.** The session hook resolves the repository to its scope, writes or refreshes the copy in the user's cache, and prints how many lines bind here and where the file is. Nothing else enters the session.
- **It is checked before a write.** Before a step that writes (a commit, a record, an apply), the agent asks the hub whether its edition is current, sending the version it holds; an unchanged edition answers in one line.
- **A stale copy says so.** When the hub cannot be reached, the copy reports how long ago it was fetched, and never passes as current.
- **Work stamps the edition it read.** A record's map of what it inherits (VAN-3019) names the edition, so the hub knows what to re-check when a line changes.
- **The copy is guidance, not the guarantee.** The gate in the pipeline and the judge check every change against the current edition, so a stale copy costs a redo, never a breach.

## Consequences

### Benefits

- Finding the rules that bind a piece of work costs what a disk read costs.
- Staleness is bounded, shown, and caught at the gate.

### Costs

- A cache to manage on each machine, and a hook that runs at each session start.

## Alternatives considered

### Search the hub each time

It costs thousands of characters per question and depends on the agent's words.

### Load every line into the session

It spends the session's budget on lines the work never touches.
