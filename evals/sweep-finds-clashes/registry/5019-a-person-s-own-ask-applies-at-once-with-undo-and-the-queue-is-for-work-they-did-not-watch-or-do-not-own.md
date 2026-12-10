---
record: VAN-5019
id: adr:01M8Z72G2ST89HRRDJ2PYQXNBA
url: https://hub.example.com/w/vantage/decisions/VAN-5019
title: A person's own ask applies at once with Undo, and the queue is for work they did not watch or do not own
status: accepted
category: 5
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
  at: 2026-12-04T00:25:39.157Z
related:
  - VAN-3028
  - VAN-2020
  - VAN-5016
amends:
  - VAN-5017
governs:
  - vantage/vantage box pages
---

## Context

VAN-5017 says approval is a state with a queue, never a chat turn. That is right for work an agent did while nobody watched. Read as a rule for every agent change, it makes a person approve their own request seconds after they made it. VAN-2020 already says an agent in a person's session acts with that person's authority.

## Decision

- **An ask a person makes, on a thing they may write, applies at once.** It saves as a version. The page marks what changed and offers Undo, which restores the version before it.
- **The queue is for the rest:** work a person did not watch (a background run, a delegation set to ask first), and any change to a thing the asker does not hold the authority for. Those wait as proposals on the Desk of whoever rules them, as VAN-5017 and VAN-3028 say.
- **A person may choose to be asked first**, per thread.
- **A ruling is never a chat turn.** Accepting a record, settling a conflict, and approving another's proposal stay acts on the Desk or the thing's own page.

### What this means for the code

- The ask agent's writes go through the same gate as the person's own; no second approval path.
- `packages/viewer` and `packages/hub/src/web/`: the changed mark and Undo.
- Work: VANR-52.

## Consequences

### Benefits

- Asking is as fast as doing.
- One less proposal kind for edits a person made themselves.

### Costs

- A wrong change is live until the person undoes it.
- Undo of one ask must be exact when others saved in between; a merge may be needed.

## Alternatives considered

### Every ask is a proposal

Safe and slow. People would stop asking for small things.

### Apply everything, queue nothing

It would let a session change what its person does not rule.
