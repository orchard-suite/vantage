---
record: VAN-3112
id: adr:01M8ZEHCSCKM34Z4Q5TV5M0HBE
url: https://hub.example.com/w/vantage/decisions/VAN-3112
title: A job template names the kinds of space it fits, installs to every space of a kind, and gives each person settings
status: accepted
category: 3
decided: 2026-12-03
updated: 2026-12-04
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-04T02:36:07.334Z
related:
  - VAN-3082
  - VAN-3054
  - VAN-2010
amends:
  - VAN-3106
governs:
  - vantage/vantage box hub
amended_by:
  - ORC-0066
---

## Context

People want agents that work for them on a schedule: a briefing in the morning, mail triage, a classifier at night. VAN-3106 makes jobs from templates that an admin installs into one workspace on request. Installing a general briefing into hundreds of personal workspaces one by one does not scale. People need to choose when a briefing runs. A scheduled job is skipped when nothing changed (`workSince` in `jobs/fire.ts`), which is wrong for a briefing.

People must not write their own jobs. A job needs instructions, a sandbox, and delegated credentials, and agents unique to each person are sprawl. Improvements go into the shared template, for everyone.

## Decision

- **A template names the kinds of space it fits:** personal workspaces, a program's workspaces, a department's, or named programs or workspaces. The hub refuses an install anywhere else. A general briefing fits personal workspaces; a finance briefing fits finance's; a security scanner may fit one program.
- **An admin installs a template into one workspace or into every workspace of a kind.** An install by kind covers new workspaces of that kind as they are made. It makes the job available; nothing runs until someone turns it on.
- **A template defines settings, and each person picks values.** A briefing offers when it runs, as pills: morning, afternoon, end of day, in any mix. The settings live on the person's switch.
- **A template says what counts as work.** The default is VAN-3106's: run only when something changed. A briefing runs at each time its person picked.
- **Nobody writes their own job.** A person asks for a change to a template, or a new one for their department, team, or program. Templates are built and versioned by the platform team.
- **A job that is on runs once by hand.** Its person asks for their own run, an admin for a person it serves, a workspace job's owner or an admin for the workspace's. It waits for no schedule and checks for no work. It is a fire like any other: the fire keeps who asked, a budget still holds it back, and the run is held to the same fence. A background run never asks for one.
- **Every space shows its jobs where people work.** Each space's sidebar has a Jobs line, under Docs, with how many are on. It opens that space's jobs: each one's switch, Run now, settings, spend against its budget, and its last run. A personal job shows there for each person it serves. A member who owns no switch sees what runs and asks for a job; an admin adds one. Your jobs, in account settings, stays as the roll-up across every space, built from the same job card.
- Graft runs every job, as VAN-3106 says.

### What this means for the code

- `packages/hub/src/jobs/`: a template's kinds of space, installs by kind, per-person settings, and the template's own check for work.
- `packages/hub/src/web/shell-panel.ts`: the Jobs line in every space. `/w/<slug>/jobs`: that space's jobs, from the job card `packages/hub/src/web/jobs.ts` shares with Your jobs.
- `packages/hub/src/jobs/run-now.ts` and `POST /api/v1/installs/<id>/run`: the run by hand, and Run now on Your jobs.
- Work: the VANR item this record links.

## Consequences

### Benefits

- One template serves everyone, and a fix reaches everyone at once.
- A person turns a job on and sets it in one place, with no request.

### Costs

- An install by kind makes a job available widely, so its cost depends on how many turn it on.

## Alternatives considered

### Each person schedules their own commands

Needs a way for everyone to build and upload agents, with sandboxes and credentials. Too much sprawl, too little oversight. Rejected.

### Keep one install per workspace, on request

Hundreds of requests for the same general briefing. Rejected.
