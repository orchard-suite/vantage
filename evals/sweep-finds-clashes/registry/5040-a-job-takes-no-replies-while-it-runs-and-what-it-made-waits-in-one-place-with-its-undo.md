---
record: VAN-5040
id: adr:01M99VTSSJY6V81KR0PVXWBA92
url: https://hub.example.com/w/vantage/decisions/VAN-5040
title: A job takes no replies while it runs, and what it made waits in one place with its undo
status: accepted
category: 5
decided: 2026-12-07
updated: 2026-12-08
authors:
  - ada@example.com
owner: ada@example.com
deciders:
  - ada@example.com
accepted:
  by: ada@example.com
  via: vantage on node-1
  at: 2026-12-08T03:40:51.372Z
related:
  - VAN-3106
  - VAN-3115
  - VAN-2026
  - VAN-5019
  - VAN-5039
amends:
  - VAN-3135
  - VAN-5022
---

## Context

A job runs with nobody watching: a nightly goals update, a digest of a workspace, a morning briefing. VAN-5022 put a person's job runs on the Desk, with Undo and Dismiss on each act a job took. An act left alone stays and counts as accepted.

Two things were still unsettled. The goals job's own work said a person must look at three nights of its output and say it stands before the pass it replaces could be dropped. That made a reply to a job a step of the job. And the Desk's side panel (VAN-3135 point 8) shows a job's run as one line among every move and change in the Timeline. A person who opens the hub in the morning has no one place for what the night's jobs made.

The hub already holds the parts. A run that ends stores one `job` notice for its person. A fenced run hands in a report that the hub keeps as a page, with its files beside it (VAN-2026). Every change a run makes is an event that names the run, and a run can be undone whole. The Timeline already draws a job's run and its open acts.

An earlier product of the owner's delivered briefings as typed items a producer published, with a title, a body, a date, and a read mark, pushed live to every open client. Three ideas from it fit here: one named thing per delivery, a read mark, and a live push. Its separate store and broker do not: the hub's events already say what a run made.

The owner ruled on 2026-12-07.

## Decision

1. **A job takes no replies while it runs.** A headless job never asks its person a question and never waits on one. It finishes with what it has.
2. **A person answers after, and only if they disagree.** They read what the job made. They tell Sprout what is wrong, or they undo the run, which takes back everything it changed. Saying nothing accepts it. No item, record, or guide topic makes a person's reply a step a job waits on.
3. **What a job made is a delivery.** A run's delivery is read from the hub's own events for that run, never stored a second time: the notes it wrote, the goals it measured, the pages and documents it wrote, the files it attached, and its report. A run that made nothing delivers nothing and shows nowhere.
4. **Deliveries have one place: Delivered, a part of the Desk's side panel.** It sits beside Shipped, Working now, and Timeline. It lists each run's delivery, newest first, grouped by the night or day it ran, with the job's name, what it made in plain words, and each thing one tap away. A delivery not yet opened is marked new. The Timeline keeps a run as one line that opens its delivery.
5. **Each delivery carries its undo.** Undo takes back the whole run as the person's own act (VAN-5019). Each act inside it keeps its own Undo and Dismiss (VAN-5022).
6. **A finished job tells its person in the app, once.** One notice per run that delivered something, in the hub's own notices, never by email. It opens the delivery. It shows live in an open hub, with no reload.
7. **A restricted delivery shows only to its person**, as VAN-5022 says.
8. **A workspace job delivers to the workspace's admins.** A job that runs for a whole workspace, not for one person (closing shipped work, rechecking, triage), shows its delivery in Delivered on the Desk of each admin of that workspace, with its notice. Admins set up a workspace's jobs and how much checking it gets (VAN-3135 point 5), so what those jobs made lands with them. Any of them may undo the run. Other members do not see it on their Desk. The owner ruled this on 2026-12-08.

This amends VAN-5022: a run's deliverables get their own part of the Desk, and undo is offered for the whole run. It amends VAN-3135 point 8: the side panel has four parts.

## Left open

- How long a delivery stays listed. Until ruled, as long as the panel reads back.

## Consequences

### Benefits

- A person opens the hub and sees what the night made, in one place, with its undo.
- A job never stalls on a person, and a job's work is never held up by a check nobody makes.
- Nothing new is stored. A delivery is a read of events the hub already keeps, so it cannot drift from what the run did.

### Costs

- A wrong run stands until its person notices and undoes it. The share undone per template (VAN-5022) is the signal that a job needs tuning.
- The side panel grows a fourth part, on a phone too.
- A job that changes much makes a long delivery. It must fold, and say what is inside each fold.

## Alternatives considered

### A page of its own for deliveries

Rejected. The Desk is where a person starts the day. A second place would split what waits on them from what was made for them.

### Store each delivery as its own record, as the earlier product did

Rejected. The hub's events already say what a run made. A second store would have to be kept in step with them.

### Email each delivery

Rejected. The owner asked for no email. A notice in the app is enough, and it can be undone from there.

### Keep a person's review as a step before a job replaces an older pass

Rejected. It makes the job wait on a reply, which the first point rules out. The undone share says whether the job is right.
