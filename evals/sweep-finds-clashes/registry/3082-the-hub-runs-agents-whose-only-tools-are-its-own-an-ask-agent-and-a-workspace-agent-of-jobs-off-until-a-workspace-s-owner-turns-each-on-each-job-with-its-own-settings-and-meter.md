---
record: VAN-3082
id: adr:01M8QPYVTMGRMPNC6V8A2G5NNR
url: https://hub.example.com/w/vantage/decisions/VAN-3082
title: The hub runs agents whose only tools are its own, an ask agent and a workspace agent of jobs, off until a workspace's owner turns each on, each job with its own settings and meter
status: accepted
category: 3
decided: 2026-11-30
updated: 2026-11-30
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-01T02:29:21.870Z
related:
  - VAN-0002
  - VAN-2011
  - VAN-3032
  - VAN-3065
  - VAN-3067
  - VAN-3072
amends:
  - VAN-3054
  - VAN-3064
amended_by:
  - ORC-0062
  - ORC-0063
  - VAN-3106
  - VAN-3119
---

## Context

VAN-3054 says the hub fires a routine's event and an outside runtime runs the agent; Vantage calls no tool. That keeps one place where agents run, but it leaves Vantage with no agent of its own. A hub with no runtime beside it gets no help, a run on a laptop bills to a subscription so its cost cannot be charged to the workspace it served, and the owner of a messy workspace cannot simply turn a curator on.

The products Vantage replaces have moved. Jira's Rovo agents answer, triage, and write inside Jira and Confluence on credits pooled across the organization, with caps only at that level. Linear's Triage Intelligence reads each new issue and suggests its team, assignee, labels, and duplicates; it is switched on for the workspace, and each team picks show, hide, or auto-apply per kind of suggestion. Notion's Custom Agents run in the background on triggers, on credits pooled per workspace, with alerts at 80% and 100% and a pause at the limit. None meters by space or team.

The suite already says how model work is run and counted (ORC-4007): every run writes one run record with its tokens, time, cost, trigger, and outcome; each operation has a cap; a clock starts no model, so a worker first runs a plain check that counts the work and starts a model only when it finds some; and Tally reads the records for patterns.

Most of what a workspace needs done to it touches only the hub: sorting new items, the conflict sweep (VAN-3072), acting on health insights (VAN-3067), proposing a fix for a drifted box, reviewing a document's claims, writing status from proof, and tidying. Building or changing code touches repositories and needs shells and sandboxes the hub must never hold.

## Decision

- **Split by what the agent touches.** An agent whose only tools are the hub's own verbs runs in the hub, on the organization's model key. An agent that touches code or another system runs in an outside runtime, fired by a routine as VAN-3054 says. Both work under the same standing delegation, policy, budget, run record, and undo; the runner is a seam behind them. This narrows VAN-3064: Vantage still never does delivery or code work, and its own agent's changes pass the same gate and claims as any other agent's.
- **Two kinds of hub agent, told apart by whom they act as.**
  - **The ask agent** acts as the person who asks. From any page a person asks it a question, or to find, compare, summarize, or draft; it reads only what that person may read, a change it drafts lands only on their yes through the same gate as any write, and it never runs in the background.
  - **The workspace agent** acts as the workspace's standing delegation, inside its owner's policy. It runs jobs in the background: sorting new items, the conflict sweep, health insights, drift fixes, document review, status, and tidying.
- **Each job is set on its own, off by default.** Everything ships off. An admin sets the organization's cap and which models may run. A workspace owner turns each job on, the ask agent being one job, and sets its mode (off, suggest, or do it), its monthly budget, its model, and its guidance; the workspace's guidance applies to every job and a job's own weighs first. The workspace agent's jobs share one identity and one switch that stops them all, and the history names the job behind each change. Do it applies only where the delegation's policy allows, and every change undoes in one act (VAN-3054).
- **Idle costs nothing.** The agent wakes on a change in its workspace, or when a plain check finds work (an insight, a conflict candidate, a stale item). A clock alone never starts a model (ORC-4007).
- **Every run is metered to its workspace and its job.** Each run writes the suite's run record with its workspace, its job, and for the ask agent the person: tokens, cost, run time, what it read, and its outcome. The hub shows each workspace its meter, and each job its own line beside its switch: spend against its budget, proposals accepted, declined, and undone (for the ask agent, answers followed and drafts accepted), cost per accepted change, and where it stopped (at its budget, set aside, or asking), over time, so an owner sees what each job is worth before turning it up or off. The same records reach Tally, so cost can be charged back and the agent and the workspace tuned from them.
- **Each job is priced before it ships.** A job carries a cost sheet and a prompt law (ORC-4007), and its monthly figure is its default budget.

### What this means for the code

- `packages/hub`: one agent loop over the hub's own verbs through the model provider, run as the asker or as the workspace's delegation; a worker for the workspace agent's jobs; each job's switch, mode, budget, model, and guidance; run records with workspace, job, and person.
- Viewer: an ask panel on every page; the workspace's agent settings with each job's meter beside its switch; an admin view of every workspace's and job's spend.
- Jobs: sorting new items (VANR-97), the conflict sweep (VAN-3072), health insights (VAN-3067), drift fixes, document review, status, and tidying, each with its cost sheet.
- Work: VANR-150 (the workspace agent), part of VANR-91, after VANR-76; VANR-151 (the ask agent), part of VANR-51. Whichever ships first builds the shared loop.

## Consequences

### Benefits

- Vantage brings its own agent, so any hub, at home or at work, gets help with no runtime beside it.
- Cost lands on the workspace it served, so it can be charged back and judged worth it or not.
- A workspace owner can turn help on for a messy workspace and leave a clean one alone.
- Hub-only work and code work share one control plane, so a job can move between runners with no change to its delegation, budget, or undo.

### Costs

- The hub gains a worker and an agent loop to build, run, and watch.
- Hub runs spend the organization's key, not a subscription.
- Each job needs a cost sheet and an eval before it ships.

## Alternatives considered

### Keep VAN-3054: the hub only fires events

No new build, and one place runs every agent. But it is not an agent the hub provides: a hub with no runtime beside it gets none, and runs on subscriptions cannot be charged to a workspace.

### Run every agent in the hub

Fully self-contained. But building code needs shells, repositories, and sandboxes the hub should never hold, and it would make the hub a second agent runtime beside the suite's own.

### One agent for the whole organization

Simpler to switch on. But usage pools like Rovo's and Notion's, so no workspace can be charged, judged, or turned off on its own.
