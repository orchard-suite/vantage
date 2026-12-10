---
record: VAN-3063
id: adr:01M8M5A35AMBQ9NDSPENSGXZ9T
url: https://hub.example.com/w/vantage/decisions/VAN-3063
title: A workflow says who makes each move (people, agents, or proof) and which checks it needs, and a person may attest where it lets them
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
  at: 2026-11-29T17:23:12.166Z
related:
  - VAN-2002
  - VAN-3038
  - VAN-3006
  - VAN-3009
  - VAN-4001
  - VAN-3015
  - VAN-3043
  - VAN-3059
  - VAN-3060
  - VAN-3062
amends:
  - VAN-3009
  - VAN-3038
amended_by:
  - VAN-3071
  - VAN-3079
---

## Context

Programs run their work in different ways. Some are run by agents end to end, and shipping must rest on proof a machine read. Some teams pull, work, test, and ship by hand, with an assistant only as a sidekick; their people must move every state, shipping included. Many sit between: agents and people both pull work, and test or rollout stops wait on a person or another team.

A kind's lifecycle already says, move by move, who may make it (`who`: author, holder, asker, owner, a role, or `proof`), keeps agents off a move (`people: true`), and lists what a move needs (a note, an owner, a label, a link). Three things are missing: a move only agents make; proof a workflow sets per move, including a call to an estate's own service; and a person shipping work that has no machine proof, which VAN-3009 and VAN-3038 refuse today.

A board column cannot hold these rules: a column is a view a team reshapes (VAN-3043). The rule must live where every caller meets it.

## Decision

- **The rule lives on the move, in the kind's lifecycle**, so the board, the API, and every agent pass the same gate. A column only shows states.
- **Every move names who may make it: `people`, `agents`, `proof`, or any mix.** This replaces `people: true`. Roles still narrow who among the people. In progress may be `agents` for a program run by agents, `people` for a team that works by hand, or both.
- **A check is a new kind of evidence on a delivery path (VAN-3059), not a second model.** A kind declares named checks; a state's `evidence` names one as `check: <name>`, read by its own reader. The `http` connector calls an estate's own service (a function, a workflow app, an app in the cluster) and reads a value from its answer. It runs in the connector pool (VAN-4001) with its own secret (VAN-2002) and a timeout. No estate code runs inside the hub.
- **A check moves an item the way all evidence does.** The hub's walk moves an item forward when its evidence holds (VAN-3059), and a gate's approval move may need it (`needs: [link:proof]`).
- **Every check result is an event on the item**, with what it read (VAN-3006), so the history explains each move and each refusal.
- **A person may attest where the lifecycle lets them.** A move whose `who` names people into a done state makes the item done: it counts for flow, forecasts, and the board. The item shows as attested, never as proven, on every surface. Proof a machine reads later always wins.
- **Programs start from presets, not a switch.** Vantage ships base lifecycles run by agents, run by people, and hybrid. A program builds its kind on one and changes any move. There is no program-wide flag.

This amends VAN-3009 and VAN-3038: done lands by itself only on proof a machine read, and a person may also make it done by attestation where the lifecycle allows it, shown as attested.

### What this means for the code

- `packages/model`: a move's `who` takes `people`, `agents`, and `proof`; `people: true` is read as `who` without agents and then retired; a kind's `checks`; `check:` as an evidence entry.
- `packages/hub/src/tracking/gate.ts`: agents-only moves. The walk of VAN-3059 reads check evidence through its reader. The fold marks a done state reached by attestation.
- `packages/connectors`: the `http` connector answers a check with pass or fail and what it read.
- `packages/hub/kinds`: the three preset lifecycles.
- The flow editor of VAN-3062 (VANR-86) edits who makes each move and which checks a stage reads.

## Consequences

### Benefits

- One model serves a program run by agents, a team that works by hand, and everything between.
- Proof is whatever the estate can check, without a special case in the hub.
- An attested ship is honest: it counts, and it never passes for proof.

### Costs

- A check that calls an estate's service can fail or be slow; a gate refuses with the check's answer, and a trigger tries again on the next event or schedule.
- Attested done can be wrong; only its label warns the reader, as VAN-3038 already accepts for attested dates.
- Every kind that uses `people: true` moves to the new `who` form.

## Alternatives considered

### Rules on the board column

The column is a view a team reshapes, and the API and agents never see a column. The rule would be skipped by every caller but the board.

### A program-wide switch: run by agents or by people

Too coarse. A hybrid program needs different answers per move, and a switch beside the lifecycle is a second place the rule lives.

### Keep shipping on machine proof only

A team with no automation could never ship an item, so it would leave Vantage or type a status in a label.
