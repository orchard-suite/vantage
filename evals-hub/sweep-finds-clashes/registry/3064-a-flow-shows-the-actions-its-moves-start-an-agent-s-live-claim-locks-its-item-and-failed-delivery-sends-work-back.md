---
record: VAN-3064
id: adr:01M8M5T3CRK1MERZ0J5C3SW9D2
url: https://hub.example.com/w/vantage/decisions/VAN-3064
title: A flow shows the actions its moves start, an agent's live claim locks its item, and failed delivery sends work back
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
  at: 2026-11-29T17:31:56.688Z
related:
  - VAN-3010
  - VAN-6002
  - VAN-3054
  - VAN-3006
  - VAN-3063
  - VAN-3059
  - VAN-2009
  - VAN-3062
amended_by:
  - VAN-3082
---

## Context

A program with a test environment runs a loop that people and agents share. An agent pulls an item into progress, works it, merges to a test branch, and opens a pull request. The item reaches ready for testing, and the stage's owners are told. A tester takes it, sends it back with a note, or passes it. A move back into progress starts an agent again. Passing it merges the pull request; a release step deploys it; a deployment that succeeds ships it, and one that fails returns it.

Most of this is decided. A stage names the evidence that moves an item, and a gate is an approval by a named role (VAN-3059). A person sets the flow up from a picture (VAN-3062). Each move names who may make it (VAN-3063). Every event goes onto the broker, and an Orrery action names the events that start it (VAN-6002). A routine starts an agent from an event or a column (VAN-3054). The people a role on a move out of a stage names are told, through Dispatch (VAN-6001).

Three gaps are left. A person setting up the flow cannot see or attach what a move starts. An agent's claim stops a second claim, but a person can still move the item under a working agent. A failed deployment says nothing to the item.

## Decision

Vantage decides and records; it never does the work. A move puts its event on the broker, Orrery or an agent's runtime acts, and the result comes back as evidence Vantage reads. Nothing in CI calls Vantage (VAN-3059).

- **The flow picture shows the actions each move starts, and attaches one.** The binding lives in Orrery, as VAN-6002 says; the flow editor reads it into the picture and writes it there, never a copy in the kind. An action receives the item's key and the move's event id, so a retry acts once.
- **An agent's live claim locks its item.** While a run's claim is live, every other caller, person or agent, may make one move: abort. Abort ends the claim, puts a stop for the run on the broker, and names who aborted and why in the item's history (VAN-3006). The run itself moves the item as its lifecycle allows.
- **Failed delivery is evidence, and it sends work back.** A deployment that failed, or a check that failed, on a stage's evidence moves the item back to the stage before, with the failure and its link on the item. The board marks it failed until newer evidence succeeds.
- **A stage's owners are the roles on the moves out of it.** The flow editor shows them as who answers for the stage. Several people and teams may answer for one stage. No new model.

### What this means for the code

- `packages/hub/src/web/`: the flow editor of VAN-3062 lists and attaches each move's Orrery actions and shows each stage's owners.
- `packages/hub/src/tracking/`: the gate refuses every move but abort on an item under another run's live claim; abort as an event, with a stop on the broker; failed evidence as a send back with a failure mark.
- `packages/connectors/src/connectors/orrery/`: the deployment reader answers failed deployments too.
- Work: one VANR item, waiting on VANR-83, VANR-86, and VANR-88.

## Consequences

### Benefits

- A person moving a card drives the merge, the deploy, and the agent, and sees each one on the flow.
- An agent's work is never changed under it, and a person can always stop it.
- A failed release shows where it failed, on the item, with no one typing it.

### Costs

- An action that fails in Orrery leaves the item where the move put it; only the evidence that never comes, and Orrery's own run, show the failure.
- Writing an action's binding from Vantage needs a write path into Orrery's actions.

## Alternatives considered

### Vantage calls the downstream APIs itself

Vantage would hold every service's secrets, retries, and half-finished runs, and become a CI and CD engine. Orrery already runs actions with approvals and an audit trail.

### CI moves the item by calling Vantage

Every pipeline would need a Vantage key and a call, and a pipeline that skips it leaves the item wrong. Evidence read from the forge and the catalog needs nothing from the pipeline (VAN-3059).

### A person may move an item under a working agent

The agent would finish into a state someone else changed. Abort keeps a person in control without a race.
