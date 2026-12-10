---
record: VAN-6006
id: adr:01M98Z3G41CEZ704KJ8C2YATNQ
url: https://hub.example.com/w/vantage/decisions/VAN-6006
title: A job's run tells its person in the hub, and email for jobs is opt in
status: accepted
category: 6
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
  at: 2026-12-07T19:18:47.676Z
related:
  - VAN-3106
  - VAN-3112
  - VAN-2026
  - VAN-6004
amends:
  - VAN-6003
governs:
  - vantage/vantage box notify
---

## Context

An admin turns jobs on for many people at once: an install, or a jobs rule that puts a personal job into every personal workspace (VAN-3106, VAN-3112). The people it serves did not ask for it one by one.

A personal job acts as its person. So under VAN-6003 a run that assigns, mentions, asks, or moves an item could reach its person, or other people, by email: `waiting`, `question`, `mention`, and `overdue` start on email. Turning a feature on for a team would start mail to people who never chose it. That is the spam VAN-6003 set out to stop.

At the same time a job's run told nobody that it ended. The runtime ends a run and records it in the catalog, and the hub showed the last run on the job's row. A person learned a job ran only by looking.

## Decision

- **A job's run tells its person in the hub.** When a run ends, the hub stores one notice of the new kind `job` ("A job of yours finished, with its report"): to the person a personal job serves, and to the workspace's owner for a workspace job. It links the run's report when the run kept one in the person's area (VAN-2026), else the run's page, else the job's list. One notice per run.
- **The hub learns a run ended from the catalog.** The runtime records every run there, which is where the hub already reads its state. After the hub sends a fire, it checks that run's state until it ends, and tells once. A run that never ends in the catalog stops being checked after a day.
- **`job` starts in the inbox.** It sits under News in a person's Notifications settings, where picking email is the opt in.
- **Every notice a job's run causes reaches the inbox only.** Whatever its kind, a notice made by a call that belongs to a run the hub fired from an install is stored for the inbox and never emailed. A person who picked email for `job` gets it by email as its kind allows. Nobody else does. A kind turned off stays off.
- **A workspace's own notice that a job's run causes** is stored on the workspace and not sent to Dispatch.
- **A run is known by the call.** The call names its run (`x-vantage-run`) and its install as its background kind; the run must be one this hub fired.

### What this means for the code

- `packages/hub/src/notify/notify.ts`: the `job` kind, and the rule that a job's run reaches the inbox unless its person opted in.
- `packages/hub/src/jobs/ends.ts`: the pass that reads a sent fire's run state from the catalog and tells its end once.
- The Notifications settings page notes the opt in on the `job` row.
- Work: VANR-387.

## Consequences

### Benefits

- An admin can turn a job on for a whole team without starting a single email.
- A person sees each run of their jobs on the Desk and in the inbox, with a link to what it did.
- A person who wants job mail turns it on in one place.

### Costs

- A job's question or wait never reaches its person's email by default. A person who never opens the inbox misses it until they look, or opt in.
- The hub asks the catalog about open runs while they run. A catalog that is slow or down delays the notice; it is never lost while the run is a day old or less.
- A run that ends while the catalog cannot be read past a day is never told.

## Alternatives considered

### Leave notices of a job's run on each kind's own channel

A job acts as its person, so its acts would mail like theirs. That is mail people never chose, the moment an admin turns a feature on.

### Turn notices off entirely for a job's run

A job's question or wait would reach nobody. The inbox keeps it where the person looks, at no cost in mail.

### Have the runtime tell the hub each run's end

The runtime holds a hub credential only through a template's own tools: a person's pass for a personal job, the template's agent for a workspace job. A template with no hub tool could not tell. The catalog already holds every run, so the hub reads it there.

### Tell only when a fenced run hands in its report

Only fenced jobs hand in a report. Every other run would tell nobody.
