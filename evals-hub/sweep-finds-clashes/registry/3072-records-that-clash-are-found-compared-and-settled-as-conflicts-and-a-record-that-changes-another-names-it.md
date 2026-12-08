---
record: VAN-3072
id: adr:01M8N3SATBNTX0JF6KW2NFJCEY
url: https://hub.example.com/w/vantage/decisions/VAN-3072
title: Records that clash are found, compared, and settled as conflicts, and a record that changes another names it
status: accepted
category: 3
decided: 2026-11-29
updated: 2026-12-01
authors:
  - ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  at: 2026-11-30T02:15:48.806Z
related:
  - VAN-0004
  - VAN-0002
  - VAN-3032
  - VAN-3015
  - VAN-3066
amends:
  - VAN-3019
amended_by:
  - VAN-2020
---

## Context

Reading every accepted VAN record against the spine found ten pairs that say opposite things, and neither record of a pair names the other (VANR-102). Seven of the ten are a newer record that changed what an older one says without naming it; three are real clashes that need the owner. Nothing at write time asks whether a record changes another, so the same drift comes back after any cleanup.

Vantage already has conflicts (VAN-3019): a hub object at `conflicts/<n>` naming two standard lines that reach one scope and cannot both hold, flagged by hand and ruled by a steward. It covers positions only, not what records say, and nothing finds a clash on its own.

Galley, the book studio, groups clashing practices into one question, gives a pick with how sure it is and a dissent, and states each way to rule as one plain sentence. That shape is worth taking. Its judgment against where the industry stands is not: a record is a decision with decision makers, and the best evidence is the code that runs and the records' own reasons.

## Decision

- **A conflict can name any two or more records, not only two standard lines.** It holds the records, the exact clashing passages side by side, the evidence (what the code does today, what cites each), an agent's pick with its reason and how sure it is (sure, leaning, split), and the case against the pick. Conflicts between standard lines keep VAN-3019's rules.
- **Agents judge; the hub stays plain code.** Reading two records and seeing that they clash takes a model, and the hub never runs one for this. The judging is done by agents that already run: the agent writing a record, the program agent's sweep (VANR-97), or any agent asked to. The hub does only what code can be sure of, and it stores, shows, and settles what agents file. When the hub runs a workspace's own agent (VAN-3082, VANR-150), the sweep is one of its jobs, with no change here.
- **A record that changes what another says names it.** At a write or amendment, the hub hands the writer the records cited on the same seams of the spine, and the write must say which of them it changes in `amends`, `supersedes`, or `related`, or say it changes none of them. The writing agent reads them and files a conflict for a clash it cannot resolve by naming.
- **A sweep finds the rest.** A plain-code detector (VAN-3032) runs on every record write and files each stale reference (a citation of a superseded record, a name a later record replaced) with its fix ready to accept, not as a question. Clashes in meaning are found by an agent's sweep over a registry: the hub hands it the records seam by seam, and it files each conflict it finds with its pick.
- **A conflict settles in one act.** The ways to settle: keep one side and amend the other; write a blended record that supersedes both, drafted by the agent for the decision makers to edit; or rule it not a conflict, with a reason, so it is never raised again. The chosen way lands as a proposal the decision makers accept, through the one gate every ruling passes (VANR-143); an agent never settles one.
- **People and agents see the same conflict.** The viewer leads with the pick, an amendment struck and inserted in the record it changes, shows every clashing passage with it, and offers the ways to settle; agents read and list conflicts as text, and brief the owner on each.

### What this means for the code

- `packages/hub`: conflicts over records with passages, evidence, pick, and ways to settle; the write-time check; the conflict detector as an insight; settlement as a proposal.
- Viewer: a compare view for one conflict, and open conflicts under Waits on you.
- Guide and the decide skill: name what a record changes; read and settle conflicts.
- Work: VANR-111, part of VANR-91; VANR-102 is its first live test.

## Consequences

### Benefits

- Drift between records is caught when it is written, not found months later.
- The owner rules on a clash from one screen, with the evidence and a pick, and the ruling lands as amendments or a new record in one act.
- Agents can read every open clash and explain it.

### Costs

- Every record write runs a check against the records on its seams, which costs a model call where the clash is in meaning, not in words.
- A detector that reads meaning can be wrong both ways; a ruling of not a conflict is kept so the same pair is not raised again.

## Alternatives considered

### Clean up the ten pairs by hand

Fixes today's pairs and leaves the cause: the next record that changes another without naming it brings the drift back.

### A new conflict kind beside VAN-3019's conflicts

Two ways to flag and rule a clash. Widening the one conflict object keeps one place to look and one ruling flow.

### The hub calls a model on every record write

Catches a clash in a record written by hand at once. But the hub would spend on its own, need a worker and a queue, and grow a second place where agents run. The writer is almost always an agent already running and paid for.

### Wait for hub-run agents (VANR-76) before building

The cleanest place for a scheduled sweep, but it holds the conflict work behind a large item that waits on others. The sweep moves there later with no change to conflicts.

### Take Galley's contradiction engine as it is

It judges ideas against the industry and the book's arc. Records are decisions with owners; the code and the records' own reasons are the evidence that matters.
